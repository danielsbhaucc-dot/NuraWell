import { Settings } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { ensureOpsAdminServer } from '@/lib/auth/ensure-ops-admin-server';
import { GideonSettingsPanel } from '@/components/admin/GideonSettingsPanel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'הגדרות גדעון' };

export default async function GideonSettingsPage() {
  await ensureOpsAdminServer();
  return (
    <div className="flex flex-col gap-5">
      <OpsPageHeader icon={Settings} title="הגדרות גדעון" />
      <div className="flex max-w-3xl flex-col gap-5">
        <GideonSettingsPanel />
      </div>
    </div>
  );
}
