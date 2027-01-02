/**
 * Which OpenRouter hosts may see our users' text. One rule for every request that carries a prompt:
 *  - `data_collection: 'deny'`: only hosts that do not store or train on prompts (privacy policy + Amendment 13).
 *    Emergency switch: OPENROUTER_DATA_COLLECTION=allow.
 *  - `ignore`: hosts we never use, whatever the switch says.
 * The caller's own preferences (only, order, sort, allow_fallbacks…) are kept.
 */

/** GMI Cloud: its request logs were breached (published 2026-11-24). The slug is the one in GET /api/v1/providers. */
const BLOCKED_PROVIDERS = ['gmicloud'] as const;

const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

// skipcq: JS-0067 -- ES module export, not a global
export function privateProviderPrefs(existing: unknown): Record<string, unknown> {
  const prefs = asObject(existing);
  const ignored = Array.isArray(prefs.ignore) ? prefs.ignore.filter((name): name is string => typeof name === 'string') : [];
  return {
    ...prefs,
    ignore: [...new Set([...ignored, ...BLOCKED_PROVIDERS])],
    ...(process.env.OPENROUTER_DATA_COLLECTION?.trim() === 'allow' ? {} : { data_collection: 'deny' }),
  };
}
