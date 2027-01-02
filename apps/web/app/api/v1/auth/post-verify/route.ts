import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { sealSessionTrailFor } from '@/lib/security/session-trail-seal';
import { sendWelcomeDolevEmail } from '@/lib/auth/send-welcome-dolev-email';
import { scheduleWelcomeAfterVerify } from '@/lib/auth/schedule-welcome-after-verify';
import { scheduleAlmogKickoff } from '@/lib/auth/schedule-almog-kickoff';
import { userWriteRateLimit } from '@/lib/api/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** אחרי אימות (OTP / polling) — שליחת מייל דולב + תזמון גיבוי + פנייה ראשונה מאלמוג */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'לא מחובר' }, { status: 401 });
  }
  await sealSessionTrailFor(user.id);
  const limited = await userWriteRateLimit(user.id, 'auth-post-verify', [{ limit: 5, windowSeconds: 60 }, { limit: 20, windowSeconds: 86_400 }]);
  if (limited) return limited;
  if (!user.email_confirmed_at) {
    return NextResponse.json({ error: 'אימייל לא מאומת' }, { status: 400 });
  }

  const emailResult = await sendWelcomeDolevEmail(user.id);
  try {
    await scheduleWelcomeAfterVerify(user.id);
  } catch (e) {
    console.warn('[post-verify] welcome schedule failed', e);
  }
  try {
    await scheduleAlmogKickoff(user.id);
  } catch (e) {
    console.warn('[post-verify] almog kickoff schedule failed', e);
  }

  return NextResponse.json({
    ok: true,
    email: emailResult,
  });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
