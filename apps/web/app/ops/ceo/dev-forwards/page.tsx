import { revalidatePath } from 'next/cache';
import { ensureOpsAdminServer, opsActorId } from '@/lib/auth/ensure-ops-admin-server';
import { decideCapability } from '@/lib/ceo/dev-forward';
import { createAdminClient } from '@/lib/supabase/admin';
import { CEO_NAME } from '@/lib/ceo/agent';
import { Wrench } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { Card } from '@/components/ui';
import { RowDecision } from '@/components/gideon/Decisions';
import type { OpsDecision } from '@/lib/ceo/ops-decide';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'הועבר לאורי' };

const fmt = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS: Record<string, string> = { proposed: 'ממתין לאישור שלך', new: 'חדש, מחכה לאורי', in_progress: 'אורי עובד על זה', done: 'טופל', rejected: 'נדחה' };

async function decide(rawId: string, rawApprove: boolean): Promise<OpsDecision> {
  'use server';
  await ensureOpsAdminServer();
  const db = createAdminClient();
  const id = String(rawId);
  const approve = rawApprove === true;
  const title = await decideCapability(db, id, approve);
  await db.from('admin_audit_log').insert({ actor_id: await opsActorId(), method: 'ACTION', path: '/ops/ceo/dev-forwards decide', detail: { id, approve } });
  revalidatePath('/ops/ceo/dev-forwards');
  if (title === null) return { tone: 'danger', text: 'לא עודכן. ייתכן שהבקשה כבר טופלה.' };
  return { tone: 'success', text: approve ? 'אושר. אורי יבנה את זה.' : 'נדחה.' };
}

/** Ops: findings Gideon forwarded to Or (GitHub issues labeled from-gideon). */
export default async function DevForwardsPage() {
  await ensureOpsAdminServer();
  const db = createAdminClient();
  const { data, error } = await db.from('ceo_dev_forwards').select('id, created_at, source, status, title, issue_number, issue_url, or_notes, handled_at, kind, risk, approval').neq('status', 'draft').order('created_at', { ascending: false }).limit(100);
  const rows = (data ?? []) as { id: string; created_at: string; source: string; status: string; title: string | null; issue_number: number | null; issue_url: string | null; or_notes: string | null; handled_at: string | null; kind: string; risk: string; approval: string }[];
  return (
    <div className="flex flex-col gap-4">
      <OpsPageHeader icon={Wrench} title="הועבר לאורי" description={`תקלות ובקשות ש${CEO_NAME} העביר לאורי, בלי פרטים מזהים של משתמשים. בקשה רגישה מחכה כאן לאישור שלך.`} />
      {error ? <Card role="alert">הרשימה לא נטענה. רעננו את הדף.</Card> : !rows.length ? <Card>עוד לא הועבר כלום</Card> : null}
      {rows.map((r) => (
        <Card key={r.id} className="flex flex-col gap-1">
          <div className="font-semibold text-ink">{r.kind === 'capability_request' ? 'בקשת יכולת: ' : ''}{r.title ?? 'ללא כותרת'}{r.risk === 'sensitive' ? ' · רגיש' : ''}</div>
          <RowDecision id={r.id} open={r.approval === 'pending'} decide={decide} approveLabel="לאשר לאורי לבנות" rejectLabel="לא צריך" />
          {r.approval === 'approved' ? <div className="text-[13px] text-ink-faint">אושר על ידך</div> : null}
          <div className="text-[13px] text-ink-faint">
            {fmt.format(new Date(r.created_at))} · {r.approval === 'pending' ? STATUS.proposed : (STATUS[r.status] ?? r.status)}
            {r.issue_url ? (
              <>
                {' · '}
                <a href={r.issue_url} target="_blank" rel="noreferrer" className="underline" dir="ltr">#{r.issue_number}</a>
              </>
            ) : null}
            {r.handled_at ? ` · טופל ${fmt.format(new Date(r.handled_at))}` : null}
          </div>
          {r.or_notes ? <div className="text-sm text-ink-soft">הערות אורי: {r.or_notes}</div> : null}
        </Card>
      ))}
    </div>
  );
}
