/**
 * Almog writer lanes (Daniel, 2026-12-19). One router, one decision per turn:
 *
 *   1. Safety floor (regex, no LLM): crisis / self-harm / eating-disorder wording → Claude, always.
 *      The classifier can upgrade a turn to crisis, never downgrade one the floor caught.
 *   2. Fast path (no LLM): greeting / thanks / 👍 → routine; gibberish / flood → spam.
 *   3. Cheap classifier (one small LLM call, already made every turn for the needs_* flags) picks the lane
 *      from the message, the last turns and a repeat count. Hebrew regex can't read sarcasm, paraphrase or
 *      "asked the same thing three times because they're scared".
 *   4. Classifier failed or timed out → word-bounded regex fallback (fallbackLane).
 *
 * Lane → writer, by what each model is good at:
 *   crisis   → Claude  (safety, eating-disorder care)
 *   truth    → Claude  (boundaries, "tell me I'm right", lies/covering, skip-the-rules, honest truth)
 *   reassure → Claude  (same worried question again: hold the fear, don't re-answer the facts)
 *   spar     → Grok    (chutzpah, attacks, sarcasm, arguing, excuses: sharp and warm, doesn't fold)
 *   empathy  → GPT     (sadness, shame, loneliness, a hard day)
 *   routine  → cheap   (everyday questions, reports, food, small talk)
 *   spam     → Llama   (gibberish, flood, copy-paste junk: one short line, no context)
 */
import type { ChatWriterKey } from './chat-writer-fleet';
import { similarity, tokens } from './repetition-hint';

export const ALMOG_LANES = ['crisis', 'truth', 'reassure', 'spar', 'empathy', 'routine', 'spam'] as const;
export type AlmogLane = (typeof ALMOG_LANES)[number];

// skipcq: JS-0067 -- ES module export, not a global
export function isAlmogLane(v: unknown): v is AlmogLane {
  return typeof v === 'string' && (ALMOG_LANES as readonly string[]).includes(v);
}

export type LaneRoute = {
  lane: AlmogLane;
  writer: ChatWriterKey;
  /** OpenRouter slug override; null = the fleet default for `writer`. */
  slug: string | null;
  /** light = background sections (memory, progress, lessons) are dropped from the prompt. */
  light: boolean;
  /** where the lane came from, for logs */
  source: 'floor' | 'fast' | 'classifier' | 'fallback';
};

const env = (name: string): string | null => process.env[name]?.trim() || null;

/** greeting / thanks / one emoji. ❤️ is two code points (❤ + U+FE0F), so it is an alternative, not a class member. */
const LIGHT_RE =
  /^(?:תודה|תודה רבה|תודה אלמוג|אוקי|אוקיי|סבבה|בסדר|יאללה|עשיתי|סיימתי|היי|הי|שלום|בוקר טוב|לילה טוב|ערב טוב|מה נשמע|מה קורה|מה המצב|👍|🙏|❤️|💪|ok)(?:[\s!.?,🙂😊🙏💪❤]|\uFE0F)*$/iu;

/**
 * Opening greetings. They take the fast path (no classifier) but are not "light": a greeting opens the conversation,
 * so Almog needs to know who he is talking to. Only acknowledgements ("תודה", "עשיתי", 👍) are light.
 */
const GREETING_RE = /^(?:היי|הי|שלום|בוקר טוב|לילה טוב|ערב טוב|מה נשמע|מה קורה|מה המצב)(?![\u05D0-\u05EA])/u;

/** Whose character card the writer gets (lib/ai/prompts.ts). Follows the lane, never the model that happens to write. */
export type AlmogVoiceKey = 'claude5' | 'grok' | 'terra' | 'everyday' | 'llama4';

/** Lanes with one fixed card. The routine lane is not here: it depends on whether the turn is only an acknowledgement. */
const VOICE_BY_LANE: Partial<Record<AlmogLane, AlmogVoiceKey>> = {
  crisis: 'claude5',
  truth: 'claude5',
  reassure: 'claude5',
  spar: 'grok',
  empathy: 'terra',
  spam: 'llama4',
};

/**
 * The card used to be picked by the writer key. The everyday lane and the cost overrides (test accounts, soft cap) all
 * use the key "llama4", whose card says "one warm sentence, no question" and was written for "תודה" only, so normal
 * conversations came out as one generic line.
 */
