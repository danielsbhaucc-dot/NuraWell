import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonBody } from '@/lib/api/json-request';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { jsonZodError } from '@/lib/validation/zod-http';
import {
  buildStepImportPlan,
  STEP_IMPORT_MAX_SOURCE_CHARS,
  type ExistingStation,
  type ExistingStep,
} from '@/lib/module-api/journey/lib-journey-step-import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1';
export const maxDuration = 60;

/** Hebrew text is ~2 bytes/char in UTF-8; the JSON envelope adds a little. */
const BODY_MAX_BYTES = 2 * 1024 * 1024;

const bodySchema = z
  .object({
    source: z.string().min(1).max(STEP_IMPORT_MAX_SOURCE_CHARS),
    format: z.enum(['json', 'markdown']).optional(),
    /** true (default) = only build the plan; false = write it. */
    dryRun: z.boolean().optional(),
  })
  .strict();

/**
 * Bulk import of journey lessons. POST { source, format?, dryRun? }.
 * The plan is rebuilt from the source on every call (also on confirm), so the write always matches
 * the current DB. New lessons are drafts; updates never change is_published. Nothing is written
 * when the plan has any error.
 */
export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 30, windowSeconds: 60 },
    { limit: 300, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request, { maxBytes: BODY_MAX_BYTES });
  if (!raw.ok) return raw.response;
  const parsed = bodySchema.safeParse(raw.value);
  if (!parsed.success) return jsonZodError(parsed.error);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = auth.supabase as any;
  const [stRes, stepRes] = await Promise.all([
    sb.from('journey_stations').select('id, title, sort_order'),
    sb.from('journey_steps').select('id, title, station_id, step_number, is_published, text_content, quiz_questions, game_items'),
  ]);
  if (stRes.error || stepRes.error) {
    return NextResponse.json({ error: 'טעינת התוכן הקיים נכשלה' }, { status: 500 });
  }

  const plan = buildStepImportPlan({
    source: parsed.data.source,
    format: parsed.data.format,
    existingStations: (stRes.data ?? []) as ExistingStation[],
    existingSteps: (stepRes.data ?? []) as ExistingStep[],
  });

  if (parsed.data.dryRun !== false) return NextResponse.json({ plan, applied: false });
  if (!plan.ok) return NextResponse.json({ plan, applied: false, error: 'יש שגיאות בקובץ — לא נשמר דבר' }, { status: 422 });

  // 1) New stations
  const stationIds = new Map<string, string>();
  if (plan.stations.length) {
    const { data, error } = await sb
      .from('journey_stations')
      .insert(plan.stations.map((s) => ({ title: s.title, sort_order: s.sort_order, description: s.description })))
      .select('id, title');
    if (error) return NextResponse.json({ plan, applied: false, error: 'יצירת התחנות נכשלה' }, { status: 500 });
    for (const row of (data ?? []) as { id: string; title: string }[]) stationIds.set(row.title, row.id);
  }
  const stationIdFor = (l: (typeof plan.lessons)[number]): string | null | undefined => {
    if (!l.station) return undefined; // keep the current station on update; none on create
    return l.station.kind === 'existing' ? l.station.id : stationIds.get(l.station.title) ?? null;
  };

  const results: { index: number; title: string; action: 'create' | 'update'; id?: string; error?: string }[] = [];

  // 2) New lessons (one insert, always drafts)
  const creates = plan.lessons.filter((l) => l.action === 'create');
  if (creates.length) {
    const rows = creates.map((l) => {
      const sid = stationIdFor(l);
      return { ...l.payload, is_published: false, ...(sid !== undefined ? { station_id: sid } : {}) };
    });
    const { data, error } = await sb.from('journey_steps').insert(rows).select('id, title');
    if (error) {
      for (const l of creates) results.push({ index: l.index, title: l.title, action: 'create', error: 'השמירה נכשלה' });
    } else {
      ((data ?? []) as { id: string }[]).forEach((row, i) =>
        results.push({ index: creates[i].index, title: creates[i].title, action: 'create', id: row.id }),
      );
    }
  }

  // 3) Updates (is_published is never in the payload)
  for (const l of plan.lessons.filter((x) => x.action === 'update')) {
    const sid = stationIdFor(l);
    const { is_published: _ignored, ...payload } = l.payload;
    const { error } = await sb
      .from('journey_steps')
      .update({ ...payload, ...(sid !== undefined ? { station_id: sid } : {}), updated_at: new Date().toISOString() })
      .eq('id', l.id);
    results.push({ index: l.index, title: l.title, action: 'update', id: l.id, ...(error ? { error: 'העדכון נכשל' } : {}) });
  }

  results.sort((a, b) => a.index - b.index);
  const failed = results.filter((r) => r.error).length;
  return NextResponse.json({ plan, applied: true, results, failed }, { status: failed ? 207 : 200 });
}
