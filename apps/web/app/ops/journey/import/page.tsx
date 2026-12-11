import type { Metadata } from 'next';
import { StepImportClient } from '@/components/admin/content/StepImportClient';

export const metadata: Metadata = { title: 'ייבוא שיעורים מקובץ' };

export default function OpsJourneyImportPage() {
  return <StepImportClient />;
}
