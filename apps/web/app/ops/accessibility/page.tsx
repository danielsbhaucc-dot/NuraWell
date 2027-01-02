import { Accessibility } from 'lucide-react';
import { AdminAccessibilityPanel } from '@/components/admin/AdminAccessibilityPanel';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';

export const dynamic = 'force-dynamic';

export default function OpsAccessibilityPage() {
  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={Accessibility}
        title="נגישות"
        description="תיאורים לתמונות ולמדיה, ומה עוד חסר בתוכן."
      />
      <AdminAccessibilityPanel />
    </div>
  );
}
