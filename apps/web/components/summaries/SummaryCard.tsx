/**
 * SummaryCard — תצוגת כרטיס יחיד של סיכום תקופתי.
 *
 * Pure presentational. מקבל row של `periodic_summaries` ועיצוב/פורמט בלבד.
 * נכלל ב-server וב-client (אין hooks, אין onClick).
 */

import {
  CalendarDays,
  CalendarRange,
  CalendarCheck,
  CalendarHeart,
  CalendarClock,
  Trophy,
  Flame,
  Target,
  TrendingDown,
} from 'lucide-react';
import type { SummaryType } from '@/lib/module-api/notifications/lib-notifications-summaries-period-keys';
import type { PeriodicSummaryRow } from '../../app/(dashboard)/summaries/page';
import { formatHebrewRelative } from '../../lib/time/hebrew-relative';

interface MetricsShape {
  completion_rate?: number;
  completed_days?: number;
  missed_days?: number;
  total_days?: number;
  max_streak?: number;
  weakest_day?: string | null;
  best_child?: string | null;
  worst_child?: string | null;
  start_date?: string;
  end_date?: string;
}

const TYPE_LABEL_HE: Record<SummaryType, string> = {
  daily: 'יומי',
  weekly: 'שבועי',
  monthly: 'חודשי',
  quarterly: 'רבעוני',
  semi_annual: 'חצי-שנתי',
  annual: 'שנתי',
};

/** צבעים פר-type — קונסיסטנטי בכפתור יצירה ובכרטיס. */
export const TYPE_COLORS: Record<
  SummaryType,
  { bg: string; ring: string; text: string; icon: typeof CalendarDays; accent: string }
> = {
  daily: {
    bg: 'bg-primary-500/15',
    ring: 'ring-primary-200',
    text: 'text-primary-800',
    accent: 'bg-primary-700',
    icon: CalendarDays,
  },
  weekly: {
    bg: 'bg-secondary-500/15',
    ring: 'ring-secondary-200',
    text: 'text-secondary-800',
    accent: 'bg-secondary-700',
    icon: CalendarRange,
  },
  monthly: {
    bg: 'bg-iris-500/15',
    ring: 'ring-iris-200',
    text: 'text-iris-700',
    accent: 'bg-iris-700',
    icon: CalendarCheck,
  },
  quarterly: {
    bg: 'bg-accent-500/20',
    ring: 'ring-accent-200',
    text: 'text-accent-800',
    accent: 'bg-accent-700',
    icon: CalendarClock,
  },
  semi_annual: {
    bg: 'bg-coral-50',
    ring: 'ring-coral-200',
    text: 'text-coral-700',
    accent: 'bg-coral-700',
    icon: CalendarHeart,
  },
  annual: {
    bg: 'bg-iris-500/15',
    ring: 'ring-iris-200',
    text: 'text-iris-700',
    accent: 'bg-iris-700',
    icon: Trophy,
  },
};

const DOW_TO_HE: Record<string, string> = {
  Sunday: 'ראשון',
  Monday: 'שני',
  Tuesday: 'שלישי',
  Wednesday: 'רביעי',
  Thursday: 'חמישי',
  Friday: 'שישי',
  Saturday: 'שבת',
};

function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

const MONTHS_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

/** שם קצר לתקופה הנוכחית, לכפתורי ההכנה: "26 בדצמבר", "שבוע 52". */
export function formatPeriodShortHe(type: SummaryType, key: string): string {
  const [year = '', rest = '', day = ''] = key.split('-');
  const n = Number(rest.replace(/\D/g, ''));
  switch (type) {
    case 'daily':
      return MONTHS_HE[n - 1] && day ? `${Number(day)} ב${MONTHS_HE[n - 1]}` : key;
    case 'weekly':
      return n ? `שבוע ${n}` : key;
    case 'monthly':
      return MONTHS_HE[n - 1] ?? key;
    case 'quarterly':
      return n ? `רבעון ${n}` : key;
    case 'semi_annual':
      return n === 1 ? 'מחצית ראשונה' : n === 2 ? 'מחצית שנייה' : key;
    case 'annual':
      return year;
  }
}

