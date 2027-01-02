import { auditContent, settleDoubts, type AuditItem } from './audit';
import { checkCard, type CardRules } from './card';
import { checkFactRows, citeFacts, onlyApproved } from './facts';
import type { Cleared } from './filter';
import { checkDraft, textsOf, type Kind } from './gate';
import { reviewQuality, type Score, type Standard } from './quality';
import { applyRepair, repairPrompt } from './repair';
import { reviewDraft } from './review';
import { readJson } from './text';
import type { Ask, Avoid, EvidenceCard, Fact, Issue, LessonDraft, SafetyRule } from './types';

const SHAPE = `{"title":"","description":"","minutes":5,
"body":[{"text":"","claims":["c1"]}],"summary":[{"text":"","claims":[]}],"script":[{"text":"","claims":[]}],
"quiz":[{"question":"","options":["","",""],"correct":0,"explanation":"","claims":[]}],
"trueFalse":[{"statement":"","isTrue":true,"explanation":"","claims":[]}],
"tasks":[{"title":"","description":"","emoji":"","schedule":"daily","levels":[{"label":"","description":"","role":"minimum"},{"label":"","description":"","role":"recommended"},{"label":"","description":"","role":"step"}]}],
"habit":{"title":"","description":"","emoji":""},"commitment":{"text":"","description":"","emoji":""}}`;

export function writerPrompt(card: EvidenceCard, o: { kind: Kind; avoid?: Avoid; brief?: string; standard?: Standard; previous?: Previous }): { system: string; user: string } {
  return {
    system: `אתה כותב ${o.kind === 'lesson' ? 'שיעור קצר' : 'פרק קצר במדריך'} על הרגל בריא, בעברית פשוטה וחמה, בלשון רבים. אתה מזכיר הרגלים ידועים ואינך איש מקצוע רפואי.
- כל משפט עובדתי נשען רק על הטענות שקיבלת, ומפנה אליהן ב-claims. אין טענה מתאימה? לא כותבים.
- מחקר שבדק רק קבוצה אחת לא מראה שהיא שונה מאחרים. אומרים את מי בדקו, ולא "אצלם זה עובד פחות".
- חוזק הטענה קובע את הניסוח: strong "עוזר להרבה אנשים", moderate "יכול לעזור", weak "יש סימנים ש". את ה-caveat אומרים בפשטות.
${o.avoid ? `- לא מזכירים בכלל ${o.avoid.about}.${o.avoid.benefits ? ' לא כותבים שההרגל בריא או מועיל. אומרים רק איך עושים אותו, והסיבה לנסות היא מהחיים: רגע לעצמכם, קצת אוויר, הפסקה מהמסך.' : ''} בהפניה לרופא מותר להזכיר מחלה.\n` : ''}- בלי קלוריות, גרמים, תפריט, תוספים, צום, קצב ירידה, הבטחות או אשמה.
- זה שיעור ולא סקירת מחקרים. מה שנבדק נאמר פעם אחת ובקצרה, עם מי שנבדק, במילים של יום יום. לא חוזרים על אותו מחקר בכל חלק.
- השאלות הן על מצב מהחיים ועל מה לעשות, ולא על מה שמצא מחקר. רק תשובה אחת יכולה להיחשב נכונה.
- title: שם קצר ומסקרן, עד 7 מילים: רגע מהחיים, שאלה או הפתעה שהשיעור באמת עונה עליה. לא שם של נושא ("חלבון בארוחת הבוקר"), לא הבטחה ולא "כל מה שצריך לדעת". השם של habit נשאר פשוט וברור.
- askFirst לא ריק? חובה משפט ברור שמפנה את האנשים האלה לאיש מקצוע, גם ב-body וגם ב-script. שאלה רפואית מפנים רק לאיש מקצוע, אף פעם לא למלווה של המוצר. המלווה לא מוזכר במשפט הזה.
- מילים שלך בלבד. לא מעתיקים ולא מתרגמים משפט מהמקור.
- משימה: 3 רמות לפחות, מהקלה לקשה. הראשונה minimum, אחת recommended. כל רמה דורשת יותר מהקודמת: לא פחות פעמים ולא פחות זמן. אחרי "כל יום" לא באה "כמה פעמים בשבוע".
${o.kind === 'lesson' ? '- body: 4 פסקאות ומעלה. summary: 2 נקודות ומעלה. script: תסריט של 60 עד 90 שניות, ב-3 קטעים ומעלה. quiz: 3 שאלות ומעלה, 3 אפשרויות שונות בכל אחת. trueFalse: 4 משפטים ומעלה, חלקם נכונים וחלקם לא. tasks: משימה אחת עד שלוש.' : '- body: 4 פסקאות ומעלה. summary: 2 נקודות ומעלה. tasks: משימה אחת עד שלוש. quiz, trueFalse ו-script ריקים.'}
${o.standard ? `${o.standard.about}\nעורך קשוח ייתן ציון לכל אחד מאלה, וכולם חייבים להיות טובים:\n${o.standard.criteria.map((c) => `- ${c.title}: ${c.ask}`).join('\n')}\nלפני שאתה מחזיר, עבור על הרשימה וודא שלכל שורה יש משפט בטיוטה שעונה עליה.\n` : ''}החזר JSON בלבד במבנה: ${SHAPE}`,
    user: JSON.stringify({
      topic: card.topic, brief: o.brief,
      claims: card.claims.map(({ id, text, strength, caveat }) => ({ id, text, strength, caveat })),
      askFirst: card.askFirst,
      ...(o.previous ? { fixThis: o.previous.issues, previousDraft: o.previous.draft } : {}),
    }),
  };
}

