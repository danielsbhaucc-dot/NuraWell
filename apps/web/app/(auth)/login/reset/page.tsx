import type { Metadata } from 'next';
import { AuthShell } from '@/components/onboarding/AuthShell';
import { ResetPasswordForm } from './ResetPasswordForm';

export const metadata: Metadata = {
  title: 'בחירת סיסמה חדשה',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function ResetPasswordPage() {
  return (
    <AuthShell hello="נסדר את זה יחד" line="דקה אחת וממשיכים.">
      <ResetPasswordForm />
    </AuthShell>
  );
}