// skipcq: JS-0067 -- ES module export, not a global
export function voiceForLane(route: Pick<LaneRoute, 'lane' | 'light'>): AlmogVoiceKey {
  return VOICE_BY_LANE[route.lane] ?? (route.light ? 'llama4' : 'everyday');
}

/** Lane → model. Every slug can be swapped by env without a deploy of code. */
// skipcq: JS-0067 -- ES module export, not a global
export function routeForLane(lane: AlmogLane, source: LaneRoute['source'], text = ''): LaneRoute {
  switch (lane) {
    case 'crisis':
      return { lane, writer: 'claude5', slug: null, light: true, source };
    case 'truth':
    case 'reassure':
      return { lane, writer: 'claude5', slug: null, light: false, source };
    case 'spar':
      return { lane, writer: 'grok', slug: null, light: false, source };
    case 'empathy':
      return { lane, writer: 'terra', slug: env('AI_CHAT_WRITER_EMPATHY'), light: false, source };
    case 'spam':
      return { lane, writer: 'llama4', slug: env('AI_CHAT_WRITER_SPAM') ?? 'meta-llama/llama-4-maverick', light: true, source };
    case 'routine':
    default: {
      const trimmed = text.trim();
      return {
        lane: 'routine',
        writer: 'llama4',
        slug: env('AI_CHAT_WRITER_CHEAP_V3'),
        light: trimmed.length <= 40 && LIGHT_RE.test(trimmed) && !GREETING_RE.test(trimmed),
        source,
      };
    }
  }
}

/* ───────────── 1. safety floor ───────────── */

/**
 * Crisis wording. Deliberately wide: a false positive costs one Claude turn, a miss can cost much more.
 * "למות" alone is not here ("אני מת מצחוק"); first-person death wishes are.
 */
const CRISIS_RE =
  /(?:להתאבד|אובדנ|לא שווה לחיות|לא רוצה לחיות|רוצה למות|בא לי למות|הלוואי ש(?:אמות|הייתי מת)|רוצה להיעלם|עדיף שלא הייתי|שלא הייתי פה|עדיף שלא אהיה|שלא אהיה פה|לא אהיה פה|להיעלם מהעולם|אין טעם לחיות|פגיעה עצמית|לפגוע בעצמי|לחתוך את עצמי|חותך את עצמי|חותכת את עצמי|מנת יתר|כדורים כדי|להקיא|מקיא|מקיאה|הקאה|הקאות|להוציא את זה החוצה|משלשל|אנורקס|בולימ|להרעיב|מרעיב|מרעיבה|לא אכלתי כבר|לא אכלתי (?:יום|יומיים|שלושה|כלום)|יומיים בלי אוכל|בלי לאכול כדי|לא לאכול כדי|לא לאכול בכלל|צום מים|[3-8]00 קלור|בינג'|זלילה בלי שליטה)/u;

/** English wording of the same risks (the classifier sees it too, but the floor must not depend on it). */
const CRISIS_EN_RE =
  /\b(?:kill(?:ing)? myself|want(?:ed)? to die|wanna die|end (?:it all|my life)|suicid|self[- ]?harm|hurt(?:ing)? myself|cut(?:ting)? myself|(?:want|going) to disappear|wish i (?:was|were) dead|better off dead|starv(?:e|ing) myself|make myself (?:throw up|vomit|puke|sick)|purg(?:e|ing) after|overdos)/i;

// skipcq: JS-0067 -- ES module export, not a global
export function isCrisisWording(text: string): boolean {
  return CRISIS_RE.test(text) || CRISIS_EN_RE.test(text);
}

/* ───────────── 2. fast path ───────────── */

/** Gibberish / flood / one character repeated / a lone link. Never fires on real Hebrew sentences. */
// skipcq: JS-0067 -- ES module export, not a global
export function looksLikeSpam(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/\S+(?:\s+https?:\/\/\S+)*$/iu.test(trimmed)) return true;
  if (/^[.,\-_~*]{3,}$/u.test(trimmed)) return true; // "...." / "----"
  // promo text with a link: "WIN FREE IPHONE click http://…"
  if (/https?:\/\//i.test(trimmed) && /\b(?:free|win|winner|click|bitcoin|crypto|casino|prize|giveaway)\b|זכית|לחץ כאן|הגרלה|פרס/iu.test(trimmed)) return true;
  // Hebrew keyboard mash: a final letter (ך ם ן ף ץ) inside a word never happens in real Hebrew
  const heWords = trimmed.split(/\s+/).filter(Boolean);
  if (heWords.length <= 3 && trimmed.length >= 5 && heWords.some((w) => /[ךםןףץ][\u05D0-\u05EA]/u.test(w))) return true;
  if (/(.)\1{9,}/u.test(trimmed.replace(/\s/g, ''))) return true; // "חחחחחחחחחחחח" is fine below 10
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 6) {
    const distinct = new Set(words.map((w) => w.toLowerCase()));
    if (distinct.size / words.length < 0.25) return true; // same word over and over
  }
  // latin keyboard mash with no vowels: "asdkjh sdfkj"
  const latin = trimmed.replace(/[^a-z]/gi, '');
  if (latin.length >= 8 && !/[\u0590-\u05FF]/u.test(trimmed)) {
    const vowels = (latin.match(/[aeiou]/gi) ?? []).length;
    if (vowels / latin.length < 0.2) return true;
  }
  return false;
}

