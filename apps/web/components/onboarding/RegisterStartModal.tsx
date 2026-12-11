'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Drawer } from 'vaul';
import { MessageCircle, Phone, X, FormInput, Lock } from 'lucide-react';
import Link from 'next/link';
import { useMediaMobile } from '@/lib/client/useMediaMobile';
import { MentorBubble } from './MentorBubble';
import {
  REGISTER_DRAWER_BODY_CLASS,
  REGISTER_DRAWER_CONTENT_CLASS,
  REGISTER_MODAL_PANEL_CLASS,
} from './register-modal-styles';

type RegisterStartModalProps = {
  open: boolean;
  onClose: () => void;
};

function RegisterStartBody({ onClose }: { onClose: () => void }) {
  return (
    <>
      <MentorBubble mentorId="dolev" className="mt-2 mb-5">
        <p>
          לפני שמתחילים — חשוב לי שתדעו: אני בינה מלאכותית. בלי שיפוט, בלי בושה, בלי צורך
          להתנצל על מה שעבר. רק ליווי אמיתי. 🌿
        </p>
        <p className="mt-2 text-on-dark/80 text-sm">איך נוח לכם להמשיך?</p>
      </MentorBubble>

      <ul className="space-y-3" role="list">
        <li>
          <div
            className="flex items-center gap-3 rounded-2xl border border-on-dark/10 bg-background-card/5 px-4 py-4 opacity-55 cursor-not-allowed"
            aria-disabled="true"
          >
            <Phone className="w-5 h-5 text-on-dark/50 shrink-0" />
            <span className="flex-1 text-start">
              <span className="block font-bold text-on-dark/70">שיחה עם דולב בטלפון</span>
              <span className="text-xs text-on-dark/50">בקרוב — עובדים על זה</span>
            </span>
            <Lock className="w-4 h-4 text-on-dark/40 shrink-0" aria-hidden />
          </div>
        </li>
        <li>
          <div
            className="flex items-center gap-3 rounded-2xl border border-on-dark/10 bg-background-card/5 px-4 py-4 opacity-55 cursor-not-allowed"
            aria-disabled="true"
          >
            <MessageCircle className="w-5 h-5 text-on-dark/50 shrink-0" />
            <span className="flex-1 text-start">
              <span className="block font-bold text-on-dark/70">וואטסאפ עם דולב</span>
              <span className="text-xs text-on-dark/50">בקרוב</span>
            </span>
            <Lock className="w-4 h-4 text-on-dark/40 shrink-0" aria-hidden />
          </div>
        </li>
        <li>
          <Link
            href="/register/form"
            prefetch
            onClick={onClose}
            className="flex items-center gap-3 rounded-2xl border border-primary-400/60 bg-linear-to-l from-primary-600/40 to-secondary-500/30 px-4 py-4 shadow-lg shadow-primary-500/20 hover:brightness-110 active:scale-[0.98] transition-all focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-400"
          >
            <FormInput className="w-5 h-5 text-primary-300 shrink-0" />
            <span className="flex-1 text-start">
              <span className="block font-bold text-on-dark">טופס קצר באתר</span>
              <span className="text-xs text-primary-100/90">כמה דקות — ואני כבר מכיר אתכם</span>
            </span>
            <span className="text-primary-300 text-lg" aria-hidden>
              →
            </span>
          </Link>
        </li>
      </ul>
    </>
  );
}

function MobileStartDrawer({ open, onClose }: RegisterStartModalProps) {
  return (
    <Drawer.Root open={open} onOpenChange={(v) => !v && onClose()} direction="bottom" shouldScaleBackground>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-200 bg-forest-950/55 backdrop-blur-[3px]" />
        <Drawer.Content dir="rtl" className={REGISTER_DRAWER_CONTENT_CLASS}>
          <Drawer.Title className="sr-only">איך תרצו להמשיך</Drawer.Title>
          <Drawer.Description className="sr-only">בחירת ערוץ הרשמה</Drawer.Description>

          <div className="shrink-0 rounded-t-[26px] px-5 pt-3 pb-2 relative">
            <div className="mb-3 flex justify-center">
              <div className="h-1.5 w-11 rounded-full bg-background-card/35" />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="absolute inset-e-4 top-4 w-11 h-11 rounded-xl bg-background-card/10 flex items-center justify-center text-on-dark/70 hover:bg-background-card/20"
              aria-label="סגור"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className={REGISTER_DRAWER_BODY_CLASS}>
            <RegisterStartBody onClose={onClose} />
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function DesktopStartModal({ open, onClose }: RegisterStartModalProps) {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-200 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-start-title"
        >
          <button
            type="button"
            className="absolute inset-0 bg-forest-950/60 backdrop-blur-sm"
            aria-label="סגור"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            className={`${REGISTER_MODAL_PANEL_CLASS} max-h-[92vh] overflow-y-auto rounded-3xl p-5 sm:p-6`}
          >
            <button
              type="button"
              onClick={onClose}
              className="absolute inset-e-4 top-4 w-11 h-11 rounded-xl bg-background-card/10 flex items-center justify-center text-on-dark/70 hover:bg-background-card/20"
              aria-label="סגור"
            >
              <X className="w-5 h-5" />
            </button>

            <h2 id="register-start-title" className="sr-only">
              איך תרצו להמשיך
            </h2>

            <RegisterStartBody onClose={onClose} />
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function RegisterStartModal({ open, onClose }: RegisterStartModalProps) {
  const mobile = useMediaMobile();

  if (mobile) {
    return <MobileStartDrawer open={open} onClose={onClose} />;
  }

  return <DesktopStartModal open={open} onClose={onClose} />;
}
