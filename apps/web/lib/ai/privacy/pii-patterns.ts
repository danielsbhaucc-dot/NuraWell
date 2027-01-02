/**
 * Structured PII detectors for the outbound guard (Hebrew + English).
 * Each detector returns spans; checksum/validity filters keep false positives (amounts, weights,
 * plan dates, food words) out. Names inside words are never touched ("נועה" ≠ "תנועה").
 */
export type PiiKind =
  | 'CARD' | 'IBAN' | 'IP' | 'PHONE' | 'ID' | 'PASSPORT' | 'BANK_ACCOUNT' | 'BIRTHDATE' | 'ADDRESS' | 'PERSON' | 'PLATE';

export const PII_KIND_PLACEHOLDER: Record<PiiKind, string> = {
  CARD: '[[USER_CARD]]',
  IBAN: '[[USER_IBAN]]',
  IP: '[[USER_IP]]',
  PHONE: '[[USER_PHONE]]',
  ID: '[[USER_ID]]',
  PASSPORT: '[[USER_PASSPORT]]',
  BANK_ACCOUNT: '[[USER_BANK_ACCOUNT]]',
  BIRTHDATE: '[[USER_BIRTHDATE]]',
  ADDRESS: '[[USER_ADDRESS]]',
  PERSON: '[[PERSON]]',
  PLATE: '[[USER_PLATE]]',
};

const H = '\\u05D0-\\u05EA';
import { EN_ALT, EN_NAMES, HE_ANY_ALT, HE_CLEAR_ALT, HE_SURNAME_ALT, isCallVerbTypo } from './name-lexicon';
const EN_NAME_SET = new Set<string>(EN_NAMES);
/** a name, optionally followed by a known surname ("דניאל כהן") */
const HE_FULL = (names: string) => `(?:${names})(?:\\s+(?:${HE_SURNAME_ALT}))?`;
const digits = (s: string) => s.replace(/\D/g, '');

export function luhnValid(num: string): boolean {
  const d = digits(num);
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i += 1) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

export function israeliIdValid(raw: string): boolean {
  const d = digits(raw);
  if (d.length < 5 || d.length > 9 || /^0+$/.test(d)) return false;
  const p = d.padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    let n = Number(p[i]) * ((i % 2) + 1);
    if (n > 9) n -= 9;
    sum += n;
  }
  return sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  if (s.startsWith('IL') && s.length !== 23) return false;
  const re = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const ch of re) m = (m * 10 + Number(ch)) % 97;
  return m === 1;
}

/** pick: which capture is the value, when a regex captures more than one thing (trigger word + name) */
type Det = { kind: PiiKind; re: RegExp; valid?: (m: string, groups: string[]) => boolean; group?: number; pick?: (caps: (string | undefined)[]) => string | undefined };

const NOT_DIGIT_BEFORE = '(?<![\\w.,/]|[0-9a-fA-F]-)';
const NOT_DIGIT_AFTER = '(?![\\w]|-[0-9a-fA-F])';
/** phone group separator: nothing, a space, or - / . with optional spaces ("052.123.4567", "050 - 123 - 4567") */
const PHONE_SEP = '(?:\\s?[-.]\\s?|\\s)?';

const BIRTH_YEAR_MAX = new Date().getFullYear() - 8;
const HE_MONTHS = 'ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר';
const EN_MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

const birthYearOk = (y: string) => {
  const n = Number(y);
  if (y.length === 2) return false; // 2-digit years are too ambiguous to call a birth date
  return n >= 1900 && n <= BIRTH_YEAR_MAX;
};

/** Words that follow naming phrases but are not names. */
const NOT_A_NAME = new Set(['לי', 'לו', 'לה', 'להם', 'לך', 'זה', 'את', 'אותו', 'אותה', 'הוא', 'היא', 'כך', 'ככה', 'the', 'a', 'an', 'not', 'just']);

/** Common words after a kinship term that are not names ("אשתי אמרה", "הבן שלי אוהב"). */
const KIN_NOT_NAME = new Set(['אמרה','אמר','אוהב','אוהבת','רוצה','חושב','חושבת','גם','לא','כן','היא','הוא','עושה','מבשל','מבשלת','שואל','שואלת','תמיד','עכשיו','קנתה','קנה','אומרת','אומר','בבית','מאוד','יותר','פחות','עובד','עובדת','הייתה','היה','ואני','ממש','כבר','עדיין','צוחק','צוחקת','מכינה','מכין','שלי','שלו','שלה','ילד','ילדה','קטן','קטנה','גדול','גדולה','בן','בת','מתלוננת','מתלונן','אכלה','אכל','מעודדת','מעודד','תומכת','תומך','לא']);