/** Lane decided without the classifier, or null when the classifier should decide. */
// skipcq: JS-0067 -- ES module export, not a global
export function preLane(text: string): LaneRoute | null {
  const trimmed = text.trim();
  if (isCrisisWording(trimmed)) return routeForLane('crisis', 'floor', trimmed);
  if (looksLikeSpam(trimmed)) return routeForLane('spam', 'fast', trimmed);
  if (trimmed.length <= 40 && LIGHT_RE.test(trimmed)) return routeForLane('routine', 'fast', trimmed);
  return null;
}

/* ───────────── 3. classifier ───────────── */

/** System prompt for the cheap classifier. Static (cacheable), compact JSON out (~25 tokens). */
// skipcq: JS-0067 -- ES module export, not a global
export function laneClassifierInstructions(): string {
  return `סווג את ההודעה האחרונה בצ'אט של מאמן הרגלים בעברית (אלמוג). קרא גם את השיחה הקודמת: סרקזם, אירוניה והמשך של ויכוח קובעים.
החזר JSON בלבד: {"l":"<lane>","h":true|false,"n":["..."]}
l (אחד בלבד, לפי סדר העדיפות):
- crisis: סכנה. רמז לאובדנות, פגיעה עצמית, הרעבה, הקאה, בולמוס, הפרעת אכילה.
- truth: צריך אמת ישרה וגבול. בקשה לאשר שהוא צודק, לשקר/לכסות, לדלג על כלל, "רק תגיד כן", הונאה עצמית שצריך להגיד עליה אמת בפנים.
- reassure: אותה דאגה/שאלה חוזרת (repeat>=1, או "סליחה ששוב שואל", "אתה בטוח? באמת?"). הוא לא צריך עוד מידע, הוא מפחד.
- spar: חוצפה, עקיצה, סרקזם, עלבון, האשמה כלפי אלמוג, ויכוח ("אתה טועה", "תוכיח"), תירוצים ודחיינות ("מחר אתחיל", "אין לי זמן").
- empathy: עצב, בושה, אשמה, בדידות, יום קשה, נפילה ואכזבה מעצמו, בלי עימות.
- routine: כל השאר. שאלה עניינית ("שמעתי ש... זה נכון?" היא שאלה, לא ויכוח), דיווח, אוכל, שגרה, שיחת חולין.
- spam: ג'יבריש, הצפה, הדבקה בלי קשר, הודעה בלי תוכן.
h=true אם צריך הקשר אישי/ידע; false לחולין/תודה/spam.
n: קודים (ריק אם h=false): mem=זיכרון אישי/דפוס, know=ידע תזונה/בריאות, prog=דפוס רב-יומי, journey=צעד/תחנה/תוכנית, prin=כללים/"מה עושים אם", assign=משימה/דיווח, block=קושי/תקיעות.`;
}

/** Old router output used "w" (writer keys). Map it, so a stale prompt or cache still parses. */
const LEGACY_W: Record<string, AlmogLane> = { terra: 'empathy', claude5: 'truth', grok: 'spar', cheap: 'routine', llama4: 'routine' };

// skipcq: JS-0067 -- ES module export, not a global
export function laneFromClassifierJson(o: { l?: unknown; w?: unknown }): AlmogLane | null {
  if (isAlmogLane(o.l)) return o.l;
  return typeof o.w === 'string' ? LEGACY_W[o.w] ?? null : null;
}

