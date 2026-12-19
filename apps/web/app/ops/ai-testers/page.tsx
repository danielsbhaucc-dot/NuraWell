import { Bot } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { OpsAiTestersPanel } from '@/components/ai-testers/OpsAiTestersPanel';

export const dynamic = 'force-dynamic';

export default function OpsAiTestersPage() {
  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={Bot}
        eyebrow="בדיקות לאורך זמן"
        title="סוכני AI"
        tone="violet"
        description="סוכני AI עם משימות מתוזמנות (Grok, ChatGPT, Claude ועוד) משחקים לקוחות לתקופה ומדווחים על באגים וחוויה. לכל סוכן חשבון נפרד, קישור אישי, תקרת הודעות ועלות, שיחה איתכם וזיכרון משלו."
      />
      <OpsAiTestersPanel />
    </div>
  );
}
