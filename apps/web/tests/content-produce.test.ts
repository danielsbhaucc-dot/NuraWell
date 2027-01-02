import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { readClaims, readQueries, type Ask, type LessonDraft, type Source, type StoredCard } from '@platform/content-engine';
import { autoLesson, checkStage, readOfficialPage, researchStage, writeStage } from '@/lib/journey/content-produce';
import { contentDraftBody } from '@/lib/journey/content-draft-body';
import { CONTENT_STANDARD } from '@/lib/journey/content-standard';
import { LESSON_AVOID, LESSON_TEXT_AVOID } from '@/lib/journey/lesson-avoid';
import { buildStepImportPlan } from '@/lib/journey/step-import';
import { permissionFor } from '@/lib/platform/route-permissions';

const now = () => new Date('2026-12-29');
const article = (id: string, author: string, type: string, abstract: string) => `<PubmedArticle><MedlineCitation><PMID Version="1">${id}</PMID><Article><Journal><JournalIssue><PubDate><Year>2020</Year></PubDate></JournalIssue></Journal><ArticleTitle>Study ${id}</ArticleTitle><Abstract><AbstractText>${abstract}</AbstractText></Abstract><AuthorList><Author><LastName>${author}</LastName></Author></AuthorList><PublicationTypeList><PublicationType UI="1">${type}</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle>`;
const XML = `<PubmedArticleSet>${article('1', 'Levi', 'Meta-Analysis', 'Walking after a meal lifted mood in adults.')}${article('2', 'Cohen', 'Randomized Controlled Trial', 'Short walks were easy to keep for ten weeks.')}</PubmedArticleSet>`;
const library = (ids = ['1', '2']) => vi.fn(async (url: string) => new Response(url.includes('esearch') ? JSON.stringify({ esearchresult: { idlist: ids } }) : XML));
const asFetch = (f: unknown) => f as typeof fetch;

const claim = (text: string, sourceId: string, quote: string, strength = 'moderate', caveat = 'נבדקו מבוגרים', use = 'why') => ({ use, text, strength, caveat, evidence: [{ sourceId, quote }] });
const good = [claim('הליכה אחרי ארוחה שיפרה את מצב הרוח', 'pmid-1', 'Walking after a meal lifted mood'), claim('הליכות קצרות היו קלות להתמדה', 'pmid-2', 'Short walks were easy to keep', 'strong', undefined, 'how')];
const researcher = (claims: unknown[], queries: unknown = { queries: ['walking after meals'] }): Ask => async (_r, p) => JSON.stringify(p.system.startsWith('You help') ? queries : { claims, askFirst: ['סוכרת'] });
/** A scripted fact checker that says "none" for every cited sentence it was given. */
const checkedAll = (answer: string, user: string) => (answer.startsWith('{"ok"') ? JSON.stringify({ checked: (JSON.parse(user) as { sentences: Array<{ where: string; claims?: string[] }> }).sentences.filter((s) => s.claims?.length).map(({ where }) => ({ where, gap: 'none' })), ...JSON.parse(answer) }) : answer);
const topic = { title: 'הליכה אחרי ארוחה', habitKey: 'walk' };

describe('no blood sugar in a lesson', () => {
  it.each(['הליכה מורידה את רמות הסוכר', 'פחות סוכר בדם אחרי האוכל', 'העלייה בסוכר קטנה יותר', 'מונע קפיצות סוכר', 'הסוכר קופץ אחרי הארוחה', 'האינסולין עולה', 'lower glucose response', 'Glycaemic control'])('stops: %s', (t) => expect(LESSON_AVOID.find(t)).toBeTruthy());
  it.each(['יש לכם סוכרת? שאלו רופא לפני שמתחילים', 'אם אתם נוטלים אינסולין או תרופות להורדת סוכר בדם, דברו עם הרופא', 'כוס תה בלי סוכר', 'שתי כפיות סוכר בקפה', 'יוצאים לעשר דקות אחרי ארוחת הערב'])('allows: %s', (t) => expect(LESSON_AVOID.find(t)).toBeNull());
  it.each(['הליכה יכולה לתרום לבריאות הלב', 'זה מחזק את הלב', 'טוב לבריאות', 'עשר דקות ביום יכולות להועיל לבריאות', 'מוריד לחץ דם', 'העלייה בסוכר קטנה יותר'])('a lesson never says: %s', (t) => expect(LESSON_TEXT_AVOID.find(t)).toBeTruthy());
  it.each(['שימו לב למסלול', 'מי שיש לו מחלת לב או לחץ דם גבוה שואל רופא קודם', 'עשר דקות לעצמכם, בלי מסך', 'אנחנו בעד הרגלים קטנים, מכל הלב'])('a lesson may say: %s', (t) => expect(LESSON_TEXT_AVOID.find(t)).toBeNull());
  it('a topic whose only benefit is blood sugar ends at the research, and the researcher is told to look for another', async () => {
    const seen: string[] = [];
    const sugar = [claim('הליכה הורידה סוכר בדם', 'pmid-1', 'Walking after a meal lifted mood'), good[1]];
    const ask: Ask = async (r, p) => { seen.push(p.system); return researcher(sugar)(r, p); };
    expect(await researchStage(topic, { ask, fetch: asFetch(library()), now, pause: async () => {} })).toMatchObject({ status: 'held', dropped: ['הליכה הורידה סוכר בדם'] });
    expect(seen[0]).toContain('blood sugar');
    expect(seen.at(-1)).toContain('סוכר בדם');
  });
});

