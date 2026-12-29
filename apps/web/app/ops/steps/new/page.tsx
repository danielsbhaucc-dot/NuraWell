import { createClient } from '@/lib/supabase/server';
import { StepEditor } from '@/components/admin/StepEditor';

export const dynamic = 'force-dynamic';

/** The next free step number: ?number= from the lists that already know it, otherwise one after the last step. */
export default async function NewStepPage({ searchParams }: { searchParams: Promise<{ number?: string | string[] }> }) {
  const asked = Number((await searchParams).number);
  let number = Number.isInteger(asked) && asked > 0 ? asked : undefined;
  if (!number) {
    const supabase = await createClient();
    const { data } = await supabase.from('journey_steps').select('step_number').order('step_number', { ascending: false }).limit(1).maybeSingle();
    if (data) number = data.step_number + 1;
  }
  return <StepEditor step={null} defaultStepNumber={number} />;
}
