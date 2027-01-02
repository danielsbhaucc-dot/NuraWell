'use client';

import { OpsArea } from '@/components/admin/OpsArea';
import { hebrewError } from '@/lib/client/hebrew-error';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  Search,
  UserCircle,
  DollarSign,
  MessageSquare,
  Bell,
  Video,
  Users,
  TrendingUp,
  Sparkles,
} from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { opsGlassBtnClass, opsGlassBtnPrimaryClass } from '@/components/admin/OpsPanel';
import { AdminCostLedger } from '@/components/admin/AdminCostLedger';
import { AdminChatRoutingPanel } from '@/components/admin/AdminChatRoutingPanel';
import { aiFeatureLabel } from '@/lib/admin/cost-model';

type Breakdown = {
  chatUsd: number;
  backgroundUsd?: number;
  notificationsUsd: number;
  videoUsd: number;
  sharedUsd?: number;
  totalUsd: number;
};

type Counts = {
  chatMessages: number;
  notifications: number;
  notificationsEstimated: number;
  videoViews: number;
  videoSeconds: number;
};

type Pricing = { bunnyMinutesPerView: number; bunnyUsdPerMinute: number };

type CostUserRow = { userId: string; fullName: string | null; breakdown: Breakdown; counts: Counts };

type AggregateResp = {
  scope: 'aggregate';
  days: number;
  pricing: Pricing;
  totalUsers: number;
  activeUsers: number;
  totals: Breakdown;
  averagePerUser: Breakdown;
  averagePerActiveUser: Breakdown;
  topUsers: CostUserRow[];
  users: CostUserRow[];
  measured?: boolean;
  sharedTotalUsd?: number;
  byFeature?: SpendRow[];
  trend?: { day: string; usd: number; active: number }[];
  fixedMonthly?: { item: string; plan: string; usd: number }[];
};

type UserResp = {
  scope: 'user';
  userId: string;
  days: number;
  pricing: Pricing;
  breakdown: Breakdown;
  counts: Counts;
};

const WINDOWS = [
  { days: 7, label: '7 ימים' },
  { days: 30, label: '30 יום' },
  { days: 90, label: '90 יום' },
];

