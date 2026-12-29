import type { Metadata } from 'next';
import { BookOpen } from 'lucide-react';
import { AlmogKnowledgeManager } from '@/components/admin/AlmogKnowledgeManager';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';

export const metadata: Metadata = {
  title: 'ניהול ידע של אלמוג',
  robots: { index: false, follow: false },
};

export default function SystemRagIngestPage() {
  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={BookOpen}
        title="הידע של אלמוג"
        description="כל מה שאלמוג יודע ומשתמש בו בשיחות. שמירה מעדכנת אותו מיד."
      />
      <AlmogKnowledgeManager />
    </div>
  );
}
