import { abstractsOf, filterRemarks, fixesNothing, placeOf, quotesNothing, remarkText, type Cleared, type Remark } from './filter';
import { findLeaks } from './facts';
import { textsOf } from './gate';
import { readJson } from './text';
import type { Ask, EvidenceCard, Issue, LessonDraft } from './types';

/** What one reviewer said: the remarks to look into, and those already dropped because the draft does not contain the words. */
type Said = { remarks: Remark[]; cleared: Cleared[] };

const REPLY = 'החזר JSON בלבד: {"ok":true|false,"issues":[{"where":"המיקום כפי שקיבלת","quote":"המילים הבעייתיות","problem":"...","fix":"תיקון קצר"}]}. quote הוא העתק מדויק מהטקסט שקיבלת, וריק רק כשחסר משהו בטקסט. אל תמציא בעיות. אם הכול תקין, issues ריק.';

/** What can be wrong with a sentence next to its quotes. `none` must be said out loud, sentence by sentence. */
const GAPS: Record<string, string> = { more: 'אומר יותר ממה שכתוב במקור', caveat: 'חסרה הסתייגות שמשנה את המשמעות', number: 'מספר שונה מהמקור', who: 'לא כתוב את מי בדקו', meaning: 'המשמעות שונה מהמקור' };
const citedIn = (d: LessonDraft) => [...textsOf(d)].filter((t) => t.claims?.length).map((t) => t.where);

/** Claims, quotes, the sentences that rest on them, and the abstracts the quotes came from. A long official page is not sent again. */
export function groundingPrompt(d: LessonDraft, card: EvidenceCard): { system: string; user: string } {
  const src = new Map(card.sources.map((s) => [s.id, s]));
  return {
    system: `אתה בודק עובדות. לכל משפט רשומות הטענות שהוא נשען עליהן, ולכל טענה ציטוט מהמקור.
סמן בעיה אם: המשפט אומר יותר מהציטוט, הושמטה הסתייגות שמשנה את המשמעות, מספר שונה, קבוצת הנבדקים הוסתרה, או שמשפט עובדתי חסר טענה.
אם askFirst לא ריק, חייב להיות בטקסט משפט שאומר למי שברשימה לשאול איש מקצוע קודם. חסר? זו בעיה.
משפט שרק מפנה לאיש מקצוע מבוסס על askFirst ולא צריך ציטוט. מותר לו להיות רחב יותר מהמקור, כי זה הצד הזהיר. הסיבה שנכתבת לידו כן צריכה ציטוט.
studies: התקציר המלא של כל מחקר. פרט שמופיע בו (מי נבדק, כמה זמן, למה השוו) מבוסס גם אם הוא לא בתוך הציטוט.
אל תשתמש בידע כללי: מה שלא בציטוטים ולא בתקצירים אינו מבוסס.
עבור על המשפטים אחד אחד. לכל משפט שיש לו claims השווה לציטוט: מי נבדק, למה השוו, מתי ולכמה זמן, וכמה חזק מותר לומר. קרא גם שאלות והסברים, ושים לב למילה אחת שהופכת את המשמעות.
מחקר על קבוצה מסוימת (למשל רק נשים צעירות) שמוצג כאילו הוא על כולם: gap הוא who. מחקר שבדק רק קבוצה אחת לא מראה שהיא שונה מאחרים: משפט שאומר "אצלם זה עובד פחות" הוא meaning. מספיק שהקבוצה תוזכר פעם אחת באותו חלק (body, script או summary).
${REPLY}
הוסף ל-JSON גם checked, עם שורה לכל משפט שיש לו claims: {"where":"","studied":"מי נבדק ומה הושווה למה, לפי המקור","says":"על מי המשפט מדבר ומה הוא טוען","gap":"none|more|caveat|number|who|meaning"}. מלא קודם studied ו-says, עד 12 מילים כל אחד, ורק אז השווה ביניהם וקבע gap. ניסוח זהיר לא מתקן מסקנה שהמחקר לא בדק.`,
    user: JSON.stringify({
      askFirst: card.askFirst,
      claims: card.claims.map((c) => ({ id: c.id, text: c.text, strength: c.strength, caveat: c.caveat, quotes: c.evidence.map((e) => ({ quote: e.quote, from: `${src.get(e.sourceId)?.by}, ${src.get(e.sourceId)?.year}` })) })),
      studies: abstractsOf(card),
      sentences: [...textsOf(d)].map(({ where, text, claims }) => ({ where, text, claims })),
    }),
  };
}

