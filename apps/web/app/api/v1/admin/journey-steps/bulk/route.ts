import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { jsonZodError } from '@/lib/validation/zod-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1';
export const maxDuration = 30;

const ids = z.array(z.string().uuid()).min(1).max(500);

const bodySchema = z.discriminatedUnion('action', [
  /** Publish / unpublish many lessons at once. */
  z.object({ action: z.enum(['publish', 'unpublish']), ids }).strict(),
  /**
   * Reorder: `ids` in the new order. The lessons keep the same set of step numbers they already use,
   * redistributed in the new order — so their position relative to lessons that were not sent is unchanged.
   */
  z.object({ action: z.literal('reorder'), ids }).strict(),
]);

export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 60, windowSeconds: 60 },
    { limit: 600, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = bodySchema.safeParse(raw.value);
  if (!parsed.success) return jsonZodError(parsed.error);
  const body = parsed.data;
  if (new Set(body.ids).size !== body.ids.length) {
    return NextResponse.json({ error: 'אותו שיעור נשלח פעמיים' }, { status: 400 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = auth.supabase as any;
  const now = new Date().toISOString();

  if (body.action === 'publish' || body.action === 'unpublish') {
    const { data, error } = await sb
      .from('journey_steps')
      .update({ is_published: body.action === 'publish', updated_at: now })
      .in('id', body.ids)
      .select('id, is_published');
    if (error) return NextResponse.json({ error: 'העדכון נכשל' }, { status: 500 });
    return NextResponse.json({ updated: (data ?? []).length, steps: data ?? [] });
  }

  const { data: rows, error: loadErr } = await sb.from('journey_steps').select('id, step_number').in('id', body.ids);
  if (loadErr) return NextResponse.json({ error: 'טעינת השיעורים נכשלה' }, { status: 500 });
  const current = (rows ?? []) as { id: string; step_number: number }[];
  if (current.length !== body.ids.length) {
    return NextResponse.json({ error: 'חלק מהשיעורים לא נמצאו — רעננו את הדף' }, { status: 409 });
  }
  const numbers = current.map((r) => r.step_number).sort((a, b) => a - b);
  // Duplicated numbers would make the order ambiguous: spread them so every lesson gets its own slot.
  for (let i = 1; i < numbers.length; i++) if (numbers[i] <= numbers[i - 1]) numbers[i] = numbers[i - 1] + 1;
  const byId = new Map(current.map((r) => [r.id, r.step_number]));
  const changes = body.ids
    .map((id, i) => ({ id, step_number: numbers[i] }))
    .filter((c) => byId.get(c.id) !== c.step_number);

  for (const c of changes) {
    const { error } = await sb.from('journey_steps').update({ step_number: c.step_number, updated_at: now }).eq('id', c.id);
    if (error) return NextResponse.json({ error: 'שמירת הסדר נכשלה באמצע — רעננו ונסו שוב' }, { status: 500 });
  }
  return NextResponse.json({ updated: changes.length, steps: body.ids.map((id, i) => ({ id, step_number: numbers[i] })) });
}
