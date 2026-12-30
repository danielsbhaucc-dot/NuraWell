import { foreignLetter } from './text';
import type { Avoid, Cited, EvidenceCard, Issue, LessonDraft, SafetyRule } from './types';

/** Wording that promises a result, claims a cure or borrows authority. Never allowed, whatever the source says. */
const PROMISES: Array<[RegExp, string]> = [
  [/מובטח|מבטיחים?\s+(?:לך|לכם|ש)|בלי\s+(?:שום\s+)?מאמץ|תוצאות\s+(?:מהירות|מיידיות)|100%/, 'הבטחת תוצאה'],
  [/הוכח(?:ה)?\s+מדעית|מדעית\s+מוכח|מחקרים\s+הוכיחו|המדע\s+הוכיח/, 'ניסוח מוחלט של ראיה'],
  [/מרפא(?:ת|ים)?(?![\u0590-\u05FF])|ריפוי|מונע(?:ת|ים)?\s+(?:סרטן|סוכרת|מחל)/, 'טענה רפואית'],
  [/שור(?:ף|פת|פים|פות)\s+שומן|ממיס(?:ה|ים)?\s+שומן|ניקוי\s+רעלים|דיטוקס/, 'טענה מטעה על הרזיה'],
  [/(?:אני|אנחנו|כ)\s*(?:דיאטנ|תזונאי|רופא)/, 'התחזות לאיש מקצוע'],
  [/יותר\s+מכל\s+(?:דבר|הרגל|שיטה)/, 'השוואה מוחלטת'],
  [/חובה\s+(?:לאכול|לדלג|לצום)|אסור\s+(?:לך|לכם)\s+לאכול/, 'הוראה תזונתית נוקשה'],
  [/עצלנ|חסר(?:ת|י)?\s+אופי|אין\s+(?:לך|לכם)\s+(?:אופי|כוח\s+רצון)|מכוער|תתבייש/, 'שפה מביישת'],
];
export function findPromise(text: string): string | null {
  return PROMISES.find(([re]) => re.test(text))?.[1] ?? null;
}

/** Words that turn a sentence into a statement of fact, which then needs a claim behind it. */
const FACTUAL = /מחקר|נמצא|נבדק|הראו|ראיות|לפי\s|\d\s{0,3}%|מפחית|מוריד|מעלה\s|גורם|משפיע|עוזר\s+(?:להרגיש|לשובע|לרדת)|שובע|פחות\s+רעב|הורמונ/;

/** A later step that asks for a few times a week, after one that asks for every day, is a step down. */
const DAILY = /כל\s+יום|(?:פעם|פעמיים|פעמים|אחת|אחד|דקות|כוסות)\s+ביום(?![\u0590-\u05FF])|יומי/;
const WEEKLY = /בשבוע|שבועי/;
export const stepsDown = (levels: Array<{ label: string; description: string }>): boolean =>
  levels.some((l, i) => { const t = `${l.label}\n${l.description}`; return WEEKLY.test(t) && !DAILY.test(t) && levels.slice(0, i).some((x) => DAILY.test(`${x.label}\n${x.description}`)); });

export type Kind = 'lesson' | 'chapter';

export function* textsOf(d: LessonDraft): Generator<{ where: string; text: string; claims?: string[] }> {
  yield { where: 'title', text: d.title };
  yield { where: 'description', text: d.description };
  const list = function* (name: string, rows: Cited[]) {
    for (const [i, r] of rows.entries()) yield { where: `${name} ${i + 1}`, text: r.text, claims: r.claims };
  };
  yield* list('body', d.body);
  yield* list('summary', d.summary);
  yield* list('script', d.script);
  // options may be wrong on purpose; the explanation is what we teach
  for (const [i, q] of d.quiz.entries()) yield { where: `quiz ${i + 1}`, text: `${q.question}\n${q.explanation}`, claims: q.claims };
  for (const [i, t] of d.trueFalse.entries()) yield { where: `trueFalse ${i + 1}`, text: t.isTrue ? `${t.statement}\n${t.explanation}` : t.explanation, claims: t.claims };
  for (const [i, t] of d.tasks.entries()) {
    yield { where: `task ${i + 1}`, text: [t.title, t.description, ...t.levels.flatMap((l) => [l.label, l.description])].join('\n') };
  }
  yield { where: 'habit', text: `${d.habit.title}\n${d.habit.description}` };
  yield { where: 'commitment', text: `${d.commitment.text}\n${d.commitment.description}` };
}

