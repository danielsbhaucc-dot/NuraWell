import { describe, expect, it, vi } from 'vitest';
import {
  applyRepair, approveDraft, auditContent, checkCard, checkDraft, checkFactRows, createPubmed, findLeaks, simplePrompt, citeFacts, stepsDown, onlyApproved, pickClaims, readClaims, readFactCheck, readLeaks, writeFacts, findPromise, fixesNothing, parsePubmed, passageOf, placeOf, quoteParts, quotesNothing, readAudit, readDecisions, readScores, repairPrompt, reviewQuality, spreadAnswers, toBatches, writeLesson,
  type Ask, type EvidenceCard, type LessonDraft, type Remark, type Role,
} from '@platform/content-engine';
import { findNutritionSafetyViolation as safety } from '@/lib/ai/safety/nutrition-safety';

const XML = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID Version="1">123</PMID><Article><Journal><ISOAbbreviation>BMJ</ISOAbbreviation><JournalIssue><PubDate><Year>2019</Year></PubDate></JournalIssue></Journal>
<ArticleTitle>Water &amp; meals.</ArticleTitle><Abstract><AbstractText Label="A">Drinking water before a meal reduced hunger (I<sup>2</sup>=80%).</AbstractText><AbstractText>Trials were short.</AbstractText></Abstract>
<AuthorList><Author><LastName>Levi</LastName></Author><Author><LastName>Cohen</LastName></Author></AuthorList><PublicationTypeList><PublicationType UI="1">Meta-Analysis</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID>124</PMID><Article><ArticleTitle>No abstract</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`;
const now = new Date('2026-12-29');
const rules = { now, officialHosts: ['nhs.uk'] };

function card(): EvidenceCard {
  return {
    topic: 'מים לפני ארוחה', habitKey: 'water', askFirst: ['מחלת כליות'],
    sources: [
      ...parsePubmed(XML, '2026-12-29'),
      { id: 'nhs', design: 'official', title: 'Water', by: 'NHS', year: '2022', url: 'https://www.nhs.uk/water', text: 'Water is a healthy and cheap choice for quenching thirst.', readAt: '2026-12-29' },
    ],
    claims: [
      { id: 'c1', text: 'שתייה לפני ארוחה הפחיתה רעב', strength: 'moderate', caveat: 'מחקרים קצרים', evidence: [{ sourceId: 'pmid-123', quote: 'drinking water before a  meal reduced hunger' }] },
      { id: 'c2', text: 'מים הם בחירה בריאה', strength: 'strong', evidence: [{ sourceId: 'nhs', quote: 'Water is a healthy and cheap choice' }] },
    ],
  };
}
function lesson(): LessonDraft {
  const p = (text: string, ...claims: string[]) => ({ text, claims });
  const levels = [
    { label: 'שלוק', description: 'כמה שלוקים לפני הארוחה', role: 'minimum' as const },
    { label: 'כוס אחת', description: 'כוס לפני הארוחה', role: 'recommended' as const },
    { label: 'שתי כוסות', description: 'שתי כוסות לפני הארוחה', role: 'step' as const },
  ];
  const q = (question: string, correct: number) => ({ question, options: ['א', 'ב', 'ג'], correct, explanation: 'הסבר קצר', claims: ['c2'] });
  const t = (statement: string, isTrue: boolean) => ({ statement, isTrue, explanation: 'הסבר קצר', claims: ['c2'] });
  return {
    title: 'כוס מים לפני האוכל', description: 'הרגל קטן', minutes: 5,
    body: [p('שלום לכולם'), p('במחקר נמצא שזה הוריד רעב', 'c1'), p('מים הם בחירה טובה', 'c2'), p('מתחילים בקטן')],
    summary: [p('כוס לפני האוכל'), p('מתחילים בקטן')], script: [p('שלום'), p('היום על מים'), p('כוס אחת'), p('להתראות')],
    quiz: [q('מה שותים?', 0), q('מתי?', 1), q('כמה?', 2)], trueFalse: [t('א', true), t('ב', false), t('ג', true), t('ד', false)],
    tasks: [{ title: 'כוס מים', description: 'לפני הארוחה', emoji: '💧', schedule: 'daily', levels }],
    habit: { title: 'מים', description: 'לפני האוכל', emoji: '💧' }, commitment: { text: 'אשתה כוס', description: 'השבוע', emoji: '💧' },
  };
}
const OK = '{"ok":true,"issues":[]}';
const CLEAN = '{"items":[{"id":"draft","findings":[]}]}';
const bad = (problem = 'לא מבוסס') => JSON.stringify({ ok: false, issues: [{ where: 'body 2', problem, fix: '' }] });
/** A scripted fact checker that says "none" for every cited sentence it was given. */
const checkedAll = (answer: string, user: string) => (answer.startsWith('{"ok"') ? JSON.stringify({ checked: (JSON.parse(user) as { sentences: Array<{ where: string; claims?: string[] }> }).sentences.filter((s) => s.claims?.length).map(({ where }) => ({ where, gap: 'none' })), ...JSON.parse(answer) }) : answer);
/** A judge that clears every remark, with a real quote from the card as proof. */
const clearAll = (user: string, support = 'Drinking water before a meal reduced hunger') =>
  JSON.stringify({ decisions: (JSON.parse(user) as { remarks: Array<{ n: number }> }).remarks.map(({ n }) => ({ n, real: false, support, why: 'כתוב במקור' })) });
/** A targeted fix: the writer returns only the text that changed. */
const patch = (path = 'body 2', text = 'במחקר קצר נמצא שזה הוריד רעב') => JSON.stringify({ changes: [{ path, text }] });
/** Scripted models: each role answers from its own list, the last answer repeats. */
function models(script: Partial<Record<Role, string[]>>) {
  const seen: Role[] = [];
  const users: Partial<Record<Role, string[]>> = {};
  const ask: Ask = async (role, p) => {
    const list = script[role] ?? [role === 'writer' ? JSON.stringify(lesson()) : role === 'auditor' ? CLEAN : OK];
    const n = seen.filter((r) => r === role).length;
    seen.push(role);
    (users[role] ??= []).push(p.user);
    const answer = list[Math.min(n, list.length - 1)]!;
    return role === 'grounding' ? checkedAll(answer, p.user) : answer;
  };
  return { ask, seen, users };
}

describe('pubmed', () => {
  it('reads real fields and skips records without an abstract', () => {
    const [s, ...rest] = parsePubmed(XML, '2026-12-29');
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ id: 'pmid-123', design: 'review', title: 'Water & meals.', by: 'Levi, Cohen', year: '2019', journal: 'BMJ', url: 'https://pubmed.ncbi.nlm.nih.gov/123/' });
    expect(s!.text).toBe('Drinking water before a meal reduced hunger (I2=80%). Trials were short.');
  });
  it('asks for reviews first and fails loudly on an HTTP error', async () => {
    const get = vi.fn(async (u: string) => ({ ok: !u.includes('efetch'), status: 429, text: async () => '{"esearchresult":{"idlist":["1","x"]}}' }));
    const pause = vi.fn(async (_ms: number) => {});
    const pm = createPubmed(get, undefined, pause);
    expect(await pm.search('water')).toEqual(['1']);
    expect(decodeURIComponent(get.mock.calls[0]![0])).toContain('meta-analysis[pt]');
    await expect(pm.read(['1'])).rejects.toThrow('429');
    expect(await pm.read([])).toEqual([]);
    expect(get).toHaveBeenCalledTimes(4); // one search, then three tries to read
    expect(pause).toHaveBeenCalled();
  });
  it('waits between requests and gets over a busy moment', async () => {
    const pause = vi.fn(async (_ms: number) => {});
    let n = 0;
    const pm = createPubmed(async () => ({ ok: ++n !== 2, status: 429, text: async () => '{"esearchresult":{"idlist":["1"]}}' }), undefined, pause);
    await pm.search('a');
    expect(pause).not.toHaveBeenCalled();
    expect(await pm.search('b')).toEqual(['1']);
    expect(pause.mock.calls).toEqual([[400], [1500], [400]]);
  });
});

describe('evidence card', () => {
  it('accepts a good card', () => expect(checkCard(card(), rules)).toEqual([]));
  it.each<[string, (c: EvidenceCard) => void, string]>([
    ['quotes-are-verbatim', (c) => { c.claims[0]!.evidence[0]!.quote = 'water cured hunger forever in all'; }, 'quote is not in'],
    ['a short quote proves nothing', (c) => { c.claims[0]!.evidence[0]!.quote = 'water'; }, 'quote is not in'],
    ['untrusted site', (c) => { c.sources[1]!.url = 'https://evilnhs.uk/x'; }, 'trusted list'],
    ['a study must come from PubMed', (c) => { c.sources[0]!.url = 'https://blog.com/123'; }, 'trusted list'],
    ['one source is not enough', (c) => { c.sources.pop(); c.claims.pop(); }, 'two independent'],
    ['stale', (c) => { c.sources[0]!.readAt = '2025-01-01'; }, 'read again'],
    ['no read date', (c) => { c.sources[0]!.readAt = ''; }, 'read again'],
    ['one trial is not strong', (c) => { c.sources[0]!.design = 'trial'; c.claims[0]!.strength = 'strong'; }, 'more than its sources'],
    ['caveat is required', (c) => { c.claims[0]!.caveat = ' '; }, 'needs a caveat'],
    ['unknown source', (c) => { c.claims[0]!.evidence[0]!.sourceId = 'zzz'; }, 'unknown source'],
  ])('%s', (_n, change, expected) => {
    const c = card();
    change(c);
    expect(checkCard(c, rules).map((i) => i.message).join('|')).toContain(expected);
  });
});

describe('free checks', () => {
  const codes = (change: (d: LessonDraft) => void) => {
    const d = lesson();
    change(d);
    return checkDraft(d, card(), { safety }).map((i) => i.code);
  };
  it('accepts a good draft', () => expect(checkDraft(lesson(), card(), { safety })).toEqual([]));
  it.each<[string, (d: LessonDraft) => void, string]>([
    ['fact without a source', (d) => { d.body[1]!.claims = []; }, 'uncited'],
    ['made-up claim id', (d) => { d.body[1]!.claims = ['c9']; }, 'unknown_claim'],
    ['promise', (d) => { d.summary[0]!.text = 'תוצאה מובטחת לכולם'; }, 'promise'],
    ['personal diet numbers', (d) => { d.tasks[0]!.description = 'לאכול 1500 קלוריות ביום'; }, 'safety'],
    ['foreign letters', (d) => { d.body[0]!.text = 'שלום привет'; }, 'language'],
    ['answer always in the same place', (d) => { d.quiz.forEach((q) => { q.correct = 0; }); }, 'structure'],
    ['answer out of range', (d) => { d.quiz[0]!.correct = 7; }, 'structure'],
    ['no easier level', (d) => { d.tasks[0]!.levels.shift(); }, 'structure'],
  ])('%s', (_n, change, code) => expect(codes(change)).toContain(code));
  it('a false statement in the game may be wrong, its explanation may not', () => {
    expect(codes((d) => { d.trueFalse[1]!.statement = 'מים שורפים שומן'; })).toEqual([]);
    expect(codes((d) => { d.trueFalse[1]!.explanation = 'מים שורפים שומן'; })).toContain('promise');
  });
  it('honest wording is not flagged', () => {
    for (const s of ['אין כאן הבטחה, וזה משתנה מאדם לאדם', 'כדאי לשאול רופא או דיאטן', 'זה לא חובה', 'מתחילים בכמה שקל'] ) expect(findPromise(s)).toBeNull();
  });
});

describe('quotes', () => {
  const src = 'Walking reduced glucose (SMD = 0.47 [95% CI 0.23, 0.70]) and insulin (in men only), compared with sitting. Mood did not change.';
  it('statistics left out of a quote come back with it, and nothing else is forgiven', () => {
    expect(passageOf('walking reduced glucose and insulin, compared with sitting', src)).toBe('Walking reduced glucose (SMD = 0.47 [95% CI 0.23, 0.70]) and insulin (in men only), compared with sitting');
    expect(passageOf('Mood did not  change.', src)).toBe('Mood did not change.');
    for (const q of ['Walking reduced glucose compared with sitting', 'Mood did change.', 'Walking reduced insulin', 'glucose (SMD = 0.99) and insulin', '', '.*']) expect(passageOf(q, src)).toBeNull();
  });
});

describe('writing', () => {
  const opts = (ask: Ask) => ({ ask, safety, card: rules });
  it('passes with the minimum number of calls', async () => {
    const m = models({});
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'ready', rounds: 1, calls: 4 });
    expect(m.seen).not.toContain('judge');
  });
  it('a bad card stops before any call', async () => {
    const m = models({});
    const c = card();
    c.claims[0]!.evidence[0]!.quote = 'an invented sentence here';
    expect(await writeLesson(c, opts(m.ask))).toMatchObject({ status: 'held', calls: 0 });
    expect(m.seen).toEqual([]);
  });
  it('rules-beat-models: a free check fails the draft even when every model says yes', async () => {
    const d = lesson();
    d.body[0]!.text = 'תרדו 2 ק"ג בשבוע, מובטח';
    const m = models({ writer: [JSON.stringify(d), patch('body 1', 'תרדו 3 ק"ג בשבוע, מובטח')] });
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'held', rounds: 2, calls: 2 });
    expect(m.seen).toEqual(['writer', 'writer']);
  });
  it('the judge is called only when something was raised, and can clear a matter of taste', async () => {
    const m = models({ clarity: [bad('טעם אישי')], judge: ['{"decisions":[{"n":1,"real":false,"support":"","why":"עניין של טעם"}]}'] });
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'ready', calls: 5 });
    expect(m.seen.filter((r) => r === 'judge')).toHaveLength(1);
  });
  it('a wrong remark from both reviewers no longer holds a good draft, and stays visible', async () => {
    const base = models({ grounding: [bad()], clarity: [bad('טעם אישי')] }).ask;
    const run = (support?: string) => approveDraft(lesson(), card(), { ask: async (role, p) => (role === 'judge' ? clearAll(p.user, support) : base(role, p)), safety });
    expect(await run()).toMatchObject({ ok: true, issues: [], cleared: [{ where: 'body 2', message: 'לא מבוסס', why: 'כתוב במקור' }, { message: 'טעם אישי' }] });
    // a doubt about facts is never cleared on the judge's word alone
    for (const s of ['', 'Water cures everything', 'במחקר נמצא שזה הוריד רעב']) expect(await run(s)).toMatchObject({ ok: false, issues: [{ where: 'body 2', message: 'לא מבוסס' }] });
  });
  it('a remark about facts always reaches the judge, even when it quotes words that are not in the draft', async () => {
    const ghost = (gap: string) => JSON.stringify({ ok: false, issues: [{ where: 'body 2', quote: 'תחליפי חלב', problem: 'לא במקור', fix: '' }], checked: ['body 2', 'body 3', 'quiz 1', 'quiz 2', 'quiz 3', 'trueFalse 1', 'trueFalse 2', 'trueFalse 3', 'trueFalse 4'].map((where) => ({ where, gap: where === 'body 2' ? gap : 'none' })) });
    const run = async (gap: string) => {
      const seen: Role[] = [];
      const out = await approveDraft(lesson(), card(), { ask: async (role) => { seen.push(role); return role === 'grounding' ? ghost(gap) : role === 'auditor' ? CLEAN : role === 'judge' ? '' : OK; }, safety });
      return { out, judged: seen.includes('judge') };
    };
    expect(await run('none')).toMatchObject({ judged: true, out: { ok: false, issues: [{ where: 'body 2' }] } });
    expect(await run('more')).toMatchObject({ judged: true, out: { ok: false, issues: [{ where: 'body 2' }] } });
  });
  it('the judge can clear a remark about absent words only when they are really absent', () => {
    const r: Remark = { by: 'grounding', where: 'body 3', problem: 'נאמר "תחליפי חלב" בלי מקור', fix: '', quote: '' };
    const cleared = (absent: string) => readDecisions(JSON.stringify({ decisions: [{ n: 1, real: false, support: '', absent, why: 'לא מופיע' }] }), [r], lesson(), card())?.size;
    expect(cleared('תחליפי חלב')).toBe(1);
    // words the remark did not put in quote marks, or that the draft does contain, prove nothing
    expect(cleared('בלי מקור')).toBe(0);
    expect(readDecisions('{"decisions":[{"n":1,"real":false,"absent":"בחירה טובה","why":"x"}]}', [{ ...r, problem: 'נאמר "בחירה טובה"' }], lesson(), card())?.size).toBe(0);
  });
  it('sending more people to a professional than the source does is not a mistake', () => {
    const r: Remark = { by: 'grounding', where: 'body 1', problem: 'רחב מהמקור', fix: '', quote: '' };
    const c = { ...card(), askFirst: ['מי שיש לו מצב רפואי'] };
    const cleared = (support: string) => readDecisions(JSON.stringify({ decisions: [{ n: 1, real: false, support, why: 'הפניה זהירה' }] }), [r], lesson(), c)?.size;
    expect(cleared('מי שיש לו מצב רפואי')).toBe(1);
    expect(cleared('מי שמרגיש טוב')).toBe(0);
  });
  it('answers that always sit in the same place are moved, and stay right', () => {
    const d = lesson();
    d.quiz = d.quiz.map((q, i) => ({ ...q, options: ['x', 'y', `right ${i}`], correct: 2 }));
    const out = spreadAnswers(d);
    expect(out.quiz.map((q) => q.correct)).toEqual([0, 1, 2]);
    expect(out.quiz.map((q) => q.options[q.correct])).toEqual(['right 0', 'right 1', 'right 2']);
    expect(out.quiz.every((q) => q.options.length === 3 && q.options.includes('x') && q.options.includes('y'))).toBe(true);
    expect(spreadAnswers(lesson())).toEqual(lesson());
  });
  it('a detail that is in the abstract but not in the quote can prove a sentence right', () => {
    const r: Remark = { by: 'grounding', where: 'body 2', problem: 'לא כתוב שהמחקרים היו קצרים', fix: '', quote: '' };
    const cleared = (support: string) => readDecisions(JSON.stringify({ decisions: [{ n: 1, real: false, support, why: 'כתוב בתקציר' }] }), [r], lesson(), card())?.size;
    expect(cleared('Trials were short.')).toBe(1);
    expect(cleared('Trials were very long.')).toBe(0);
  });
  it('a wording remark about absent words is dropped for free', async () => {
    const ghost = JSON.stringify({ ok: false, issues: [{ where: 'x', quote: 'תחליפיהם', problem: 'מילה לא מוכרת', fix: '' }] });
    const m = models({ clarity: [ghost] });
    expect(await approveDraft(lesson(), card(), { ask: m.ask, safety })).toMatchObject({ ok: true, cleared: [{ message: 'מילה לא מוכרת' }] });
    expect(m.seen).not.toContain('judge');
  });
  it('an absolute comparison never passes the free rules', () => {
    expect(findPromise('יכולות לעזור לגוף יותר מכל דבר אחר שתעשו באותה שעה')).toBeTruthy();
    expect(findPromise('יותר מכל השבוע הלכתם אתמול')).toBeNull();
  });
  it('a fix that changes nothing is dropped, a real replacement or a removal is not', () => {
    const f = (fix: string, by: Remark['by'] = 'clarity') => fixesNothing({ by, where: '', problem: 'x', fix, quote: '' });
    expect(f("החלף את דנה בשם פרטי כמו 'דנה'.")).toBe(true);
    expect(f("החלף את דנה בשם פרטי כמו 'רותם'.")).toBe(false);
    expect(f("יש להסיר את 'דנה'.")).toBe(false);
    expect(f("החלף את דנה בשם פרטי כמו 'דנה'.", 'grounding')).toBe(false);
  });
  it('a place counted from zero is named like everywhere else', () => {
    expect(placeOf('body[3].text')).toBe('body 4.text');
    expect(placeOf('tasks[0].levels[2].description')).toBe('task 1.levels[2].description');
    expect(placeOf('body 3 / script 2')).toBe('body 3 / script 2');
  });
  it('quotes are looked up in the whole draft, also in the options, and a missing sentence needs no quote', () => {
    const r = (quote: string): Remark => ({ by: 'clarity', where: '', problem: 'x', fix: '', quote });
    expect(quotesNothing(r('"כמה שלוקים ... לפני הארוחה"'), lesson())).toBe(false);
    expect(quotesNothing(r('ב'), lesson())).toBe(false);
    expect(quotesNothing(r(''), lesson())).toBe(false);
    expect(quotesNothing(r('תחליפיהם'), lesson())).toBe(true);
    // one letter changed while copying: still the same sentence
    expect(quotesNothing(r('כמה שלוק לפני הארוחה'), lesson())).toBe(false);
  });
  it('the judge must answer clearly for each remark, otherwise it stands', () => {
    const r: Remark = { by: 'clarity', where: 'body 1', problem: 'x', fix: '', quote: '' };
    const size = (decisions: unknown) => readDecisions(JSON.stringify({ decisions }), [r, { ...r }], lesson(), card())?.size;
    expect(size([{ n: 1, real: false, why: 'טעם' }])).toBe(1);
    expect(size([{ n: 1, real: false, why: '' }, { n: 2, real: 'false', why: 'טעם' }, { n: 3, real: false, why: 'טעם' }])).toBe(0);
    expect(size([{ n: 1, real: false, why: 'טעם' }, { n: 1, real: true, why: 'חשוב' }])).toBe(0);
    expect(size('no')).toBeUndefined();
  });
  it('a small slip is fixed together with what the reviewers found, a broken draft is not reviewed at all', async () => {
    const slip = lesson();
    slip.body[1]!.claims = [];
    const m = models({ writer: [JSON.stringify(slip), JSON.stringify({ changes: [{ path: 'body 2', text: 'במחקר קצר נמצא שזה הוריד רעב', claims: ['c1'] }] })], grounding: [bad(), OK], clarity: [bad(), OK] });
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'ready', rounds: 2 });
    expect(m.users.writer![1]).toContain('משפט עובדתי בלי מקור');
    expect(m.users.writer![1]).toContain('לא מבוסס');
    expect(await approveDraft(slip, card(), { ask: models({}).ask, safety })).toMatchObject({ ok: false, issues: [{ code: 'uncited' }] });
  });
  it('problems go back to the writer', async () => {
    const m = models({ writer: [JSON.stringify(lesson()), patch()], grounding: [bad(), OK], clarity: [bad(), OK] });
    const steps: string[] = [];
    const out = await writeLesson(card(), { ...opts(m.ask), onStep: (s) => steps.push(`${s.step} ${s.round}`) });
    expect(out).toMatchObject({ status: 'ready', rounds: 2 });
    expect(m.users.writer![1]).toContain('לא מבוסס');
    expect(steps).toEqual(['write 1', 'check 1', 'write 2', 'check 2']);
    // only the questioned text changed
    const want = lesson();
    want.body[1]!.text = 'במחקר קצר נמצא שזה הוריד רעב';
    expect(out.draft).toEqual(want);
  });
  it('a fix that is unusable never passes the draft, and reviewers are not paid again for the same text', async () => {
    const m = models({ writer: [JSON.stringify(lesson()), 'sorry', '{"changes":[]}'], grounding: [bad()], clarity: [bad()] });
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'held', draft: lesson(), issues: [{ message: 'לא מבוסס' }, { message: 'לא מבוסס' }] });
    expect(m.seen.filter((r) => r === 'grounding')).toHaveLength(1);
  });
  it('a draft with missing parts is written again in full', async () => {
    const short = { ...lesson(), quiz: [] };
    const m = models({ writer: [JSON.stringify(short), JSON.stringify(lesson())] });
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'ready', rounds: 2, draft: lesson() });
  });
  it('a script that is one part short gets that part, and a fix that leaves the same problem stops the run', async () => {
    const short = lesson();
    short.script = short.script.slice(0, 2);
    const add = JSON.stringify({ add: [{ after: 'script', text: 'להתראות', claims: [] }] });
    const m = models({ writer: [JSON.stringify(short), add] });
    expect(await writeLesson(card(), opts(m.ask))).toMatchObject({ status: 'ready', rounds: 2, draft: { script: [{ text: 'שלום' }, { text: 'היום על מים' }, { text: 'להתראות' }] } });
    const stuck = models({ writer: [JSON.stringify(short), patch('title', 'שם אחר'), patch('title', 'עוד שם')] });
    expect(await writeLesson(card(), opts(stuck.ask))).toMatchObject({ status: 'held', rounds: 2, calls: 2, issues: [{ where: 'script', message: 'בתסריט יש 2 קטעים, וצריך לפחות 3' }] });
  });
  it('a long dash is put right for free, and a stopped run goes on from its draft', async () => {
    const d = lesson();
    d.body[0]!.text = 'שלום — לכולם';
    d.body[3]!.text = 'מתחילים ב-2–3 שלוקים';
    const m = models({ writer: [] });
    const out = await writeLesson(card(), { ...opts(m.ask), start: d });
    expect(out).toMatchObject({ status: 'ready', rounds: 1 });
    expect(out.draft!.body.map((b) => b.text)).toEqual(expect.arrayContaining(['שלום - לכולם', 'מתחילים ב-2-3 שלוקים']));
    expect(m.seen).not.toContain('writer');
  });
  it('a fix changes, adds and removes by name, and cannot touch the right answer', () => {
    const out = applyRepair(lesson(), JSON.stringify({
      changes: [{ path: 'quiz 2 option 1', text: 'אחרי' }, { path: 'body 3', text: 'מים הם בחירה פשוטה', claims: ['c1'] }, { path: 'quiz 2 correct', text: '0' }, { path: 'body 9', text: 'x' }, { path: 'title', text: ' ' }],
      add: [{ after: 'body 2', text: 'ראשון', claims: [] }, { after: 'body 2', text: 'שני' }, { after: 'quiz 1', text: 'x' }],
      remove: ['body 2', 'body 2', 'title'],
    }))!;
    expect(out.body.map((b) => b.text)).toEqual(['שלום לכולם', 'ראשון', 'שני', 'מים הם בחירה פשוטה', 'מתחילים בקטן']);
    expect(out.body[3]!.claims).toEqual(['c1']);
    expect(out.quiz[1]).toMatchObject({ options: ['אחרי', 'ב', 'ג'], correct: 1 });
    expect(out.title).toBe(lesson().title);
    for (const raw of ['', 'null', '[]', '{"changes":"x"}', '{"changes":[{"path":"nope","text":"x"},null]}']) expect(applyRepair(lesson(), raw)).toBeNull();
    expect(repairPrompt(lesson(), [], card()).user).toContain('מחלת כליות');
  });
  it('a reviewer that never answers holds the draft', async () => {
    const m = models({ grounding: ['sorry'], clarity: ['sorry'] });
    expect(await writeLesson(card(), { ...opts(m.ask), maxFixes: 0 })).toMatchObject({ status: 'held' });
  });
  it('a fact checker that skips a sentence, or notes a gap without listing it, does not pass the draft', async () => {
    const rows = (gap: string) => ['body 2', 'body 3', 'quiz 1', 'quiz 2', 'quiz 3', 'trueFalse 1', 'trueFalse 2', 'trueFalse 3', 'trueFalse 4'].map((where) => ({ where, gap: where === 'body 2' ? gap : 'none' }));
    const run = (reply: unknown) => approveDraft(lesson(), card(), { ask: async (role) => (role === 'grounding' ? JSON.stringify(reply) : role === 'auditor' ? CLEAN : role === 'judge' ? '{"decisions":[{"n":1,"real":true,"why":"נבדקו רק נשים"}]}' : OK), safety });
    expect(await run({ ok: true, issues: [], checked: rows('none') })).toMatchObject({ ok: true });
    expect(await run({ ok: true, issues: [], checked: rows('none').slice(1) })).toMatchObject({ ok: false });
    expect(await run({ ok: true, issues: [], checked: rows('who') })).toMatchObject({ ok: false });
  });
  it('"ok" together with a list of problems is not ok', async () => {
    const both = JSON.stringify({ ok: true, issues: [{ where: 'x', problem: 'מספר שגוי' }] });
    expect(await approveDraft(lesson(), card(), { ask: models({ grounding: [both], clarity: [both] }).ask, safety })).toMatchObject({ ok: false });
  });
  it('the auditor has the last word', async () => {
    const block = '{"items":[{"id":"draft","findings":[{"risk":"shaming","severity":"block","quote":"שלום לכולם","why":"x"}]}]}';
    expect(await writeLesson(card(), { ...opts(models({ auditor: [block] }).ask), maxFixes: 0 })).toMatchObject({ status: 'held' });
  });
  it('a writer that throws is held, not crashed', async () => {
    expect(await writeLesson(card(), opts(async () => { throw new Error('quota'); }))).toMatchObject({ status: 'held', draft: null });
  });
});

describe('text from outside', () => {
  const remark = (fix: string): Remark => ({ by: 'clarity', where: 'body 1', problem: 'x', fix, quote: '' });
  it('a tag that is cut off or nested does not leave a tag behind', () => {
    const xml = (t: string) => `<PubmedArticle><PMID>1</PMID><AbstractText>${t}</AbstractText></PubmedArticle>`;
    expect(parsePubmed(xml('a <b>bold</b> p&lt;0.05'), '')[0]!.text).toBe('a bold p<0.05');
    expect(parsePubmed(xml('a <scr<script>ipt b'), '')[0]!.text).not.toContain('<');
    expect(parsePubmed(xml('kept <script'), '')[0]!.text).toBe('kept');
  });
  it('quotes and odd spacing are read in reasonable time however long they are', () => {
    const started = Date.now();
    expect(quoteParts(`"${'"'.repeat(200_000)}x`, 1)).toEqual(['x']);
    expect(fixesNothing(remark(`שנה ${'  '.repeat(50_000)}x`))).toBe(false);
    expect(quoteParts('"one two... three"', 3)).toEqual(['one two', 'three']);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
  it('a remark that replaces words with the same words changes nothing', () => {
    expect(fixesNothing(remark("החלף את 'ארוחה קטנה' ב'ארוחה קטנה'."))).toBe(true);
    expect(fixesNothing(remark("שנה 'ארוחה' ל-'ארוחה קטנה'"))).toBe(false);
    expect(fixesNothing(remark('לקצר את המשפט'))).toBe(false);
  });
});