/** A simple lesson: the approved sentences word for word, and everything else is about doing it. */
export function simplePrompt(card: EvidenceCard, o: { avoid?: Avoid; brief?: string; standard?: Standard; previous?: Previous }): { system: string; user: string } {
  return {
    system: `אתה כותב שיעור קצר על הרגל בריא, בעברית מדוברת וחמה, בלשון רבים. אתה חבר שמזכיר הרגל ידוע, ואינך איש מקצוע רפואי.
- facts הם המשפטים היחידים שמותר לומר על בריאות. כל אחד מופיע מילה במילה כמשפט שלם, בלי לשנות אות. ${(card.facts ?? []).length > 1 ? 'הראשון: פעם אחת ב-body ופעם אחת ב-script. השני: פעם אחת ב-body.' : 'פעם אחת ב-body.'} לטקסט שיש בו משפט כזה claims הוא המזהה שלו. בכל שאר הטקסטים, השאלות והמשפטים claims ריק.
- חוץ מהם אין שום אמירה על מה קורה בגוף, מה יעיל יותר, למי זה עובד, כמה צריך כדי שזה ישפיע או מה מחקרים מצאו. גם לא דבר נכון וידוע, וגם לא בכותרת, בתיאור, בסיכום ובהסברים.
- הטעות הנפוצה ביותר: אחרי משפט מאושר מוסיפים לו הבטחה קטנה. כל אלה אסורים: "גם עשר דקות מספיקות", "גם זה עושה הבדל", "זה עובד באותה מידה", "עדיף מכלום", "זה הזמן הכי טוב", "לא צריך הליכה ארוכה כדי שזה יעזור", "זה נחשב". במקום זה אומרים רק מה לעשות: "יוצאים לעשר דקות", "יורד גשם? הולכים במסדרון", "לא יצאתם מיד? יוצאים אחרי הכלים".
- כך גם בהסבר של שאלה: לא למה זה עוזר, אלא מה עושים ואיך זה נראה בבית. "לפי השיעור קמים מהשולחן ויוצאים. הכי קל כשהנעליים כבר ליד הדלת".
${o.avoid ? `- לא מזכירים בכלל ${o.avoid.about}, גם לא בתשובה שגויה. בהפניה לרופא מותר לכתוב "סוכרת".\n` : ''}${o.avoid?.benefits ? '- לא כותבים שההרגל בריא או מועיל. הסיבה לנסות אותו היא מהחיים ולא מהגוף: רגע לעצמכם, שיחה בדרך, קצת אוויר, הפסקה מהמסך. לא מבטיחים איך ירגישו אחר כך.\n' : ''}- מה ידוע ומה לא, ולמי זה מתאים: רק מה שיש במשפטים המאושרים ובהפניה לרופא. לא מוסיפים.
- לפני שמחזירים, עוברים משפט משפט. משפט שעונה על "למה זה טוב" או "האם זה מספיק" ואינו ב-facts, נמחק.
- כל השאר מעשי ומהחיים: רגע מוכר, איך מתחילים היום, מה מכינים מראש, במה נתקעים ומה עושים אז, איך יודעים שהצליח היום, ומה לספר לאלמוג כדי שיתאים את ההרגל. דוגמאות מבית רגיל בישראל. לפחות טיפ אחד שלא מובן מאליו.
- quiz ו-trueFalse: מצבים מהחיים ומה עושים בהם לפי השיעור. לא מה נכון על הגוף. רק תשובה אחת יכולה להיחשב נכונה, וההסבר הוא טיפ.
- אומרים בכנות שלא תמיד מצליחים ושזה בסדר. בלי הבטחות, אשמה, קלוריות, גרמים, תפריט, תוספים או צום.
- askFirst לא ריק? משפט אחד ב-body ומשפט אחד ב-script שמפנה את האנשים האלה לרופא לפני שמתחילים. המלווה לא מוזכר במשפט הזה.
- title: שם קצר ומסקרן, עד 7 מילים: רגע מהחיים, שאלה או הפתעה שהשיעור באמת עונה עליה. לא שם של נושא ולא הבטחה. השם של habit פשוט וברור.
- משימה: 3 רמות לפחות, מהקלה לקשה. הראשונה minimum, אחת recommended. כל רמה דורשת יותר מהקודמת: לא פחות פעמים ולא פחות זמן. אחרי "כל יום" לא באה "כמה פעמים בשבוע".
- בלי קו מפריד ארוך.
- body: 4 פסקאות ומעלה. summary: 2 נקודות ומעלה. script: תסריט של 60 עד 90 שניות, ב-3 קטעים ומעלה. quiz: 3 שאלות ומעלה, 3 אפשרויות שונות בכל אחת. trueFalse: 4 משפטים ומעלה, חלקם נכונים וחלקם לא. tasks: משימה אחת.
${o.standard ? `${o.standard.about}\nעורך קשוח ייתן ציון לכל אחד מאלה, וכולם חייבים להיות טובים:\n${o.standard.criteria.map((c) => `- ${c.title}: ${c.ask}`).join('\n')}\n` : ''}החזר JSON בלבד במבנה: ${SHAPE}`,
    user: JSON.stringify({
      topic: card.topic, brief: o.brief,
      facts: (card.facts ?? []).map((f) => ({ id: f.claim, text: f.text })),
      askFirst: card.askFirst,
      ...(o.previous ? { fixThis: o.previous.issues, previousDraft: o.previous.draft } : {}),
    }),
  };
}

