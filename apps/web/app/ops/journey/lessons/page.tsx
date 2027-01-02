import type { Metadata } from 'next';
import { createClient } from '@/lib/supabase/server';
import { StepListClient, type StepListRow, type StepListStation } from '@/components/admin/content/StepListClient';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'רשימת שיעורים' };

export default async function OpsJourneyLessonsPage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = (await createClient()) as any;
  const [{ data: stations }, { data: steps }] = await Promise.all([
    sb.from('journey_stations').select('id, title, sort_order').order('sort_order', { ascending: true }),
    sb
      .from('journey_steps')
      .select('id, title, step_number, is_published, station_id, updated_at')
      .order('step_number', { ascending: true }),
  ]);
  return (
    <StepListClient
      initialSteps={(steps ?? []) as StepListRow[]}
      stations={(stations ?? []) as StepListStation[]}
    />
  );
}
