/** Browser side of "רגע, קשה לי": one place for the three requests. */
import type { SosIntervention } from '@/lib/module-api/agent/lib-ai-guardian-sos';
import type { SosFocusTask } from '@/lib/module-api/agent/lib-ai-guardian-sos-memory';
import type { FrictionCategory } from '@/lib/module-api/reminders/lib-ai-almog-commitments-friction';

export type SosAnswer = {
  ok: true;
  mode: 'intervention' | 'escalation' | 'slow_down' | 'pivot';
  intervention: SosIntervention;
  event_id: string | null;
  intervention_id: string | null;
  blocker_id: string | null;
  memory_hint: string | null;
  follow_up_scheduled: boolean;
  care_focus_active: boolean;
  pivot_attempt: number;
};

async function send(path: string, method: 'POST' | 'PATCH', body: unknown): Promise<Response> {
  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`sos_${res.status}`);
  return res;
}

/** trigger null = only words were written; the server reads the kind of moment from them. */
export async function askSos(p: { trigger: FrictionCategory | null; note: string; focusTask: SosFocusTask | null; previous?: SosAnswer; failedTypes?: string[] }): Promise<SosAnswer> {
  const res = await send('/api/v1/ai/sos', 'POST', {
    ...(p.previous
      ? {
          action: 'pivot',
          intervention_id: p.previous.intervention_id,
          pivot_from_label: p.previous.intervention.label,
          failed_strategy_types: p.failedTypes,
          pivot_attempt: p.previous.pivot_attempt,
        }
      : {}),
    trigger: p.trigger ?? p.previous?.intervention.category ?? undefined,
    note: p.note,
    focus_task: p.focusTask,
  });
  return (await res.json()) as SosAnswer;
}

export async function reportSosOutcome(p: { eventId: string; interventionId: string | null; passed: boolean; helped: boolean }): Promise<void> {
  await send('/api/v1/ai/sos', 'PATCH', { event_id: p.eventId, intervention_id: p.interventionId, guardian_outcome: p.passed ? 'passed' : 'fell', helped: p.helped });
}

export async function saveSosStepAsTask(answer: SosAnswer, focusTask: SosFocusTask | null): Promise<void> {
  await send('/api/v1/ai/sos/ease', 'POST', { blocker_id: answer.blocker_id, intervention: answer.intervention, focus_task: focusTask });
}

/** "Remind me before my hard hour": true / false = the saved choice, null = could not read it (then never offer). */
export async function readEarlyReminder(): Promise<boolean | null> {
  try {
    const res = await fetch('/api/v1/profile/guardian-settings', { cache: 'no-store', credentials: 'include' });
    return res.ok ? ((await res.json()) as { opted_in?: boolean }).opted_in === true : null;
  } catch {
    return null;
  }
}

export async function turnOnEarlyReminder(): Promise<void> {
  await send('/api/v1/profile/guardian-settings', 'PATCH', { opted_in: true });
}