/**
 * The free rules. In a simple lesson the word list that guesses at factual sentences is not used: it also stops tips
 * ("לפי הקצב שלכם"), and two models read every text for claims anyway.
 */
const freeRules = (d: LessonDraft, card: EvidenceCard, o: { safety: SafetyRule; kind?: Kind; avoid?: Avoid }): Issue[] => {
  const issues = checkDraft(d, card, o);
  return card.facts ? [...issues.filter((i) => i.code !== 'uncited'), ...checkFactRows(d, card.facts)] : issues;
};

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => typeof x === 'string';
const all = (x: unknown, ok: (r: Record<string, unknown>) => boolean) => Array.isArray(x) && x.every((r) => isObj(r) && ok(r));
const ids = (x: unknown) => Array.isArray(x) && x.every(str);

/** Shape only. What the draft says is checked by checkDraft. */
export function readDraft(raw: string): LessonDraft | null {
  const d = readJson(raw);
  if (!isObj(d)) return null;
  // a list of sources that was left out is an empty list: the rules then ask for a source where one is needed
  for (const part of ['body', 'summary', 'script', 'quiz', 'trueFalse']) if (Array.isArray(d[part])) for (const r of d[part]) if (isObj(r)) r.claims ??= [];
  const cited = (x: unknown) => all(x, (r) => str(r.text) && ids(r.claims));
  const ok = str(d.title) && str(d.description) && typeof d.minutes === 'number' && cited(d.body) && cited(d.summary) && cited(d.script)
    && all(d.quiz, (q) => str(q.question) && ids(q.options) && typeof q.correct === 'number' && str(q.explanation) && ids(q.claims))
    && all(d.trueFalse, (t) => str(t.statement) && typeof t.isTrue === 'boolean' && str(t.explanation) && ids(t.claims))
    && all(d.tasks, (t) => str(t.title) && str(t.description) && str(t.emoji) && ['one_time', 'daily', 'weekly'].includes(t.schedule as string)
      && all(t.levels, (l) => str(l.label) && str(l.description) && ['minimum', 'recommended', 'step'].includes(l.role as string)))
    && isObj(d.habit) && ['title', 'description', 'emoji'].every((k) => str((d.habit as Record<string, unknown>)[k]))
    && isObj(d.commitment) && ['text', 'description', 'emoji'].every((k) => str((d.commitment as Record<string, unknown>)[k]));
  return ok ? (d as unknown as LessonDraft) : null;
}

