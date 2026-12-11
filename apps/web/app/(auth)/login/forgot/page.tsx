import type { Metadata } from 'next';
import { ForgotPasswordForm } from './ForgotPasswordForm';

export const metadata: Metadata = {
  title: 'שכחתי סיסמה',
  description: 'איפוס הסיסמה לחשבון NuraWell.',
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <main id="main-content" dir="rtl" className="min-h-dvh bg-surface flex items-center justify-center px-4 py-10">
      <ForgotPasswordForm />
    </main>
  );
}
