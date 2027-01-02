import { MODEL_DEFAULTS } from '@/lib/module-api/agent/lib-ai-models';
/**
 * `cost-model` — מודל תמחור מרכזי לעלות AI + Bunny פר-משתמש.
 *
 * מחירוני רשימה (USD ל-1M טוקנים) לפי OpenRouter. גיבוי בלבד: כשהספק מחזיר עלות בפועל, היא קובעת.
 * Cache write ל-Claude מחושב לפי TTL של שעה (×2) — ברירת המחדל בצי.
 */

const PER_MILLION = 1_000_000;

export interface ModelPricing {
  /** USD ל-1M טוקני input "טריים" (לא מ-cache). */
  input: number;
  /** USD ל-1M טוקני input שנקראו מ-cache (זול משמעותית). */
  cachedInput: number;
  /** USD ל-1M טוקני כתיבה ל-cache (cache creation). */
  cacheWrite: number;
  /** USD ל-1M טוקני output. */
  output: number;
}

/**
 * טבלת מחירים לפי התאמת regex על שם המודל (כפי שמגיע מ-OpenRouter).
 * הסדר חשוב — הראשון שמתאים מנצח.
 */
const PRICING_TABLE: Array<{ match: RegExp; price: ModelPricing }> = [
  // Claude — Sonnet 5 לפני 4.x; cache write = 1h (×2 input)
  { match: /claude[-.]?sonnet[-.]?5[.-]\d(?!\d)/i, price: { input: 2, cachedInput: 0.1, cacheWrite: 4, output: 10 } },
  {
    match: /claude[-.]?sonnet[-.]?5(?!\d)/i,
    price: { input: 2, cachedInput: 0.2, cacheWrite: 4, output: 10 },
  },
  { match: /claude[-.]?haiku[-.]?5(?!\d)/i, price: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.2, output: 0.5 } },
  { match: /claude.*haiku/i, price: { input: 0.8, cachedInput: 0.08, cacheWrite: 1.6, output: 4 } },
  { match: /claude.*opus/i, price: { input: 15, cachedInput: 1.5, cacheWrite: 30, output: 75 } },
  { match: /claude.*sonnet/i, price: { input: 3, cachedInput: 0.3, cacheWrite: 6, output: 15 } },
  // OpenAI GPT-5.6
  {
    match: /gpt-5\.6-luna|gpt-5-6-luna/i,
    price: { input: 0.2, cachedInput: 0.02, cacheWrite: 0.2, output: 1.2 },
  },
  {
    match: /gpt-5\.6-terra|gpt-5-6-terra/i,
    price: { input: 2, cachedInput: 0.2, cacheWrite: 2, output: 12 },
  },
  // GPT-6 tiers (prices checked 2026-12-29); `sol` also covers the always-latest alias
  { match: /gpt-([6-9][\d.]*-)?sol/i, price: { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 } },
  { match: /gpt-[6-9][\d.]*-terra/i, price: { input: 1, cachedInput: 0.1, cacheWrite: 1, output: 5 } },
  { match: /gpt-[6-9][\d.]*-luna/i, price: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.1, output: 0.5 } },
  { match: /gpt-5\.4-mini/i, price: { input: 0.75, cachedInput: 0.075, cacheWrite: 0.75, output: 4.5 } },
  { match: /gpt-5-mini/i, price: { input: 0.25, cachedInput: 0.025, cacheWrite: 0.25, output: 2 } },
  { match: /gpt-5/i, price: { input: 1.25, cachedInput: 0.125, cacheWrite: 1.25, output: 10 } },
  { match: /gpt-4o-mini/i, price: { input: 0.15, cachedInput: 0.075, cacheWrite: 0.15, output: 0.6 } },
  { match: /gpt-4o/i, price: { input: 2.5, cachedInput: 1.25, cacheWrite: 2.5, output: 10 } },
  { match: /gemini-3\.1-flash-lite/i, price: { input: 0.25, cachedInput: 0.025, cacheWrite: 0.25, output: 1.5 } },
  { match: /gemini.*flash/i, price: { input: 0.375, cachedInput: 0.0375, cacheWrite: 0.375, output: 1.875 } },
  { match: /qwen/i, price: { input: 0.15, cachedInput: 0.15, cacheWrite: 0.15, output: 0.6 } },
  { match: /grok-4\.7/i, price: { input: 2, cachedInput: 0.5, cacheWrite: 2, output: 6 } },
  { match: /grok-4\.5|grok 4\.5/i, price: { input: 2, cachedInput: 0.3, cacheWrite: 2, output: 6 } },
  { match: /kimi/i, price: { input: 0.15, cachedInput: 0.15, cacheWrite: 0.15, output: 0.6 } },
  // Llama 4 — Maverick (OpenRouter כותב/נתב) לפני Scout
  {
    match: /llama-4-maverick/i,
    price: { input: 0.2, cachedInput: 0.2, cacheWrite: 0.2, output: 0.7 },
  },
  // gpt-oss via OpenRouter, Groq provider (2026-10): 120b $0.15/$0.60, 20b $0.075/$0.30 per 1M (same as Groq list; OpenRouter fallback hosts are cheaper).
  { match: /gpt-oss-120b/i, price: { input: 0.15, cachedInput: 0.075, cacheWrite: 0.15, output: 0.6 } },
  { match: /gpt-oss-20b/i, price: { input: 0.075, cachedInput: 0.0375, cacheWrite: 0.075, output: 0.3 } },
  {
    match: /llama-4-scout/i,
    price: { input: 0.11, cachedInput: 0.055, cacheWrite: 0.11, output: 0.34 },
  },
  { match: /llama-4/i, price: { input: 0.2, cachedInput: 0.2, cacheWrite: 0.2, output: 0.7 } },
  { match: /deepseek/i, price: { input: 0.27, cachedInput: 0.07, cacheWrite: 0.27, output: 1.1 } },
  { match: /text-embedding-3-small/i, price: { input: 0.02, cachedInput: 0.02, cacheWrite: 0.02, output: 0 } },
];