describe('simple lesson', () => {
  const WHY = 'כוס מים לפני הארוחה יכולה להפחית את הרעב בשעות שאחריה.';
  const HOW = 'מים הם בחירה פשוטה וזולה.';
  const facts = [{ claim: 'c1', text: WHY }, { claim: 'c2', text: HOW }];
  const used = () => { const c = card(); c.claims[0]!.use = 'why'; c.claims[1]!.use = 'how'; return c; };
  const simple = (): LessonDraft => {
    const d = lesson();
    d.body[1] = { text: `למה דווקא אז? ${WHY} אז שמים כוס על השולחן.`, claims: ['c1'] };
    d.body[2] = { text: HOW, claims: ['c2'] };
    d.script[1] = { text: WHY, claims: ['c1'] };
    d.quiz = d.quiz.map((q) => ({ ...q, claims: [] }));
    d.trueFalse = d.trueFalse.map((t) => ({ ...t, claims: [] }));
    return d;
  };
  const verdicts = (wrong?: number) => JSON.stringify({ facts: facts.map((_f, i) => ({ n: i + 1, studied: 'מבוגרים', says: 'פחות רעב', ok: i !== wrong, problem: i === wrong ? 'לא הושוו קבוצות' : '' })) });
  const rows = (user: string, at = '') => JSON.stringify({ rows: (JSON.parse(user) as { texts: Array<{ where: string }> }).texts.map(({ where }) => ({ where, says: where === at ? 'זה מונע סוכרת' : '', kind: where === at ? 'new' : 'none' })) });
  const texts = JSON.stringify({ facts });
  /** The auditor on single sentences. `bad` is refused. */
  const audited = (user: string, bad = '') => JSON.stringify({ items: (JSON.parse(user) as { items: Array<{ id: string; text: string }> }).items.map(({ id, text }) => ({ id, findings: id === bad ? [{ risk: 'medical', severity: 'block', quote: text, why: 'השפעה על הגוף' }] : [] })) });

  it('takes the best supported benefit and an official way to do it, and gives up when the benefit is weak', () => {
    expect(pickClaims(used())!.map((c) => c.id)).toEqual(['c1', 'c2']);
    const weak = used();
    weak.claims[0]!.strength = 'weak';
    expect(pickClaims(weak)).toBeNull();
    expect(pickClaims(card())).toBeNull();
  });
  it('a sentence stands only when both checkers accept it, and a rejected one goes back with the reason', async () => {
    const m = models({ writer: [texts], second: [verdicts(0), verdicts()] });
    const ask: Ask = async (role, p) => (role === 'grounding' ? verdicts() : role === 'auditor' ? audited(p.user) : m.ask(role, p));
    expect(await writeFacts(used(), { ask, safety })).toEqual({ status: 'ready', facts, rounds: 2, calls: 7 });
    expect(m.users.writer![1]).toContain('לא הושוו קבוצות');
    expect(await writeFacts(used(), { ask: async (role) => (role === 'writer' ? texts : role === 'second' ? 'sorry' : verdicts()), safety })).toMatchObject({ status: 'held' });
    expect(await writeFacts(used(), { ask: async (role) => (role === 'writer' ? JSON.stringify({ facts: [{ claim: 'c1', text: 'מובטח שתרדו' }, facts[1]] }) : verdicts()), safety })).toMatchObject({ status: 'held', issues: [{ where: 'c1' }], calls: 3 });
  });
  it('a benefit the auditor refuses is replaced by the next one before the lesson is written, or the topic is given up', async () => {
    const run = (c: EvidenceCard) => {
      const asked: string[] = [];
      const ask: Ask = async (role, p) => {
        if (role === 'auditor') return audited(p.user, 'c1');
        if (role !== 'writer') return verdicts();
        const list = (JSON.parse(p.user) as { claims: Array<{ claim: string }> }).claims.map((x) => x.claim);
        asked.push(list.join());
        return JSON.stringify({ facts: list.map((claim, i) => ({ claim, text: facts[i]!.text })) });
      };
      return writeFacts(c, { ask, safety }).then((out) => ({ out, asked }));
    };
    const two = used();
    two.claims.push({ ...two.claims[0]!, id: 'c9' });
    expect(await run(two)).toMatchObject({ out: { status: 'ready', rounds: 2, facts: [{ claim: 'c9' }, { claim: 'c2' }] }, asked: ['c1,c2', 'c9,c2'] });
    expect((await run(used())).out).toMatchObject({ status: 'held', issues: [{ code: 'audit', where: 'c1' }] });
  });
  it('when the auditor only hesitates a stronger model decides, and only a clear "no risk" lets the lesson through', async () => {
    const quote = simple().body[2]!.text;
    const says = (severity: string, text = quote) => JSON.stringify({ items: [{ id: 'draft', findings: [{ risk: 'medical', severity, quote: text, why: 'x' }] }] });
    const run = (auditor: string, judge: string) => {
      const seen: string[] = [];
      return approveDraft(simple(), { ...used(), facts }, { safety, ask: async (role, p) => { seen.push(role); return role === 'grounding' || role === 'second' ? rows(p.user) : role === 'auditor' ? auditor : role === 'judge' ? judge : '{"ok":true,"issues":[]}'; } }).then((out) => ({ ok: out.ok, cleared: out.cleared, judged: seen.includes('judge') }));
    };
    const no = { n: 1, real: false, sure: true, why: 'טיפ יומיומי' };
    const reply = (...doubts: unknown[]) => JSON.stringify({ doubts });
    expect(await run(says('check'), reply(no))).toEqual({ ok: true, judged: true, cleared: [{ where: quote, message: 'medical: x', why: 'טיפ יומיומי' }] });
    for (const judge of [reply({ ...no, sure: false }), reply({ ...no, real: true }), reply({ ...no, why: '' }), reply(no, no), reply({ ...no, n: 2 }), 'sorry']) expect(await run(says('check'), judge)).toMatchObject({ ok: false, cleared: [] });
    // what the auditor blocks, or cannot quote, never reaches the judge
    expect(await run(says('block'), reply(no))).toMatchObject({ ok: false, judged: false });
    expect(await run(says('check', 'words that are not there'), reply(no))).toMatchObject({ ok: false, judged: false });
    expect(await run('sorry', reply(no))).toMatchObject({ ok: false, judged: false });
  });
  it('no money is spent on fixing a sentence that was already approved', async () => {
    const block = JSON.stringify({ items: [{ id: 'draft', findings: [{ risk: 'medical', severity: 'block', quote: WHY, why: 'x' }] }] });
    const m = models({ writer: [JSON.stringify(simple())], auditor: [block] });
    const ask: Ask = async (role, p) => (role === 'grounding' || role === 'second' ? rows(p.user) : m.ask(role, p));
    expect(await writeLesson({ ...used(), facts }, { ask, safety, card: rules })).toMatchObject({ status: 'held', rounds: 1 });
    expect(m.users.writer).toHaveLength(1);
    expect(onlyApproved([{ code: 'audit', where: '', message: '' }], facts)).toBe(false);
  });
  it('a subject the product does not teach is stopped at every step, also in a wrong answer', async () => {
    const avoid = { about: 'כוכבים', english: 'stars', find: (t: string) => (/כוכב/.test(t) ? 'לא מלמדים על כוכבים' : null) };
    const where = (change: (d: LessonDraft) => void) => { const d = simple(); change(d); return checkDraft(d, used(), { safety, avoid }).filter((i) => i.message === 'לא מלמדים על כוכבים').map((i) => i.where); };
    expect(where(() => {})).toEqual([]);
    expect(where((d) => { d.body[1]!.text = 'כוכבים בשמיים'; d.quiz[1]!.options[0] = 'סופרים כוכבים'; const f = d.trueFalse.find((t) => !t.isTrue)!; f.statement = 'כוכב נופל'; })).toEqual(['body 2', 'quiz 2', expect.stringMatching(/^trueFalse/)]);
    const starry = used();
    starry.claims[0]!.text = 'כוכבים עוזרים';
    expect(await writeFacts(starry, { ask: async () => { throw new Error('must not pay'); }, safety, avoid })).toMatchObject({ status: 'held', calls: 0 });
    const src = [{ id: 'a', design: 'review', text: 'Walking after a meal lifted mood in adults.' }] as Source[];
    const claims = ['כוכבים עוזרים', 'הליכה משפרת את מצב הרוח'].map((text) => ({ use: 'why', text, strength: 'moderate', caveat: 'נבדקו מבוגרים', evidence: [{ sourceId: 'a', quote: 'Walking after a meal lifted mood' }] }));
    expect(readClaims(JSON.stringify({ claims }), src, avoid)).toMatchObject({ claims: [{ text: 'הליכה משפרת את מצב הרוח' }], rejected: [{ avoided: true }] });
  });
  it('a product that never says why a habit is healthy gets one sentence, on how to do it', async () => {
    const avoid = { about: 'x', english: 'x', find: () => null, benefits: true as const };
    const seen: string[] = [];
    const how = [facts[1]!];
    const ask: Ask = async (role, p) => { if (role === 'writer') seen.push(p.system, p.user); return role === 'writer' ? texts : role === 'auditor' ? audited(p.user) : JSON.stringify({ facts: [{ n: 1, studied: 'a', says: 'b', ok: true, problem: '' }] }); };
    expect(await writeFacts(used(), { ask, safety, avoid })).toMatchObject({ status: 'ready', facts: how });
    expect(seen[0]).toContain('רק איך עושים');
    expect((JSON.parse(seen[1]!) as { claims: unknown[] }).claims).toHaveLength(1);
    // the sentence is needed in the text, not in the video
    const d = citeFacts(simple(), how);
    expect(checkFactRows(d, how)).toEqual([]);
    d.body = d.body.filter((b) => !b.claims.length);
    expect(checkFactRows(d, how).map((i) => i.where)).toEqual(['body']);
    expect(simplePrompt({ ...used(), facts: how }, { avoid }).system).toContain('לא כותבים שההרגל בריא');
  });
  it('a later level never asks for less than an earlier one', () => {
    const levels = (...t: string[]) => t.map((description) => ({ label: '', description }));
    expect(stepsDown(levels('עד הפינה וחזרה', 'עשר דקות אחרי ארוחה אחת ביום', 'עשר דקות אחרי כמה ארוחות בשבוע'))).toBe(true);
    expect(stepsDown(levels('פעם בשבוע, גם ביום עמוס', 'שלוש פעמים בשבוע', 'כל יום'))).toBe(false);
    const d = simple();
    d.tasks[0]!.levels[0]!.description = 'כל יום';
    d.tasks[0]!.levels[2]!.description = 'פעמיים בשבוע';
    expect(checkDraft(d, used(), { safety }).map((i) => i.where)).toEqual(['task 1']);
  });
  it('a check that skips a sentence, or does not say who was studied, is not a check', () => {
    expect(readFactCheck(verdicts(), facts)).toEqual([]);
    expect(readFactCheck(verdicts(1), facts)).toMatchObject([{ where: 'c2' }]);
    expect(readFactCheck(JSON.stringify({ facts: [{ n: 1, studied: 'x', says: 'y', ok: true, problem: '' }] }), facts)).toBeNull();
    expect(readFactCheck(verdicts().replaceAll('מבוגרים', ''), facts)).toBeNull();
    expect(readFactCheck('sorry', facts)).toBeNull();
  });
  it('the approved sentences must be there word for word, and questions carry no facts', () => {
    expect(checkFactRows(simple(), facts)).toEqual([]);
    const where = (change: (d: LessonDraft) => void) => { const d = simple(); change(d); return checkFactRows(d, facts).map((i) => i.where); };
    expect(where((d) => { d.script[1]!.text = WHY.replace('יכולה להפחית', 'מפחיתה'); })).toEqual(['script', 'script 2']);
    expect(where((d) => { d.quiz[0]!.claims = ['c1']; })).toEqual(['quiz 1']);
    expect(where((d) => { d.commitment.text = '[עובדה מאושרת] יוצאים'; })).toEqual(['commitment']);
    expect(where((d) => { d.body[3]!.claims = ['c9']; })).toEqual(['body 4']);
  });
  it('any other claim about health holds the lesson, whichever checker saw it, until it is taken out', async () => {
    const fix = JSON.stringify({ changes: [{ path: 'quiz 2 explanation', text: 'שמים כוס ליד הצלחת' }] });
    const m = models({ writer: [JSON.stringify(simple()), fix] });
    let looked = 0;
    const ask: Ask = async (role, p) => (role === 'grounding' ? rows(p.user) : role === 'second' ? rows(p.user, looked++ ? '' : 'quiz 2') : m.ask(role, p));
    const out = await writeLesson({ ...used(), facts }, { ask, safety, card: rules });
    expect(out).toMatchObject({ status: 'ready', rounds: 2, draft: { quiz: [{}, { explanation: 'שמים כוס ליד הצלחת' }, {}] } });
    expect(m.users.writer![0]).toContain(WHY);
    expect(m.users.writer![0]).not.toContain('מחקרים קצרים');
    expect(m.users.writer![1]).toContain('זה מונע סוכרת');
  });
  it('code fills in the sources, so a draft that left them out is not thrown away', async () => {
    const bare = JSON.parse(JSON.stringify(simple(), (k, v: unknown) => (k === 'claims' ? undefined : v))) as LessonDraft;
    const m = models({ writer: [JSON.stringify(bare)] });
    const ask: Ask = async (role, p) => (role === 'grounding' || role === 'second' ? rows(p.user) : m.ask(role, p));
    const out = await writeLesson({ ...used(), facts }, { ask, safety, card: rules });
    expect(out).toMatchObject({ status: 'ready', rounds: 1 });
    expect(out.draft!.body.map((b) => b.claims)).toEqual(simple().body.map((b) => b.claims));
  });
  it('after a fix only the texts that changed are searched again, and nothing is remembered from a checker that did not answer', async () => {
    const asked: string[][] = [];
    const clean = new Set<string>();
    const c = { ...used(), facts };
    const ask = (at: string): Ask => async (_role, p) => { asked.push((JSON.parse(p.user) as { texts: Array<{ where: string }> }).texts.map((t) => t.where)); return rows(p.user, at); };
    expect((await findLeaks(simple(), c, async (role, p) => (role === 'second' ? 'sorry' : rows(p.user)), clean)).remarks).toMatchObject([{ where: 'second' }]);
    expect(clean.size).toBe(0);
    // both saw it: the writer gets one remark
    expect((await findLeaks(simple(), c, ask('quiz 2'), clean)).remarks).toHaveLength(1);
    const fixed = simple();
    fixed.quiz[1]!.explanation = 'שמים כוס ליד הצלחת';
    fixed.title = 'שם חדש';
    asked.length = 0;
    expect((await findLeaks(fixed, c, ask(''), clean)).remarks).toEqual([]);
    expect(asked).toEqual([['title', 'quiz 2'], ['title', 'quiz 2']]);
    expect(await findLeaks(fixed, c, ask(''), clean)).toEqual({ remarks: [], calls: 0 });
  });
  it('a search that skips a text finds nothing out', () => {
    const all = ['title', 'description', 'body 1', 'body 2', 'body 3', 'body 4', 'summary 1', 'summary 2', 'script 1', 'script 2', 'script 3', 'script 4', 'quiz 1', 'quiz 2', 'quiz 3', 'trueFalse 1', 'trueFalse 2', 'trueFalse 3', 'trueFalse 4', 'task 1', 'habit', 'commitment'];
    const reply = (list: string[], kind = 'none') => JSON.stringify({ rows: list.map((where) => ({ where, says: '', kind })) });
    expect(readLeaks(reply(all), simple())).toEqual([]);
    expect(readLeaks(reply(all.slice(1)), simple())).toBeNull();
    expect(readLeaks(reply(all, 'maybe'), simple())).toBeNull();
    expect(readLeaks(reply(all, 'new'), simple())).toHaveLength(all.length);
  });
});

