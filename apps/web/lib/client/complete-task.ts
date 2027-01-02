/** One client path per way of finishing a task (tasks popup + "צעד קטן להיום"). */

async function post(url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export const completeAlmogTask = (id: string, groupedIds?: string[]) =>
  post('/api/v1/almog-assignments', { action: 'done', assignment_id: id, assignment_ids: groupedIds?.length ? groupedIds : [id] });

export const completeJourneyTask = (stepId: string, taskId: string, slot: string = 'full_day') =>
  post('/api/v1/task-executions', { step_id: stepId, task_id: taskId, slot: slot === 'once' ? 'full_day' : slot, source: 'manual', outcome: 'completed' });

export const completePlanTask = (assignmentId: string) => post('/api/v1/tasks/event', { assignmentId, kind: 'done' });

export const easePlanTask = (assignmentId: string) =>
  post('/api/v1/tasks/level', { assignmentId, direction: 'easier', reason: 'ביקשת גרסה קטנה יותר מהצעד היומי' });

export const answerDailyStep = (body: { key: string; kind: string; title: string; answer: 'done' | 'easier' | 'later' }) =>
  post('/api/v1/ai/daily-step', body);
