import { Moon } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { ensureOpsAdminServer } from '@/lib/auth/ensure-ops-admin-server';
import { GideonPrefsPanel } from '@/components/gideon/GideonPrefsPanel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'גדעון · הוראות קבועות' };

export default async function Page() {
  await ensureOpsAdminServer();
  return (
    <div className="flex flex-col gap-5">
      <OpsPageHeader icon={Moon} title="הוראות ושקט" description="מתי ומה גדעון שולח לך. תשובה להודעה שכתבת לו נשלחת תמיד." />
      <div className="flex max-w-3xl flex-col gap-5">
        <GideonPrefsPanel />
      </div>
    </div>
  );
}
