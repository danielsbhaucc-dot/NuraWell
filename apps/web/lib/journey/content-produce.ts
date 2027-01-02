/**
 * Topic in, checked draft out. Three separate stages: research, write, check. Each fits in one request, and a person
 * can look at the result and stop before the next one is paid for. Fixing is another `write` with the open problems.
 * Nothing is stored here: a finished lesson comes back as a file for the existing lesson import, which saves it as a draft.
 */
import {
  approveDraft, checkCard, createPubmed, draftLesson, refreshCard, researchTopic, toStored, writeFacts, writeLesson,
  type Ask, type Cleared, type DraftResult, type EvidenceCard, type FactsResult, type Issue, type Kind, type LessonDraft, type Previous, type Score, type Step, type StoredCard,
} from '@platform/content-engine';
import { findNutritionSafetyViolation } from '@/lib/module-api/agent/lib-ai-safety-nutrition-safety';
import { CONTENT_STANDARD } from './content-standard';
import { LESSON_AVOID, LESSON_TEXT_AVOID } from './lesson-avoid';
import { OFFICIAL_HOSTS, toStepImport } from './engine-content';
import { OFFICIAL_PAGES } from './official-pages';

export type ProduceDeps = { ask: Ask; fetch?: typeof fetch; now?: () => Date; pause?: (ms: number) => Promise<void> };
const PAGE_MAX_CHARS = 2_000_000;

const rules = (d: ProduceDeps) => ({ now: d.now?.() ?? new Date(), officialHosts: OFFICIAL_HOSTS });
const get = (d: ProduceDeps) => (url: string) => (d.fetch ?? fetch)(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });

/** The address comes from outside, so only the official hosts are ever opened, and a redirect elsewhere is refused. */
export async function readOfficialPage(url: string, d: ProduceDeps): Promise<string> {
  const u = URL.canParse(url) ? new URL(url) : null;
  const trusted = u && u.protocol === 'https:' && !u.port && !u.username && OFFICIAL_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  if (!trusted) throw new Error('page is not on the official list');
  const res = await get(d)(u.href);
  if (!res.ok) throw new Error(`page: HTTP ${res.status}`);
  return (await res.text()).slice(0, PAGE_MAX_CHARS);
}

export type Researched = { status: 'ready'; card: StoredCard; dropped: string[]; calls: number } | { status: 'held'; issues: Issue[]; dropped: string[]; calls: number };

export async function researchStage(topic: { title: string; habitKey: string }, d: ProduceDeps): Promise<Researched> {
  const pubmed = createPubmed(get(d), d.now, d.pause);
  const known = { topic: topic.title, habitKey: topic.habitKey, claims: [], askFirst: [], sources: OFFICIAL_PAGES[topic.habitKey] ?? [] };
  const { sources: pages } = await refreshCard(known, { readStudies: async () => [], readPage: (url) => readOfficialPage(url, d), now: d.now?.() });
  const search = async (q: string) => [...await pubmed.search(q, { limit: 7, kind: 'reviews' }), ...await pubmed.search(q, { limit: 7, kind: 'trials' })];
  const out = await researchTopic(topic, { ask: d.ask, search, readStudies: pubmed.read, pages, card: rules(d), avoid: LESSON_AVOID });
  return out.status === 'ready' ? { ...out, card: toStored(out.card) } : out;
}

/** Reads every source again, so a card that was changed on the way cannot carry a quote that does not exist. */
const freshCard = (card: StoredCard, d: ProduceDeps): Promise<EvidenceCard> => refreshCard(card, {
  readStudies: createPubmed(get(d), d.now, d.pause).read,
  readPage: (url) => readOfficialPage(url, d),
  now: d.now?.(),
});

/** One writer call and the free rules. Problems come back with the draft, before any reviewer is paid. */
export async function writeStage(input: { card: StoredCard; kind: Kind; brief?: string; previous?: Previous }, d: ProduceDeps): Promise<DraftResult> {
  return draftLesson(await freshCard(input.card, d), { ask: d.ask, safety: findNutritionSafetyViolation, avoid: LESSON_TEXT_AVOID, card: rules(d), kind: input.kind, brief: input.brief, standard: CONTENT_STANDARD, previous: input.previous });
}

