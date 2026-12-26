'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, UserX, ArrowRight } from 'lucide-react';
import { AlmogScreenCoach } from '@/lib/module-api/agent/components-ai-AlmogScreenCoach';
import {
  listDeclinedTasksFromReport,
  type DeclinedTaskRow,
  type JourneyReportStepShape,
} from '../../lib/journey/journey-report-parse';
import { SectionTitle } from '@/components/shared/SectionTitle';
import { RevealList } from '@/components/shared/RevealList';

type JourneyReportResponse = { steps: JourneyReportStepShape[] };

export function DeclinedTasksPageClient() {
  const [rows, setRows] = useState<DeclinedTaskRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/journey-report', { cache: 'no-store' });
      const json = (await res.json()) as JourneyReportResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'טעינה נכשלה');
      setRows(listDeclinedTasksFromReport(json.steps ?? []));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-primary-800">
        <Loader2 className="h-9 w-9 animate-spin" />
        <p className="mt-3 text-sm font-semibold text-ink-soft">טוען משימות…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-lg mx-auto px-4 py-8 text-center">
        <p className="text-sm text-coral-700 font-semibold">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 text-sm font-bold text-primary-800 underline"
        >
          ננסה שוב
        </button>
      </div>
    );
  }

  if (!rows?.length) {
    return (
      <div className="crystal-surface rounded-[22px] px-4 py-10 text-center space-y-4">
        <div
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl"
          style={{
            background: 'var(--member-glass)',
            border: '1px solid rgba(16,185,129,0.25)',
          }}
        >
          <UserX className="h-8 w-8 text-primary-800" strokeWidth={2} />
        </div>
        <p className="text-base font-black text-ink">אין משימות שלא לקחת על עצמך</p>
        <p className="text-sm text-ink-600 leading-relaxed">
          אם סימנת &quot;לא מקובל&quot; בסיכום צעד, המשימה תופיע כאן. אפשר לחזור לצעד במסע ולעדכן את הבחירה.
        </p>
        <Link
          href="/journey"
          className="inline-flex items-center gap-2 rounded-2xl px-5 py-3 font-bold text-on-dark text-sm"
          style={{
            background: 'linear-gradient(135deg, #047857, #10b981)',
            boxShadow: '0 6px 20px rgba(16,185,129,0.28)',
          }}
        >
          <span>למסע שלי</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6">
      <AlmogScreenCoach
        title="לא לקחת משימה? זה מידע, לא כישלון"
        body="אלמוג יכול לעזור להבין למה משימה נדחתה ולהציע גרסה קטנה וריאלית יותר, בלי לחץ ובלי אשמה."
        prompt="אלמוג, תעזור לי להבין את המשימות שסימנתי לא מקובל. איך אפשר להקטין אותן או למצוא חלופה שמתאימה לי?"
        cta="מצא איתי חלופה"
        tone="amber"
      />

      <section>
      <SectionTitle title="מה סימנת" subtitle="לחיצה על משימה פותחת את השיעור לעדכון" />
      <RevealList limit={5} noun="משימות">
        {rows.map((row) => (
          <div key={`${row.stepId}-${row.taskId}`}>
            <Link
              href={`/journey/${row.stepId}`}
              className="crystal-surface block rounded-[22px] p-4 text-start transition active:scale-[0.99]"
            >
                <p className="text-xs font-bold text-coral-800 mb-1">
                  צעד {row.stepNumber}: {row.stepTitle}
                </p>
                <p className="text-base font-display font-black text-ink leading-snug wrap-anywhere wrap-break-word">
                  {row.taskTitle}
                </p>
                <p className="text-sm font-bold text-primary-800 mt-2">לפתיחת השיעור</p>
            </Link>
          </div>
        ))}
      </RevealList>
      </section>
    </div>
  );
}
