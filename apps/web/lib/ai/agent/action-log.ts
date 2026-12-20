/**
 * 🤖 Almog agent — action log (almog_agent_actions, migration 000282).
 *
 * One row per thing Almog did for the user, with the data needed to undo it. summary / reason / undo are sealed
 * (enc:v2) by the server fetch wrapper (field-registry + FIELD_V2_TABLES) and decrypted on read. Logging never throws: an action that happened stays happened even if
 * its log row fails (the failure is only logged to the console).
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export const AGENT_ACTION_KINDS = [
  'add_task',
  'schedule_reminder',
  'schedule_followup',
  'change_task_level',
  'set_goal',
  'send_message',
] as const;
export type AgentActionKind = (typeof AGENT_ACTION_KINDS)[number];
export type AgentActionOrigin = 'chat' | 'agent_cycle' | 'auto_proposal' | 'orchestrator';
export type AgentActionStatus = 'done' | 'undone' | 'failed';

/** Undo data per kind — ids and previous values only, never chat text. */
export type AgentUndoData =
  | { kind: 'add_task'; almog_assignment_id: string }
  | { kind: 'schedule_reminder' | 'schedule_followup'; reminder_id: string }
  | { kind: 'change_task_level'; assignment_id: string; direction: 'easier' | 'harder' }
  | { kind: 'set_goal'; previous_goal: string | null }
  | { kind: 'send_message'; notification_id: string | null };

export type AgentActionRow = {
  id: string;
  user_id: string;
  kind: AgentActionKind;
  origin: AgentActionOrigin;
  status: AgentActionStatus;
  summary: string;
  reason: string | null;
  undo: AgentUndoData | null;
  reversible: boolean;
  cycle_id: string | null;
  undone_at: string | null;
  created_at: string;
};

export async function recordAgentAction(
  admin: SupabaseClient,
  params: {
    userId: string;
    kind: AgentActionKind;
    origin: AgentActionOrigin;
    summary: string;
    reason?: string | null;
    undo?: AgentUndoData | null;
    reversible?: boolean;
    cycleId?: string | null;
    status?: AgentActionStatus;
  }
): Promise<string | null> {
  try {
    const row = {
      user_id: params.userId,
      kind: params.kind,
      origin: params.origin,
      status: params.status ?? 'done',
      summary: params.summary.slice(0, 300),
      reason: params.reason ? params.reason.slice(0, 400) : null,
      undo: params.undo ?? null,
      reversible: params.reversible ?? Boolean(params.undo),
      cycle_id: params.cycleId ?? null,
    };
    const { data, error } = await admin.from('almog_agent_actions').insert(row).select('id').single();
    if (error) {
      console.warn('[almog-agent] action log insert failed', { kind: params.kind, code: error.code, error: error.message });
      return null;
    }
    return (data as { id: string }).id;
  } catch (err) {
    console.warn('[almog-agent] action log insert threw', err);
    return null;
  }
}

export async function listAgentActions(admin: SupabaseClient, userId: string, limit = 30): Promise<AgentActionRow[]> {
  const { data, error } = await admin
    .from('almog_agent_actions')
    .select('id, user_id, kind, origin, status, summary, reason, undo, reversible, cycle_id, undone_at, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));
  if (error || !data) return [];
  return data as AgentActionRow[];
}

export async function getAgentAction(admin: SupabaseClient, userId: string, id: string): Promise<AgentActionRow | null> {
  const { data } = await admin
    .from('almog_agent_actions')
    .select('id, user_id, kind, origin, status, summary, reason, undo, reversible, cycle_id, undone_at, created_at')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  return (data as AgentActionRow | null) ?? null;
}

/** Atomic "done → undone" so a double tap undoes once. true = this call claimed it. */
export async function claimUndo(admin: SupabaseClient, userId: string, id: string): Promise<boolean> {
  const { data } = await admin
    .from('almog_agent_actions')
    .update({ status: 'undone', undone_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .eq('status', 'done')
    .eq('reversible', true)
    .select('id');
  return Array.isArray(data) && data.length > 0;
}

/** Put a claimed action back to done when the undo itself failed. */
export async function releaseUndo(admin: SupabaseClient, userId: string, id: string): Promise<void> {
  await admin.from('almog_agent_actions').update({ status: 'done', undone_at: null }).eq('id', id).eq('user_id', userId);
}

/** How many actions the agent did on its own today (Israel day) — the background cycle's daily cap. */
export async function countAgentActionsSince(
  admin: SupabaseClient,
  userId: string,
  sinceIso: string,
  origins: AgentActionOrigin[] = ['agent_cycle', 'auto_proposal']
): Promise<number> {
  const { count } = await admin
    .from('almog_agent_actions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .in('origin', origins)
    .neq('kind', 'send_message')
    .gte('created_at', sinceIso);
  return count ?? 0;
}
