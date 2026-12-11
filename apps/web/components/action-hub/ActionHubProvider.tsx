'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Drawer } from 'vaul';
import { useRouter } from 'next/navigation';
import { ClipboardCheck, ChevronLeft, History, ListChecks, UserX } from 'lucide-react';
import { fetchUserTaskSnapshot } from '../../lib/client/user-task-snapshot';
import { useProgressReport } from '../progress-report/ProgressReportProvider';
import { useAppOverlayRoot } from '../../lib/dom/use-app-overlay-root';

type ActionHubContextValue = {
  open: () => void;
  close: () => void;
};

const ActionHubContext = createContext<ActionHubContextValue | null>(null);

export function useActionHub(): ActionHubContextValue {
  const ctx = useContext(ActionHubContext);
  if (!ctx) throw new Error('ActionHubProvider חסר בעץ הקומפוננטות');
  return ctx;
}

export function ActionHubProvider({ children }: { children: ReactNode }) {
  const overlayRoot = useAppOverlayRoot();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [acceptedCount, setAcceptedCount] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);
  const [plansCount, setPlansCount] = useState(0);
  const progressReport = useProgressReport();
  const router = useRouter();

  const refreshCounts = useCallback(async () => {
    setLoading(true);
    try {
      const json = await fetchUserTaskSnapshot();
      if (!json?.counts) return;
      setAcceptedCount(json.counts.journey.accepted + json.counts.almog.active);
      setRejectedCount(json.counts.unified.rejected);
      setPlansCount(json.counts.almog.active);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (menuOpen) void refreshCounts();
  }, [menuOpen, refreshCounts]);

  const close = useCallback(() => setMenuOpen(false), []);

  const openUpdateTasks = useCallback(() => {
    close();
    progressReport.open('task_execution');
  }, [close, progressReport]);

  const openDeclined = useCallback(() => {
    close();
    router.push('/journey/declined');
  }, [close, router]);

  const openHistory = useCallback(() => {
    close();
    router.push('/progress/history');
  }, [close, router]);

  const openPlans = useCallback(() => {
    close();
    router.push('/plans');
  }, [close, router]);

  const open = useCallback(() => setMenuOpen(true), []);
  const value = useMemo<ActionHubContextValue>(() => ({ open, close }), [open, close]);

  return (
    <ActionHubContext.Provider value={value}>
      {children}

      <Drawer.Root open={menuOpen} onOpenChange={setMenuOpen} direction="bottom" shouldScaleBackground>
        <Drawer.Portal container={overlayRoot ?? undefined}>
          <Drawer.Overlay data-nura-overlay="1" className="fixed inset-0 z-210 bg-primary-950/35 backdrop-blur-xs" />
          <Drawer.Content
            dir="rtl"
            data-nura-overlay="1"
            className="fixed bottom-0 right-0 left-0 z-215 mx-auto flex w-full max-w-md flex-col rounded-t-[28px] outline-hidden"
            style={{
              maxHeight: 'min(88dvh, 520px)',
              border: '1px solid rgba(246,242,233,0.4)',
              background:
                'linear-gradient(165deg, rgba(246,242,233,0.5) 0%, rgba(246,242,233,0.52) 48%, rgba(246,242,233,0.42) 100%)',
              boxShadow: '0 -24px 56px rgba(6,78,59,0.16)',
              backdropFilter: 'blur(22px)',
              WebkitBackdropFilter: 'blur(22px)',
            }}
          >
            <Drawer.Title className="sr-only">דיווח התקדמות למנטור</Drawer.Title>
            <Drawer.Description className="sr-only">
              עדכון ביצוע משימות והרגלים למנטור, או צפייה במשימות שלא נלקחו על עצמך
            </Drawer.Description>

            <div className="shrink-0 pt-2.5 pb-2 flex justify-center">
              <div className="h-1.5 w-11 rounded-full" />
            </div>

            <div className="shrink-0 px-5 pb-4 text-start">
              <p
                className="text-lg font-black text-[#1A1730]"
                style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
              >
                עדכון למנטור
              </p>
              <p className="text-xs font-semibold mt-1 leading-relaxed">
                דווחו לאלמוג על התקדמות — משימות מהמסע ומהתוכנית שלי
              </p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-1 space-y-3 scrollbar-hide">
              <button
                type="button"
                onClick={openUpdateTasks}
                className="w-full text-start rounded-[22px] p-px transition active:scale-[0.99] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500/60"
                style={{
                  background: 'linear-gradient(135deg, rgba(16,185,129,0.55), rgba(52,211,153,0.35), rgba(246,242,233,0.65))',
                  boxShadow: '0 12px 36px rgba(6,78,59,0.1)',
                }}
              >
                <div
                  className="flex items-center gap-4 rounded-[21px] px-4 py-4 flex-row-reverse"
                  style={{
                    background: 'linear-gradient(180deg, rgba(246,242,233,0.72) 0%, rgba(246,242,233,0.45) 100%)',
                    border: '1px solid rgba(246,242,233,0.65)',
                    boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.85)',
                  }}
                >
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
                    style={{
                      background: 'linear-gradient(145deg, #047857, #10b981)',
                      boxShadow: '0 8px 22px rgba(4,120,87,0.28), inset 0 1px 0 rgba(246,242,233,0.25)',
                    }}
                  >
                    <ClipboardCheck className="h-7 w-7 text-on-dark" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-[15px] text-[#1A1730] leading-snug">עדכון משימות</p>
                    <p className="text-[12px] text-primary-900/75 font-semibold mt-1 leading-relaxed">
                      {loading
                        ? 'רגע, טוען…'
                        : acceptedCount > 0
                          ? `${acceptedCount} משימות שלקחת — בוא נסמן מה שעשית`
                          : 'פה תסמן לי מה שעשית מהמשימות שלקחנו במסע'}
                    </p>
                  </div>
                  <ChevronLeft className="h-5 w-5 text-primary-800/35 shrink-0" aria-hidden />
                </div>
              </button>

              <button
                type="button"
                onClick={openPlans}
                className="w-full text-start rounded-[22px] p-px transition active:scale-[0.99] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-secondary-500/60"
                style={{
                  background: 'linear-gradient(135deg, rgba(13,148,136,0.5), rgba(45,212,191,0.35), rgba(246,242,233,0.65))',
                  boxShadow: '0 12px 36px rgba(13,148,136,0.1)',
                }}
              >
                <div
                  className="flex items-center gap-4 rounded-[21px] px-4 py-4 flex-row-reverse"
                  style={{
                    background: 'linear-gradient(180deg, rgba(246,242,233,0.72) 0%, rgba(240,253,250,0.45) 100%)',
                    border: '1px solid rgba(246,242,233,0.65)',
                    boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.85)',
                  }}
                >
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
                    style={{
                      background: 'linear-gradient(145deg, #0f766e, #14b8a6)',
                      boxShadow: '0 8px 22px rgba(15,118,110,0.28), inset 0 1px 0 rgba(246,242,233,0.25)',
                    }}
                  >
                    <ListChecks className="h-7 w-7 text-on-dark" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-[15px] text-[#1A1730] leading-snug">התוכנית שלי</p>
                    <p className="text-[12px] text-secondary-900/75 font-semibold mt-1 leading-relaxed">
                      {loading
                        ? 'רגע, טוען…'
                        : plansCount > 0
                          ? `${plansCount} צעדים במעקב עם אלמוג`
                          : 'צעדים מותאמים, תזכורות ומעקב אישי'}
                    </p>
                  </div>
                  <ChevronLeft className="h-5 w-5 text-secondary-800/35 shrink-0" aria-hidden />
                </div>
              </button>

              <button
                type="button"
                onClick={openHistory}
                className="w-full text-start rounded-[22px] p-px transition active:scale-[0.99] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-secondary-400/50"
                style={{
                  background: 'linear-gradient(135deg, rgba(56,189,248,0.4), rgba(207,208,214,0.35), rgba(246,242,233,0.6))',
                  boxShadow: '0 12px 36px rgba(14,116,144,0.08)',
                }}
              >
                <div
                  className="flex items-center gap-4 rounded-[21px] px-4 py-4 flex-row-reverse"
                  style={{
                    background: 'linear-gradient(180deg, rgba(246,242,233,0.76) 0%, rgba(240,249,255,0.45) 100%)',
                    border: '1px solid rgba(246,242,233,0.65)',
                    boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.88)',
                  }}
                >
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
                    style={{
                      background: 'linear-gradient(145deg, #0369a1, #38bdf8)',
                      boxShadow: '0 8px 22px rgba(3,105,161,0.22), inset 0 1px 0 rgba(246,242,233,0.2)',
                    }}
                  >
                    <History className="h-7 w-7 text-on-dark" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-[15px] text-[#1A1730] leading-snug">היסטוריית משימות</p>
                    <p className="text-[12px] text-secondary-900/75 font-semibold mt-1 leading-relaxed">
                      כל הביצועים לפי תאריך וסלוט — 60 יום אחרונים
                    </p>
                  </div>
                  <ChevronLeft className="h-5 w-5 text-secondary-800/35 shrink-0" aria-hidden />
                </div>
              </button>

              <button
                type="button"
                onClick={openDeclined}
                className="w-full text-start rounded-[22px] p-px transition active:scale-[0.99] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-coral-400/50"
                style={{
                  background: 'linear-gradient(135deg, rgba(251,113,133,0.45), rgba(207,208,214,0.35), rgba(246,242,233,0.6))',
                  boxShadow: '0 12px 36px rgba(190,24,93,0.08)',
                }}
              >
                <div
                  className="flex items-center gap-4 rounded-[21px] px-4 py-4 flex-row-reverse"
                  style={{
                    background: 'linear-gradient(180deg, rgba(246,242,233,0.76) 0%, rgba(255,241,242,0.42) 100%)',
                    border: '1px solid rgba(246,242,233,0.65)',
                    boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.88)',
                  }}
                >
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl"
                    style={{
                      background: 'linear-gradient(145deg, #be123c, #fb7185)',
                      boxShadow: '0 8px 22px rgba(190,18,60,0.22), inset 0 1px 0 rgba(246,242,233,0.2)',
                    }}
                  >
                    <UserX className="h-7 w-7 text-on-dark" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-[15px] text-[#1A1730] leading-snug">
                      משימות שלא לקחתי על עצמי
                    </p>
                    <p className="text-[12px] text-coral-900/75 font-semibold mt-1 leading-relaxed">
                      {loading
                        ? 'טוען…'
                        : rejectedCount > 0
                          ? `${rejectedCount} משימות סומנו כלא מקובלות כרגע`
                          : 'עדיין אין — אפשר לחזור לסיכום צעד ולעדכן'}
                    </p>
                  </div>
                  <ChevronLeft className="h-5 w-5 text-coral-800/35 shrink-0" aria-hidden />
                </div>
              </button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </ActionHubContext.Provider>
  );
}