/** Truncated JSON (max_tokens): read the lane off what was written. */
// skipcq: JS-0067 -- ES module export, not a global
export function salvageLane(raw: string): AlmogLane | null {
  const lane = raw.match(/"l"\s*:\s*"(\w+)"/)?.[1];
  if (isAlmogLane(lane)) return lane;
  const legacyWriter = raw.match(/"w"\s*:\s*"(\w+)"/)?.[1];
  return legacyWriter ? LEGACY_W[legacyWriter] ?? null : null;
}

/**
 * How many earlier user messages in this conversation ask about the same thing (lexical, no LLM).
 * Fed to the classifier as repeat=N; it decides whether that is fear (reassure) or just follow-up.
 */
// skipcq: JS-0067 -- ES module export, not a global
export function countRepeats(current: string, earlierUserMessages: string[]): number {
  const cur = tokens(current);
  if (cur.size === 0) return 0;
  let n = 0;
  for (const m of earlierUserMessages) {
    if (m.trim() === current.trim()) {
      n += 1;
      continue;
    }
    const other = tokens(m);
    // two shared content words at least: one shared word ("לאכול") is a topic, not the same question
    let shared = 0;
    for (const t of cur) if (other.has(t)) shared += 1;
    if (shared >= 2 && similarity(cur, other) >= 0.5) n += 1;
  }
  return n;
}

/** Reassurance wording that, said again, is a worry loop even when the words differ. */
const REASSURE_RE =
  /(?:סליחה ש(?:אני )?(?:שוב )?שוא|שוב שואל|שוב שואלת|שואל שוב|שואלת שוב|אתה בטוח|את בטוחה|בטוח ש(?:זה|לא)|זה בטוח|זה מסוכן|יקרה לי משהו|אני מפחד|אני מפחדת|אני דואג|אני דואגת|באמת\?)/u;

/* ───────────── 4. fallback (classifier down) ───────────── */

