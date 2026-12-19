/**
 * Names the lexicon does not know, learned per user without storing them.
 *
 * When a naming-context detector masks a person name in a user's own message ("החבר שלי קוראים לו זיו־אל"),
 * the guard keeps a keyed digest of that word on the profile. Later prompts are scanned word by word: a word
 * whose digest is on the list is masked even with no naming context ("זיו־אל לא ענה לי").
 * Why not a small model: it would have to see the raw text, which is exactly what the shield must not send.
 */
import { createHmac } from 'node:crypto';

export const MAX_LEARNED_NAME_KEYS = 200;
/** Hebrew prefixes a name can carry: ו/ל/ב/ש/מ/כ/ה (one or two of them, e.g. "ולזיו"). */
const PREFIX_RE = /^[ולבשמכה]{1,2}(?=[\u05D0-\u05EA]{2})/u;
export const NAME_WORD_RE = /[\u05D0-\u05EA][\u05D0-\u05EA'׳"״-]*[\u05D0-\u05EA]|[A-Za-z][A-Za-z'-]*[A-Za-z]/gu;

function hashKey(): string | null {
  const k = process.env.PII_NAME_HASH_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return k ? k : null;
}

/** Normalised form of a name word: lower case, no geresh/quote variants. */
export function normaliseNameWord(word: string): string {
  return word.trim().toLowerCase().replace(/[׳"״]/g, "'");
}

export function nameKey(word: string, secret: string | null = hashKey()): string | null {
  const normalised = normaliseNameWord(word);
  if (!secret || normalised.length < 2 || /\s/u.test(normalised)) return null;
  return createHmac('sha256', secret).update(`pii-name:${normalised}`).digest('hex').slice(0, 16);
}

/** Merges new keys into the stored list (newest last), capped. Returns null when nothing changed. */
export function mergeNameKeys(existing: readonly string[], add: readonly string[]): string[] | null {
  const set = new Set(existing);
  const fresh = add.filter((k) => k && !set.has(k));
  if (!fresh.length) return null;
  return [...existing, ...new Set(fresh)].slice(-MAX_LEARNED_NAME_KEYS);
}

/** Matcher for the shield: true when the word, or the word without its Hebrew prefix, is a learned name. */
export function learnedNameMatcher(keys: readonly string[], secret: string | null = hashKey()): ((word: string) => string | null) | null {
  if (!keys.length || !secret) return null;
  const set = new Set(keys);
  return (word: string) => {
    if (set.has(nameKey(word, secret) ?? '')) return word;
    const bare = word.replace(PREFIX_RE, '');
    return bare !== word && set.has(nameKey(bare, secret) ?? '') ? bare : null;
  };
}

/** Words of a text that the matcher accepts (the exact substring to mask). */
export function findLearnedNames(text: string, match: (word: string) => string | null): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(NAME_WORD_RE)) {
    const hit = match(m[0]);
    if (hit) out.add(hit);
  }
  return [...out];
}