function formatPeriodKeyHe(type: SummaryType, key: string): string {
  switch (type) {
    case 'daily':
      return `${formatPeriodShortHe(type, key)} ${key.slice(0, 4)}`;
    case 'weekly': {
      const m = key.match(/^(\d{4})-W(\d{2})$/);
      return m ? `שבוע ${Number(m[2])} ב-${m[1]}` : key;
    }
    case 'monthly': {
      const m = key.match(/^(\d{4})-M(\d{2})$/);
      if (!m) return key;
      return `${MONTHS_HE[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
    }
    case 'quarterly': {
      const m = key.match(/^(\d{4})-Q([1-4])$/);
      return m ? `רבעון ${m[2]} ב-${m[1]}` : key;
    }
    case 'semi_annual': {
      const m = key.match(/^(\d{4})-H([12])$/);
      return m ? `חצי ${m[2]} של ${m[1]}` : key;
    }
    case 'annual':
      return `שנת ${key}`;
  }
}

export function SummaryCard({ summary }: { summary: PeriodicSummaryRow }) {
  const colors = TYPE_COLORS[summary.type];
  const Icon = colors.icon;
  const m = (summary.metrics ?? {}) as MetricsShape;
  const rate = typeof m.completion_rate === 'number' ? m.completion_rate : null;
  const streak = typeof m.max_streak === 'number' ? m.max_streak : null;
  const completed = typeof m.completed_days === 'number' ? m.completed_days : null;
  const total = typeof m.total_days === 'number' ? m.total_days : null;
  const weakest = m.weakest_day ?? null;

  return (
    <article
      className="glass-card p-4 transition-shadow"
      dir="rtl"
      aria-label={`סיכום ${TYPE_LABEL_HE[summary.type]} ${summary.period_key}`}
    >
      {/* כותרת: סוג + תקופה + מטא */}
      <header className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`shrink-0 w-11 h-11 rounded-2xl ring-1 ${colors.bg} ${colors.ring} flex items-center justify-center`}
          >
            <Icon className={`w-5 h-5 ${colors.text}`} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <p className={`text-xs font-bold ${colors.text}`}>
              סיכום {TYPE_LABEL_HE[summary.type]}
            </p>
            <h3 className="font-display text-base font-black text-ink leading-tight truncate">
              {formatPeriodKeyHe(summary.type, summary.period_key)}
            </h3>
          </div>
        </div>
        <span className="shrink-0 text-xs text-ink-soft mt-1">
          {formatHebrewRelative(summary.created_at)}
        </span>
      </header>

      {/* AI insight — הכי בולט */}
      {summary.ai_insight && (
        <p className="text-base leading-relaxed text-ink whitespace-pre-line mb-4">
          {summary.ai_insight}
        </p>
      )}

      {/* Metrics row — chips קטנים, רק מה שיש */}
      {(rate !== null || streak !== null || weakest || (completed !== null && total !== null)) && (
        <div className="flex flex-wrap gap-2">
          {rate !== null && (
            <Chip icon={Target} label={`${formatPercent(rate)} השלמה`} tone="emerald" />
          )}
          {completed !== null && total !== null && (
            <Chip icon={CalendarCheck} label={`${completed}/${total} ימים`} tone="sky" />
          )}
          {streak !== null && streak > 0 && (
            <Chip icon={Flame} label={`${streak} ברצף`} tone="amber" />
          )}
          {weakest && (
            <Chip
              icon={TrendingDown}
              label={`יום חלש: ${DOW_TO_HE[weakest] ?? weakest}`}
              tone="rose"
            />
          )}
        </div>
      )}
    </article>
  );
}

interface ChipProps {
  icon: typeof CalendarDays;
  label: string;
  tone: 'emerald' | 'sky' | 'amber' | 'rose' | 'violet';
}

const CHIP_TONES: Record<ChipProps['tone'], { bg: string; text: string }> = {
  emerald: { bg: 'bg-primary-500/15', text: 'text-primary-800' },
  sky: { bg: 'bg-secondary-500/15', text: 'text-secondary-800' },
  amber: { bg: 'bg-accent-500/20', text: 'text-accent-800' },
  rose: { bg: 'bg-coral-50', text: 'text-coral-700' },
  violet: { bg: 'bg-iris-500/15', text: 'text-iris-700' },
};

function Chip({ icon: Icon, label, tone }: ChipProps) {
  const t = CHIP_TONES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${t.bg} ${t.text}`}
    >
      <Icon className="w-3.5 h-3.5" strokeWidth={2.4} />
      {label}
    </span>
  );
}
