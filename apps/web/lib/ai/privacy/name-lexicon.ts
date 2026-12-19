/**
 * First names (and common surnames) for the outbound PII guard.
 *
 * CLEAR names are almost never ordinary words, so they are masked anywhere ("דניאל אמר לי…").
 * SOFT names are also everyday words (תמר = date, אור = light, שחר = dawn), so they are masked
 * only after a naming phrase ("קוראים לי", "שמי", "אני", "my name is") or a kinship word.
 */
export const HE_NAMES_CLEAR = [
  'דניאל', 'דני', 'יוסי', 'יוסף', 'משה', 'אברהם', 'יצחק', 'יעקב', 'שמואל', 'מיכאל', 'אליהו', 'אהרון', 'בנימין', 'יהודה', 'נתנאל',
  'איתי', 'עידו', 'יונתן', 'יהונתן', 'אריאל', 'אסף', 'יואב', 'רועי', 'אורי', 'אוריאל', 'ליאור', 'ליאורה', 'אלעד', 'אליאור', 'נדב', 'הראל',
  'אהוד', 'בועז', 'גלעד', 'חגי', 'ינון', 'לירון', 'מתניה', 'נחום', 'עזרא', 'צחי', 'קובי', 'רפאל', 'שגיא', 'שלומי', 'תומר', 'אביטל',
  'אבישי', 'אוהד', 'אילן', 'אסי', 'דביר', 'ולדימיר', 'טליה', 'יאיר', 'ירון', 'מרדכי', 'ניר', 'עמרי', 'פנחס', 'שמעון', 'יגאל',
  'נועה', 'יעל', 'רחל', 'לאה', 'רבקה', 'אסתר', 'נעמה', 'מאיה', 'תמרה', 'אביגיל', 'הילה', 'הילי', 'שירן', 'אורית', 'אורלי',
  'סיגל', 'רונית', 'דנה', 'דנית', 'גלית', 'ענבל', 'ליאת', 'לימור', 'מירב', 'מיטל', 'נטע', 'אדוה', 'אילנית', 'בתיה', 'זהבה', 'יפית',
  'כרמית', 'לילך', 'נאוה', 'סיוון', 'עינב', 'פזית', 'ציפי', 'רינה', 'שולמית', 'שלומית', 'תהילה', 'אולגה', 'ויקטוריה', 'יוליה', 'נטליה',
  'סבטלנה', 'איילת', 'אפרת', 'בת-אל', 'בתאל', 'גאיה', 'מוריה', 'יסמין', 'קורל', 'אוריה', 'פולינה', 'מרינה', 'אלינה', 'מוחמד', 'אחמד',
  'חסן', 'חוסיין', 'יוסוף', 'עומאר', 'מחמוד', 'פאטמה', 'עאישה', 'ראניה', 'סמיר',
] as const;

/** names that are also everyday Hebrew words (יום שני, חיים, אלי, טובה, אדם): masked only in a naming / kinship context */
export const HE_NAMES_SOFT = [
  'אור', 'חן', 'טל', 'גיל', 'רון', 'שחר', 'תמר', 'שירה', 'ים', 'בר', 'פז', 'עוז', 'נוי', 'רותם', 'אורן', 'יונה', 'צביה', 'שושנה', 'אילנה',
  'גפן', 'ענת', 'שלום', 'ברכה', 'שמחה', 'עופר', 'ערן', 'רן', 'יהב', 'אגם', 'שגב', 'נחמה', 'אביבה', 'אלון', 'ארבל', 'דפנה', 'הדס', 'כנרת',
  'ניצן', 'סתיו', 'שני', 'תום', 'לי', 'אליה', 'נועם', 'דוד', 'אלי', 'בני', 'חיים', 'נתן', 'איתן', 'עומר', 'אמיר', 'מתן', 'עמית', 'אביב',
  'יובל', 'גיא', 'שי', 'עדי', 'מאור', 'אופיר', 'עוז', 'אייל', 'ארז', 'דור', 'זיו', 'טום', 'כפיר', 'מור', 'אבי', 'אדם', 'אושר', 'ברק',
  'גדי', 'הדר', 'זאב', 'לביא', 'מאיר', 'סהר', 'צבי', 'רז', 'מיכל', 'מרים', 'רות', 'קרן', 'עדן', 'גילה', 'דליה', 'ורד', 'חוה', 'טובה',
  'מלכה', 'אלה', 'אנה', 'ספיר', 'יהל', 'אלמה', 'דקל', 'הודיה', 'הלל', 'זוהר', 'ליה', 'ליבי', 'נגה', 'עלמה', 'רוני', 'שקד', 'תאיר', 'אדל',
  'נוי', 'מעיין', 'דבורה', 'חנן', 'עלי', 'נור', 'כרים', 'חן-לי', 'שרה', 'חנה', 'אתי', 'שאול', 'שלמה', 'מנחם',
] as const;