/** מחיר ברירת-מחדל למודל לא מוכר — שמרני (בערך כמו מודל בינוני). */
const DEFAULT_PRICING: ModelPricing = {
  input: 1,
  cachedInput: 0.5,
  cacheWrite: 1.25,
  output: 5,
};

export function resolveModelPricing(modelName: string | null | undefined): ModelPricing {
  const name = (modelName ?? '').trim();
  if (name) {
    for (const { match, price } of PRICING_TABLE) {
      if (match.test(name)) return price;
    }
  }
  return DEFAULT_PRICING;
}

export interface TokenUsage {
  totalTokens?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  cacheReadTokens?: number | null;
  cacheCreationTokens?: number | null;
}

/**
 * עלות הודעת צ'אט בודדת ($) מתוך רשומת usage (tokens_used + metadata).
 * עמיד לשדות חסרים: כל undefined נחשב 0.
 */
export function computeChatCostUsd(
  modelName: string | null | undefined,
  usage: TokenUsage
): number {
  const p = resolveModelPricing(modelName);
  const output = Math.max(0, usage.outputTokens ?? 0);
  const cacheRead = Math.max(0, usage.cacheReadTokens ?? 0);
  const cacheWrite = Math.max(0, usage.cacheCreationTokens ?? 0);
  const input =
    typeof usage.inputTokens === 'number' && Number.isFinite(usage.inputTokens)
      ? Math.max(0, usage.inputTokens)
      : Math.max(0, (usage.totalTokens ?? 0) - output);
  const freshInput = Math.max(0, input - cacheRead - cacheWrite);
  return (
    (freshInput * p.input +
      cacheRead * p.cachedInput +
      cacheWrite * p.cacheWrite +
      output * p.output) /
    PER_MILLION
  );
}

/**
 * עלות פשוטה ($) לפי prompt/completion בלבד (בלי cache) — משמש להתראות.
 */
export function computeSimpleCostUsd(
  modelName: string | null | undefined,
  promptTokens: number,
  completionTokens: number
): number {
  const p = resolveModelPricing(modelName);
  return (
    (Math.max(0, promptTokens) * p.input + Math.max(0, completionTokens) * p.output) /
    PER_MILLION
  );
}

/**
 * מיון ההודעה + קובץ השיחה החי רצים על מודל קל בכל תור ולא נשמרים ב-ai_interactions.
 * אומדן לפי גודל פרומפט טיפוסי.
 */
