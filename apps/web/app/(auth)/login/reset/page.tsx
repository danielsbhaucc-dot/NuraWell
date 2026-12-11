import type { Metadata } from 'next';
import { ResetPasswordForm } from './ResetPasswordForm';

export const metadata: Metadata = {
  title: 'בחירת סיסמה חדשה',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function ResetPasswordPage() {
  return (
    <main id="main-content" dir="rtl" className="min-h-dvh bg-surface flex items-center justify-center px-4 py-10">
      <ResetPasswordForm />
    </main>
  );
}
