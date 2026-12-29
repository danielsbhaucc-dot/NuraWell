import { Bot } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { OpsAiTestersPanel } from '@/components/ai-testers/OpsAiTestersPanel';

export const dynamic = 'force-dynamic';

export default function OpsAiTestersPage() {
  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={Bot}
        title="סוכני בדיקה"
        description="סוכני AI שמשחקים לקוחות לאורך זמן, ומדווחים על תקלות ועל החוויה."
      />
      <OpsAiTestersPanel />
    </div>
  );
}