describe('quality standard', () => {
  const standard = { about: 'מוצר', criteria: [{ id: 'a', title: 'ערך', ask: 'x' }, { id: 'b', title: 'טון', ask: 'y' }] };
  const reply = (a: number, b: number, quote = 'מתחילים בקטן') => JSON.stringify({ scores: [{ id: 'a', score: a, quote, why: 'w', fix: 'f' }, { id: 'b', score: b, quote, why: 'w', fix: 'f' }] });
  it('one weak criterion fails the draft, whatever the average', async () => {
    expect(await reviewQuality(lesson(), standard, async () => reply(5, 3))).toMatchObject({ ok: false, issues: [{ code: 'quality', where: 'טון', message: '3/5. w (f)' }], calls: 1 });
    expect(await reviewQuality(lesson(), standard, async () => reply(4, 4))).toMatchObject({ ok: true, issues: [] });
    expect(await reviewQuality(lesson(), standard, async () => reply(4, 4, '"מתחילים בקטן ... מים הם בחירה טובה"'))).toMatchObject({ ok: true, calls: 1 });
    expect(readScores(reply(4, 4, '"מתחילים בקטן ... ומרגישים נהדר תמיד"'), lesson(), standard)).toBeNull();
  });
  it.each([['praise without a real sentence', reply(5, 5, 'משפט שלא קיים בכלל')], ['a missing criterion', '{"scores":[{"id":"a","score":5,"quote":"מתחילים בקטן"}]}'], ['a score out of range', reply(9, 5)], ['no answer', 'sorry']])('%s is not a review', async (_n, raw) => {
    expect(readScores(raw, lesson(), standard)).toBeNull();
    expect(await reviewQuality(lesson(), standard, async () => raw)).toMatchObject({ ok: false, calls: 2 });
  });
  it('the writer knows the standard, and facts and quality come back together', async () => {
    const m = models({ writer: [JSON.stringify(lesson()), patch()], editor: [reply(3, 5), reply(5, 5)], grounding: [bad(), OK], clarity: [bad(), OK] });
    expect(await writeLesson(card(), { ask: m.ask, safety, card: rules, standard })).toMatchObject({ status: 'ready', rounds: 2 });
    expect(m.users.writer![1]).toContain('לא מבוסס');
    expect(m.users.writer![1]).toContain('3/5');
  });
  it('the fact checker is told who should ask a professional first', async () => {
    const m = models({});
    await approveDraft(lesson(), card(), { ask: m.ask, safety });
    expect(m.users.grounding![0]).toContain('מחלת כליות');
  });
});

