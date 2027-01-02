import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiSession } from '@/lib/api/route-guards';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertNotDemoAccessSession } from '@/lib/demo-access/server';
import { connection } from '@/lib/module-api/auth-signup/lib-auth-connection';
import { requireFreshOrStepUp } from '@/lib/auth/stepup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const deleteSchema = z.object({
  confirm_email: z.string().email('אימייל לא תקין'),
});

export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  const demoGate = await assertNotDemoAccessSession(auth.user.id);
  if (!demoGate.ok) {
    return NextResponse.json({ error: demoGate.message }, { status: 403 });
  }

  const rl = await consumeMultiRateLimits(auth.user.id, 'account-delete', [
    { limit: 3, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;

  const parsed = deleteSchema.safeParse(raw.value);
  if (!parsed.success) {
    return NextResponse.json({ error: 'נא לאשר את כתובת האימייל שלך' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: authUser } = await admin.auth.admin.getUserById(auth.user.id);
  const email = authUser.user?.email?.trim().toLowerCase();
  if (!email || email !== parsed.data.confirm_email.trim().toLowerCase()) {
    return NextResponse.json(
      { error: 'כתובת האימייל לא תואמת לחשבון. יש להזין את האימייל המדויק.' },
      { status: 400 }
    );
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', auth.user.id)
    .maybeSingle();

  if (profile?.role === 'admin') {
    return NextResponse.json(
      { error: 'מחיקת חשבון מנהל אינה זמינה דרך האפליקציה. אפשר לפנות לתמיכה.' },
      { status: 403 }
    );
  }

  // Irreversible: a stolen session alone must not delete the account.
  const { data: sess } = await auth.supabase.auth.getSession();
  const gate = await requireFreshOrStepUp(request, admin, auth.user.id, 'account.delete', sess.session?.access_token);
  if (!gate.ok) return gate.response;

  // The outside account first, if there is one (fail closed), then NuraWell's own data.
  const deletion = await connection.deleteAccount({ admin, userId: auth.user.id, email });
  if (!deletion.ok) return NextResponse.json({ error: deletion.error }, { status: deletion.status });
  return NextResponse.json({ ok: true, vectorsRemoved: deletion.removed.vectors, parent: deletion.external?.state, parentDeletionAt: deletion.external?.deletionAt });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
