import { createAiProvider } from '@/lib/ai/provider-factory';
import { groqCompatFetch } from '@/lib/ai/groq-compat';
/**
 * הגדרת OpenRouter ל-Vercel AI SDK — Memory Consolidation (עבודה ברקע).
 */

import 'server-only';
import { MODEL_DEFAULTS } from '@/lib/ai/models';


/** מודל זול לעיבוד אצווה. Override: OPENROUTER_MEMORY_MODEL */
export const MEMORY_CONSOLIDATION_MODEL =
  process.env.OPENROUTER_MEMORY_MODEL?.trim() || MODEL_DEFAULTS.backgroundStrong.slug;

export function createOpenRouterAiProvider() {
  return createAiProvider({ fetch: groqCompatFetch });
}