describe('research', () => {
  it('from a topic to a card that holds only what was really read', async () => {
    const out = await researchStage(topic, { ask: researcher([...good, claim('ציטוט מומצא', 'pmid-1', 'Walking cures diabetes in a week')]), fetch: asFetch(library()), now, pause: async () => {} });
    if (out.status !== 'ready') throw new Error(JSON.stringify(out));
    expect(out.dropped).toEqual(['ציטוט מומצא']);
    expect(out.card.claims.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(out.card.claims[1]!.strength).toBe('moderate'); // one trial never carries "strong"
    expect(out.card.sources).toEqual([expect.objectContaining({ id: 'pmid-1', by: 'Levi', year: '2020' }), expect.objectContaining({ id: 'pmid-2' })]);
    expect(JSON.stringify(out.card)).not.toContain('"text":"Walking'); // the study's own text is not kept
    // the route must take back the card it gave, also after the approved facts were added to it
    const accepts = (card: unknown) => contentDraftBody.safeParse({ stage: 'write', card }).success;
    expect(accepts(out.card)).toBe(true);
    expect(accepts({ ...out.card, facts: [{ claim: 'c1', text: 'הליכה אחרי ארוחה עוזרת' }] })).toBe(true);
    expect(accepts({ ...out.card, extra: 1 })).toBe(false);
  });
  it.each(['calm-meal', 'protein-breakfast'])('the route takes the stored card of %s', (dir) => {
    const card: unknown = JSON.parse(readFileSync(join(__dirname, '../../../content', dir, 'card.json'), 'utf8'));
    expect(contentDraftBody.safeParse({ stage: 'write', card }).error?.issues).toBeUndefined();
  });
  it.each([
    ['one source is not enough', researcher([good[0]]), library()],
    ['nothing but invented quotes', researcher([claim('מומצא', 'pmid-9', 'This was never written anywhere')]), library()],
    ['nothing on how to do it', researcher(good.map((c) => ({ ...c, use: 'why' }))), library()],
    ['claims that are not in Hebrew', researcher(good.map((c) => ({ ...c, text: 'Walking lifts mood' }))), library()],
    ['no studies found', researcher(good), library([])],
    ['a researcher that does not answer', (async () => 'sorry') as Ask, library()],
  ])('held: %s', async (_n, ask, f) => {
    expect((await researchStage(topic, { ask, fetch: asFetch(f), now, pause: async () => {} })).status).toBe('held');
  });
  it('reads the studies that are about the habit, not the first ones found', async () => {
    const many = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const xml = `<PubmedArticleSet>${many.map((id) => article(id, `A${id}`, 'Meta-Analysis', id === '11' ? 'Walking after a meal lifted mood in adults.' : id === '12' ? 'Short walks were easy to keep for ten weeks.' : 'Something else entirely.')).join('')}</PubmedArticleSet>`;
    const f = async (url: string) => new Response(url.includes('esearch') ? JSON.stringify({ esearchresult: { idlist: many } }) : xml);
    const base = researcher([{ ...good[0], evidence: [{ sourceId: 'pmid-11', quote: 'Walking after a meal lifted mood' }] }, { ...good[1], evidence: [{ sourceId: 'pmid-12', quote: 'Short walks were easy to keep' }] }]);
    const ask: Ask = async (r, p) => (p.system.startsWith('You choose') ? '{"ids":["pmid-11","pmid-12","pmid-99"]}' : base(r, p));
    const out = await researchStage(topic, { ask, fetch: asFetch(f), now, pause: async () => {} });
    expect(out).toMatchObject({ status: 'ready', calls: 3, card: { sources: [{ id: 'pmid-11' }, { id: 'pmid-12' }] } });
  });
  it('a library that is down is an error, not an empty result', async () => {
    await expect(researchStage(topic, { ask: researcher(good), fetch: asFetch(async () => new Response('', { status: 500 })), now, pause: async () => {} })).rejects.toThrow('500');
  });
  it('a quote joined with "..." is checked part by part', () => {
    const src = [{ id: 'a', design: 'review', text: 'Walking after a meal lifted mood, and in one study also mood. Trials were short and small.' }] as Source[];
    const read = (quote: string) => readClaims(JSON.stringify({ claims: [claim('הליכה עוזרת', 'a', quote)] }), src)!;
    expect(read('Walking after a meal lifted mood ... Trials were short and small').claims[0]!.evidence.map((e) => e.quote)).toEqual(['Walking after a meal lifted mood', 'Trials were short and small']);
    expect(read('Walking after a meal lifted mood ... and cured everyone for good').claims).toEqual([]);
  });
  it('when a needed claim is thrown away, the researcher gets one more try with the reason', async () => {
    const seen: string[] = [];
    const bad = [{ ...good[0], evidence: [{ sourceId: 'pmid-1', quote: 'Walking lifted mood a great deal' }] }, good[1]];
    const ask = (second: unknown[]): Ask => async (_r, p) => {
      if (p.system.startsWith('You help')) return '{"queries":["walking after meals"]}';
      seen.push(p.user);
      return JSON.stringify({ claims: seen.length % 2 ? bad : second, askFirst: [] });
    };
    const run = (second: unknown[]) => researchStage(topic, { ask: ask(second), fetch: asFetch(library()), now, pause: async () => {} });
    expect(await run(good)).toMatchObject({ status: 'ready', calls: 3 });
    expect(seen[0]).not.toContain('rejected');
    expect(seen[1]).toContain('Walking lifted mood a great deal');
    expect(await run(bad)).toMatchObject({ status: 'held', calls: 3 });
    // a lost finding against the habit is asked for again, and a worse second answer does not replace a good first one
    const limit = (quote: string) => claim('לא ידוע מה קורה לאורך זמן', 'pmid-2', quote, 'weak', 'מחקר אחד', 'limits');
    let n = 0;
    const lost: Ask = async (_r, p) => (p.system.startsWith('You help') ? '{"queries":["walking after meals"]}' : JSON.stringify({ claims: ++n % 2 ? [...good, limit('Nobody knows what happens later')] : n === 2 ? [...good, limit('easy to keep for ten weeks')] : [], askFirst: [] }));
    const go = () => researchStage(topic, { ask: lost, fetch: asFetch(library()), now, pause: async () => {} });
    expect(await go()).toMatchObject({ status: 'ready', calls: 3 });
    expect(await go()).toMatchObject({ status: 'ready', calls: 3, dropped: ['לא ידוע מה קורה לאורך זמן'] });
  });
  it('search words are cleaned, and a claim without a caveat is dropped', () => {
    expect(readQueries('{"queries":["water[pt] OR (x)","מים",7,"water[pt] OR (x)"]}')).toEqual(['water pt OR x']);
    const src = [{ id: 'a', design: 'trial', text: 'Walking after a meal lifted mood' }] as Source[];
    expect(readClaims(JSON.stringify({ claims: [claim('בלי סייג', 'a', 'Walking after a meal', 'moderate', '')] }), src)).toMatchObject({ claims: [], dropped: ['בלי סייג'] });
  });
});

describe('write', () => {
  const read = <T,>(f: string) => JSON.parse(readFileSync(join(__dirname, '../../../content/protein-breakfast', f), 'utf8')) as T;
  const card: StoredCard = { topic: topic.title, habitKey: 'walk', askFirst: [], sources: ['1', '2'].map((id) => ({ id: `pmid-${id}`, design: 'review' as const, url: `https://pubmed.ncbi.nlm.nih.gov/${id}/` })), claims: good.map((c, i) => ({ ...c, id: `c${i + 1}`, strength: 'moderate' as const })) };
  const real = read<StoredCard>('card.json').claims.map((c) => c.id);
  // the approved sample lesson, resting on this card's claims
  const lesson = JSON.parse(JSON.stringify(read<LessonDraft>('lesson.json'), (k, v) => (k === 'claims' ? (v as string[]).map((id) => (real.indexOf(id) % 2 ? 'c2' : 'c1')) : v))) as LessonDraft;
  const marks = (low?: string) => JSON.stringify({ scores: CONTENT_STANDARD.criteria.map(({ id }) => ({ id, score: id === low ? 3 : 4, quote: lesson.body[0]!.text, why: 'רגיל', fix: 'להוסיף דוגמה' })) });
  const team = (grounding = '{"ok":true,"issues":[]}', low?: string): Ask => async (role, p) => (role === 'grounding' ? checkedAll(grounding, p.user) : role === 'editor' ? marks(low) : role === 'writer' ? JSON.stringify(lesson) : role === 'auditor' ? '{"items":[{"id":"draft","findings":[]}]}' : grounding);

  it('writing pays for the writer only, and a fix gets the open problems', async () => {
    const ask = vi.fn(team());
    const deps = { ask, fetch: asFetch(library()), now, pause: async () => {} };
    const first = await writeStage({ card, kind: 'lesson' }, deps);
    expect(first).toMatchObject({ draft: { title: lesson.title }, issues: [], calls: 1 });
    await writeStage({ card, kind: 'lesson', previous: { draft: first.draft, issues: [{ code: 'review', where: 'body 1', message: 'לא ברור' }] } }, deps);
    expect(ask.mock.calls.map((c) => c[0])).toEqual(['writer', 'writer']);
    expect(ask.mock.calls[1]![1].user).toContain('לא ברור');
  });
  it('a checked draft gives a file that the existing import accepts as unpublished', async () => {
    const out = await checkStage({ card, draft: lesson, kind: 'lesson', station: 'תנועה' }, { ask: team(), fetch: asFetch(library()), now, pause: async () => {} });
    if (out.status !== 'ready') throw new Error(JSON.stringify(out.issues));
    const plan = buildStepImportPlan({ source: out.importSource!, existingStations: [{ id: '7cf38efe-66a4-5619-baca-39f182180959', title: 'תנועה', sort_order: 1 }], existingSteps: [] });
    expect(plan.errors).toEqual([]);
    expect(plan.lessons[0]!.payload).toMatchObject({ is_published: false });
  });
  it('a run that reached its price ceiling says so, and does not blame the lesson', async () => {
    const out = await autoLesson({ title: 'x', habitKey: 'walk-after-meal' }, { ask: async () => { throw new Error('content-engine researcher: price ceiling reached'); }, readStudies: async () => [], searchStudies: async () => [], readPage: async () => '', fetch: asFetch(library()), now, pause: async () => {} } as never, { station: 'x' });
    expect(out).toMatchObject({ status: 'rejected', issues: [{ where: 'budget' }, {}] });
  });
  it('from a topic to a verdict with no person: only a lesson that passed gets an import file, still unpublished', async () => {
    const run = (writing: Ask) => {
      const steps: string[] = [];
      const facts = good.map((c, i) => ({ claim: `c${i + 1}`, text: i ? 'הליכות קצרות קל יותר להתמיד בהן.' : 'הליכה אחרי ארוחה יכולה לשפר את מצב הרוח.' }));
      const simple = structuredClone(lesson);
      for (const x of [...simple.body, ...simple.summary, ...simple.script, ...simple.quiz, ...simple.trueFalse]) x.claims = [];
      simple.body = [...facts.map((f) => ({ text: f.text, claims: [f.claim] })), { text: 'נועלים נעליים ויוצאים', claims: [] }, { text: 'חוזרים הביתה', claims: [] }];
      simple.script = [{ text: facts[0]!.text, claims: ['c1'] }, { text: 'יוצאים', claims: [] }, { text: 'להתראות', claims: [] }];
      const ask: Ask = async (role, p) => {
        const asked = JSON.parse(p.user) as { facts?: unknown[]; texts?: Array<{ where: string }>; claims?: unknown };
        if (role === 'researcher') return researcher(good)(role, p);
        if (role === 'writer') return JSON.stringify(asked.claims ? { facts } : simple);
        if (role === 'editor') return marks().replaceAll(lesson.body[0]!.text, simple.body[2]!.text);
        if (role === 'auditor' && !p.user.includes('"draft"')) return JSON.stringify({ items: (JSON.parse(p.user) as { items: Array<{ id: string }> }).items.map(({ id }) => ({ id, findings: [] })) });
        if (role !== 'grounding' && role !== 'second') return writing(role, p);
        if (asked.facts) return JSON.stringify({ facts: facts.map((_f, i) => ({ n: i + 1, studied: 'מבוגרים', says: 'מצב רוח טוב יותר', ok: true, problem: '' })) });
        return JSON.stringify({ rows: asked.texts!.map(({ where }) => ({ where, says: '', kind: 'none' })) });
      };
      return autoLesson(topic, { ask, fetch: asFetch(library()), now, pause: async () => {} }, { station: 'תנועה', maxFixes: 1, onStep: (s) => steps.push(s.step) }).then((out) => ({ out, steps }));
    };
    // the made-up card asks people with diabetes to see a professional; the scripted reviewers accept the lesson
    const passed = await run(team());
    if (passed.out.status !== 'ready') throw new Error(JSON.stringify(passed.out.issues));
    expect(passed.steps).toEqual(['research', 'facts', 'write', 'check']);
    expect(buildStepImportPlan({ source: passed.out.importSource, existingStations: [{ id: '7cf38efe-66a4-5619-baca-39f182180959', title: 'תנועה', sort_order: 1 }], existingSteps: [] }).lessons[0]!.payload).toMatchObject({ is_published: false });
    const failed = await run(team('{"ok":false,"issues":[{"where":"body 1","problem":"לא מבוסס","fix":""}]}'));
    expect(failed.out).toMatchObject({ status: 'rejected', stage: 'write' });
    expect(failed.out).not.toHaveProperty('importSource');
  });
  it('a card whose quote was changed on the way is refused before a word is written', async () => {
    const ask = vi.fn(team());
    const changed = { ...card, claims: [{ ...card.claims[0]!, evidence: [{ sourceId: 'pmid-1', quote: 'Walking after a meal cured everyone' }] }, card.claims[1]!] };
    expect(await writeStage({ card: changed, kind: 'lesson' }, { ask, fetch: asFetch(library()), now, pause: async () => {} })).toMatchObject({ draft: null, issues: [{ code: 'card' }], calls: 0 });
    expect(await checkStage({ card: changed, draft: lesson, kind: 'lesson', station: 'תנועה' }, { ask, fetch: asFetch(library()), now, pause: async () => {} })).toMatchObject({ status: 'held', importSource: null, calls: 0 });
    expect(ask).not.toHaveBeenCalled();
  });
  it('a correct lesson that is only average for this product is held, with what to improve', async () => {
    const out = await checkStage({ card, draft: lesson, kind: 'lesson', station: 'תנועה' }, { ask: team(undefined, 'value'), fetch: asFetch(library()), now, pause: async () => {} });
    expect(out).toMatchObject({ status: 'held', importSource: null, issues: [{ code: 'quality', where: 'שווה את הזמן' }] });
    expect(out.issues[0]!.message).toContain('להוסיף דוגמה');
  });
  it('a draft the reviewers reject is held with the reasons', async () => {
    const out = await checkStage({ card, draft: lesson, kind: 'lesson', station: 'תנועה' }, { ask: team('{"ok":false,"issues":[{"where":"body 1","problem":"לא מבוסס","fix":""}]}'), fetch: asFetch(library()), now, pause: async () => {} });
    expect(out).toMatchObject({ status: 'held', importSource: null, issues: expect.arrayContaining([expect.objectContaining({ message: 'לא מבוסס' })]) });
  });
});

it.each(['http://www.nhs.uk/x', 'https://nhs.uk.evil.com/', 'https://evil.com/nhs.uk', 'https://a@www.nhs.uk/', 'https://www.nhs.uk:8443/', 'https://169.254.169.254/', 'nope'])('never opens %s', async (url) => {
  const f = vi.fn();
  await expect(readOfficialPage(url, { ask: async () => '', fetch: asFetch(f) })).rejects.toThrow('official list');
  expect(f).not.toHaveBeenCalled();
});

it('needs the content permission', () => expect(permissionFor('/api/v1/admin/journey/content-draft', 'POST')).toBe('content.write'));
