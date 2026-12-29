'use client';

import { ProductSwitcher } from './ProductSwitcher';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  Accessibility,
  ArrowLeft,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  FlaskConical,
  Globe,
  LayoutDashboard,
  BookOpen,
  Layers,
  Map,
  Menu,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
  Trophy,
  UserCircle,
  X,
  Bot,
  BellRing,
  BookMarked,
  BrainCircuit,
  SearchCheck,
  ShieldCheck,
  Scale,
  Boxes,
  Lock,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../../lib/cn';
import { NuraWellLogo } from '@/components/shared/NuraWellLogo';
import { OpsSessionGuard } from './OpsSessionGuard';
import { AdminNotificationsBell } from './AdminNotificationsBell';
import { MediaManagerProvider } from '@/lib/module-api/site-content/components-media-manager-MediaManagerProvider';
import { AdminMediaManagerLauncher } from '@/lib/module-api/site-content/components-media-manager-AdminMediaManagerLauncher';

const SIDEBAR_COLLAPSED_KEY = 'nura-admin-sidebar-collapsed';

type AdminShellProps = {
  children: React.ReactNode;
  /** שם פרטי מהפרופיל; אם ריק — מציגים רק שלום עם אימוג׳י */
  adminFirstName: string;
  /** שם מלא לכותרת */
  adminDisplayName?: string;
  /** תמונת פרופיל (אופציונלי) */
  adminAvatarUrl?: string | null;
  /** כתובת האתר הציבורי (ללא סלאש סיום) — ממסד / env */
  mainAppBase: string;
};

/** תואם גם rewrite מ־ops.example.com/journey וגם גישה ישירה ל־/ops/journey בפיתוח */
function normalizeOpsPathname(pathname: string): string {
  const p = pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  if (p.startsWith('/ops')) return p;
  if (p === '/' || p === '') return '/ops';
  return `/ops${p}`;
}

type NavItem = {
  /** Path under the Ops root ('' = home). */
  path: string;
  label: string;
  icon: LucideIcon;
  /** Longer name for the tooltip and the top bar. */
  title?: string;
  /** Active test on the normalized `/ops/...` pathname. */
  match: (np: string) => boolean;
};
type NavSection = { id: string; label: string; items: NavItem[] };

const under = (base: string) => (np: string) => np === base || np.startsWith(`${base}/`);

/**
 * The whole console in six sections. Every destination of the previous menu is here (same href); the
 * Almog fold-out and the boxed "settings" block became plain sections so nothing hides below the fold.
 */