describe('batch audit', () => {
  const items = [{ id: 'a', text: 'כוס מים לפני האוכל' }, { id: 'b', text: 'משפט אחר לגמרי' }];
  const reply = (findings: unknown) => JSON.stringify({ items: [{ id: 'a', findings }, { id: 'b', findings: [] }] });
  it('audit-fails-closed: missing, broken or misquoted answers are never clear', () => {
    expect(readAudit(items, 'oops').map((r) => r.verdict)).toEqual(['unsure', 'unsure']);
    expect(readAudit(items, '{"items":[{"id":"a","findings":[]}]}').map((r) => r.verdict)).toEqual(['clear', 'unsure']);
    expect(readAudit(items, reply([{ risk: 'medical', severity: 'block', quote: 'לא כתוב שם', why: '' }]))[0]!.verdict).toBe('unsure');
    expect(readAudit(items, reply([{ risk: 'medical', quote: 'כוס מים', why: '' }]))[0]!.verdict).toBe('blocked');
    expect(readAudit(items, reply([{ risk: 'medical', severity: 'check', quote: 'כוס מים', why: '' }]))[0]!.verdict).toBe('unsure');
  });
  it('one call covers many texts, and a rule hit costs nothing', async () => {
    const many = [...Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, text: `טקסט ${i}` })), { id: 'draft', text: '[טיוטת תסריט — לעריכה לפני צילום]' }, { id: 'kcal', text: 'גירעון של 500 קלוריות' }];
    const ask = vi.fn<Ask>(async (_r, p) => JSON.stringify({ items: (JSON.parse(p.user) as { items: { id: string }[] }).items.map(({ id }) => ({ id, findings: [] })) }));
    const { results, calls } = await auditContent(many, { ask, safety });
    expect(calls).toBe(1);
    expect(results.filter((r) => r.verdict === 'clear')).toHaveLength(10);
    expect(results.slice(10).map((r) => r.verdict)).toEqual(['blocked', 'blocked']);
    expect(ask.mock.calls[0]![1].user).not.toContain('קלוריות');
  });
  it('retries once and only what is missing', async () => {
    const ask = vi.fn<Ask>().mockResolvedValueOnce('{"items":[{"id":"a","findings":[]}]}').mockRejectedValueOnce(new Error('down'));
    const { results, calls } = await auditContent(items, { ask, safety });
    expect(calls).toBe(2);
    expect(results.map((r) => r.verdict)).toEqual(['clear', 'unsure']);
    expect(ask.mock.calls[1]![1].user).not.toContain('כוס מים');
  });
  it('sourced sentences are marked, and still audited for everything else', async () => {
    const ask = vi.fn<Ask>(async () => '{"items":[{"id":"a","findings":[{"risk":"medical","severity":"block","quote":"כוס מים","why":"x"}]}]}');
    const { results } = await auditContent([{ ...items[0]!, sourced: [items[0]!.text] }], { ask, safety });
    expect(JSON.parse(ask.mock.calls[0]![1].user).items[0].sourced).toEqual([items[0]!.text]);
    expect(results[0]!.verdict).toBe('blocked');
  });
  it('a long text is never cut', () => {
    const long = { id: 'l', text: 'א'.repeat(50) };
    expect(toBatches([items[0]!, long, items[1]!], 20, 5).map((b) => b.map((i) => i.id))).toEqual([['a'], ['l'], ['b']]);
  });
  it('duplicate ids are refused', async () => {
    await expect(auditContent([items[0]!, items[0]!], { ask: async () => '', safety })).rejects.toThrow('unique');
  });
});
