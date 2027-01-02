import { Globe } from 'lucide-react';
import { SiteSettingsTabs } from '@/components/admin/SiteSettingsTabs';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';

export const dynamic = 'force-dynamic';

export default function OpsSiteSettingsPage() {
  return (
    <div className="space-y-5 sm:space-y-6">
      <OpsPageHeader
        icon={Globe}
        title="הגדרות אתר"
        description="כתובת האפליקציה, הרקעים של ההתחברות וההרשמה ומסך ״בקרוב״."
      />
      <SiteSettingsTabs />
    </div>
  );
}