const NAV: NavSection[] = [
  {
    id: 'overview',
    label: 'סקירה',
    items: [
      { path: '', label: 'ראשי', icon: LayoutDashboard, title: 'לוח בקרה', match: (np) => np === '/ops' },
      { path: '/business', label: 'מדדים עסקיים', icon: TrendingUp, match: under('/ops/business') },
      { path: '/costs', label: 'עלויות', icon: DollarSign, match: under('/ops/costs') },
      { path: '/errors', label: 'יומנים ושגיאות', icon: AlertTriangle, match: under('/ops/errors') },
    ],
  },
  {
    id: 'content',
    label: 'תוכן',
    items: [
      { path: '/journey/content', label: 'מרכז התוכן', icon: Layers, title: 'תוכן: איפה ממלאים שיעורים, מדריכים ועוד', match: (np) => np === '/ops/journey/content' },
      {
        path: '/journey',
        label: 'מסע וצעדים',
        icon: Map,
        match: (np) =>
          (np.startsWith('/ops/journey') && np !== '/ops/journey/content') || np === '/ops/journey-hub' || np.startsWith('/ops/steps'),
      },
      { path: '/guides', label: 'מדריכים', icon: BookOpen, match: under('/ops/guides') },
      { path: '/challenge', label: 'אתגר', icon: Trophy, title: 'אתגר 14 יום', match: under('/ops/challenge') },
      { path: '/audio', label: 'מוזיקת רקע', icon: Music, match: under('/ops/audio') },
    ],
  },
  {
    id: 'people',
    label: 'אנשים',
    items: [
      { path: '/users', label: 'משתמשים', icon: UserCircle, match: under('/ops/users') },
      { path: '/demo-access', label: 'קישורי דמו', icon: FlaskConical, match: under('/ops/demo-access') },
      {
        path: '/mentors',
        label: 'אלמוג ומנטורים',
        icon: Sparkles,
        title: 'אלמוג — הגדרות ואימון',
        match: (np) => np === '/ops/mentors' || np === '/ops/almog',
      },
    ],
  },
  {
    id: 'ai',
    label: 'בינה מלאכותית',
    items: [
      { path: '/ceo', label: 'גדעון', icon: BrainCircuit, title: 'גדעון, המנכ״ל הדיגיטלי', match: under('/ops/ceo') },
      { path: '/system-rag-ingest', label: 'הידע של אלמוג', icon: BookMarked, match: (np) => np === '/ops/system-rag-ingest' },
      { path: '/debug-rag', label: 'בדיקת זיכרון', icon: SearchCheck, match: (np) => np === '/ops/debug-rag' },
      { path: '/ai-testers', label: 'סוכני בדיקה', icon: Bot, title: 'סוכני AI שמשחקים לקוחות ומדווחים', match: under('/ops/ai-testers') },
      { path: '/notify-quality', label: 'איכות התראות', icon: BellRing, match: (np) => np === '/ops/notify-quality' },
    ],
  },
  {
    id: 'system',
    label: 'מערכת',
    items: [
      { path: '/products', label: 'כל המוצרים', icon: Boxes, match: (np) => np === '/ops/products' },
      { path: '/qc', label: 'בקרת איכות', icon: ShieldCheck, match: (np) => np === '/ops/qc' },
      { path: '/site-settings', label: 'הגדרות אתר', icon: Globe, match: (np) => np === '/ops/site-settings' },
    ],
  },
  {
    id: 'policy',
    label: 'מדיניות',
    items: [
      { path: '/accessibility', label: 'נגישות', icon: Accessibility, title: 'כלי נגישות', match: (np) => np === '/ops/accessibility' },
      { path: '/privacy', label: 'פרטיות', icon: Lock, match: (np) => np === '/ops/privacy' },
      { path: '/legal', label: 'משפטי', icon: Scale, match: (np) => np === '/ops/legal' },
    ],
  },
];

