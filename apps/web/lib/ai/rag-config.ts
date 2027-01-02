import { MODEL_DEFAULTS } from '@/lib/ai/models';
/** קבועי RAG — זיכרון משתמש ב-Upstash (מודולרי ל-namespaces נוספים בעתיד). */

/** Namespace ייעודי לזיכרון צ'אט; בעתיד אפשר להוסיף למשל `course-material`. */
export const UPSTASH_NAMESPACE_USER_MEMORY = 'user-memory';

/** אינדקס וקטורי לסיכומי שיחות ותובנות מתמלילים (namespace נפרד). */
export const UPSTASH_NAMESPACE_CONVERSATION_MEMORY = 'conversation-memory';

/** ידע מערכת (RAG) — אינדקס Upstash ייעודי (UPSTASH_SYSTEM_VECTOR_*); namespace לוגי בתוך האינדקס. */
export const UPSTASH_NAMESPACE_SYSTEM_KNOWLEDGE = 'system-knowledge';

export const EMBEDDING_MODEL_OPENROUTER = MODEL_DEFAULTS.embedding.slug;

/** חילוץ עובדות אסינכרוני — Llama דרך OpenRouter (לא מענה למשתמש) */
export const MEMORY_EXTRACTION_MODEL_OPENROUTER =
  process.env.MEMORY_EXTRACTION_MODEL?.trim() || MODEL_DEFAULTS.backgroundStrong.slug;

/** חילוץ תיק זיכרון מובנה — Llama 4 דרך OpenRouter (רקע, לא צ'אט) */
export const MEMORY_DOSSIER_MODEL_OPENROUTER =
  process.env.MEMORY_DOSSIER_MODEL?.trim() || MODEL_DEFAULTS.backgroundStrong.slug;

/** כמה זיכרונות מוזרקים בפועל לפרומפט אחרי דירוג חכם */
export const RAG_TOP_K = 3;

/**
 * כמה מועמדים לשלוף מ-Upstash לפני דירוג. שולפים רחב (recall) ומדרגים צר
 * (precision): מנוע הדירוג בוחר את ה-RAG_TOP_K הטובים לפי רלוונטיות+עומק+טריות.
 */
export const RAG_CANDIDATE_TOP_K = 10;

/** כמה מועמדים לבדוק לאיחוד כפילויות */
export const DEDUP_QUERY_TOP_K = 12;

/**
 * ציון דמיון מינימלי לאיחוד (Upstash מחזיר ציון גבוה = דומה יותר).
 * כיוון עשוי להשתנות לפי מדד — ניתן לכוון סביב 0.85–0.92.
 */
export const SIMILARITY_MERGE_THRESHOLD = 0.88;