export const DETECTORS: Det[] = [
  // credit cards (Luhn) — before phones/ids so their digits are not split
  { kind: 'CARD', re: new RegExp(`${NOT_DIGIT_BEFORE}(?:\\d[ -]?){12,18}\\d${NOT_DIGIT_AFTER}`, 'g'), valid: (m) => luhnValid(m) },
  // card by keyword even if checksum fails (typos still identify the account)
  { kind: 'CARD', re: /(?:כרטיס(?:\s+(?:אשראי|חיוב|דיירקט))?|אשראי|ויזה|card(?:\s+number)?|visa|mastercard|amex)\s*[:#]?\s*((?:\d[ -]?){12,18}\d)(?!\d)/gi, group: 1 },
  // IBAN (mod-97); IL = 23 chars
  { kind: 'IBAN', re: /\b[A-Za-z]{2}\d{2}(?:[ -]?[A-Za-z0-9]{2,4}){3,8}\b/g, valid: (m) => ibanValid(m) },
  // IPv4 (valid octets) / IPv6 (full or compressed with ≥3 groups)
  { kind: 'IP', re: /(?<!(?:version|גרס[הת]|\bv)[^\d\n]{0,24})\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  { kind: 'IP', re: /\b(?:[0-9a-fA-F]{1,4}:){2,7}(?::?[0-9a-fA-F]{1,4}){1,7}\b/g, valid: (m) => (m.match(/:/g) ?? []).length >= 3 && /\d/.test(m) },
  // Israeli phones: mobile/landline/+972/972/(0X)/1-800/1-700; also generic international +CC…
  { kind: 'PHONE', re: new RegExp(`${NOT_DIGIT_BEFORE}(?:\\+?972[\\s-]?\\(?0?\\)?|\\(?0)(?:5\\d|7\\d|[23489])\\)?${PHONE_SEP}\\d{3}${PHONE_SEP}\\d{3,4}${NOT_DIGIT_AFTER}`, 'g') },
  { kind: 'PHONE', re: new RegExp(`${NOT_DIGIT_BEFORE}1[\\s-]?(?:800|700|599)[\\s-]?\\d{2,3}[\\s-]?\\d{3,4}${NOT_DIGIT_AFTER}`, 'g') },
  { kind: 'PHONE', re: new RegExp(`(?<![\\w+])\\+(?!972)[1-9]\\d{0,2}[\\s-]?(?:\\(?\\d{1,4}\\)?[\\s-]?){2,4}\\d{2,4}${NOT_DIGIT_AFTER}`, 'g'), valid: (m) => digits(m).length >= 8 && digits(m).length <= 15 },
  // Israeli ID: 9 digits (or 8+check with dash), checksum-validated
  { kind: 'ID', re: new RegExp(`${NOT_DIGIT_BEFORE}\\d{8}-?\\d${NOT_DIGIT_AFTER}`, 'g'), valid: (m) => israeliIdValid(m) },
  // ID by keyword even when shorter (ת"ז 1234567-8)
  { kind: 'ID', re: new RegExp(`(?:ת[."״']?ז|תעודת זהות|זהות|ת\\.ז\\.|\\bID\\b)\\s*[:#]?\\s*(\\d(?:[ \\-]?\\d){4,8})(?!\\d)`, 'gi'), group: 1, valid: (_m, g) => israeliIdValid(digits(g[0])) },
  // passports by keyword
  { kind: 'PASSPORT', re: /(?:דרכון|passport)(?:\s*(?:מספר|מס['׳]?|no\.?|number|#))?\s*[:#]?\s*([A-Za-z]{0,2}\d{6,9})\b/gi, group: 1 },
  // bank account by keyword (חשבון/ח-ן/account/סניף)
  { kind: 'BANK_ACCOUNT', re: new RegExp(`(?:מספר חשבון|חשבון(?: בנק)?|ח[-"״']ן|account(?: number| no\\.?)?|acct\\.?)\\s*[:#]?\\s*(\\d{2,4}[\\s/-]?\\d{3,4}[\\s/-]?\\d{2,9}|\\d{5,12})${NOT_DIGIT_AFTER}`, 'gi'), group: 1, valid: (_m, g) => digits(g[0]).length >= 5 },
  // exact birth-like dates (full date with a year ≤ now-8): 12/03/1985, 12.3.1985, 1985-03-12, 12 במרץ 1985, March 12, 1985
  { kind: 'BIRTHDATE', re: new RegExp(`${NOT_DIGIT_BEFORE}(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})${NOT_DIGIT_AFTER}`, 'g'), valid: (_m, g) => Number(g[0]) <= 31 && Number(g[1]) <= 12 && birthYearOk(g[2]) },
  { kind: 'BIRTHDATE', re: new RegExp(`${NOT_DIGIT_BEFORE}(\\d{4})-(\\d{1,2})-(\\d{1,2})${NOT_DIGIT_AFTER}`, 'g'), valid: (_m, g) => birthYearOk(g[0]) && Number(g[1]) <= 12 },
  { kind: 'BIRTHDATE', re: new RegExp(`${NOT_DIGIT_BEFORE}\\d{1,2}\\s+(?:ב|ל)?(?:${HE_MONTHS}),?\\s+(\\d{4})${NOT_DIGIT_AFTER}`, 'g'), valid: (_m, g) => birthYearOk(g[0]) },
  { kind: 'BIRTHDATE', re: new RegExp(`\\b(?:(?:${EN_MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+(\\d{4})|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${EN_MONTHS})\\.?,?\\s+(\\d{4}))\\b`, 'gi'), valid: (_m, g) => birthYearOk(g[0] ?? g[1]) },
  // street addresses: Hebrew street keyword + name + number; English number + name + suffix
  { kind: 'ADDRESS', re: new RegExp(`(?:רחוב|רח['׳]|שדרות|שד['׳]|דרך|סמטת|סמ['׳]|כיכר|ככר)\\s+[${H}"״'׳\\-]+(?:\\s+[${H}"״'׳\\-]+){0,3}\\s+\\d{1,4}[א-ת]?(?:\\s*(?:\\/|דירה|ד['׳])\\s*\\d{1,4})?(?:\\s*,\\s*[${H}\\-]+(?:\\s+[${H}\\-]+){0,2})?`, 'g') },
  { kind: 'ADDRESS', re: /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,3}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Ln|Lane|Dr|Drive|Way|Ct|Court)\b\.?/g },
  // delivery address without "רחוב": "תשלחו לבן יהודה 30 תל אביב", "להביא לביאליק 4, רמת גן"
  {
    kind: 'ADDRESS',
    re: new RegExp(`(?:^|[^${H}])(?:תשלח(?:ו|י)?|שלח(?:ו|י)?|לשלוח|משלוח|תביא(?:ו|י)?|להביא|תגיע(?:ו|י)?|להגיע|לאסוף)\\s+(?:ל|אל\\s+|עד\\s+)([${H}"״'׳\\-]{2,}(?:\\s+[${H}"״'׳\\-]{2,}){0,2}\\s+\\d{1,4}(?!\\s*(?:שנים|שנה|חודשים|חודש|ימים|שבועות|דקות|שעות|אנשים))[א-ת]?(?:\\s*(?:\\/|דירה|ד['׳])\\s*\\d{1,4})?(?:\\s*,?\\s*[${H}\\-]{2,}(?:\\s+[${H}\\-]{2,})?)?)`, 'g'),
    group: 1,
  },
  // relatives named after a kinship word: "אשתי מיכל", "הבן שלי יואב", "אמא שלי רחל", "my wife Sarah"
  {
    kind: 'PERSON',
    re: new RegExp(`(?:^|[^${H}])(?:ו|ש|ל|ה)?(?:אשתי|בעלי|בת\\s+הזוג\\s+שלי|בן\\s+הזוג\\s+שלי|החבר(?:ה)?\\s+שלי|(?:ה)?(?:בן|בת|אמא|אבא|אח|אחות|סבא|סבתא|דוד|דודה|חבר|חברה)\\s+שלי|בתי|אמי|אחותי|סבתי)\\s*,?\\s+([${H}]{2,})(?![${H}])|\\bmy\\s+(?:wife|husband|son|daughter|mother|father|mom|dad|brother|sister|partner|boyfriend|girlfriend)\\s*,?\\s+([A-Z][a-z]+)\\b`, 'g'),
    group: 1,
    valid: (_m, g) => {
      const v = (g[0] ?? '').trim();
      return v.length >= 2 && !NOT_A_NAME.has(v) && !KIN_NOT_NAME.has(v);
    },
  },
  // Israeli license plates by keyword (רכב/לוחית/מספר רישוי + 7–8 digits)
  { kind: 'PLATE', re: /(?:לוחית(?:\s+רישוי)?|מספר\s+רישוי|מס['׳]?\s+רכב|מספר\s+(?:ה)?רכב|license\s+plate|plate)\s*[:#]?\s*(\d{2,3}-?\d{2,3}-?\d{2,3})/gi, group: 1, valid: (_m, g) => [7, 8].includes(digits(g[0]).length) },
  // names the user introduces explicitly: "קוראים לי X", "שמי X", "בשם X", "קוראים לו/לה X", "my name is X", "named X"
  {
    kind: 'PERSON',
    re: new RegExp(`(?:(?:^|[^${H}])(?:קוראים\\s+(?:לי|לו|לה)|(?:שמי|שמו|שמה)(?=\\s*(?::|הוא|היא))\\s*(?:הוא|היא)?|בשם|השם\\s+(?:שלי|שלו|שלה)\\s+(?:הוא|היא)?)\\s*[:\\-]?\\s+([${H}]{2,}(?:\\s+[${H}]{2,})?))|\\b(?:my name is|i am called|named|called)\\s+([A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?)`, 'gi'),
    group: 1,
    valid: (_m, g) => {
      const v = (g[0] ?? g[1] ?? '').trim();
      return v.length >= 2 && !NOT_A_NAME.has(v.split(/\s+/)[0].toLowerCase());
    },
  },
  // "שמי דניאל", "השם שלי זה דניאל" (no colon / "הוא" needed)
  {
    kind: 'PERSON',
    re: new RegExp(`(?:^|[^${H}])(?:(?:שמי|שמו|שמה)\\s+(?:זה\\s+|הוא\\s+|היא\\s+)?(${HE_FULL(HE_ANY_ALT)})|השם\\s+(?:שלי|שלו|שלה)\\s+(?:זה\\s+|הוא\\s+|היא\\s+)?([${H}]{2,}(?:\\s+(?:${HE_SURNAME_ALT}))?))(?![${H}])`, 'g'),
    group: 1,
    valid: (_m, g) => !NOT_A_NAME.has((g[0] ?? '').split(/\s+/)[0] ?? '') && !KIN_NOT_NAME.has((g[0] ?? '').split(/\s+/)[0] ?? ''),
  },
  // typo in the naming verb: "קואעים לי דניאל", "קורים לי", "קוראם לו"
  {
    kind: 'PERSON',
    re: new RegExp(`(?:^|[^${H}])([${H}]{4,8})\\s+(?:לי|לו|לה)\\s*[:\\-]?\\s+([${H}]{2,}(?:\\s+(?:${HE_SURNAME_ALT}))?)(?![${H}])`, 'g'),
    valid: (_m, g) => isCallVerbTypo(g[0] ?? '') && !NOT_A_NAME.has((g[1] ?? '').split(/\s+/)[0] ?? ''),
    pick: (c) => c[1],
  },
  // the verb dropped altogether: "לי דניאל" / "ולי דניאל" at the start of a message or sentence (known names only)
  {
    kind: 'PERSON',
    re: new RegExp(`(?:^|[.!?,;:\\n]\\s*)ו?לי\\s+(${HE_FULL(HE_ANY_ALT)})(?![${H}])`, 'g'),
    group: 1,
  },
  // clear first names anywhere, also with ו/ל ("ודניאל", "לדניאל"); words that are also names wait for a context above
  {
    kind: 'PERSON',
    re: new RegExp(`(?<![${H}])(?:ו?ל|ו)?(${HE_FULL(HE_CLEAR_ALT)})(?![${H}])`, 'g'),
    group: 1,
  },
  // more relatives and people around the user, incl. common misspellings ("אישתי", "הבוס שלי", "חמותי")
  {
    kind: 'PERSON',
    re: new RegExp(`(?:^|[^${H}])(?:ו|ש|ל|ה)?(?:אשתיי|אישתיי|אישתי|האישה\\s+שלי|הבעל\\s+שלי|אחי|אחיי|גיסי|גיסתי|חמי|חמותי|חותני|חותנתי|נכדי|נכדתי|(?:ה)?(?:בוס|מנהל|מנהלת|שכן|שכנה|ילד|ילדה|נכד|נכדה|קולגה|מאמן|מאמנת|מטפל|מטפלת|פסיכולוג|פסיכולוגית|רופא|רופאה|דיאטנית|דיאטן|בן\\s+דוד|בת\\s+דודה|חבר\\s+הכי\\s+טוב|חברה\\s+הכי\\s+טובה)\\s+שלי|עמית(?:ה)?\\s+לעבודה)\\s*,?\\s+([${H}]{2,})(?![${H}])`, 'g'),
    group: 1,
    valid: (_m, g) => {
      const candidate = (g[0] ?? '').trim();
      return candidate.length >= 2 && !NOT_A_NAME.has(candidate) && !KIN_NOT_NAME.has(candidate);
    },
  },
  // English, any case: "my name is daniel", "call me dan", "my friend sarah"; "i'm / im / this is" only with a known name
  {
    kind: 'PERSON',
    re: /\b(?:my\s+(?:name|nmae|naem|nam|nme)\s+is|my\s+name's|name's|call\s+me|i'?m\s+called|my\s+(?:friend|boss|coworker|colleague|neighbou?r|cousin|grandma|grandpa|aunt|uncle|wife|husband|son|daughter|brother|sister|partner|mom|dad|mother|father|therapist|coach))\s*,?\s+([a-z]{2,})\b/gi,
    group: 1,
    valid: (_m, g) => !NOT_A_NAME.has((g[0] ?? '').toLowerCase()) && !/^(?:is|was|said|says|and|but|who|that|very|really|so|too)$/i.test(g[0] ?? ''),
  },
  {
    kind: 'PERSON',
    re: new RegExp(`\\b(?:i'?m|i\\s+am|this\\s+is|it'?s)\\s+(${EN_ALT})\\b`, 'gi'),
    group: 1,
    valid: (_m, g) => EN_NAME_SET.has((g[0] ?? '').toLowerCase()),
  },
  // "אני רותם, בת 29": a lexicon name (also word-like ones) introduced with age
  {
    kind: 'PERSON',
    re: new RegExp(`(?:^|[^${H}])(?:ו|ש)?אני\\s+(${HE_ANY_ALT})\\s*,?\\s*(?:ו)?(?:בן|בת)\\s+\\d{1,2}(?!\\d)`, 'g'),
    group: 1,
  },
  // address without the word "רחוב": "גר בהרצל 12", "הכתובת שלי היא ביאליק 4 דירה 3, רמת גן", "i live at 12 Oak St"
  {
    kind: 'ADDRESS',
    re: new RegExp(`(?:^|[^${H}])(?:גר|גרה|גרים|גרות|מתגורר|מתגוררת|מתגוררים|הכתובת\\s+(?:שלי|שלנו|שלו|שלה)(?:\\s+(?:היא|זה))?|כתובת(?:\\s+(?:מגורים|למשלוח))?)\\s*[:\\-]?\\s*(?:ברחוב\\s+|ברח['׳]\\s*)?(?!(?:ב|ל)?(?:עם|פה|כאן|שם|לבד|עוד|כבר|איתם|איתה|איתו|ליד|קרוב|בערך|רק|כמעט|מעל|מתחת)\\s)([${H}"״'׳\\-]{2,}(?:\\s+[${H}"״'׳\\-]{2,}){0,2}\\s+\\d{1,4}(?!\\s*(?:שנים|שנה|חודשים|חודש|ימים|שבועות|שותפים|שותפות|ילדים|אנשים|דקות|שעות|קומות|חדרים))[א-ת]?(?:\\s*(?:\\/|דירה|ד['׳])\\s*\\d{1,4})?(?:\\s*,\\s*[${H}\\-]{2,}(?:\\s+[${H}\\-]{2,})?)?)`, 'g'),
    group: 1,
  },
  { kind: 'ADDRESS', re: /\b(?:i\s+live\s+(?:at|on)|my\s+address\s+is|address:)\s+(\d{1,5}\s+[A-Za-z]+(?:\s+[A-Za-z]+){0,3})/gi, group: 1 },
];

/** Applies all detectors; `onMatch` returns the placeholder for a detected value. */
export function applyPiiDetectors(text: string, onMatch: (value: string, kind: PiiKind) => string): string {
  let out = text;
  for (const d of DETECTORS) {
    d.re.lastIndex = 0;
    const nCaps = (new RegExp(`${d.re.source}|`).exec('')?.length ?? 1) - 1;
    out = out.replace(d.re, (...args: unknown[]) => {
      const m = args[0] as string;
      const caps = args.slice(1, 1 + nCaps) as (string | undefined)[];
      if (m.includes('[[')) return m;
      if (d.valid && !d.valid(m, caps.filter((c): c is string => typeof c === 'string'))) return m;
      if (d.group || d.pick) {
        const val = (d.pick ? d.pick(caps) : caps.find((c): c is string => typeof c === 'string' && c.trim().length > 0))?.trim();
        if (!val) return m;
        const idx = m.lastIndexOf(val);
        return m.slice(0, idx) + onMatch(val, d.kind) + m.slice(idx + val.length);
      }
      const lead = m.match(/^\s*/)?.[0] ?? '';
      return lead + onMatch(m.trim(), d.kind);
    });
  }
  return out;
}
