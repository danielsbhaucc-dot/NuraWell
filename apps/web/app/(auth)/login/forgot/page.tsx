import type { Metadata } from 'next';
import { AuthShell } from '@/components/onboarding/AuthShell';
import { ForgotPasswordForm } from './ForgotPasswordForm';

export const metadata: Metadata = {
  title: 'שכחתי סיסמה',
  description: 'איפוס הסיסמה לחשבון NuraWell.',
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <AuthShell hello="קורה לכולם" line="דקה אחת וממשיכים.">
      <ForgotPasswordForm />
    </AuthShell>
  );
}
