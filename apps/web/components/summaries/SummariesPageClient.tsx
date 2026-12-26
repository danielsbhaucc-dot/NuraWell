'use client';

/**
 * SummariesPageClient — ה-shell של דף /summaries.
 *
 * מקבל מ-server:
 *   • userId
 *   • summaries (כל הרשומות מ-`periodic_summaries`, מסודרות לפי created_at desc)
 *   • currentPeriods (מפתחות התקופה הנוכחית פר type, לכפתורי "צור עכשיו")
 *
 * אחראי על:
 *   • Tabs לסינון (הכל / יומי / שבועי / חודשי / רבעוני / חצי / שנתי).
 *   • Toast על הצלחה / שגיאה של ה-API.
 *   • לאחר success — `router.refresh()` כדי שה-server component יביא רשימה חדשה.
 *   • Empty state עם הצעה ללחוץ על אחד מהכפתורים.
 */

import { useMemo, useState } from 'react';
import { FileText, Filter } from 'lucide-react';
import type { SummaryType } from '@/lib/module-api/notifications/lib-notifications-summaries-period-keys';
import type { PeriodicSummaryRow } from '../../app/(dashboard)/summaries/page';
import { SummaryCard, TYPE_COLORS } from './SummaryCard';
import { GenerateSummaryButton } from './GenerateSummaryButton';
import { ToastContainer, useToast } from '../shared/Toast';
import { MemberPage, MemberPageHeader } from '@/components/shared/MemberPage';
import { SectionTitle } from '@/components/shared/SectionTitle';
import { SectionTabs } from '@/components/shared/SectionTabs';
import { RevealList } from '@/components/shared/RevealList';
import { FoldCard } from '@/components/shared/FoldCard';

/** התקופות הקרובות גלויות, הארוכות מקופלות כדי לא להעמיס. */
const SHORT_TYPES: SummaryType[] = ['daily', 'weekly', 'monthly', 'quarterly'];
const LONG_TYPES: SummaryType[] = ['semi_annual', 'annual'];
const SUMMARY_TYPES_ORDERED: SummaryType[] = [...SHORT_TYPES, ...LONG_TYPES];

const TYPE_LABEL_HE: Record<SummaryType, string> = {
  daily: 'יומי',
  weekly: 'שבועי',
  monthly: 'חודשי',
  quarterly: 'רבעוני',
  semi_annual: 'חצי-שנתי',
  annual: 'שנתי',
};

interface SummariesPageClientProps {
  userId: string;
  summaries: PeriodicSummaryRow[];
  currentPeriods: Record<SummaryType, string>;
}

type FilterValue = 'all' | SummaryType;

