import { revalidatePath } from 'next/cache';
import { ListChecks } from 'lucide-react';
import { ensureOpsAdminServer, opsActorId } from '@/lib/auth/ensure-ops-admin-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { TOOL_BY_NAME } from '@/lib/ceo/tools';
import { setOwnerTask, type OwnerTask } from '@/lib/ceo/owner-tasks';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { OpsGroup } from '@/components/admin/ios/OpsGroup';
import { OwnerTasks, type TaskMove } from '@/components/gideon/OwnerTasks';
import { ListEmpty as Empty, ListFailed as Failed, QualitySample, type Sample } from '@/components/gideon/QualitySample';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'גדעון · משימות ואיכות' };

const day = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'short' });
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });

async function taskAction(rawId: string, rawMove: TaskMove): Promise<{ ok: boolean; text: string }> {
  'use server';
  await ensureOpsAdminServer();
  const db = createAdminClient();
  const id = String(rawId);
  const move: TaskMove = rawMove === 'done' ? 'done' : rawMove === 'week' ? 'week' : 'day';
  let task: { title: string } | null;
  try {
    task = await setOwnerTask(db, id, move === 'done' ? { status: 'done' } : { snoozeDays: move === 'week' ? 7 : 1 });
  } catch {
    return { ok: false, text: 'המשימה לא עודכנה. אפשר לנסות שוב.' };
  }
  await db.from('admin_audit_log').insert({ actor_id: await opsActorId(), method: 'ACTION', path: `/ops/ceo/insights task:${move}`, detail: { id } });
  revalidatePath('/ops/ceo/insights');
  if (!task) return { ok: false, text: 'המשימה כבר לא קיימת.' };
  return { ok: true, text: move === 'done' ? 'המשימה סומנה כבוצעה' : move === 'week' ? 'נדחתה בשבוע' : 'נדחתה למחר' };
}

/** Ops parity with Gideon's read tools: the owner's open tasks + a sample of what Almog wrote. */
export default async function Page() {
  await ensureOpsAdminServer();
  const db = createAdminClient();
  // each part loads on its own, so one failure does not hide the other or read as "nothing here"
  const [tasks, sample] = await Promise.all([
    Promise.resolve(TOOL_BY_NAME.get('owner_tasks_list')?.run(db, {})).then((r) => (r ?? null) as OwnerTask[] | null, () => null),
    Promise.resolve(TOOL_BY_NAME.get('almog_quality_sample')?.run(db, { days: 1, limit: 12 })).then((r) => (r ?? null) as Sample | null, () => null),
  ]);
  const today = isoDay.format(new Date());
  return (
    <div className="flex flex-col gap-6">
      <OpsPageHeader icon={ListChecks} title="משימות ואיכות" description="מה שמחכה לך, ומה שאלמוג כתב למשתמשים ביממה האחרונה." />

      <OpsGroup title={tasks ? `המשימות שלי (${tasks.length})` : 'המשימות שלי'}>
        {!tasks ? <Failed /> : null}
        {tasks && !tasks.length ? <Empty>אין משימות פתוחות</Empty> : null}
        {/* always here, so the result of the last task stays on screen after the list empties */}
        <OwnerTasks
          act={taskAction}
          tasks={(tasks ?? []).map((t) => ({ id: t.id, title: t.title, detail: t.detail, priority: t.priority, due: t.due_date ? day.format(new Date(t.due_date)) : null, late: Boolean(t.due_date && t.due_date < today) }))}
        />
      </OpsGroup>

      <QualitySample sample={sample} />
    </div>
  );
}
