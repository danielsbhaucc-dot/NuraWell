import { meteredFetch } from '@/lib/ai/usage-meter';
/**
 * עדכון קובץ שיחה חי — per session, עם תאריכים.
 */

import {
  buildConversationFileUserPrompt,
  conversationFileSystemInstructions,
} from '../chat-conversation-file';
import { publicAppUrlForAiReferer } from '../../public-app-url';
import { modelSlug } from '@/lib/ai/models';
import { CHAT_ROUTER_PROVIDER_ONLY } from '../chat-pipeline/config';

const CHAT_ROUTER_MODEL = modelSlug('chatRouter');

function normalizeLine(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim();
}

export async function summarizeConversationTurn(params: {
  previousFile?: string | null;
  userMessage: string;
  assistantMessage: string;
  /** ISO timestamp of this turn (Israel context) */
  turnAt?: string;
}): Promise<string | null> {
  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!openrouterKey || !params.assistantMessage.trim()) return null;

  const turnNote = params.turnAt
    ? `\n\nחותמת תור (ISO): ${params.turnAt}`
    : '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await meteredFetch(fetch, { feature: 'chat_turn_summary' })('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openrouterKey}`,
        'HTTP-Referer': publicAppUrlForAiReferer(),
        'X-Title': 'NuraWell',
      },
      body: JSON.stringify({
        model: CHAT_ROUTER_MODEL,
        temperature: 0,
        max_tokens: 900,
        // no pin by default: a pin to a host that does not serve the model rejects every call
        ...(CHAT_ROUTER_PROVIDER_ONLY.length ? { provider: { only: [...CHAT_ROUTER_PROVIDER_ONLY] } } : {}),
        messages: [
          { role: 'system', content: conversationFileSystemInstructions() },
          {
            role: 'user',
            content: `${buildConversationFileUserPrompt({
              previousFile: params.previousFile ?? undefined,
              userMessage: params.userMessage,
              assistantMessage: params.assistantMessage,
            })}${turnNote}`,
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn('[chat_turn_summary] model call failed', { status: response.status, model: CHAT_ROUTER_MODEL });
      return null;
    }
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const summary = normalizeLine(data.choices?.[0]?.message?.content ?? '').slice(0, 3200);
    return summary || null;
  } catch (e) {
    console.warn('[chat_turn_summary] model call failed', { error: e instanceof Error ? e.name : 'unknown', model: CHAT_ROUTER_MODEL });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
