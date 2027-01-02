import type { Metadata } from 'next';
import { ContentHubView } from '@/components/admin/content/ContentHubView';
import { loadContentCounts } from '@/components/admin/content/load-content-counts';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'מרכז התוכן' };

/** One map of every content editor in the console, with published / draft counts. */
export default async function OpsContentHubPage() {
  return <ContentHubView counts={await loadContentCounts()} />;
}