export const EN_NAMES = [
  'daniel', 'dan', 'danny', 'david', 'michael', 'mike', 'john', 'james', 'robert', 'william', 'joseph', 'thomas', 'charles', 'chris', 'christopher',
  'matthew', 'anthony', 'mark', 'paul', 'steven', 'andrew', 'josh', 'joshua', 'kevin', 'brian', 'george', 'edward', 'ryan', 'jacob', 'jake',
  'nick', 'nicholas', 'eric', 'jonathan', 'stephen', 'larry', 'justin', 'scott', 'brandon', 'benjamin', 'ben', 'samuel', 'sam', 'alex',
  'alexander', 'patrick', 'jack', 'dennis', 'tyler', 'aaron', 'adam', 'nathan', 'henry', 'zach', 'peter', 'kyle', 'noah', 'ethan', 'jeremy',
  'liam', 'lucas', 'oliver', 'leo', 'max', 'tom', 'tim', 'jason', 'jeff', 'gary', 'ron', 'ari', 'eli', 'yossi', 'moshe', 'avi', 'itai', 'omer',
  'yoni', 'noam', 'amit', 'guy', 'roy', 'ido', 'tal', 'or', 'mary', 'patricia', 'jennifer', 'linda', 'elizabeth', 'liz', 'barbara', 'susan',
  'jessica', 'sarah', 'sara', 'karen', 'nancy', 'lisa', 'betty', 'margaret', 'sandra', 'ashley', 'kim', 'kimberly', 'emily', 'donna', 'michelle',
  'carol', 'amanda', 'melissa', 'deborah', 'stephanie', 'rebecca', 'rachel', 'laura', 'sharon', 'cynthia', 'kathleen', 'amy', 'anna', 'emma',
  'olivia', 'sophia', 'mia', 'charlotte', 'amelia', 'ava', 'chloe', 'ella', 'grace', 'hannah', 'julia', 'katie', 'lily', 'lucy', 'maya',
  'natalie', 'noa', 'noah', 'yael', 'michal', 'shira', 'tamar', 'dana', 'maria', 'olga', 'natasha', 'tanya', 'yulia', 'anastasia',
] as const;

export const HE_SURNAMES = [
  'כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'דהן', 'אברהם', 'פרידמן', 'אזולאי', 'מלכה', 'חדד', 'גבאי', 'עמר', 'אוחיון', 'שפירא', 'בן דוד',
  'אשכנזי', 'קפלן', 'רוזנברג', 'גולדברג', 'שטרן', 'כץ', 'וייס', 'זילברמן', 'בירנבאום', 'אלמוג', 'יוסף', 'סעדה', 'טל', 'בן חיים', 'ישראלי',
  'נחום', 'אלון', 'ברק', 'גרוס', 'הלוי', 'סויסה', 'אטיאס', 'בוזגלו', 'אסולין', 'מימון', 'עזרא', 'שלום', 'פרלמן', 'ליבוביץ',
] as const;

/** Levenshtein distance, capped (cheap early exit) */
// skipcq: JS-0067 -- ES module export, not a global
export function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(cost);
      if (cost < rowMin) rowMin = cost;
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length] ?? cap + 1;
}

/** "קוראים" written with a typo / missing or swapped letter: "קואעים", "קורים", "קוראם", "קראים" */
// skipcq: JS-0067 -- ES module export, not a global
export function isCallVerbTypo(word: string): boolean {
  if (word.length < 4 || word.length > 8) return false;
  return ['קוראים', 'קורים', 'קוראין'].some((t) => editDistance(word, t, 2) <= 2);
}

const alt = (xs: readonly string[]) => [...new Set(xs)].sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')).join('|');
export const HE_CLEAR_ALT = alt(HE_NAMES_CLEAR);
export const HE_ANY_ALT = alt([...HE_NAMES_CLEAR, ...HE_NAMES_SOFT]);
export const EN_ALT = alt(EN_NAMES);
export const HE_SURNAME_ALT = alt(HE_SURNAMES);