export function estimateChatBackgroundUsd(assistantMessages: number): number {
  const n = Math.max(0, assistantMessages);
  if (n === 0) return 0;
  const router = computeSimpleCostUsd(MODEL_DEFAULTS.chatLaneFallback.slug, 1600, 80);
  const liveFile = computeSimpleCostUsd(MODEL_DEFAULTS.chatRouter.slug, 1800, 350);
  return n * (router + liveFile);
}

function numEnv(key: string, fallback: number): number {
  const raw = process.env[key]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** דקות ממוצעות לצפייה בודדת (לפי הגדרת המוצר: כל סרטון ~3 דקות). */
export const BUNNY_MINUTES_PER_VIEW = numEnv('BUNNY_MINUTES_PER_VIEW', 3);

/**
 * מחיר Bunny לדקת צפייה ($), מדוד מחשבון Bunny (2026-10): 21 דקות צפייה → 110MB תעבורה
 * (≈5.3MB/דקה), בתעריף ≈$0.01/GB באירופה → ≈$0.00005/דקה. מעוגל ל-0.00006 (אזורים יקרים).
 * אחסון (≈$0.011/GB לחודש) הוא עלות קבועה, לא לפי משתמש. Override: `BUNNY_USD_PER_MINUTE`.
 */
export const BUNNY_USD_PER_MINUTE = numEnv('BUNNY_USD_PER_MINUTE', 0.00006);

/**
 * עלות Bunny ($) — מעדיף סכום שניות-צפייה אמיתי אם קיים, אחרת נופל
 * ל-(מספר צפיות × דקות-לצפייה).
 */
export function computeVideoCostUsd(views: number, totalSeconds?: number | null): number {
  const minutes =
    typeof totalSeconds === 'number' && totalSeconds > 0
      ? totalSeconds / 60
      : Math.max(0, views) * BUNNY_MINUTES_PER_VIEW;
  return minutes * BUNNY_USD_PER_MINUTE;
}

/** אומדן טוקני prompt להתראה (system + זיכרון + הקשר יום). */
export const NOTIFICATION_ESTIMATED_PROMPT_TOKENS = numEnv(
  'NOTIFICATION_ESTIMATED_PROMPT_TOKENS',
  3200
);
/** אומדן טוקני completion להתראה (push קצר). */
export const NOTIFICATION_ESTIMATED_COMPLETION_TOKENS = numEnv(
  'NOTIFICATION_ESTIMATED_COMPLETION_TOKENS',
  90
);

export interface CostBreakdown {
  chatUsd: number;
  backgroundUsd: number;
  notificationsUsd: number;
  videoUsd: number;
  /** measured AI calls with no user attribution (crons, batch jobs), split evenly across active users */
  sharedUsd: number;
  totalUsd: number;
}

export function emptyBreakdown(): CostBreakdown {
  return { chatUsd: 0, backgroundUsd: 0, notificationsUsd: 0, videoUsd: 0, sharedUsd: 0, totalUsd: 0 };
}

/** Hebrew names for the `feature` of each metered AI call (costs screen). A new feature gets a line here. */
const AI_FEATURE_LABELS: Record<string, string> = {
  chat: 'שיחה עם אלמוג',
  chat_cheap: 'שיחה עם אלמוג, הודעות קצרות',
  chat_router: 'הנתב: בחירת המודל לשיחה',
  chat_session_title: 'כותרת לשיחה',
  chat_session_close: 'סיכום בסוף שיחה',
  chat_periodic_summary: 'סיכום תקופתי של השיחות',
  chat_turn_summary: 'סיכום תור בשיחה',
  almog_context_condenser: 'קיצור ההקשר לשיחה',
  almog_reply_qc: 'בקרת איכות על תשובות אלמוג',
  almog_notify_qc: 'בקרת איכות על התראות',
  almog_notify_learn: 'למידה מהתראות קודמות',
  almog_task_merge: 'איחוד משימות כפולות',
  almog_blockers: 'חסמים והצעות פתרון',
  blocker_options: 'חסמים: הצעת אפשרויות',
  blocker_pivot: 'חסמים: הצעת צעד חלופי',
  commitment_extraction: 'זיהוי התחייבויות מהשיחה',
  sos_support: 'כפתור SOS',
  memory_dossier: 'זיכרון: תיק אישי',
  memory_ingest: 'זיכרון: שמירת עובדות',
  memory_consolidation: 'זיכרון: איחוד וסידור',
  insight_extraction: 'הפקת תובנות מהשיחות',
  mentorship_strategy: 'אסטרטגיית ליווי אישית',
  program_orchestrator: 'בניית תוכנית אישית',
  journey_next_step: 'הצעד הבא במסע',
  dashboard_brief: 'כרטיס אלמוג בדף הבית',
  trend_insights: 'תובנות על מגמות',
  lesson_feedback: 'משוב על שיעור',
  onboarding_chat: 'שיחת היכרות',
  challenge_interview: 'ריאיון פתיחה לאתגר',
  landing_chat: 'שיחת הדגמה בדף הנחיתה',
  journey_agent: 'סוכן בניית המסע',
  journey_ai_generate: 'יצירת מסע עם AI',
  guide_ai_generate: 'יצירת מדריך עם AI',
  step_ai_fill: 'מילוי שיעור עם AI',
  research_scan: 'סריקת מחקר',
  'content-engine:researcher': 'שיעור אוטומטי: מחקר',
  'content-engine:writer': 'שיעור אוטומטי: כתיבה',
  'content-engine:grounding': 'שיעור אוטומטי: בדיקת עובדות',
  'content-engine:second': 'שיעור אוטומטי: בדיקת עובדות שנייה',
  'content-engine:clarity': 'שיעור אוטומטי: בדיקת בהירות',
  'content-engine:editor': 'שיעור אוטומטי: ציון איכות',
  'content-engine:judge': 'שיעור אוטומטי: הכרעה בהערות',
  'content-engine:auditor': 'שיעור אוטומטי: בדיקת סיכונים',
  image_alt_text: 'תיאור תמונה לנגישות',
  gideon_chat: 'שיחה עם גדעון',
  gideon_digest: 'הסיכום של גדעון',
  access_audit: 'ביקורת גישה',
  media_provenance_ai: 'בדיקת מקור של מדיה',
  receipts_parse_ai: 'קריאת קבלות',
  embeddings: 'אינדקס לחיפוש ידע',
  tts_sos: 'קריינות: כפתור SOS',
  tts_step_questions: 'קריינות: שאלות בשיעור',
  tts_challenge_intro: 'קריינות: פתיחת האתגר',
  'cron:ceo-digest': 'הסיכום של גדעון, משימה יומית',
  'cron:guide-companion': 'ליווי במדריכים',
  'cron:memory-pipeline': 'זיכרון: עיבוד לילי',
  'cron:memory-consolidation': 'זיכרון: איחוד לילי',
  'cron:chat-periodic-summaries': 'סיכומי שיחות, משימה קבועה',
  'cron:auto-close-chat-sessions': 'סגירת שיחות ישנות',
  'cron:almog-reminders/deliver': 'שליחת תזכורות',
  'notify:master': 'התראות יומיות',
  'notify:guardian': 'התראות לפני נפילה',
  'notify:almog-agent': 'החלטות הסוכן של אלמוג',
  'notify:habit-checkpoints': 'התראות על הרגלים',
  'notify:onboarding-check-ins': 'התראות היכרות',
  'notify:passive-presence': 'התראות למי שלא נכנס',
  'notify:cron-ops': 'התראות תפעול',
  'notify:life-context': 'התראות לפי מה שקורה בחיים',
  'notify:task-celebration': 'ברכה על השלמת משימה',
  'workflow:habit-checkpoint': 'בדיקת הרגל',
  'workflow:journey-nudge': 'תזכורת להמשיך במסע',
  'workflow:onboarding-check-in': 'בדיקת שלום אחרי היכרות',
  'workflow:task-followup': 'מעקב אחרי משימה',
};

/** Unknown names stay visible as they were recorded, so new spending is never hidden behind a general word. */
export function aiFeatureLabel(feature: string): string {
  const known = AI_FEATURE_LABELS[feature];
  if (known) return known;
  if (feature === 'unknown' || feature.startsWith('untagged:')) return 'פעולה שנרשמה בלי שם';
  return feature;
}
