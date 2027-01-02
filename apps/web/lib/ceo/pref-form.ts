/** Pure helpers for the Ops preferences form (client-safe: no server imports). */
export type PrefKindForm = 'quiet_hours' | 'quiet_until' | 'mute_topic' | 'note';

/** The description is optional in the form but required in the DB: build one from the other fields. */
export function defaultPrefLabel(kind: PrefKindForm, f: { from: string; to: string; until: string; note: string; topics: string[] }, topicNames: Record<string, string> = {}): string {
  const text = {
    quiet_hours: `שעות שקט ${f.from}–${f.to}`,
    quiet_until: `שקט זמני עד ${f.until.replace('T', ' ')}`,
    mute_topic: `לא לשלוח: ${f.topics.map((t) => topicNames[t] ?? t).join(', ')}`,
    note: f.note.trim(),
  }[kind];
  return text.slice(0, 200);
}

/** What to tell the admin before sending an incomplete form, or null when it can be sent. */
export function prefFormProblem(kind: PrefKindForm, f: { from: string; to: string; until: string; note: string; topics: string[] }): string | null {
  if (kind === 'quiet_hours' && (!f.from || !f.to)) return 'צריך לבחור שעת התחלה ושעת סיום.';
  if (kind === 'quiet_until' && !f.until) return 'צריך לבחור תאריך ושעה.';
  if (kind === 'mute_topic' && !f.topics.length) return 'צריך לבחור לפחות סוג הודעה אחד.';
  if (kind === 'note' && f.note.trim().length < 2) return 'צריך לכתוב את ההערה.';
  return null;
}

/** Honest result of "send now": `sent` counts chats, `messages` the queued rows, `failed` the rows still waiting. */
export function flushResultText(r: { sent?: number; messages?: number; failed?: number; skipped?: string }): { ok: boolean; text: string } {
  if (r.skipped) return { ok: false, text: 'ההודעות לא נשלחו: לא הצלחנו לקרוא את התור. נסו שוב.' };
  const messages = r.messages ?? 0;
  const failed = r.failed ?? 0;
  if (!messages) return { ok: true, text: 'אין הודעות שמחכות לשליחה.' };
  if (failed >= messages || !r.sent) return { ok: false, text: 'השליחה לטלגרם נכשלה. ההודעות נשארו בתור.' };
  if (failed) return { ok: false, text: `נשלחו ${messages - failed} מתוך ${messages} הודעות. השאר נשארו בתור.` };
  return { ok: true, text: messages === 1 ? 'ההודעה נשלחה לטלגרם.' : `${messages} הודעות נשלחו לטלגרם.` };
}