function usd(n: number): string {
  if (!Number.isFinite(n)) return '$0';
  if (n === 0) return '$0';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

function CostCard({
  label,
  value,
  icon,
  sub,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  sub?: string;
}) {
  return (
    <div className="bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink-soft">{label}</p>
          <p className="mt-1 font-display text-2xl font-black tabular-nums text-ink">
            <bdi>{value}</bdi>
          </p>
          {sub ? <p className="mt-1 text-[13px] text-ink-soft">{sub}</p> : null}
        </div>
        <div aria-hidden className="mt-0.5 shrink-0 [&_svg]:text-primary-800">
          {icon}
        </div>
      </div>
    </div>
  );
}

function BreakdownBars({ b }: { b: Breakdown }) {
  const total = b.totalUsd || 1;
  const pct = (v: number) => `${Math.round((v / total) * 100)}%`;
  const parts = [
    { label: 'צ׳אט', v: b.chatUsd, color: 'bg-primary-600' },
    { label: 'רקע', v: b.backgroundUsd ?? 0, color: 'bg-accent-500' },
    { label: 'התראות', v: b.notificationsUsd, color: 'bg-iris-500' },
    { label: 'וידאו', v: b.videoUsd, color: 'bg-secondary-500' },
    { label: 'משותף', v: b.sharedUsd ?? 0, color: 'bg-ink-400' },
  ];
  return (
    <div className="space-y-3">
      {/* Segments are separated by a 2px gap so neighbours never blur into one colour. */}
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-surface-sunken" role="img" aria-label={parts.map((p) => `${p.label} ${usd(p.v)}`).join(', ')}>
        {parts.filter((p) => p.v > 0).map((p) => (
          <div key={p.label} className={`${p.color} first:rounded-s-full last:rounded-e-full`} style={{ width: pct(p.v) }} title={`${p.label} ${usd(p.v)}`} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {parts.map((p) => (
          <li key={p.label} className="inline-flex items-center gap-2">
            <span aria-hidden className={`size-2.5 rounded-[3px] ${p.color}`} />
            <span className="text-ink-soft">{p.label}</span>
            <bdi className="font-bold tabular-nums text-ink">{usd(p.v)}</bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

type SpendRow = { feature: string; model: string; usd: number; calls: number; characters?: number };

/** Every metered AI action, dearest first. The bottom line is the sum of the rows above it. */
function AiSpendTable({ rows, days }: { rows: SpendRow[]; days: number }) {
  const total = rows.reduce((t, r) => ({ usd: t.usd + r.usd, calls: t.calls + r.calls }), { usd: 0, calls: 0 });
  return (
    <div className="rounded-3xl bg-surface p-4 ring-1 ring-hairline/70 shadow-float sm:p-5">
      <h2 id="ai-spend-title" className="mb-3">ה-AI לפי פעולה ומודל</h2>
      <table aria-labelledby="ai-spend-title" className="w-full text-sm">
        <thead>
          <tr className="text-xs text-ink-soft">
            <th scope="col" className="pb-2 text-start font-semibold">פעולה ומודל</th>
            <th scope="col" className="pb-2 ps-3 text-end font-semibold">קריאות</th>
            <th scope="col" className="pb-2 ps-3 text-end font-semibold">עלות</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.feature}|${r.model}`} className="border-t border-hairline/60 align-top">
              <th scope="row" className="min-w-0 py-2 text-start font-semibold text-ink">
                <bdi className="block break-words">{aiFeatureLabel(r.feature)}</bdi>
                <bdi dir="ltr" className="block break-all text-end text-xs font-normal text-ink-soft">{r.model}</bdi>
                {r.characters === undefined ? null : <span className="block text-xs font-normal text-ink-soft">{r.characters.toLocaleString('he-IL')} תווים</span>}
              </th>
              <td className="py-2 ps-3 text-end tabular-nums text-ink">{r.calls.toLocaleString('he-IL')}</td>
              <td className="py-2 ps-3 text-end font-semibold tabular-nums text-ink">{r.characters === undefined ? <bdi>{usd(r.usd)}</bdi> : 'במנוי'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-hairline text-ink">
            <th scope="row" className="pt-3 text-start font-semibold">סך הכול AI ב-{days} ימים</th>
            <td className="pt-3 ps-3 text-end font-semibold tabular-nums">{total.calls.toLocaleString('he-IL')}</td>
            <td className="pt-3 ps-3 text-end font-semibold tabular-nums"><bdi>{usd(total.usd)}</bdi></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function AdminCostsClient() {
  const [days, setDays] = useState(30);
  const [agg, setAgg] = useState<AggregateResp | null>(null);
  const [aggLoading, setAggLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string>('');
  const [userCost, setUserCost] = useState<UserResp | null>(null);
  const [userLoading, setUserLoading] = useState(false);

  const loadAggregate = useCallback(async (windowDays: number) => {
    setAggLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/costs?days=${windowDays}`, { cache: 'no-store' });
      const data = (await res.json()) as AggregateResp & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'הפעולה נכשלה. אפשר לנסות שוב.');
      setAgg(data);
    } catch (e) {
      setError(hebrewError(e, 'הטעינה נכשלה. אפשר לנסות שוב.'));
      setAgg(null);
    } finally {
      setAggLoading(false);
    }
  }, []);

  const loadUserCost = useCallback(async (userId: string, windowDays: number) => {
    setUserLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/costs?userId=${userId}&days=${windowDays}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as UserResp & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'הפעולה נכשלה. אפשר לנסות שוב.');
      setUserCost(data);
    } catch (e) {
      setError(hebrewError(e, 'הטעינה נכשלה. אפשר לנסות שוב.'));
      setUserCost(null);
    } finally {
      setUserLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAggregate(days);
  }, [days, loadAggregate]);

  useEffect(() => {
    if (selectedId) void loadUserCost(selectedId, days);
    else setUserCost(null);
  }, [selectedId, days, loadUserCost]);

  const filteredUsers = useMemo(() => {
    const rows = agg?.users ?? [];
    const term = q.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((u) => {
      const name = (u.fullName ?? '').toLowerCase();
      return name.includes(term) || u.userId.toLowerCase().includes(term);
    });
  }, [agg?.users, q]);

  return (
    <div className="space-y-8">
      <OpsPageHeader
        icon={DollarSign}
        title="עלויות"
        description="כמה עולה להפעיל את האפליקציה, וכמה עולה כל משתמש."
        actions={
          <div className="flex flex-wrap gap-2" role="group" aria-label="טווח זמן">
            {WINDOWS.map((w) => (
              <button
                key={w.days}
                type="button"
                onClick={() => setDays(w.days)}
                aria-pressed={days === w.days}
                className={days === w.days ? opsGlassBtnPrimaryClass : opsGlassBtnClass}
              >
                {w.label}
              </button>
            ))}
          </div>
        }
      />

      <AdminCostLedger />

      {error ? (
        <p role="alert" className="relative overflow-hidden rounded-3xl bg-surface py-3 pe-4 ps-5 text-sm font-semibold text-coral-800 ring-1 ring-hairline/70 shadow-float"><span aria-hidden className="absolute inset-y-2.5 inset-s-0 w-[3px] rounded-full bg-coral-600" />
          {error}
        </p>
      ) : null}

      {/* סיכום אגרגטיבי */}
      {aggLoading ? (
        <p className="flex justify-center py-10">
          <Loader2 className="h-7 w-7 animate-spin text-primary-600" />
        </p>
      ) : agg ? (
        <OpsArea title="לאן הולך הכסף" description={`ב-${agg.days} הימים האחרונים. הטווח נבחר למעלה.`}>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-hairline/70 shadow-float ring-1 ring-hairline/70 lg:grid-cols-4">
            <CostCard
              label="ממוצע למשתמש פעיל"
              value={usd(agg.averagePerActiveUser.totalUsd)}
              icon={<TrendingUp className="h-4 w-4 text-primary-600" />}
              sub={`${agg.activeUsers} פעילים מתוך ${agg.totalUsers}`}
            />
            <CostCard
              label="ממוצע לכלל המשתמשים"
              value={usd(agg.averagePerUser.totalUsd)}
              icon={<Users className="h-4 w-4 text-iris-600" />}
              sub={`${agg.totalUsers} משתמשים רשומים`}
            />
            <CostCard
              label={`סך עלות (${agg.days} ימים)`}
              value={usd(agg.totals.totalUsd)}
              icon={<DollarSign className="h-4 w-4 text-secondary-600" />}
            />
            <CostCard
              label="עלות צפייה בסרטון"
              value={usd(agg.pricing.bunnyMinutesPerView * agg.pricing.bunnyUsdPerMinute)}
              icon={<Video className="h-4 w-4 text-accent-600" />}
              sub={`${agg.pricing.bunnyMinutesPerView} דקות בממוצע לצפייה`}
            />
          </div>

          <div className="rounded-3xl bg-surface p-4 ring-1 ring-hairline/70 shadow-float sm:p-5">
            <h2 className="mb-3">פירוק סך העלות לפי מקור</h2>
            <BreakdownBars b={agg.totals} />
            <p className="mt-2 text-xs text-ink-soft">
              {agg.measured
                ? `לפי מה ששולם בפועל ל-AI. פעולות רקע בלי משתמש (${usd(agg.sharedTotalUsd ?? 0)}) מתחלקות בין הפעילים.`
                : 'אין עדיין נתוני מדידה בחלון הזה, ולכן רקע והתראות הם אומדן.'}
            </p>
          </div>

          {agg.trend?.length ? (
            <div className="rounded-3xl bg-surface p-4 ring-1 ring-hairline/70 shadow-float sm:p-5">
              <h2 className="mb-3">מגמה יומית (AI)</h2>
              <div className="flex h-24 items-end gap-1" dir="ltr">
                {agg.trend.map((d) => {
                  const max = Math.max(...agg.trend!.map((x) => x.usd), 0.0001);
                  return <div key={d.day} className="flex-1 rounded-t bg-primary-500/80" style={{ height: `${Math.max(2, (d.usd / max) * 100)}%` }} title={`${d.day}: ${usd(d.usd)} · ${d.active} פעילים`} />;
                })}
              </div>
            </div>
          ) : null}

          {agg.byFeature?.length ? <AiSpendTable rows={agg.byFeature} days={agg.days} /> : null}

          {agg.fixedMonthly?.length ? (
            <div className="rounded-3xl bg-surface p-4 ring-1 ring-hairline/70 shadow-float sm:p-5">
              <h2 className="mb-3">עלויות קבועות לחודש (לא לפי משתמש)</h2>
              <ul className="divide-y divide-hairline/70 text-[13px]">
                {agg.fixedMonthly.map((f) => (
                  <li key={f.item} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-ink-soft">{f.item}, {f.plan}</span>
                    <bdi className="font-bold tabular-nums text-ink">{usd(f.usd)}</bdi>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </OpsArea>
      ) : null}

      {/* בחירת משתמש + פירוק */}
      <OpsArea title="עלות לפי משתמש">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,320px)_1fr]">
        <section className="flex max-h-[60vh] flex-col overflow-hidden rounded-3xl bg-surface ring-1 ring-hairline/70 shadow-float">
          <div className="border-b border-hairline/60 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute inset-s-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-ink-500" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="חיפוש משתמש"
                className="min-h-10 w-full rounded-xl bg-surface-sunken/70 py-2 ps-10 pe-3 text-sm text-ink ring-1 ring-hairline outline-hidden placeholder:text-ink-soft focus:bg-surface focus:ring-2 focus:ring-primary-600/45"
                aria-label="חיפוש משתמש"
                dir="rtl"
              />
            </div>
          </div>
          {aggLoading ? (
            <p className="flex justify-center p-6">
              <Loader2 className="h-6 w-6 animate-spin text-primary-600" />
            </p>
          ) : (
            <ul className="flex-1 divide-y divide-hairline/60 overflow-y-auto">
              {filteredUsers.map((u) => (
                <li key={u.userId}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(u.userId);
                      setSelectedName(u.fullName || 'משתמש');
                    }}
                    className={[
                      'relative w-full px-4 py-3 text-start transition-colors hover:bg-forest-950/3',
                      selectedId === u.userId ? 'bg-forest-950/5 before:absolute before:inset-y-2 before:start-0 before:w-[3px] before:rounded-full before:bg-primary-600' : '',
                    ].join(' ')}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-ink">{u.fullName || 'ללא שם'}</p>
                        <p className="truncate text-xs text-ink-soft">{u.userId}</p>
                      </div>
                      <p className="shrink-0 font-display text-sm font-black tabular-nums text-primary-800">
                        {usd(u.breakdown.totalUsd)}
                      </p>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1 text-xs text-ink-soft sm:grid-cols-4">
                      <span>צ׳אט {usd(u.breakdown.chatUsd)}</span>
                      <span>רקע {usd(u.breakdown.backgroundUsd ?? 0)}</span>
                      <span>התראות {usd(u.breakdown.notificationsUsd)}</span>
                      <span>וידאו {usd(u.breakdown.videoUsd)}</span>
                    </div>
                  </button>
                </li>
              ))}
              {filteredUsers.length === 0 ? (
                <li className="p-6 text-center text-sm text-ink-soft">לא נמצאו משתמשים</li>
              ) : null}
            </ul>
          )}
        </section>

        <section className="min-h-[280px] rounded-3xl bg-surface p-4 ring-1 ring-hairline/70 shadow-float sm:p-5">
          {!selectedId ? (
            <div className="space-y-4">
              <p className="flex items-center justify-center gap-2 py-6 text-sm text-ink-soft">
                <UserCircle className="h-5 w-5" />
                יש לבחור משתמש כדי לראות פירוק עלות
              </p>
              {agg && agg.topUsers.length > 0 ? (
                <div>
                  <p className="mb-2 text-xs font-bold text-ink-soft">המשתמשים היקרים ביותר</p>
                  <ul className="divide-y divide-ink-100">
                    {agg.topUsers.map((u) => (
                      <li key={u.userId}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(u.userId);
                            setSelectedName(u.fullName || 'משתמש');
                          }}
                          className="flex w-full items-center justify-between gap-3 px-1 py-2 text-start hover:bg-surface-sunken"
                        >
                          <span className="truncate text-sm text-ink-soft">{u.fullName || u.userId}</span>
                          <span className="shrink-0 font-bold tabular-nums text-primary-800">
                            {usd(u.breakdown.totalUsd)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : userLoading ? (
            <p className="flex justify-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-primary-600" />
            </p>
          ) : userCost ? (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-black text-ink">{selectedName}</h2>
                <p className="text-sm text-ink-soft">סה״כ עלות ב-{userCost.days} הימים האחרונים</p>
                <p className="mt-1 font-display text-3xl font-black tabular-nums text-primary-800">
                  {usd(userCost.breakdown.totalUsd)}
                </p>
              </div>

              <BreakdownBars b={userCost.breakdown} />

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-hairline bg-surface p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-800">
                    <MessageSquare className="h-3.5 w-3.5" /> צ׳אט
                  </p>
                  <p className="mt-1 font-bold tabular-nums text-ink">{usd(userCost.breakdown.chatUsd)}</p>
                  <p className="text-xs text-ink-soft">{userCost.counts.chatMessages} הודעות</p>
                </div>
                <div className="rounded-xl bg-accent-100 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-accent-800">
                    <Sparkles className="h-3.5 w-3.5" /> עבודת רקע
                  </p>
                  <p className="mt-1 font-bold tabular-nums text-ink">
                    {usd(userCost.breakdown.backgroundUsd ?? 0)}
                  </p>
                  <p className="text-xs text-ink-soft">בחירת מודל, זיכרון וסיכומים</p>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-iris-800">
                    <Bell className="h-3.5 w-3.5" /> התראות
                  </p>
                  <p className="mt-1 font-bold tabular-nums text-ink">
                    {usd(userCost.breakdown.notificationsUsd)}
                  </p>
                  <p className="text-xs text-ink-soft">
                    {userCost.counts.notifications} התראות
                    {userCost.counts.notificationsEstimated > 0
                      ? ` · ${userCost.counts.notificationsEstimated} באומדן`
                      : ''}
                  </p>
                </div>
                <div className="rounded-xl border border-hairline bg-surface p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-secondary-800">
                    <Video className="h-3.5 w-3.5" /> וידאו (Bunny)
                  </p>
                  <p className="mt-1 font-bold tabular-nums text-ink">{usd(userCost.breakdown.videoUsd)}</p>
                  <p className="text-xs text-ink-soft">
                    {userCost.counts.videoViews} צפיות · {Math.round(userCost.counts.videoSeconds / 60)} דק׳
                  </p>
                </div>
              </div>

              <p className="rounded-lg bg-surface-sunken px-3 py-2 text-xs leading-relaxed text-ink-soft">
                עלות ה-AI היא מה שהספק חייב בפועל. שיחות מלפני תחילת המדידה מחושבות באומדן. הסכום כולל{' '}
                {usd(userCost.breakdown.sharedUsd ?? 0)} חלק במשימות רקע משותפות, שמתחלקות שווה בין הפעילים.
                וידאו מחושב לפי {userCost.pricing.bunnyMinutesPerView} דק׳ לצפייה × {usd(userCost.pricing.bunnyUsdPerMinute)}{' '}
                לדקה.
              </p>
            </div>
          ) : null}
        </section>
      </div>
      </OpsArea>

      <OpsArea title="מהירות ואמינות של הצ׳אט">
        <AdminChatRoutingPanel days={days} />
      </OpsArea>
    </div>
  );
}
