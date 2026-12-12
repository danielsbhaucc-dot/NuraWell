'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, BrainCircuit, Sparkles, Wand2 } from 'lucide-react';

type AdminAiAssistantCardProps = {
  opsHref: (path: string) => string;
};

function resolveCopy(pathname: string) {
  if (pathname.includes('/users')) {
    return {
      title: 'AI Admin על המשתמשים',
      body: 'פתח משתמש כדי לראות זיכרון אלמוג, עלויות ודפוסי התקדמות. השלב הבא: סיכום התערבות אוטומטי לפי משתמש.',
      href: '/users',
      cta: 'למשתמשים',
      icon: BrainCircuit,
    };
  }
  if (pathname.includes('/costs')) {
    return {
      title: 'AI על עלויות ותפעול',
      body: 'הדוח מראה עלויות AI, וידאו והתראות. השתמש בו כדי לזהות חריגות ולכוון מודלים זולים למסכי background.',
      href: '/costs',
      cta: 'בדוק עלויות',
      icon: BarChart3,
    };
  }
  if (pathname.includes('/journey-hub')) {
    return {
      title: 'מצב סוכן למסעות',
      body: 'אפשר ליצור מסע שלם מ-prompt, ואז לפתוח כל צעד ל-AI-fill וליטוש תוכן.',
      href: '/journey-hub',
      cta: 'צור מסע ב-AI',
      icon: Wand2,
    };
  }
  if (pathname.includes('/journey') || pathname.includes('/steps')) {
    return {
      title: 'AI עורך תוכן מסע',
      body: 'לכל צעד יש מילוי חכם, שאלות חידוד, סריקת מחקרים וסנכרון לידע של אלמוג.',
      href: '/steps/new',
      cta: 'צעד חדש עם AI',
      icon: Wand2,
    };
  }
  if (pathname.includes('/system-rag-ingest')) {
    return {
      title: 'AI Knowledge Layer',
      body: 'זה המקום להזין ולסנכרן ידע שאלמוג יכול לשלוף בשיחות. כל תוכן כאן הופך לזיכרון מערכת.',
      href: '/system-rag-ingest',
      cta: 'ניהול ידע',
      icon: BrainCircuit,
    };
  }
  return {
    title: 'Ops AI-First',
    body: 'כל פעולה ניהולית צריכה להתחבר לאלמוג: יצירת מסעות, זיכרון משתמשים, RAG, עלויות ותובנות.',
    href: '/journey-hub',
    cta: 'התחל מיצירת מסע',
    icon: Sparkles,
  };
}

export function AdminAiAssistantCard({ opsHref }: AdminAiAssistantCardProps) {
  const pathname = usePathname();
  const copy = resolveCopy(pathname);
  const Icon = copy.icon;

  return (
    <section
      dir="rtl"
      className="relative overflow-hidden rounded-2xl bg-surface/85 px-4 py-4 ring-1 ring-hairline/70 shadow-float backdrop-blur-md sm:px-5"
    >
      {/* Category accent: a single violet edge, never a tinted fill (one background layer per area). */}
      <span aria-hidden className="absolute inset-y-3 inset-s-0 w-[3px] rounded-full bg-linear-to-b from-iris-500 to-primary-600" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3 text-start">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-iris-800 to-iris-700 text-on-dark shadow-btn">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[15px] font-extrabold text-ink">{copy.title}</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{copy.body}</p>
          </div>
        </div>
        <Link
          prefetch={false}
          href={opsHref(copy.href)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-surface px-4 py-2 text-sm font-bold text-iris-800 ring-1 ring-iris-500/30 shadow-float transition-[background-color,transform] duration-200 ease-(--ease-spring) hover:bg-surface-elevated active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-iris-600"
        >
          <Sparkles className="h-4 w-4" aria-hidden />
          {copy.cta}
        </Link>
      </div>
    </section>
  );
}
