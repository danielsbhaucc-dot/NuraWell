import { NextResponse } from 'next/server';
import { internalApiError } from '@/lib/api/error-response';
import { requireApiSession } from '@/lib/api/route-guards';
import { getUserEnrollment } from '@/lib/challenge/enrollment';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireApiSession(request);
  if (!auth.ok) return auth.response;

  const enrollment = await getUserEnrollment(auth.supabase, auth.user.id);
  if (!enrollment) {
    return NextResponse.json({ error: 'Not enrolled' }, { status: 404 });
  }

  const { data, error } = await auth.supabase
    .from('challenge_enrollments')
    .update({
      intro_completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', enrollment.id)
    .eq('user_id', auth.user.id)
    .select('*')
    .single();

  if (error) {
    return internalApiError(error);
  }

  return NextResponse.json({ enrollment: data });
}

// Cap function time so a hung upstream call cannot burn active CPU for the 300s default.
export const maxDuration = 30;