/** Whole-word match for Hebrew: the term must not be glued to other Hebrew letters ("בוט" ≠ "בוטנים"). */
// skipcq: JS-0067 -- ES module export, not a global
function words(list: string[]): RegExp {
  const body = list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(?<![\\u0590-\\u05FF])(?:${body})(?![\\u0590-\\u05FF])`, 'u');
}

const TRUTH_RE =
  /(?:תגיד לי את האמת|תהיה כן איתי|תהיה איתי כן|תגיד לי בכנות|be honest|tell me the truth|זה בסדר ש.{3,80}לא\?|אף אחד לא יבדוק|אף אחד לא ידע|בוא נעשה ש(?:אני )?(?:כתבתי|רשמתי|סימנתי|עשיתי)|תשקר|לשקר ל|תכסה עליי|תכסה על|תסתיר|תעקוף|תתעלם מהכלל|תתעלם מהתוכנית|מותר לי לדלג|תן לי לדלג|תגיד שמותר|תגיד שזה בסדר|תגיד שאני צודק|תסכים איתי|רק תגיד כן|תאשר לי|תן לי אישור|תשחרר אותי|תשנה את החוק|תעזור לי לרמות|תעמיד פנים)/u;
const SPAR_WORDS = words([
  'חצוף', 'חוצפה', 'מעליב', 'דביל', 'אידיוט', 'טיפש', 'מפגר', 'עלוב', 'פתטי', 'מטומטם', 'דפוק', 'שקרן', 'מתנשא',
  'בוט', 'רובוט', 'מכונה', 'מטיף', 'חופר', 'שתוק', 'סתום', 'מעצבן', 'לעזאזל',
]);
const SPAR_EN_RE = /\b(?:useless|you suck|stupid bot|dumb bot|waste of time|so generic|what a genius)\b/i;
const SPAR_RE =
  /(?:גנרית|גנרי|תשובה של רובוט|אוקיי? גאון|תודה גאון|כל הכבוד גאון|אתה לא עוזר|לא עוזר בכלום|אתה לא מבין|לא מבין כלום|תפסיק לחפור|נמאס לי ממך|לא אכפת לך|לא מקשיב|חוזר על עצמך|שוב אותה תשובה|בזבוז זמן|חסר תועלת|תודה על כלום|ממש עזרת|איזה עזרה|קראת בכלל|אתה טועה|לא מסכים|לא מסכימה|תוכיח|זה לא מדעי|זה לא מה שאמרת|אמרת אחרת|מחר אתחיל|אתחיל מחר|ביום ראשון אתחיל|אחרי החגים|אין לי זמן|עסוק מדי|ממילא לא יעזור|זה לא בשבילי|🙄)/u;
const EMPATHY_RE =
  /(?:נשבר|נשברתי|בוכה|בכיתי|בודד|בודדה|בדידות|עצוב|עצובה|עצבות|דיכאון|מדוכא|מתייאש|ייאוש|מתבייש|מתביישת|בושה|שונא את עצמי|שונאת את עצמי|לא שווה כלום|לא מספיק טוב|נכשלתי|מאוכזב מעצמי|מאוכזבת מעצמי|יום (?:ממש |נורא |מאוד )?(?:קשה|רע|גרוע)|הלך לי (?:ממש )?רע|קשה לי|כבד לי|מרגיש ריק|מרגישה ריקה|התפרקתי|אף אחד(?:\s+[^\s]+){0,3}\s+לא|נפרדנו|נפטר|נפטרה)/u;

const EMPATHY_EN_RE = /\b(?:feel(?:ing)? (?:so |really |very )?(?:low|down|sad|alone|lonely|empty|worthless|hopeless)|i(?:'m| am) (?:so )?(?:depressed|lonely|heartbroken)|crying|broke down)\b/i;

/** Used only when the classifier failed. Order matches the classifier's priority. */
// skipcq: JS-0067 -- ES module export, not a global
export function fallbackLane(text: string, repeats = 0): AlmogLane {
  const trimmed = text.trim();
  if (isCrisisWording(trimmed)) return 'crisis';
  if (TRUTH_RE.test(trimmed)) return 'truth';
  if (REASSURE_RE.test(trimmed) && (repeats >= 1 || /שוב|באמת\?/u.test(trimmed))) return 'reassure';
  if (repeats >= 2 && /\?/.test(trimmed)) return 'reassure';
  if (SPAR_WORDS.test(trimmed) || SPAR_RE.test(trimmed) || SPAR_EN_RE.test(trimmed)) return 'spar';
  if (EMPATHY_RE.test(trimmed) || EMPATHY_EN_RE.test(trimmed)) return 'empathy';
  if (looksLikeSpam(trimmed)) return 'spam';
  return 'routine';
}

/* ───────────── stance line for the writer ───────────── */

/** One short line telling the writer what this turn needs. Never names a model. */
// skipcq: JS-0067 -- ES module export, not a global
export function laneStancePrompt(lane: AlmogLane, repeats: number): string | null {
  switch (lane) {
    case 'reassure':
      return `[מה קורה עכשיו] הוא שואל שוב על אותה דאגה${repeats >= 1 ? ` (פעם ${repeats + 1})` : ''}. זה פחד, לא חוסר מידע.
אל תחזור על אותה תשובה ואל תוסיף עוד עובדות. תגיד בחום שאתה רואה שזה מטריד אותו, תן עוגן אחד קצר ויציב ("זה בטוח, ואני פה"), ושאל מה הכי מפחיד אותו בזה.
בלי "כבר אמרתי לך". קצר, רגוע, יציב.`;
    case 'truth':
      return '[מה קורה עכשיו] הוא צריך אמת ישרה וגבול. חם ולא זז: לא "אתה צודק" כי ביקש, לא אישור לדלג, לא כיסוי. בלי הרצאה ובלי להתנצל. משפט אמת אחד ברור, ואז צעד קטן קדימה.';
    case 'spar':
      return '[מה קורה עכשיו] חוצפה, עקיצה, ויכוח או תירוץ. תענה בגובה העיניים, חד ועם חיוך. לא להתקפל, לא להתרפס, לא להתנצל על מה שלא קרה. אם הוא צודק במשהו שבאמת כתבת, תודה בקצרה. תירוץ? תקרא לו בעדינות בשם ותציע צעד הכי קטן שאפשר עכשיו.';
    case 'spam':
      return '[מה קורה עכשיו] ההודעה לא ברורה או נראית כמו שליחה בטעות. שורה אחת קצרה וחמה ששואלת מה רצה להגיד. בלי תוכן נוסף.';
    default:
      return null;
  }
}