export function AdminShell({
  children,
  adminFirstName,
  adminDisplayName = 'מנהל',
  adminAvatarUrl = null,
  mainAppBase,
}: AdminShellProps) {
  const pathname = usePathname();
  const np = normalizeOpsPathname(pathname);
  const opsHref = (path: string) => {
    const suffix = path.startsWith('/') ? path : `/${path}`;
    return pathname.startsWith('/ops') ? `/ops${suffix}` : suffix;
  };
  const homeHref = pathname.startsWith('/ops') ? '/ops' : '/';
  const hrefFor = (p: string) => (p === '' ? homeHref : opsHref(p));
  const coursesHref = mainAppBase ? `${mainAppBase}/home` : '/home';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarCollapseReady, setSidebarCollapseReady] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  const isHome = np === '/ops';
  const isUsers = np === '/ops/users' || np.startsWith('/ops/users/');
  const isDemoAccess = np === '/ops/demo-access' || np.startsWith('/ops/demo-access/');
  const isAlmogSettings = np === '/ops/almog' || np === '/ops/mentors';
  const isJourneyManage =
    np.startsWith('/ops/journey') || np.startsWith('/ops/steps') || np === '/ops/journey-hub' || np.startsWith('/ops/audio');

  const activeItem = NAV.flatMap((s) => s.items).find((i) => i.match(np));
  const activeSection = NAV.find((s) => s.items.includes(activeItem as NavItem));

  useEffect(() => {
    try {
      setSidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
    } catch {
      /* ignore */
    }
    setSidebarCollapseReady(true);
  }, []);

  useEffect(() => {
    if (!sidebarCollapseReady) return;
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [sidebarCollapsed, sidebarCollapseReady]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [sidebarOpen]);

  // The rail scrolls on short screens: keep the current page's row in view.
  useEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [np]);

  // Lets global CSS place shared overlays (the a11y launcher) around the rail.
  useEffect(() => {
    document.documentElement.setAttribute('data-ops-shell', '');
    return () => document.documentElement.removeAttribute('data-ops-shell');
  }, []);

  const greetingName = adminFirstName.trim();
  // Same on server (UTC) and client — avoids a hydration mismatch (React #418) on every Ops page.
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jerusalem' }).format(new Date()));
  const dayPart = hour < 12 ? 'בוקר טוב' : hour < 17 ? 'צהריים טובים' : hour < 21 ? 'ערב טוב' : 'לילה טוב';

  const showNavLabels = !sidebarCollapsed;
  const mainPadLg = sidebarCollapsed ? 'lg:ps-19' : 'lg:ps-68';

  const navLinkClass = (active: boolean) =>
    cn(
      'group/nav relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-[15px] transition-[background-color,color] duration-200 ease-(--ease-spring) lg:min-h-10 lg:text-[14px]',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-teal',
      !showNavLabels && 'lg:justify-center lg:px-0',
      active
        ? 'bg-on-dark/10 font-semibold text-on-dark'
        : 'text-on-dark-soft/85 hover:bg-on-dark/6 hover:text-on-dark',
    );

  const bottomNavClass = (active: boolean) =>
    cn(
      'relative flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-2 text-[11px] font-semibold transition-colors',
      active ? 'text-primary-800' : 'text-ink-faint',
    );

  const topTitle = isHome ? null : activeItem?.label ?? 'פאנל ניהול';

  return (
    <MediaManagerProvider>
    <div
      className="ops-canvas min-h-dvh font-sans text-ink antialiased touch-manipulation"
      dir="rtl"
    >
      <OpsSessionGuard />

      <aside
        className={cn(
          'fixed top-0 inset-s-0 z-40 h-dvh max-h-dvh transition-[transform,width] duration-300 ease-(--ease-spring) motion-reduce:transition-none',
          'w-[min(18rem,calc(100vw-2.5rem))]',
          sidebarCollapsed ? 'lg:w-19' : 'lg:w-68',
          sidebarOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0',
        )}
        aria-label="תפריט פאנל הניהול"
      >
        <div
          className={cn(
            'public-dark ops-rail flex h-full min-h-0 flex-col overscroll-contain px-3 pb-4 pt-[max(1rem,env(safe-area-inset-top))]',
            sidebarCollapsed && 'lg:px-2',
          )}
        >
          <div
            className={cn(
              'mb-3 flex min-h-12 items-center justify-between gap-2',
              sidebarCollapsed && 'lg:flex-col lg:gap-3',
            )}
          >
            <Link
              prefetch={false}
              href={homeHref}
              className={cn('flex min-w-0 items-center gap-2.5 rounded-xl px-1 py-1', sidebarCollapsed && 'lg:justify-center lg:px-0')}
              onClick={() => setSidebarOpen(false)}
              title="NuraWell · פאנל ניהול"
            >
              <span className={cn('hidden size-10 shrink-0 items-center justify-center rounded-xl bg-on-dark-soft shadow-btn', sidebarCollapsed && 'lg:flex')}>
                <img src="/brand/nurawell-symbol.svg" alt="NuraWell" width={26} height={26} className="size-6.5" draggable={false} />
              </span>
              <span className={cn('flex min-w-0 items-center gap-2', sidebarCollapsed && 'lg:hidden')}>
                <NuraWellLogo tone="dark" size="sm" accessibleLabel="NuraWell" />
                <span className="rounded-md border border-on-dark/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-on-dark-soft" dir="ltr">
                  OPS
                </span>
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                className="hidden size-10 items-center justify-center rounded-xl text-on-dark-soft transition-colors hover:bg-on-dark/8 hover:text-on-dark focus-visible:outline-2 focus-visible:outline-glow-teal lg:inline-flex"
                aria-expanded={!sidebarCollapsed}
                aria-label={sidebarCollapsed ? 'הרחב תפריט צד' : 'כווץ תפריט צד'}
                title={sidebarCollapsed ? 'הרחב תפריט' : 'כווץ תפריט'}
              >
                {sidebarCollapsed ? <PanelRightOpen size={19} /> : <PanelRightClose size={19} />}
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="inline-flex size-11 items-center justify-center rounded-xl text-on-dark-soft hover:bg-on-dark/8 active:bg-on-dark/12 lg:hidden"
                aria-label="סגור תפריט"
              >
                <X size={22} />
              </button>
            </div>
          </div>

          <nav
            ref={navRef}
            className="ops-rail-scroll -mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-2"
            aria-label="ניווט פאנל ניהול"
          >
            {NAV.map((section, si) => (
              <div key={section.id} className={cn(si > 0 && 'mt-4')}>
                <p
                  className={cn(
                    'mb-1 px-3 text-[11px] font-semibold text-on-dark-soft/60',
                    !showNavLabels && 'lg:sr-only',
                  )}
                >
                  {section.label}
                </p>
                {!showNavLabels && si > 0 ? <span aria-hidden className="mx-auto mb-2 hidden h-px w-8 bg-on-dark/12 lg:block" /> : null}
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    const active = item === activeItem;
                    const Icon = item.icon;
                    return (
                      <li key={item.path || 'home'}>
                        <Link
                          prefetch={false}
                          href={hrefFor(item.path)}
                          onClick={() => setSidebarOpen(false)}
                          className={navLinkClass(active)}
                          aria-current={active ? 'page' : undefined}
                          title={item.title ?? item.label}
                        >
                          {active ? (
                            <span aria-hidden className="absolute inset-y-2 inset-s-0 w-[3px] rounded-full bg-linear-to-b from-glow to-glow-teal" />
                          ) : null}
                          <Icon
                            size={19}
                            className={cn('shrink-0 transition-colors', active ? 'text-glow-teal' : 'text-on-dark-soft/70 group-hover/nav:text-on-dark-soft')}
                            aria-hidden
                          />
                          <span className={cn('truncate', !showNavLabels && 'lg:sr-only')}>{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className={cn('mt-2 shrink-0 space-y-0.5 border-t border-on-dark/10 pt-3')}>
            <AdminMediaManagerLauncher
              className={navLinkClass(false)}
              label="ספריית מדיה"
              iconSize={19}
              labelClassName={cn('truncate', !showNavLabels && 'lg:sr-only')}
            />
            <Link
              prefetch={false}
              href={coursesHref}
              className={navLinkClass(false)}
              onClick={() => setSidebarOpen(false)}
              title="חזרה לאפליקציה"
            >
              <ArrowLeft size={19} className="shrink-0 text-on-dark-soft/70" aria-hidden />
              <span className={cn('truncate', !showNavLabels && 'lg:sr-only')}>חזרה לאפליקציה</span>
            </Link>
          </div>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 touch-none bg-forest-950/45 backdrop-blur-xs lg:hidden"
          aria-label="סגור תפריט"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <main
        className={cn(
          'relative z-10 flex min-h-dvh flex-col pb-[calc(4.75rem+env(safe-area-inset-bottom))] transition-[padding] duration-300 ease-(--ease-spring) motion-reduce:transition-none lg:pb-safe-bottom',
          mainPadLg,
        )}
      >
        <header className="safe-area-top sticky top-0 z-20 border-b border-hairline/60 bg-gc-canvas/80 backdrop-blur-xl backdrop-saturate-150">
          <div className="mx-auto flex min-h-15 w-full max-w-6xl items-center gap-2.5 px-3 py-2 sm:gap-3 sm:px-4 md:px-6">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface/85 text-ink shadow-float ring-1 ring-hairline/70 active:scale-[0.97] motion-reduce:active:scale-100 lg:hidden"
              aria-label="פתח תפריט"
              aria-expanded={sidebarOpen}
            >
              <Menu size={21} />
            </button>

            <div className="min-w-0 flex-1">
              {topTitle ? (
                <>
                  {/* One line: the page's own heading right below carries the title. */}
                  <p className="truncate text-sm text-ink-faint">
                    {activeSection ? (
                      <>
                        {activeSection.label}
                        <span aria-hidden className="mx-1.5 text-ink-400">/</span>
                      </>
                    ) : null}
                    <span className="font-semibold text-ink">{topTitle}</span>
                  </p>
                </>
              ) : (
                <>
                  <p className="truncate text-[11px] font-medium text-ink-faint">{dayPart}</p>
                  <p className="truncate font-display text-base font-extrabold leading-tight text-ink sm:text-[17px]">
                    {greetingName ? `שלום, ${greetingName}` : 'שלום'}
                  </p>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <ProductSwitcher />
              <AdminNotificationsBell opsHref={opsHref} />

              <div
                className="flex items-center gap-2 rounded-full sm:bg-surface/70 sm:py-1 sm:pe-1 sm:ps-3 sm:ring-1 sm:ring-hairline/60"
                title={adminDisplayName}
              >
                <div className="hidden min-w-0 flex-col items-end leading-tight sm:flex">
                  <span className="max-w-36 truncate text-[13px] font-bold text-ink">{adminDisplayName}</span>
                  <span className="text-[11px] font-medium text-ink-faint">מנהל מערכת</span>
                </div>
                <div className="relative size-9 shrink-0 overflow-hidden rounded-full bg-linear-to-br from-glow to-glow-teal p-[2px] shadow-btn">
                  <div className="relative h-full w-full overflow-hidden rounded-full bg-forest-800">
                    {adminAvatarUrl && adminAvatarUrl.startsWith('http') ? (
                      <Image
                        src={adminAvatarUrl}
                        alt={adminDisplayName}
                        fill
                        className="object-cover"
                        sizes="36px"
                        unoptimized
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center font-display text-sm font-black text-on-dark">
                        {adminDisplayName.charAt(0)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </header>

        <div
          id="main-content"
          className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-3 py-5 sm:space-y-8 sm:px-4 sm:py-6 md:px-6 md:py-8 safe-area-bottom"
        >
          {children}
        </div>
      </main>

      <nav
        className="fixed bottom-0 inset-e-0 inset-s-0 z-30 flex border-t border-hairline/70 bg-surface/90 px-1 py-1.5 shadow-[0_-8px_24px_-12px_rgba(4,20,14,0.18)] backdrop-blur-xl safe-area-bottom lg:hidden"
        aria-label="ניווט מהיר"
      >
        {[
          { href: homeHref, label: 'ראשי', icon: LayoutDashboard, active: isHome },
          { href: opsHref('/users'), label: 'משתמשים', icon: UserCircle, active: isUsers },
          { href: opsHref('/demo-access'), label: 'דמו', icon: FlaskConical, active: isDemoAccess },
          { href: opsHref('/mentors'), label: 'אלמוג', icon: Sparkles, active: isAlmogSettings },
          { href: opsHref('/journey'), label: 'מסע', icon: Map, active: isJourneyManage },
        ].map(({ href, label, icon: Icon, active }) => (
          <Link
            key={label}
            prefetch={false}
            href={href}
            onClick={() => setSidebarOpen(false)}
            className={bottomNavClass(active)}
            aria-current={active ? 'page' : undefined}
          >
            {active ? <span aria-hidden className="absolute top-0 h-[3px] w-7 rounded-full bg-linear-to-l from-glow to-glow-teal" /> : null}
            <Icon className={cn('h-5 w-5', active ? 'text-primary-800' : '')} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
    </div>
    </MediaManagerProvider>
  );
}
