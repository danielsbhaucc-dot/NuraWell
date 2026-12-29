import { FlaskConical } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { AdminDemoAccessPanel } from '@/components/admin/AdminDemoAccessPanel';

export const dynamic = 'force-dynamic';

export default function OpsDemoAccessPage() {
  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={FlaskConical}
        title="קישורי דמו"
        description="קישור זמני לצפייה באפליקציה עם משתמש דמו, בלי הרשמה ובלי הרשאות ניהול."
      />
      <AdminDemoAccessPanel />
    </div>
  );
}
