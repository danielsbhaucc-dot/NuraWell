import { revalidatePath } from 'next/cache';
import { allowedChatIds } from '@/lib/ceo/channel';
import { sendMiniAppButton } from '@/lib/ceo/stepup-http';
import { ensureOpsAdminServer, opsActorId } from '@/lib/auth/ensure-ops-admin-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { decideFromOps, type OpsDecision } from '@/lib/ceo/ops-decide';
import { CEO_NAME } from '@/lib/ceo/agent';
import { Bot, ListChecks, Moon, Settings, ShieldCheck, Wrench } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { OpsGroup, OpsRow } from '@/components/admin/ios/OpsGroup';
import { PendingApprovals } from '@/components/gideon/Decisions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'מנכ"ל AI' };

const fmt = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS: Record<string, string> = { pending: 'ממתין', approved: 'אושר', rejected: 'בוטל', expired: 'פג תוקף', failed: 'נכשל', done: 'בוצע' };

async function decide(rawId: string, rawApprove: boolean): Promise<OpsDecision> {
  'use server';
  await ensureOpsAdminServer();
  const id = String(rawId);
  const approve = rawApprove === true;
  const db = createAdminClient();
  // the result can hold a one-time link: it goes to the screen only (see decideFromOps)
  const r = await decideFromOps(db, id, approve, { chat: [...allowedChatIds()][0], sendButton: (chat, text, url) => sendMiniAppButton(chat, text, url) });
  await db.from('admin_audit_log').insert({ actor_id: await opsActorId(), method: 'ACTION', path: '/ops/ceo decide', detail: { id, approve } });
  revalidatePath('/ops/ceo');
  return r;
}

/** Admin: AI CEO pending approvals + history (same approval path as Telegram). */
export default async function OpsCeoPage() {
  await ensureOpsAdminServer();
  const db = createAdminClient();
  const now = new Date().toISOString();
  const [{ data: pending, error: pendingErr }, { data: history, error: historyErr }] = await Promise.all([
    db.from('ceo_pending_actions').select('id, tool, summary, created_at, expires_at').eq('status', 'pending').gt('expires_at', now).order('created_at', { ascending: false }).limit(50),
    db.from('ceo_pending_actions').select('id, tool, summary, status, created_at, decided_at').neq('status', 'pending').order('created_at', { ascending: false }).limit(50),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <OpsPageHeader icon={Bot} tone="violet" eyebrow="מנכ״ל AI" title={CEO_NAME} description={`כל שינוי ש${CEO_NAME} מציע ממתין כאן ובטלגרם לאישור שלך. פג תוקף אחרי 24 שעות.`} />

      <OpsGroup>
        <OpsRow href="/ops/ceo/settings" icon={Settings} tone="slate" title="הגדרות" />
        <OpsRow href="/ops/ceo/security" icon={ShieldCheck} tone="emerald" title="אבטחה" desc="Face ID, נעילה ושחרור" />
        <OpsRow href="/ops/ceo/prefs" icon={Moon} tone="amber" title="הוראות ושקט" desc="בקשות קבועות ושבת" />
        <OpsRow href="/ops/ceo/insights" icon={ListChecks} tone="sky" title="משימות ואיכות" />
        <OpsRow href="/ops/ceo/dev-forwards" icon={Wrench} tone="rose" title="הועבר לאורי" />
      </OpsGroup>

      <OpsGroup title={pendingErr ? 'ממתין לאישור' : `ממתין לאישור (${pending?.length ?? 0})`}>
        {pendingErr ? <p role="alert" className="px-4 py-3.5 text-[15px] text-energy-700">הפעולות הממתינות לא נטענו. רעננו את הדף.</p> : null}
        {!pendingErr && !pending?.length ? <p className="px-4 py-3.5 text-[15px] text-ink-faint">אין פעולות ממתינות</p> : null}
        <PendingApprovals decide={decide} items={(pending ?? []).map((a) => ({ id: a.id, summary: a.summary, tool: a.tool, when: fmt.format(new Date(a.created_at)) }))} />
      </OpsGroup>

      <OpsGroup title="היסטוריה">
        {historyErr ? <p role="alert" className="px-4 py-3.5 text-[15px] text-energy-700">ההיסטוריה לא נטענה. רעננו את הדף.</p> : null}
        {!historyErr && !history?.length ? <p className="px-4 py-3.5 text-[15px] text-ink-faint">עוד אין היסטוריה</p> : null}
        {history?.map((a) => (
          <div key={a.id} className="flex min-w-0 items-start justify-between gap-3 px-4 py-3 text-sm">
            <span className="line-clamp-2 min-w-0 break-words text-ink [overflow-wrap:anywhere]">{a.summary}</span>
            <span className="shrink-0 text-xs text-ink-faint">{STATUS[a.status] ?? a.status} · {fmt.format(new Date(a.decided_at ?? a.created_at))}</span>
          </div>
        ))}
      </OpsGroup>
    </div>
  );
}