export function SummariesPageClient({
  userId,
  summaries,
  currentPeriods,
}: SummariesPageClientProps) {
  const [filter, setFilter] = useState<FilterValue>('all');
  const toast = useToast();
  // אחרי הכנת סיכום חוזרים לרשימה, שם הוא מופיע
  const [listOpens, setListOpens] = useState(0);

  const filteredSummaries = useMemo(() => {
    if (filter === 'all') return summaries;
    return summaries.filter((s) => s.type === filter);
  }, [filter, summaries]);

  const handleSuccess = (type: SummaryType) => () => {
    toast.success(`הסיכום ה${TYPE_LABEL_HE[type]} מוכן`, 'הוא מחכה לך ברשימה.');
    setListOpens((n) => n + 1);
  };

  const handleError = (type: SummaryType) => (msg: string) => {
    toast.error(`לא הצלחנו ליצור סיכום ${TYPE_LABEL_HE[type]}`, msg);
  };

  return (
    <MemberPage>
      <ToastContainer toasts={toast.toasts} onDismiss={toast.dismiss} />

      <MemberPageHeader
        title="הסיכומים שלי"
        subtitle="המבט של אלמוג על המסע שלך: יומי, שבועי, חודשי ועד הסיכום השנתי. כל סיכום גדול נבנה מהסיכומים שמתחתיו."
        icon={<FileText className="h-6 w-6" />}
      />

        <SectionTabs
          label="אזורי הסיכומים"
          openTab={listOpens > 0 || summaries.length > 0 ? 'list' : 'new'}
          openKey={listOpens}
          tabs={[
            {
              id: 'list',
              label: 'מה כבר סיכמנו',
              count: summaries.length,
              panel: (
                <>
      <section aria-labelledby="summaries-list">
        <h2 id="summaries-list" className="sr-only">מה כבר סיכמנו</h2>

      {/* Filter tabs */}
      <nav
        aria-label="סינון סיכומים"
        className="flex items-center gap-2 overflow-x-auto pb-2 mb-3 -mx-4 px-4 [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: 'none' }}
      >
        <FilterChip
          active={filter === 'all'}
          onClick={() => setFilter('all')}
          icon={<Filter className="w-3.5 h-3.5" />}
        >
          הכל
          <span className="ms-1">({summaries.length})</span>
        </FilterChip>
        {SUMMARY_TYPES_ORDERED.map((type) => {
          const count = summaries.filter((s) => s.type === type).length;
          if (count === 0) return null;
          return (
            <FilterChip
              key={type}
              active={filter === type}
              onClick={() => setFilter(type)}
              accentClass={TYPE_COLORS[type].accent}
            >
              {TYPE_LABEL_HE[type]}
              <span className="ms-1">({count})</span>
            </FilterChip>
          );
        })}
      </nav>

      {/* List */}
      {filteredSummaries.length === 0 ? (
        <EmptyState filterApplied={filter !== 'all'} />
      ) : (
        <RevealList key={filter} limit={4} noun="סיכומים">
          {filteredSummaries.map((s) => (
            <SummaryCard key={s.id} summary={s} />
          ))}
        </RevealList>
      )}
      </section>
                </>
              ),
            },
            {
              id: 'new',
              label: 'סיכום חדש',
              panel: (
                <>
      <section
        aria-labelledby="summaries-new"
      >
        <SectionTitle id="summaries-new" title="סיכום חדש" subtitle="לאיזו תקופה להכין?" />
        <div className="grid grid-cols-2 gap-3">
          {SHORT_TYPES.map((type) => (
            <GenerateSummaryButton
              key={type}
              userId={userId}
              type={type}
              periodKey={currentPeriods[type]}
              onSuccess={handleSuccess(type)}
              onError={handleError(type)}
            />
          ))}
        </div>
        <div className="mt-4">
        <FoldCard icon={<FileText className="size-4" />} title="תקופות ארוכות" meta="חצי שנה ושנה">
        <div className="grid grid-cols-2 gap-3">
          {LONG_TYPES.map((type) => (
            <GenerateSummaryButton
              key={type}
              nested
              userId={userId}
              type={type}
              periodKey={currentPeriods[type]}
              onSuccess={handleSuccess(type)}
              onError={handleError(type)}
            />
          ))}
        </div>
        <p className="text-sm leading-relaxed text-ink-soft">
          סיכום שנתי בלי סיכומים קודמים מכין גם את החודשיים והשבועיים שחסרים, ולכן לוקח קצת יותר זמן.
        </p>
        </FoldCard>
        </div>
      </section>
                </>
              ),
            },
          ]}
        />
    </MemberPage>
  );
}

interface FilterChipProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  icon?: React.ReactNode;
  accentClass?: string;
}

function FilterChip({ active, onClick, children, icon, accentClass }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full text-sm font-bold whitespace-nowrap transition-all
        ${
          active
            ? 'member-hero text-on-dark shadow-xs'
            : 'member-well text-ink-soft'
        }`}
      aria-pressed={active}
    >
      {accentClass && active && (
        <span className={`w-1.5 h-1.5 rounded-full ${accentClass}`} />
      )}
      {icon}
      {children}
    </button>
  );
}

function EmptyState({ filterApplied }: { filterApplied: boolean }) {
  return (
    <div className="glass-card p-6 text-center">
      <div className="mx-auto w-14 h-14 member-well rounded-2xl flex items-center justify-center mb-3">
        <FileText className="w-6 h-6 text-primary-800" />
      </div>
      <h3 className="font-display text-base font-black text-ink mb-1">
        {filterApplied ? 'אין עדיין סיכומים מהסוג הזה' : 'עוד אין סיכומים'}
      </h3>
      <p className="text-sm text-ink-soft leading-relaxed">
        {filterApplied
          ? 'אפשר לעבור ל"הכל", או לבחור למעלה תקופה ואכין לך סיכום.'
          : 'בחירה של תקופה למעלה, ואני אכין לך מבט אישי עליה.'}
      </p>
    </div>
  );
}
