import { ShieldCheck } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { ensureOpsAdminServer } from '@/lib/auth/ensure-ops-admin-server';
import { GideonSecurityPanel } from '@/components/gideon/GideonSecurityPanel';
import { OpsDevicesPanel } from '@/components/ops-access/OpsDevicesPanel';
import { SecurityKeysPanel } from '@/components/ops-access/SecurityKeysPanel';
import { AccessAuditFindings } from '@/components/ops/access/AccessAuditFindings';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'גדעון · אבטחה' };

export default async function Page() {
  await ensureOpsAdminServer();
  return (
    <div className="flex flex-col gap-5">
      <OpsPageHeader icon={ShieldCheck} title="אבטחה של גדעון" description="אישור רגיל הוא הקשה אחת בטלגרם. מחיקות, הרשאות, הפעלה מחדש ופעולות על הרבה משתמשים דורשות Face ID בטלגרם." />
      <div className="flex max-w-3xl flex-col gap-5">
        <SecurityKeysPanel />
        <OpsDevicesPanel />
        <AccessAuditFindings />
        <GideonSecurityPanel />
      </div>
    </div>
  );
}
