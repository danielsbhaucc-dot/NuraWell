/**
 * Models sometimes slip a word from another script into Hebrew text ("לא ظاهر לך"). Every piece of
 * AI-written Hebrew that a person reads, or that is saved, goes through this check first.
 */

/** Cyrillic, Arabic (with its presentation forms), Thai, Japanese, Chinese, Korean. */
export const FOREIGN_SCRIPT =
  /[\u0400-\u04FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;

export function hasForeignScript(text: string): boolean {
  return FOREIGN_SCRIPT.test(text);
}

/** First string holding a foreign-script character anywhere inside a model's (JSON) output, or null when clean. */
export function findForeignScript(value: unknown): string | null {
  if (typeof value === 'string') return hasForeignScript(value) ? value : null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findForeignScript(item);
      if (hit !== null) return hit;
    }
    return null;
  }
  if (value !== null && typeof value === 'object') return findForeignScript(Object.values(value));
  return null;
}
