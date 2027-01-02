import { MODEL_DEFAULTS } from '@/lib/ai/models';
/**
 * צי כותבים פנימי לאלמוג — כולם דרך OpenRouter בלבד.
 * הלקוח לא בוחר מודל; Llama 4 (Groq) מנתב בשרת.
 */

export const CHAT_WRITER_KEYS = ['terra', 'claude5', 'grok', 'llama4'] as const;
export type ChatWriterKey = (typeof CHAT_WRITER_KEYS)[number];

export type ChatWriterDef = {
  slug: string;
  providerOnly?: readonly string[];
};

const DEFAULT_WRITER_SLUGS: Record<ChatWriterKey, string> = {
  terra: MODEL_DEFAULTS.chatWriterTerra.slug,
  claude5: MODEL_DEFAULTS.chatWriterClaude.slug,
  grok: MODEL_DEFAULTS.chatWriterGrok.slug,
  /**
   * "llama4" = the default everyday lane (key kept for compatibility).
   * Default unchanged (Luna). Proposal from the 2026-10-12 blind test: set
   * AI_CHAT_WRITER_LLAMA4=openai/gpt-5.4-mini to move everyday turns to mini — Daniel decides.
   */
  llama4: MODEL_DEFAULTS.chatWriterEveryday.slug,
};

function envWriterSlug(key: ChatWriterKey, envName: string): string {
  const raw = process.env[envName]?.trim();
  if (!raw) return DEFAULT_WRITER_SLUGS[key];
  if (key !== 'llama4' && isGenericChatFallbackSlug(raw)) return DEFAULT_WRITER_SLUGS[key];
  return raw;
}

export function chatWriterFleet(): Record<ChatWriterKey, ChatWriterDef> {
  return {
    terra: { slug: envWriterSlug('terra', 'AI_CHAT_WRITER_TERRA') },
    claude5: { slug: envWriterSlug('claude5', 'AI_CHAT_WRITER_CLAUDE5') },
    grok: { slug: envWriterSlug('grok', 'AI_CHAT_WRITER_GROK') },
    llama4: {
      slug: envWriterSlug('llama4', 'AI_CHAT_WRITER_LLAMA4'),
    },
  };
}

/**
 * ה-slug שיוצא ל-OpenRouter אחרי בחירת כותב.
 * Grok/Claude לעולם לא נופלים ל-Llama / mini / CHAT_MODEL.
 */
export function openRouterSlugForWriter(writer: ChatWriterKey): string {
  const slug = chatWriterFleet()[writer].slug;
  if (writer === 'grok' || writer === 'claude5') {
    if (!slug || isGenericChatFallbackSlug(slug)) return DEFAULT_WRITER_SLUGS[writer];
    return slug;
  }
  if (writer !== 'llama4' && isGenericChatFallbackSlug(slug)) {
    return DEFAULT_WRITER_SLUGS[writer];
  }
  return slug;
}

export function isChatWriterKey(value: string | undefined): value is ChatWriterKey {
  return Boolean(value && (CHAT_WRITER_KEYS as readonly string[]).includes(value));
}

const DEFAULT_GROK_SLUG = MODEL_DEFAULTS.chatWriterGrok.slug;

/** גיבויי OpenRouter לכותב — בלי Llama/Qwen, כדי שהקול לא יימחק בכשל מודל. */
export function chatWriterFallbackSlugs(primary: string): string[] {
  const fleet = chatWriterFleet();
  const terra = fleet.terra.slug;
  const grok = fleet.grok.slug;
  const claude = fleet.claude5.slug;
  const rest = [grok, terra, claude].filter(
    (slug) => slug !== primary && !isGenericChatFallbackSlug(slug)
  );
  return [...new Set(rest)].slice(0, 2);
}

/** מודלים זולים/רזים ששוברים את קול אלמוג אם משתמשים בהם כגיבוי כותב. */
export function isGenericChatFallbackSlug(slug: string | undefined): boolean {
  const s = (slug ?? '').toLowerCase();
  if (!s) return true;
  return (
    s.includes('llama') ||
    s.includes('scout') ||
    s.includes('maverick') ||
    s.includes('qwen') ||
    s.includes('haiku') ||
    s.includes('mini') ||
    s.includes('flash-lite')
  );
}

/**
 * גיבוי כותב חייב מודל עם Voice DNA מלא.
 * env ישן (`AI_CHAT_SAFETY_NET_MODEL=llama`) היה דורס את ברירת המחדל ומוחק אישיות.
 */
export function resolveChatSafetyNetModel(envValue?: string): string {
  const raw = (envValue ?? process.env.AI_CHAT_SAFETY_NET_MODEL)?.trim();
  if (!raw || isGenericChatFallbackSlug(raw)) return DEFAULT_GROK_SLUG;
  return raw;
}

export function isGpt5FamilySlug(slug: string): boolean {
  return /gpt-([5-9]|\d{2})(?!\d|o)/i.test(slug);
}

/** Trivial-only lane (thanks / 👍 / short ack): cheapest model with natural Hebrew. */
export function chatTrivialWriterSlug(): string {
  return process.env.AI_CHAT_WRITER_TRIVIAL?.trim() || MODEL_DEFAULTS.chatWriterEveryday.slug;
}
