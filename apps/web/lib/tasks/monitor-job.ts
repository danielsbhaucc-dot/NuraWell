import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { filterNotifyEligibleUserIds } from '@/lib/module-api/notifications/lib-notifications-notify-recipients';
import { insertNotification } from '@/lib/module-api/notifications/lib-notifications-deliver';
import { afterAlmogInAppNotification } from '@/lib/module-api/notifications/lib-notifications-after-almog-insert';
import { gateAlmogUserFacingTouch, withTouchBudgetScope } from '@/lib/module-api/notifications/lib-notifications-almog-touch-send-gate';
import { recordAgentAction } from '@/lib/module-api/agent/lib-ai-agent-action-log';
import { ladderChangeMessage, normalizeGender } from '@/lib/module-api/agent/lib-ai-agent-human-voice';
import { getPlan, runLadderMonitor } from './index';

/**
 * Almog's autonomous daily ladder monitor (unified scheduler → master job): steps users back up
 * after sustained success, or one step easier after repeated misses, and tells them. No admin involvement.
 * Every change is logged as an agent action (visible + undoable in settings); the message goes through the shared
 * Almog send gate (3 touches a day, Shabbat / quiet hours, prefs, crisis pause).
 */
export async function runTaskLadderMonitorBatch(admin: SupabaseClient) {
  const { data } = await admin
    .from('user_task_assignments')
    .select('user_id')
    .eq('status', 'accepted')
        .limit(5000);
  const users = await filterNotifyEligibleUserIds(admin, [...new Set((data ?? []).map((r) => r.user_id as string))]);
  let changedCount = 0;
  for (const userId of users) {
    const changes = await runLadderMonitor(admin, userId);
    if (!changes.length) continue;
    changedCount += changes.length;
    const plan = await getPlan(admin, userId);
    for (const c of changes) {
      const ct = plan.find((p) => p.id === c.assignmentId);
      if (!ct) continue;
      await recordAgentAction(admin, {
        userId,
        kind: 'change_task_level',
        origin: 'agent_cycle',
        summary:
          c.direction === 'easier'
            ? `עשיתי את זה קצת יותר קל לבינתיים: "${ct.level.title}"`
            : `העליתי קצת את הרף: "${ct.level.title}"`,
        reason: c.direction === 'easier' ? 'כמה ימים של קושי ברצף' : 'הצלחה עקבית ברמה הנוכחית',
        undo: { kind: 'change_task_level', assignment_id: c.assignmentId, direction: c.direction },
      });
    }
    const t = plan.find((p) => p.id === changes[0].assignmentId);
    if (!t) continue;
    const up = changes[0].direction === 'harder';
    // a text from Almog, not a labelled system notice: his name is the title, the body names the task, varies daily
    const { data: who } = await admin.from('profiles').select('full_name, gender').eq('id', userId).maybeSingle();
    const w = (who ?? {}) as { full_name?: string | null; gender?: string | null };
    const title = 'אלמוג';
    const body = ladderChangeMessage({
      firstName: (w.full_name ?? '').trim().split(/\s+/)[0] || null,
      gender: normalizeGender(w.gender),
      taskTitle: t.level.title,
      direction: up ? 'harder' : 'easier',
      seed: `${userId}|${new Date().toISOString().slice(0, 10)}`,
    });
    await withTouchBudgetScope(async () => {
      const gate = await gateAlmogUserFacingTouch(admin, userId, { respectQuietHours: true });
      if (!gate.ok) return;
      const { error } = await insertNotification(admin, {
        user_id: userId,
        type: 'ai_message',
        title,
        body,
        icon_emoji: '🌱',
        action_url: '/plans',
        is_read: false,
        is_sent: true,
        send_at: new Date().toISOString(),
        metadata: { mentor: 'almog', source: up ? 'task_ladder_step_up' : 'task_ladder_step_down', assignment_id: t.id, to_level: t.current_level },
      });
      if (!error) afterAlmogInAppNotification(userId, title, body);
    });
  }
  return { users: users.length, level_changes: changedCount };
}
