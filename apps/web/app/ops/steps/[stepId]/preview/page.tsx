import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { JourneyStep } from '@/lib/types/journey';
import { StepLessonPreview, previewFromStep } from '@/components/admin/content/StepLessonPreview';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'תצוגה מקדימה של שיעור' };

export default async function OpsStepPreviewPage({ params }: { params: Promise<{ stepId: string }> }) {
  const { stepId } = await params;
  const supabase = await createClient();
  const { data: step } = await supabase
    .from('journey_steps')
    .select('*, journey_stations(id, title, sort_order)')
    .eq('id', stepId)
    .maybeSingle();
  if (!step) notFound();
  const s = step as unknown as JourneyStep;
  return (
    <div data-member-preview>
      <StepLessonPreview stepId={s.id} isPublished={Boolean(s.is_published)} lesson={previewFromStep(s)} />
    </div>
  );
}
