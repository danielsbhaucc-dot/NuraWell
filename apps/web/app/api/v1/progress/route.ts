import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';
// Edge runs next to the user by default (fra1) — every Supabase round-trip then crosses to Sydney. Pin next to the DB.
export const preferredRegion = 'fra1';
import { readJsonBody } from '../../../../lib/api/json-request';
import { requireApiSession } from '../../../../lib/api/route-guards';
import { userWriteRateLimit } from '../../../../lib/api/rate-limit';

const progressBodySchema = z.object({
  lesson_id: z.string().uuid(),
  is_completed: z.boolean().optional(),
  task_progress: z.record(z.string().max(200), z.boolean()).refine((r) => Object.keys(r).length <= 200).optional(),
  habit_progress: z.record(z.string().max(200), z.array(z.boolean()).max(366)).refine((r) => Object.keys(r).length <= 200).optional(),
  time_spent_seconds: z.number().int().min(0).max(7200).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;

    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;

    const limited = await userWriteRateLimit(auth.user.id, 'progress-write', [{ limit: 60, windowSeconds: 60 }, { limit: 1000, windowSeconds: 3600 }]);
    if (limited) return limited;
    const parsedBody = progressBodySchema.safeParse(raw.value);
    if (!parsedBody.success) return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
    const body = parsedBody.data;

    const { supabase, user } = auth;
    const { lesson_id, is_completed, task_progress, habit_progress, time_spent_seconds } = body;

    const { data: existing } = await supabase
      .from('lesson_progress')
      .select('id, task_progress, habit_progress, time_spent_seconds')
      .eq('user_id', user.id)
      .eq('lesson_id', lesson_id)
      .maybeSingle();

    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
      last_accessed_at: new Date().toISOString(),
    };
    if (is_completed !== undefined) {
      updateData.is_completed = is_completed;
      updateData.completed_at = is_completed ? new Date().toISOString() : null;
    }
    if (task_progress !== undefined) updateData.task_progress = task_progress;
    if (habit_progress !== undefined) updateData.habit_progress = habit_progress;
    if (time_spent_seconds !== undefined) {
      const prev = (existing as { time_spent_seconds?: number } | null)?.time_spent_seconds ?? 0;
      updateData.time_spent_seconds = prev + time_spent_seconds;
    }

    if (existing) {
      const { error } = await (supabase
        .from('lesson_progress') as ReturnType<typeof supabase.from>)
        .update(updateData as Parameters<ReturnType<typeof supabase.from>['update']>[0])
        .eq('user_id', user.id)
        .eq('lesson_id', lesson_id);

      if (error) throw error;
    } else {
      const insertData = {
        user_id: user.id,
        lesson_id,
        is_completed: is_completed ?? false,
        completed_at: is_completed ? new Date().toISOString() : null,
        task_progress: task_progress ?? {},
        habit_progress: habit_progress ?? {},
        time_spent_seconds: time_spent_seconds ?? 0,
        last_accessed_at: new Date().toISOString(),
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from('lesson_progress') as any).insert(insertData);

      if (error) throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API /progress POST]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;

    const { supabase, user } = auth;

    const { searchParams } = new URL(request.url);
    const lessonId = searchParams.get('lesson_id');
    const courseId = searchParams.get('course_id');

    let query = supabase
      .from('lesson_progress')
      .select('lesson_id, is_completed, task_progress, habit_progress, time_spent_seconds')
      .eq('user_id', user.id);

    if (lessonId) query = query.eq('lesson_id', lessonId);
    if (courseId) {
      const { data: lessonIds } = await supabase
        .from('lessons')
        .select('id')
        .eq('course_id', courseId);
      const ids = (lessonIds as { id: string }[] | null)?.map(l => l.id) || [];
      if (ids.length > 0) query = query.in('lesson_id', ids);
    }

    const { data, error } = await query;
    if (error) throw error;

    return NextResponse.json({ data });
  } catch (error) {
    console.error('[API /progress GET]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