export type Checked = { status: 'ready' | 'held'; issues: Issue[]; importSource: string | null; calls: number; scores?: Score[]; /** Remarks the filter found to be wrong, for a person to see. */ cleared?: Cleared[] };

export type AutoStep = { step: 'research'; out: Researched } | { step: 'facts'; out: FactsResult } | Step;
export type AutoLesson =
  | { status: 'ready'; draft: LessonDraft; card: StoredCard; importSource: string }
  /** Did not pass. Never published; the caller moves on to the next topic. */
  | { status: 'rejected'; stage: 'research' | 'facts' | 'write'; draft: LessonDraft | null; issues: Issue[] };

/** Topic in, verdict out, with no person in between. Only a draft that passed the whole gate gets an import file. */
export async function autoLesson(topic: { title: string; habitKey: string }, deps: ProduceDeps, o: { station: string; maxFixes?: number; /** Go on from a run that stopped. Sources are read again, quotes are checked again. */ resume?: { card: StoredCard; draft?: LessonDraft }; onStep?: (s: AutoStep) => void }): Promise<AutoLesson> {
  let stopped = false;
  const d: ProduceDeps = { ...deps, ask: (role, p) => deps.ask(role, p).catch((e: unknown) => { stopped ||= e instanceof Error && e.message.includes('price ceiling'); throw e; }) };
  // said first and in plain words: a run that ran out of money is not the same as a lesson that is wrong
  const why = (issues: Issue[]): Issue[] => (stopped ? [{ code: 'review', where: 'budget', message: 'התקציב נגמר לפני שכל הבדיקות הסתיימו' }, ...issues] : issues);
  const found: Researched = o.resume ? { status: 'ready', card: o.resume.card, dropped: [], calls: 0 } : await researchStage(topic, d);
  o.onStep?.({ step: 'research', out: found });
  if (found.status === 'held') return { status: 'rejected', stage: 'research', draft: null, issues: why(found.issues) };
  const read = await freshCard(found.card, d);
  let facts = read.facts;
  if (!facts) {
    const said = await writeFacts(read, { ask: d.ask, safety: findNutritionSafetyViolation, avoid: LESSON_TEXT_AVOID });
    o.onStep?.({ step: 'facts', out: said });
    if (said.status === 'held') return { status: 'rejected', stage: 'facts', draft: null, issues: why(said.issues) };
    facts = said.facts;
  }
  const card = { ...read, facts };
  const out = await writeLesson(card, { ask: d.ask, safety: findNutritionSafetyViolation, avoid: LESSON_TEXT_AVOID, card: rules(d), standard: CONTENT_STANDARD, maxFixes: o.maxFixes ?? 3, start: o.resume?.draft, onStep: o.onStep });
  if (out.status === 'held') return { status: 'rejected', stage: 'write', draft: out.draft, issues: why(out.issues) };
  const stored = toStored(card);
  return { status: 'ready', draft: out.draft, card: stored, importSource: JSON.stringify({ lessons: [toStepImport(out.draft, stored, { station: o.station })] }) };
}

/** The full quality gate, also for a draft a person edited. Only a draft that passes gets an import file. */
export async function checkStage(input: { card: StoredCard; draft: LessonDraft; kind: Kind; station?: string }, d: ProduceDeps): Promise<Checked> {
  const card = await freshCard(input.card, d);
  const bad = checkCard(card, rules(d));
  if (bad.length) return { status: 'held', issues: bad, importSource: null, calls: 0 };
  const out = await approveDraft(input.draft, card, { ask: d.ask, safety: findNutritionSafetyViolation, avoid: LESSON_TEXT_AVOID, kind: input.kind, standard: CONTENT_STANDARD });
  const importSource = out.ok && input.kind === 'lesson' && input.station ? JSON.stringify({ lessons: [toStepImport(input.draft, toStored(card), { station: input.station })] }) : null;
  return { status: out.ok ? 'ready' : 'held', issues: out.issues, importSource, calls: out.calls, scores: out.scores, cleared: out.cleared };
}