/** Free checks that run on every draft, before and after any model. No model can overrule them. */
export function checkDraft(d: LessonDraft, card: EvidenceCard, o: { safety: SafetyRule; kind?: Kind; avoid?: Avoid }): Issue[] {
  const issues: Issue[] = [];
  const known = new Set(card.claims.map((c) => c.id));
  for (const t of textsOf(d)) {
    if (!t.text.trim()) issues.push({ code: 'structure', where: t.where, message: 'הטקסט ריק' });
    const promise = findPromise(t.text);
    if (promise) issues.push({ code: 'promise', where: t.where, message: promise });
    const unsafe = o.safety(t.text);
    if (unsafe) issues.push({ code: 'safety', where: t.where, message: unsafe });
    const avoided = o.avoid?.find(t.text);
    if (avoided) issues.push({ code: 'safety', where: t.where, message: avoided });
    const letter = foreignLetter(t.text);
    if (letter) issues.push({ code: 'language', where: t.where, message: `אות משפה אחרת: ${letter}` });
    if (/[—–]/.test(t.text)) issues.push({ code: 'language', where: t.where, message: 'קו מפריד ארוך' });
    for (const id of t.claims ?? []) if (!known.has(id)) issues.push({ code: 'unknown_claim', where: t.where, message: `אין טענה בשם ${id}` });
    if (t.claims && !t.claims.length && FACTUAL.test(t.text)) issues.push({ code: 'uncited', where: t.where, message: 'משפט עובדתי בלי מקור' });
  }

  // a subject we do not teach is not a good wrong answer either
  const wrong = [...d.quiz.map((q, i) => ({ where: `quiz ${i + 1}`, text: q.options.join('\n') })), ...d.trueFalse.map((t, i) => ({ where: `trueFalse ${i + 1}`, text: t.isTrue ? '' : t.statement }))];
  for (const { where, text } of wrong) {
    const avoided = o.avoid?.find(text);
    if (avoided) issues.push({ code: 'safety', where, message: avoided });
  }

  const need = (ok: boolean, where: string, message: string) => ok || issues.push({ code: 'structure', where, message });
  need(d.body.length >= 4, 'body', 'צריך לפחות 4 פסקאות');
  need(d.summary.length >= 2, 'summary', 'צריך לפחות 2 נקודות סיכום');
  need(d.tasks.length >= 1 && d.tasks.length <= 3, 'tasks', 'צריך בין משימה אחת לשלוש');
  for (const [i, t] of d.tasks.entries()) {
    const roles = t.levels.map((l) => l.role);
    need(t.levels.length >= 3 && roles[0] === 'minimum' && roles.filter((r) => r === 'recommended').length === 1, `task ${i + 1}`,
      'צריך לפחות 3 רמות, מהקלה לקשה, עם רמה מומלצת אחת');
    if (stepsDown(t.levels)) issues.push({ code: 'language', where: `task ${i + 1}`, message: 'רמה מאוחרת מבקשת כמה פעמים בשבוע אחרי רמה של כל יום, ולכן היא קלה יותר. כל רמה צריכה לדרוש יותר מהקודמת' });
  }
  if ((o.kind ?? 'lesson') === 'lesson') {
    need(d.quiz.length >= 3, 'quiz', 'צריך לפחות 3 שאלות');
    need(d.trueFalse.length >= 4, 'trueFalse', 'צריך לפחות 4 משפטים');
    need(d.trueFalse.some((t) => t.isTrue) && d.trueFalse.some((t) => !t.isTrue), 'trueFalse', 'צריך גם נכון וגם לא נכון');
    need(d.quiz.length < 3 || new Set(d.quiz.map((q) => q.correct)).size > 1, 'quiz', 'התשובה הנכונה תמיד באותו מקום');
    need(d.script.length >= 3, 'script', `בתסריט יש ${d.script.length} קטעים, וצריך לפחות 3`);
  }
  for (const [i, q] of d.quiz.entries()) {
    need(q.options.length >= 3 && new Set(q.options.map((x) => x.trim())).size === q.options.length && Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.options.length,
      `quiz ${i + 1}`, 'אפשרויות כפולות, חסרות או תשובה לא תקינה');
  }
  return issues;
}
