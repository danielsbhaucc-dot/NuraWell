'use client';

import { SimpleBackgroundPanel } from '@/components/admin/BackgroundStage';
import { applyRegisterBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';

export function AdminRegisterBackgroundPanel() {
  return (
    <SimpleBackgroundPanel
      api="/api/v1/admin/register-background" apply={applyRegisterBackgroundFromAsset} title="רקע דף ההרשמה" pickTitle="רקע הרשמה"
      description="התמונה שרואים כשנרשמים לאתר." empty="אין תמונה. דף ההרשמה מציג את הרקע הרגיל."
    />
  );
}
