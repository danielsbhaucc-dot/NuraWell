import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadAgentView, testerForUser } from '@/lib/ai-testers/service';
import { TesterHub } from '@/components/ai-testers/TesterHub';

export const metadata = { title: 'מרכז הבודק', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Home base of an AI tester agent (Ops → סוכני AI). Any other account gets the normal 404. */
export default async function TesterPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const admin = createAdminClient();
  const tester = await testerForUser(admin, user.id);
  if (!tester) notFound();
  const { thread, newFromStaff } = await loadAgentView(admin, tester);
  return <TesterHub tester={tester} thread={thread} newFromStaff={newFromStaff} />;
}
