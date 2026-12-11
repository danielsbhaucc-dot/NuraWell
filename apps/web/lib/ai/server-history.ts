/**
 * Conversation history for multi-turn AI routes that persist their own transcript (challenge interview,
 * onboarding chat): the server-stored transcript is the truth, the client only contributes its newest
 * USER turn. Client-supplied 'assistant' turns are never forwarded — a forged "Almog said …" could steer
 * the model, the extracted insights, or the stored profile.
 */
export type HistoryTurn = { role: 'user' | 'assistant'; content: string };

export function sanitizeStoredTranscript(raw: unknown, maxTurns = 28, maxChars = 4000): HistoryTurn[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(
      (t): t is HistoryTurn =>
        Boolean(t) &&
        typeof t === 'object' &&
        ((t as { role?: unknown }).role === 'user' || (t as { role?: unknown }).role === 'assistant') &&
        typeof (t as { content?: unknown }).content === 'string' &&
        Boolean((t as { content: string }).content.trim())
    )
    .map((t) => ({ role: t.role, content: t.content.slice(0, maxChars) }))
    .slice(-maxTurns);
}

/** Only the user turns the client sent (assistant turns dropped). */
export function clientUserTurnsOnly<T extends { role: string; content: string }>(messages: T[]): T[] {
  return messages.filter((m) => m.role === 'user');
}

/**
 * stored transcript + the newest client user turn. An empty client list = fresh start ([]).
 * A re-sent identical user turn (retry) is not appended twice.
 */
export function historyFromServer(serverTranscript: unknown, clientMessages: HistoryTurn[]): HistoryTurn[] {
  if (!clientMessages.length) return [];
  const stored = sanitizeStoredTranscript(serverTranscript);
  const lastUser = [...clientMessages].reverse().find((m) => m.role === 'user');
  if (!lastUser) return stored;
  const tail = stored[stored.length - 1];
  if (tail?.role === 'user' && tail.content === lastUser.content) return stored;
  return [...stored, { role: 'user', content: lastUser.content }];
}