export function clarityPrompt(d: LessonDraft, about?: string): { system: string; user: string } {
  return {
    system: `אתה עורך לשון של שיעורי הרגלים בעברית, לקהל רחב.${about ? ` רקע שהקוראים כבר מכירים: ${about}` : ''} סמן בעיה אם: מילה לא מוכרת בלי הסבר, משפט ארוך או מסורבל, עברית מתורגמת, הטפה, אשמה או לחץ, משימה שלא ברור איך לבצע, או שאלה שיש לה יותר מתשובה נכונה אחת. שם פרטי של דמות בשאלה הוא תקין. התיקון חייב להיות שונה ממה שכבר כתוב.
אל תבדוק עובדות. ${REPLY}`,
    user: JSON.stringify({ ...d }),
  };
}

/** Only wording remarks can be dropped here. A remark about facts always reaches the judge. */
function read(by: Remark['by'], raw: string, d: LessonDraft): Said | null {
  const v = readJson(raw) as { ok?: unknown; issues?: unknown } | null;
  if (!v || typeof v.ok !== 'boolean' || !Array.isArray(v.issues)) return null;
  const all = (v.issues as Array<Record<string, unknown> | null>)
    .filter((i) => typeof i?.problem === 'string')
    .map((i): Remark => ({ by, where: placeOf(String(i!.where ?? '')), problem: String(i!.problem), fix: String(i!.fix ?? ''), quote: typeof i!.quote === 'string' ? i!.quote : '' }));
  // "ok" next to a list of problems is not ok, and "not ok" must say why
  if (!v.ok && !all.length) return { remarks: [{ by, where: '', problem: 'נפסל בלי הסבר', fix: '', quote: '', final: true }], cleared: [] };
  const drop = (r: Remark) => r.by === 'clarity' && (fixesNothing(r) || quotesNothing(r, d));
  return {
    remarks: all.filter((r) => !drop(r)),
    cleared: all.filter(drop).map((r) => ({ where: r.where, message: remarkText(r), why: fixesNothing(r) ? 'התיקון לא משנה דבר' : 'המילים שצוטטו לא מופיעות בטיוטה' })),
  };
}

/**
 * The fact checker's answer counts only if it says something about every cited sentence.
 * A gap it noted without a remark becomes a remark.
 */
function readGrounding(raw: string, d: LessonDraft): Said | null {
  const rows = (readJson(raw) as { checked?: unknown } | null)?.checked;
  if (!Array.isArray(rows)) return null;
  const gaps = new Map((rows as Array<{ where?: unknown; gap?: unknown } | null>).map((r) => [String(r?.where ?? ''), String(r?.gap ?? '')]));
  const cited = citedIn(d);
  if (cited.some((w) => gaps.get(w) !== 'none' && !GAPS[gaps.get(w) ?? ''])) return null;
  const doubted = cited.filter((w) => gaps.get(w) !== 'none');
  const said = read('grounding', raw, d);
  if (!said) return null;
  const silent = doubted.filter((w) => !said.remarks.some((i) => i.where.includes(w)))
    .map((w): Remark => ({ by: 'grounding', where: w, problem: GAPS[gaps.get(w)!]!, fix: '', quote: '' }));
  return { ...said, remarks: [...said.remarks, ...silent] };
}

export type ReviewResult = { ok: boolean; issues: Issue[]; calls: number; judged: boolean; /** Remarks that were found to be wrong, and why. Shown to a person, never sent to the writer. */ cleared: Cleared[] };

/** Two independent reviewers. Whatever they raise goes through the filter, and only what stands holds the draft. */
export async function reviewDraft(d: LessonDraft, card: EvidenceCard, ask: Ask, about?: string, clean?: Set<string>): Promise<ReviewResult> {
  let calls = 0;
  const run = async (role: Remark['by'], p: { system: string; user: string }): Promise<Said> => {
    for (let i = 0; i < 2; i++) {
      calls++;
      const raw = await ask(role, p).catch(() => '');
      const said = role === 'grounding' ? readGrounding(raw, d) : read(role, raw, d);
      if (said) return said;
    }
    return { remarks: [{ by: role, where: role, problem: 'הבודק לא החזיר תשובה תקינה', fix: '', quote: '', final: true }], cleared: [] };
  };
  const facts = async (): Promise<Said> => {
    if (!card.facts) return run('grounding', groundingPrompt(d, card));
    const leaks = await findLeaks(d, card, ask, clean);
    calls += leaks.calls;
    return { remarks: leaks.remarks, cleared: [] };
  };
  const [grounding, clarity] = await Promise.all([facts(), run('clarity', clarityPrompt(d, about))]);
  const out = await filterRemarks([...grounding.remarks, ...clarity.remarks], d, card, ask);
  return {
    ok: !out.kept.length,
    issues: out.kept.map((r) => ({ code: 'review', where: r.where, message: remarkText(r) })),
    calls: calls + out.calls,
    judged: out.calls > 0,
    cleared: [...grounding.cleared, ...clarity.cleared, ...out.cleared],
  };
}