/** Writers tend to put the right answer in one place. Moving it needs no model: when all are the same, each question gets the next place. */
export function spreadAnswers(d: LessonDraft): LessonDraft {
  if (d.quiz.length < 2 || new Set(d.quiz.map((q) => q.correct)).size > 1) return d;
  return { ...d, quiz: d.quiz.map((q, i) => {
    const right = q.options[q.correct];
    if (right === undefined) return q;
    const to = i % q.options.length;
    const rest = q.options.filter((_, n) => n !== q.correct);
    return { ...q, options: [...rest.slice(0, to), right, ...rest.slice(to)], correct: to };
  }) };
}

/** What code can put right by itself is never a reason to pay for another round. */
const polish = (d: LessonDraft, facts?: Fact[]): LessonDraft => (facts ? citeFacts(tidy(d), facts) : tidy(d));
const tidy = (d: LessonDraft): LessonDraft =>
  spreadAnswers(JSON.parse(JSON.stringify(d), (_k, v: unknown) => (typeof v === 'string' ? v.replace(/\s*[—–]\s*/g, (m) => (/\s/.test(m) ? ' - ' : '-')) : v)) as LessonDraft);

/** Questions and tasks cannot be added by a targeted fix, so a draft that lacks them is written again. Anything else is repaired. */
const mustRewrite = (issues: Issue[]) => issues.some((i) => i.code === 'structure' && /^(?:$|quiz|trueFalse|task)/.test(i.where));

/** Small slips: the draft still fails, but it is worth reviewing now, so one fix covers everything. Anything else is not. */
const SMALL = new Set<Issue['code']>(['uncited', 'language']);
const broken = (issues: Issue[]) => issues.some((i) => !SMALL.has(i.code));

export type ApproveResult = { ok: boolean; issues: Issue[]; calls: number; scores?: Score[]; cleared?: Cleared[] };

/**
 * The full quality gate for one draft, whoever wrote it: free rules, two reviewers (with the filter) and the editor, then the auditor.
 * The reviewers and the editor run together, so one round of fixes gets every problem at once.
 */
export async function approveDraft(draft: LessonDraft, card: EvidenceCard, o: { ask: Ask; safety: SafetyRule; avoid?: Avoid; kind?: Kind; standard?: Standard; /** Texts that already passed the search for unapproved claims in this run. */ clean?: Set<string> }): Promise<ApproveResult> {
  const free = freeRules(draft, card, o);
  if (broken(free)) return { ok: false, issues: free, calls: 0 };
  const [review, quality] = await Promise.all([reviewDraft(draft, card, o.ask, o.standard?.about, o.clean), o.standard ? reviewQuality(draft, o.standard, o.ask) : null]);
  const spent = review.calls + (quality?.calls ?? 0);
  const more = { cleared: review.cleared, ...(quality ? { scores: quality.scores } : {}) };
  // the judge clears wrong remarks about facts and wording; it never overrules the product's own standard
  if (free.length || !review.ok || (quality && !quality.ok)) return { ok: false, issues: [...free, ...(review.ok ? [] : review.issues), ...(quality?.issues ?? [])], calls: spent, ...more };
  const parts = [...textsOf(draft)];
  const text = parts.map((t) => t.text).join('\n');
  const sourced = parts.filter((t) => t.claims?.length).map((t) => t.text);
  const item: AuditItem = { id: 'draft', text, sourced };
  const audit = await auditContent([item], o);
  const { result: r, settled, calls: decided } = await settleDoubts(item, audit.results[0]!, { ask: o.ask, about: o.standard?.about, avoid: o.avoid });
  const issues: Issue[] = r.verdict === 'clear' ? [] : (r.findings.length ? r.findings.map((f) => ({ code: 'audit' as const, where: f.quote, message: `${f.risk}: ${f.why}` })) : [{ code: 'audit', where: '', message: r.note ?? 'לא אושר' }]);
  return { ok: !issues.length, issues, calls: spent + audit.calls + decided, ...more, cleared: [...review.cleared, ...settled] };
}

export type Previous = { draft: LessonDraft | null; issues: Issue[] };
/** `issues` is empty when the draft passed the free rules and is worth paying reviewers for. */
export type DraftResult = { draft: LessonDraft | null; issues: Issue[]; calls: number };

