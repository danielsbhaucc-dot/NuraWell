/**
 * 🗣️ Almog's human voice for the few messages that are still written from code (no LLM in the loop).
 *
 * A real coach never sends the same sentence twice, uses the person's name now and then, and gets Hebrew gender
 * right. Pure helpers: the variant is picked from a seed (user + day), so two users / two days differ while a
 * retry of the same send stays identical.
 */

export type HumanGender = 'female' | 'male' | null;

export function normalizeGender(g: unknown): HumanGender {
  return g === 'female' ? 'female' : g === 'male' ? 'male' : null;
}

/** Hebrew gender form. Unknown → the neutral form when given, else masculine (Hebrew default). */
export function gendered(g: HumanGender, male: string, female: string, neutral?: string): string {
  if (g === 'female') return female;
  if (g === 'male') return male;
  return neutral ?? male;
}

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pickVariant<T>(variants: readonly T[], seed: string): T {
  return variants[hash(seed) % variants.length]!;
}

/** "דני, " about half the time (by seed) — a person doesn't open every text with your name. */
function maybeName(firstName: string | null, seed: string): string {
  const n = (firstName ?? '').trim();
  if (!n || n === 'שם' || n === 'חבר') return '';
  return hash(`${seed}|name`) % 2 === 0 ? `${n}, ` : '';
}

/**
 * The message after Almog moved a task one step on the ladder by himself (daily monitor).
 * First person, specific (names the task), no lecture, one soft way back.
 */
export function ladderChangeMessage(p: {
  firstName: string | null;
  gender: HumanGender;
  taskTitle: string;
  direction: 'easier' | 'harder';
  seed: string;
}): string {
  const g = p.gender;
  const t = `"${p.taskTitle}"`;
  const name = maybeName(p.firstName, p.seed);
  const easier = [
    `${name}הימים האחרונים היו עמוסים אצלך, אז שיניתי לבינתיים ל${t}. קטן, אבל עדיף ממשהו שלא קורה 🙂`,
    `${name}זה נתקע קצת בימים האחרונים, אז הורדתי את הרף ל${t}. נתחיל מזה ונבנה בחזרה.`,
    `${name}עשיתי לך את זה יותר קל לכמה ימים: ${t}. ${gendered(g, 'תגיד', 'תגידי', 'תכתבו')} לי איך זה מרגיש.`,
    `${name}לא חייב להיות מושלם. שיניתי ל${t} — משהו שאפשר לעשות גם ביום עמוס.`,
  ];
  const harder = [
    `${name}${gendered(g, 'אתה סוחב את זה', 'את סוחבת את זה', 'זה הולך')} כבר כמה ימים יפה, אז העליתי קצת: ${t}. כבד? ${gendered(g, 'תגיד', 'תגידי', 'תכתבו')} ונחזור.`,
    `${name}זה כבר נהיה טבעי לך, אז העליתי צעד: ${t}. אני פה אם זה יותר מדי.`,
    `${name}איזה רצף 👏 העליתי את הרף ל${t}. ננסה?`,
  ];
  return pickVariant(p.direction === 'easier' ? easier : harder, p.seed);
}