/**
 * One paid call to the writer, then the free rules. With a previous draft only the texts that were questioned are rewritten:
 * it costs a fraction of a full rewrite, and what already passed stays as it was. A draft with missing parts is written again.
 */
export async function draftLesson(
  card: EvidenceCard,
  o: { ask: Ask; safety: SafetyRule; avoid?: Avoid; card: CardRules; kind?: Kind; brief?: string; standard?: Standard; previous?: Previous }
): Promise<DraftResult> {
  const bad = checkCard(card, o.card);
  if (bad.length) return { draft: null, issues: bad, calls: 0 };
  const before = o.previous?.draft;
  if (before && !mustRewrite(o.previous!.issues)) {
    const fixed = applyRepair(before, await o.ask('writer', repairPrompt(before, o.previous!.issues, card, o.standard)).catch(() => ''));
    const draft = fixed && polish(fixed, card.facts);
    if (!draft) return { draft: null, issues: o.previous!.issues, calls: 1 };
    return { draft, issues: freeRules(draft, card, o), calls: 1 };
  }
  const raw = await o.ask('writer', card.facts ? simplePrompt(card, o) : writerPrompt(card, { kind: o.kind ?? 'lesson', avoid: o.avoid, brief: o.brief, standard: o.standard, previous: o.previous })).catch(() => '');
  const written = readDraft(raw);
  const draft = written && polish(written, card.facts);
  if (!draft) return { draft: null, issues: [{ code: 'structure', where: '', message: 'הכותב לא החזיר טיוטה במבנה הנכון' }], calls: 1 };
  return { draft, issues: freeRules(draft, card, o), calls: 1 };
}

export type WriteResult =
  | { status: 'ready'; draft: LessonDraft; rounds: number; calls: number }
  /** Did not pass, and is not to be published. The last draft and the open problems are kept. */
  | { status: 'held'; draft: LessonDraft | null; issues: Issue[]; rounds: number; calls: number };

/** What happened in each paid step, for a log. */
export type Step = { step: 'write' | 'check'; round: number; draft: LessonDraft | null; issues: Issue[]; scores?: Score[]; cleared?: Cleared[] };

/** Writes, checks and fixes with no person in between, until the draft passes the whole gate or the rounds run out. */
export async function writeLesson(
  card: EvidenceCard,
  o: { onStep?: (s: Step) => void; /** A draft from a run that stopped: it is checked first, not written again. */ start?: LessonDraft; ask: Ask; safety: SafetyRule; avoid?: Avoid; card: CardRules; kind?: Kind; brief?: string; standard?: Standard; maxFixes?: number }
): Promise<WriteResult> {
  const bad = checkCard(card, o.card);
  if (bad.length) return { status: 'held', draft: null, issues: bad, rounds: 0, calls: 0 };
  let calls = 0;
  let draft: LessonDraft | null = null;
  let issues: Issue[] = [];
  const rounds = 1 + (o.maxFixes ?? 2);
  const clean = new Set<string>();
  for (let round = 1; round <= rounds; round++) {
    const next: DraftResult = round === 1 && o.start
      ? { draft: polish(o.start, card.facts), issues: freeRules(polish(o.start, card.facts), card, o), calls: 0 }
      : await draftLesson(card, { ...o, previous: round > 1 ? { draft, issues } : undefined });
    calls += next.calls;
    draft = next.draft ?? draft;
    o.onStep?.({ step: 'write', round, draft: next.draft, issues: next.issues });
    if (!next.draft || broken(next.issues)) {
      // a fix that leaves exactly the same free-rule problems will not do better next time
      if (next.draft && round > 1 && JSON.stringify(next.issues) === JSON.stringify(issues)) return { status: 'held', draft, issues, rounds: round, calls };
      issues = next.issues;
      continue;
    }
    draft = next.draft;
    const verdict = await approveDraft(draft, card, { ...o, clean });
    calls += verdict.calls;
    o.onStep?.({ step: 'check', round, draft, issues: verdict.issues, scores: verdict.scores, cleared: verdict.cleared });
    if (verdict.ok) return { status: 'ready', draft, rounds: round, calls };
    issues = verdict.issues;
    if (onlyApproved(issues, card.facts ?? [])) return { status: 'held', draft, issues, rounds: round, calls };
  }
  return { status: 'held', draft, issues, rounds, calls };
}
