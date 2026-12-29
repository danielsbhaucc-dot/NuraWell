'use client';

import { piiFetch } from '@/lib/platform/access/pii-fetch';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { UserQuickActions } from './UserQuickActions';
import { useSearchParams } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  Bell,
  Brain,
  CheckCircle2,
  Clock,
  DollarSign,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Save,
  Search,
  Sparkles,
  Target,
  Trash2,
  User,
  UserCircle,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AdminUserJourneyDetail } from '@/components/admin/AdminUserJourneyDetail';
import { AlmogChatMemoryPanel } from '@/components/admin/AlmogChatMemoryPanel';
import { AlmogCommitmentsPanel } from '@/components/admin/AlmogCommitmentsPanel';
import { genderDisplayLabel } from '@/lib/module-api/auth-signup/lib-profile-profile-field-ssot';
import { AlmogMemoryPanel } from '@/components/admin/AlmogMemoryPanel';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { glassCardStyle, glassPanelStyle } from '@/lib/module-api/site-content/components-media-manager-glass-styles';
import { cn } from '@/lib/cn';
import type { AdminUserJourneyReport } from '@/lib/admin/build-user-journey-report';

type UserRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  email_confirmed: boolean;
  onboarding_completed: boolean | null;
  role: string | null;
  created_at: string | null;
};

type UserDetail = {
  profile: Record<string, unknown>;
  auth: { email: string | null; email_confirmed_at: string | null };
  stats: AdminUserJourneyReport['stats'];
  journeyReport: AdminUserJourneyReport;
};

type TabKey = 'details' | 'journey' | 'almog' | 'memory' | 'conversations' | 'costs';

type CostBreakdown = {
  chatUsd: number;
  backgroundUsd?: number;
  notificationsUsd: number;
  videoUsd: number;
  sharedUsd?: number;
  totalUsd: number;
};
type UserCostResp = {
  breakdown: CostBreakdown;
  counts: {
    chatMessages: number;
    notifications: number;
    notificationsEstimated: number;
    videoViews: number;
    videoSeconds: number;
  };
  byModel?: Array<{ model: string; usd: number; messages: number }>;
  days?: number;
};

const COST_WINDOWS = [
  { days: 7, label: '7 ימים' },
  { days: 30, label: '30 יום' },
  { days: 90, label: '90 יום' },
];

function shortModelName(model: string): string {
  const slug = model.split('/').pop() ?? model;
  if (/claude-sonnet-5/i.test(slug)) return 'Claude Sonnet 5';
  if (/gpt-5\.6-terra/i.test(slug)) return 'GPT-5.6 Terra';
  if (/gpt-5\.6-luna/i.test(slug)) return 'GPT-5.6 Luna';
  if (/grok-4\.5/i.test(slug)) return 'Grok 4.5';
  if (/llama-4-maverick/i.test(slug)) return 'Llama 4 Maverick';
  if (/llama-4-scout/i.test(slug)) return 'Llama 4 Scout';
  if (/gpt-5-mini/i.test(slug)) return 'GPT-5 mini';
  return slug;
}

function usdFmt(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '$0';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

const GENDER_OPTIONS = [
  { value: '', label: '— ללא —' },
  { value: 'male', label: genderDisplayLabel('male') },
  { value: 'female', label: genderDisplayLabel('female') },
];

const GOAL_OPTIONS = [
  { value: '', label: '— ללא —' },
  { value: 'weight_loss', label: 'ירידה במשקל' },
  { value: 'healthy_lifestyle', label: 'אורח חיים בריא' },
  { value: 'both', label: 'גם וגם' },
];

const WEAKEST_OPTIONS = [
  { value: '', label: '— ללא —' },
  { value: 'morning', label: 'בוקר' },
  { value: 'noon', label: 'צהריים' },
  { value: 'afternoon', label: 'אחר הצהריים' },
  { value: 'evening_night', label: 'ערב/לילה' },
];

const OBSTACLE_OPTIONS = [
  { value: '', label: '— ללא —' },
  { value: 'no_time', label: 'חוסר זמן' },
  { value: 'emotional_eating', label: 'אכילה רגשית' },
  { value: 'lack_of_consistency', label: 'קושי להתמיד' },
  { value: 'no_support', label: 'חוסר תמיכה' },
  { value: 'other', label: 'אחר' },
];

const MEAL_OPTIONS = [
  { value: '0', label: 'ללא שעות (לוח כללי)' },
  { value: '1', label: 'ארוחה אחת' },
  { value: '2', label: 'שתי ארוחות' },
  { value: '3', label: 'שלוש ארוחות' },
];

function initialsOf(name: string | null | undefined, fallback = '?'): string {
  const t = (name ?? '').trim();
  if (!t) return fallback;
  const parts = t.split(/\s+/).slice(0, 2);
  return parts.map((p) => p.charAt(0)).join('') || fallback;
}

/** ערכת צבע יציבה לפי מזהה — נותן מראה צבעוני ועקבי לאווטארים */
const AVATAR_GRADIENTS = [
  'from-primary-600 to-secondary-700',
  'from-iris-500 to-iris-700',
  'from-secondary-600 to-secondary-800',
  'from-accent-600 to-energy-700',
  'from-coral-500 to-coral-700',
  'from-iris-600 to-secondary-700',
];

function gradientFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function Avatar({ id, name, size = 'md' }: { id: string; name: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'h-14 w-14 text-lg' : size === 'sm' ? 'h-9 w-9 text-xs' : 'h-11 w-11 text-sm';
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-2xl bg-linear-to-br font-display font-black text-on-dark shadow-btn',
        gradientFor(id),
        dim,
      )}
      aria-hidden
    >
      {initialsOf(name)}
    </div>
  );
}

export function AdminUsersClient() {
  const searchParams = useSearchParams();
  const [q, setQ] = useState('');
  const [list, setList] = useState<UserRow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [tab, setTab] = useState<TabKey>('details');
  const [cost, setCost] = useState<UserCostResp | null>(null);
  const [costLoading, setCostLoading] = useState(false);
  const [costDays, setCostDays] = useState(30);

  const [form, setForm] = useState({
    full_name: '',
    gender: '',
    main_goal: '',
    current_weight_kg: '',
    goal_weight_kg: '',
    height_cm: '',
    weakest_time_of_day: '',
    main_obstacle: '',
    main_obstacle_detail: '',
    wake_up_time: '',
    sleep_time: '',
    meal_count: '',
  });

  const loadList = useCallback(async (search: string) => {
    setListLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      const res = await fetch(`/api/v1/admin/users?${params}`, { cache: 'no-store' });
      const data = (await res.json()) as { users?: UserRow[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'שגיאה');
      setList(data.users ?? []);
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'שגיאת רשימה' });
      setList([]);
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (userId: string) => {
    setDetailLoading(true);
    setMessage(null);
    try {
      const res = await piiFetch(`/api/v1/admin/users/${userId}`, { cache: 'no-store' });
      const data = (await res.json()) as UserDetail & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'שגיאה');
      setDetail(data);
      const p = data.profile;
      setForm({
        full_name: String(p.full_name ?? ''),
        gender: String(p.gender ?? ''),
        main_goal: String(p.main_goal ?? ''),
        current_weight_kg: String(p.current_weight_kg ?? ''),
        goal_weight_kg: String(p.goal_weight_kg ?? ''),
        height_cm: String(p.height_cm ?? ''),
        weakest_time_of_day: String(p.weakest_time_of_day ?? ''),
        main_obstacle: String(p.main_obstacle ?? ''),
        main_obstacle_detail: String(p.main_obstacle_detail ?? ''),
        wake_up_time: String(p.wake_up_time ?? '').slice(0, 5),
        sleep_time: String(p.sleep_time ?? '').slice(0, 5),
        meal_count: String(p.meal_count ?? '0'),
      });
    } catch (e) {
      setDetail(null);
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'שגיאת טעינה' });
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadList(q), 280);
    return () => clearTimeout(t);
  }, [q, loadList]);

  const loadCost = useCallback(async (userId: string, days: number) => {
    setCostLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/costs?userId=${encodeURIComponent(userId)}&days=${days}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as UserCostResp & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'שגיאה');
      setCost(data);
    } catch {
      setCost(null);
    } finally {
      setCostLoading(false);
    }
  }, []);

  const openUser = useCallback((userId: string, initialTab: TabKey = 'details') => {
    setSelectedId(userId);
    setTab(initialTab);
    setCost(null);
    setCostDays(30);
    void loadDetail(userId);
  }, [loadDetail]);

  const urlUserId = searchParams.get('user') ?? searchParams.get('userId');
  const urlTabRaw = searchParams.get('tab');
  const urlSessionId = searchParams.get('session');

  // A link opens its user and tab once. Re-applying it on every change would undo tab clicks and closing the card.
  const appliedLink = useRef<string | null>(null);
  useEffect(() => {
    const link = urlUserId ? `${urlUserId}|${urlTabRaw ?? ''}` : null;
    if (appliedLink.current === link) return;
    appliedLink.current = link;
    if (!urlUserId) return;
    const validTabs: TabKey[] = ['details', 'journey', 'almog', 'memory', 'conversations', 'costs'];
    openUser(urlUserId, validTabs.includes(urlTabRaw as TabKey) ? (urlTabRaw as TabKey) : 'details');
  }, [urlUserId, urlTabRaw, openUser]);

  const closeUser = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setCost(null);
    setMessage(null);
  }, []);

  useEffect(() => {
    if (selectedId && tab === 'costs') void loadCost(selectedId, costDays);
  }, [selectedId, tab, costDays, loadCost]);

  useEffect(() => {
    if (!selectedId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !deleting && !deleteDialogOpen) closeUser();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [selectedId, saving, deleting, deleteDialogOpen, closeUser]);

  const requestDelete = (id: string, label: string) => {
    setPendingDelete({ id, label: label.trim() || id });
    setDeleteDialogOpen(true);
  };

  const deleteUser = async () => {
    if (!pendingDelete) return;
    const targetId = pendingDelete.id;
    setDeleting(true);
    setDeleteDialogOpen(false);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${targetId}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'מחיקה נכשלה');
      if (selectedId === targetId) closeUser();
      setPendingDelete(null);
      setMessage({ kind: 'ok', text: 'המשתמש נמחק לצמיתות' });
      void loadList(q);
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'שגיאת מחיקה' });
    } finally {
      setDeleting(false);
    }
  };

  const save = async () => {
    if (!selectedId) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${selectedId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: form.full_name,
          gender: form.gender || undefined,
          main_goal: form.main_goal || undefined,
          current_weight_kg: form.current_weight_kg,
          goal_weight_kg: form.goal_weight_kg,
          height_cm: form.height_cm ? Number(form.height_cm) : null,
          weakest_time_of_day: form.weakest_time_of_day || undefined,
          main_obstacle: form.main_obstacle || undefined,
          main_obstacle_detail: form.main_obstacle_detail || null,
          wake_up_time: form.wake_up_time,
          sleep_time: form.sleep_time,
          meal_count: Number(form.meal_count) || 0,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'שמירה נכשלה');
      setMessage({ kind: 'ok', text: 'נשמר — אלמוג עודכן עם המידע החדש' });
      void loadDetail(selectedId);
      void loadList(q);
    } catch (e) {
      setMessage({ kind: 'err', text: e instanceof Error ? e.message : 'שגיאה' });
    } finally {
      setSaving(false);
    }
  };

  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const deleteLabel = pendingDelete?.label || 'משתמש זה';

  const stats = detail?.stats;
  const statChips = useMemo(
    () =>
      stats
        ? [
            { label: 'תחנות במעקב', value: stats.journey_steps_tracked, tone: 'slate' as const },
            { label: 'הושלמו', value: stats.journey_steps_completed, tone: 'emerald' as const },
            { label: 'משימות', value: stats.tasks_accepted, tone: 'sky' as const },
            { label: 'הרגלים', value: stats.habits_tracked, tone: 'violet' as const },
          ]
        : [],
    [stats],
  );

  return (
    <div className="space-y-5">
      <ConfirmDialog
        open={deleteDialogOpen}
        title="מחיקת משתמש לצמיתות"
        message={`למחוק לצמיתות את ${deleteLabel}? תתבצע מחיקה מלאה של החשבון, הפרופיל, המסע, ההתראות וכל הנתונים. לא ניתן לשחזר.`}
        confirmLabel="מחק לצמיתות"
        cancelLabel="ביטול"
        danger
        busy={deleting}
        onConfirm={() => void deleteUser()}
        onCancel={() => {
          if (deleting) return;
          setDeleteDialogOpen(false);
          setPendingDelete(null);
        }}
      />

      {/* כותרת */}
      <OpsPageHeader
        icon={Users}
        eyebrow="ניהול קהילה"
        title="משתמשים"
        tone="emerald"
        description="חיפוש, צפייה בפרופיל, עריכה ומחיקה — כל שינוי מסנכרן אוטומטית את הזיכרון של אלמוג."
      />

      {/* חיפוש + תוצאות */}
      <div className="relative">
        <Search className="pointer-events-none absolute inset-s-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 text-ink-500" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="חיפוש לפי שם, אימייל או מזהה..."
          aria-label="חיפוש משתמשים"
          dir="rtl"
          className="min-h-12 w-full rounded-2xl bg-surface/85 py-3 ps-12 pe-4 text-[15px] font-medium text-ink ring-1 ring-hairline shadow-float outline-hidden backdrop-blur-md transition-[box-shadow,background-color] duration-200 placeholder:text-ink-faint focus:bg-surface focus:ring-2 focus:ring-primary-600/45"
        />
      </div>

      {message ? (
        <p
          role={message.kind === 'ok' ? 'status' : 'alert'}
          className="relative overflow-hidden rounded-2xl bg-surface/85 py-3 pe-4 ps-5 text-sm font-semibold text-ink ring-1 ring-hairline/70 shadow-float"
        >
          <span
            aria-hidden
            className={cn('absolute inset-y-2.5 inset-s-0 w-[3px] rounded-full', message.kind === 'ok' ? 'bg-primary-600' : 'bg-coral-600')}
          />
          {message.text}
        </p>
      ) : null}

      {/* רשת כרטיסי משתמשים */}
      {listLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-primary-600" />
        </div>
      ) : list.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center gap-2 rounded-3xl py-16 text-center"
          style={glassCardStyle}
        >
          <UserCircle className="h-10 w-10 text-ink-500" />
          <p className="text-sm font-semibold text-ink-faint">לא נמצאו משתמשים</p>
        </div>
      ) : (
        <section aria-label="רשימת משתמשים">
          <p className="mb-2 px-1 text-[13px] font-semibold text-ink-soft">
            {list.length === 1 ? 'משתמש אחד' : `${list.length} משתמשים`}
          </p>
          <ul className="overflow-hidden rounded-2xl bg-surface/85 ring-1 ring-hairline/70 shadow-float backdrop-blur-md divide-y divide-hairline/70 md:grid md:grid-cols-2 md:divide-y-0 md:[&>li]:border-b md:[&>li]:border-hairline/70 md:[&>li:nth-child(odd)]:border-e md:[&>li:last-child]:border-b-0 md:[&>li:nth-last-child(2):nth-child(odd)]:border-b-0">
            {list.map((u) => {
              const label = u.full_name || u.email || u.id;
              return (
                <li key={u.id} className="group/user relative flex items-center">
                  <button
                    type="button"
                    onClick={() => openUser(u.id)}
                    className="flex min-h-18 min-w-0 flex-1 items-center gap-3 py-3 pe-2 ps-4 text-start transition-colors duration-200 hover:bg-forest-950/3 active:bg-forest-950/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-600"
                  >
                    <Avatar id={u.id} name={u.full_name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-bold text-ink">{u.full_name || 'ללא שם'}</p>
                      <p className="truncate text-right text-[13px] text-ink-faint" dir="ltr">
                        {u.email ?? u.id}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] font-medium text-ink-soft">
                        <span className="inline-flex items-center gap-1.5">
                          <span aria-hidden className={cn('size-1.5 rounded-full', u.onboarding_completed ? 'bg-primary-600' : 'bg-accent-600')} />
                          {u.onboarding_completed ? 'השלים הרשמה' : 'הרשמה חלקית'}
                        </span>
                        {u.email_confirmed ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5 text-secondary-700" aria-hidden /> מאומת
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-ink-faint">
                            <span aria-hidden className="size-1.5 rounded-full ring-1 ring-ink-500" /> לא אומת
                          </span>
                        )}
                        {u.role && u.role !== 'user' ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-iris-800">
                            <span aria-hidden className="size-1.5 rounded-full bg-iris-600" />
                            {u.role}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => requestDelete(u.id, label)}
                    disabled={deleting}
                    aria-label={`מחק את ${label}`}
                    title="מחיקת משתמש"
                    className="me-2 inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-500 transition-colors duration-200 hover:bg-coral-500/10 hover:text-coral-700 focus-visible:text-coral-700 focus-visible:outline-2 focus-visible:outline-coral-700 disabled:opacity-50"
                  >
                    {deleting && pendingDelete?.id === u.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <Trash2 className="h-4 w-4" aria-hidden />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* פופאפ פרטי משתמש */}
      {selectedId ? (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="פרטי משתמש"
          className="fixed inset-0 z-55 flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <button
            type="button"
            aria-label="סגור"
            onClick={() => !saving && !deleting && closeUser()}
            className="absolute inset-0 cursor-default bg-primary-950/35 backdrop-blur-[5px]"
          />

          <div
            className="relative flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl shadow-[0_24px_70px_-12px_rgba(6,78,59,0.5)] sm:rounded-3xl"
            style={glassPanelStyle}
          >
            <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-background-card/80 to-transparent" />

            {detailLoading || !detail ? (
              <div className="flex min-h-[40vh] items-center justify-center p-10">
                {detailLoading ? (
                  <Loader2 className="h-8 w-8 animate-spin text-primary-600" />
                ) : (
                  <p className="text-sm text-ink-faint">לא ניתן לטעון את פרטי המשתמש</p>
                )}
                <button
                  type="button"
                  onClick={closeUser}
                  className="absolute inset-e-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-hairline bg-background-card/45 text-ink-soft backdrop-blur-md hover:bg-background-card/70"
                  aria-label="סגור"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                {/* כותרת הפופאפ */}
                <header className="relative shrink-0 border-b border-hairline bg-linear-to-l from-primary-100/50 via-background-card/30 to-secondary-100/40 px-4 pb-3 pt-4 sm:px-6">
                  <button
                    type="button"
                    onClick={closeUser}
                    disabled={saving || deleting}
                    className="absolute inset-e-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-hairline bg-background-card/45 text-ink-soft backdrop-blur-md transition hover:bg-background-card/70 disabled:opacity-50 sm:inset-e-4 sm:top-4"
                    aria-label="סגור"
                  >
                    <X className="h-4 w-4" />
                  </button>

                  <div className="flex items-center gap-3 pe-10">
                    <Avatar id={selectedId} name={form.full_name} size="lg" />
                    <div className="min-w-0">
                      <h2 className="truncate bg-linear-to-l from-primary-700 via-secondary-600 to-secondary-700 bg-clip-text font-display text-xl font-black text-transparent">
                        {form.full_name || 'משתמש'}
                      </h2>
                      <p className="flex items-center gap-1.5 truncate text-xs text-ink-soft">
                        <Mail className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        {detail.auth.email ?? '—'}
                      </p>
                    </div>
                  </div>

                  {/* טאבים */}
                  <div
                    className="mt-4 flex gap-1.5 overflow-x-auto overscroll-x-contain rounded-2xl border border-hairline bg-background-card/35 p-1 backdrop-blur-md [-ms-overflow-style:none] scrollbar-none [&::-webkit-scrollbar]:hidden"
                    style={{ WebkitOverflowScrolling: 'touch' }}
                  >
                    {(
                      [
                        { key: 'details', label: 'פרטים', icon: User },
                        { key: 'journey', label: 'מסע', icon: MapPin },
                        { key: 'almog', label: 'אלמוג', icon: Sparkles },
                        { key: 'costs', label: 'עלויות', icon: DollarSign },
                        { key: 'memory', label: 'זיכרון', icon: Brain },
                        { key: 'conversations', label: 'שיחות', icon: MessageSquare },
                      ] as const
                    ).map(({ key, label, icon: Icon }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        className={cn(
                          'flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:text-sm',
                          tab === key
                            ? 'bg-linear-to-br from-primary-700 to-secondary-700 text-on-dark shadow-md shadow-primary-600/25'
                            : 'text-ink-soft hover:bg-background-card/55 hover:text-ink',
                        )}
                        aria-pressed={tab === key}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="whitespace-nowrap">{label}</span>
                      </button>
                    ))}
                  </div>
                </header>

                {/* תוכן */}
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
                  {tab === 'details' ? (
                    <div className="space-y-4">
                      <NotifyTestToggle
                        userId={selectedId}
                        initial={detail?.profile?.notify_test_opt_in === true}
                        isAdminAccount={detail?.profile?.role === 'admin'}
                      />
                      <UserQuickActions userId={selectedId} />
                      <Section icon={User} title="זהות אישית" tone="emerald">
                        <Field label="שם מלא" className="sm:col-span-2">
                          <input
                            className={inputClass}
                            value={form.full_name}
                            onChange={(e) => set('full_name', e.target.value)}
                          />
                        </Field>
                        <Field label="מין">
                          <SelectInput value={form.gender} onChange={(v) => set('gender', v)} options={GENDER_OPTIONS} />
                        </Field>
                      </Section>

                      <Section icon={Target} title="מטרה ומדדי גוף" tone="sky">
                        <Field label="מטרה ראשית" className="sm:col-span-2">
                          <SelectInput value={form.main_goal} onChange={(v) => set('main_goal', v)} options={GOAL_OPTIONS} />
                        </Field>
                        <Field label="משקל נוכחי (ק״ג)">
                          <input
                            type="number"
                            inputMode="decimal"
                            className={inputClass}
                            value={form.current_weight_kg}
                            onChange={(e) => set('current_weight_kg', e.target.value)}
                          />
                        </Field>
                        <Field label="משקל יעד (ק״ג)">
                          <input
                            type="number"
                            inputMode="decimal"
                            className={inputClass}
                            value={form.goal_weight_kg}
                            onChange={(e) => set('goal_weight_kg', e.target.value)}
                          />
                        </Field>
                        <Field label="גובה (ס״מ)">
                          <input
                            type="number"
                            inputMode="numeric"
                            className={inputClass}
                            value={form.height_cm}
                            onChange={(e) => set('height_cm', e.target.value)}
                          />
                        </Field>
                      </Section>

                      <Section icon={Clock} title="שגרה יומית" tone="violet">
                        <Field label="שעת השכמה">
                          <input
                            type="time"
                            className={inputClass}
                            value={form.wake_up_time}
                            onChange={(e) => set('wake_up_time', e.target.value)}
                          />
                        </Field>
                        <Field label="שעת שינה">
                          <input
                            type="time"
                            className={inputClass}
                            value={form.sleep_time}
                            onChange={(e) => set('sleep_time', e.target.value)}
                          />
                        </Field>
                        <Field label="מספר ארוחות" className="sm:col-span-2">
                          <SelectInput value={form.meal_count} onChange={(v) => set('meal_count', v)} options={MEAL_OPTIONS} />
                        </Field>
                      </Section>

                      <Section icon={AlertCircle} title="אתגרים והעדפות" tone="amber">
                        <Field label="חלון היום הקשה">
                          <SelectInput
                            value={form.weakest_time_of_day}
                            onChange={(v) => set('weakest_time_of_day', v)}
                            options={WEAKEST_OPTIONS}
                          />
                        </Field>
                        <Field label="מכשול עיקרי">
                          <SelectInput
                            value={form.main_obstacle}
                            onChange={(v) => set('main_obstacle', v)}
                            options={OBSTACLE_OPTIONS}
                          />
                        </Field>
                        {form.main_obstacle === 'other' ? (
                          <Field label="פירוט המכשול" className="sm:col-span-2">
                            <input
                              className={inputClass}
                              value={form.main_obstacle_detail}
                              onChange={(e) => set('main_obstacle_detail', e.target.value)}
                            />
                          </Field>
                        ) : null}
                      </Section>
                    </div>
                  ) : null}

                  {tab === 'journey' ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {statChips.map((c) => (
                          <StatChip key={c.label} label={c.label} value={c.value} tone={c.tone} />
                        ))}
                      </div>
                      <div className="rounded-2xl border border-hairline bg-background-card/35 p-3 backdrop-blur-md">
                        <AdminUserJourneyDetail steps={detail.journeyReport.steps} />
                      </div>
                    </div>
                  ) : null}

                  {tab === 'costs' ? (
                    <div className="space-y-4">
                      <div className="flex gap-1 rounded-xl bg-background-card/40 p-1">
                        {COST_WINDOWS.map((w) => (
                          <button
                            key={w.days}
                            type="button"
                            onClick={() => setCostDays(w.days)}
                            className={cn(
                              'flex-1 rounded-lg py-1.5 text-xs font-bold transition',
                              costDays === w.days
                                ? 'bg-primary-700 text-on-dark shadow-xs'
                                : 'text-ink-soft hover:bg-background-card/70',
                            )}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                      {costLoading ? (
                        <div className="flex justify-center py-12">
                          <Loader2 className="h-7 w-7 animate-spin text-primary-600" />
                        </div>
                      ) : cost ? (
                        <>
                          <div className="rounded-2xl border border-primary-200/60 bg-linear-to-br from-primary-50/80 to-secondary-50/60 p-4 text-center backdrop-blur-md">
                            <p className="text-xs font-semibold text-primary-800/85">
                              סה״כ עלות · {costDays} יום
                            </p>
                            <p className="mt-1 font-display text-4xl font-black tabular-nums text-primary-800">
                              {usdFmt(cost.breakdown.totalUsd)}
                            </p>
                            <p className="mt-1 text-[11px] text-ink-faint">
                              מה שהספק חייב בפועל, כולל {usdFmt(cost.breakdown.sharedUsd ?? 0)} חלק במשימות משותפות
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2">
                            <div className="rounded-2xl border border-hairline border-s-4 border-s-primary-600 bg-surface/85 p-3">
                              <p className="flex items-center gap-1.5 text-xs font-bold text-primary-800">
                                <MessageSquare className="h-3.5 w-3.5" /> צ׳אט
                              </p>
                              <p className="mt-1 font-display text-lg font-black tabular-nums text-ink">
                                {usdFmt(cost.breakdown.chatUsd)}
                              </p>
                              <p className="text-[11px] text-ink-faint">{cost.counts.chatMessages} הודעות</p>
                            </div>
                            <div className="rounded-2xl border border-hairline border-s-4 border-s-accent-600 bg-surface/85 p-3">
                              <p className="flex items-center gap-1.5 text-xs font-bold text-accent-800">
                                <Sparkles className="h-3.5 w-3.5" /> עבודת רקע
                              </p>
                              <p className="mt-1 font-display text-lg font-black tabular-nums text-ink">
                                {usdFmt(cost.breakdown.backgroundUsd ?? 0)}
                              </p>
                              <p className="text-[11px] text-ink-faint">בחירת מודל, זיכרון וסיכומים</p>
                            </div>
                            <div className="rounded-2xl border border-hairline border-s-4 border-s-iris-600 bg-surface/85 p-3">
                              <p className="flex items-center gap-1.5 text-xs font-bold text-iris-800">
                                <Bell className="h-3.5 w-3.5" /> התראות
                              </p>
                              <p className="mt-1 font-display text-lg font-black tabular-nums text-ink">
                                {usdFmt(cost.breakdown.notificationsUsd)}
                              </p>
                              <p className="text-[11px] text-ink-faint">
                                {cost.counts.notifications} התראות
                                {cost.counts.notificationsEstimated > 0
                                  ? ` · ${cost.counts.notificationsEstimated} באומדן`
                                  : ''}
                              </p>
                            </div>
                            <div className="rounded-2xl border border-hairline border-s-4 border-s-secondary-600 bg-surface/85 p-3">
                              <p className="flex items-center gap-1.5 text-xs font-bold text-secondary-800">
                                <Video className="h-3.5 w-3.5" /> וידאו
                              </p>
                              <p className="mt-1 font-display text-lg font-black tabular-nums text-ink">
                                {usdFmt(cost.breakdown.videoUsd)}
                              </p>
                              <p className="text-[11px] text-ink-faint">
                                {cost.counts.videoViews} צפיות · {Math.round(cost.counts.videoSeconds / 60)} דק׳
                              </p>
                            </div>
                          </div>
                          {cost.byModel && cost.byModel.length > 0 ? (
                            <div className="rounded-2xl border border-hairline bg-background-card/40 p-3">
                              <p className="mb-2 text-xs font-bold text-ink-soft">פירוק לפי מודל כותב</p>
                              <ul className="space-y-1.5">
                                {cost.byModel.map((m) => (
                                  <li
                                    key={m.model}
                                    className="flex items-center justify-between gap-2 text-xs"
                                  >
                                    <span className="truncate text-ink-soft">{shortModelName(m.model)}</span>
                                    <span className="shrink-0 tabular-nums text-ink">
                                      {usdFmt(m.usd)} · {m.messages}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <p className="py-12 text-center text-sm text-ink-faint">
                          לא הצלחנו לטעון עלויות למשתמש זה
                        </p>
                      )}
                    </div>
                  ) : null}

                  {tab === 'almog' ? <AlmogCommitmentsPanel userId={selectedId} /> : null}

                  {tab === 'memory' ? <AlmogMemoryPanel userId={selectedId} /> : null}

                  {tab === 'conversations' ? (
                    <AlmogChatMemoryPanel userId={selectedId} initialSessionId={urlSessionId} />
                  ) : null}
                </div>

                {/* פעולות */}
                <footer className="shrink-0 border-t border-hairline bg-background-card/25 px-4 py-3 backdrop-blur-md sm:px-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void save()}
                      disabled={saving || deleting}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-linear-to-l from-primary-700 to-secondary-700 px-4 py-3 text-sm font-black text-on-dark shadow-lg shadow-primary-500/25 transition active:scale-[0.99] disabled:opacity-60"
                    >
                      {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      שמירה ועדכון אלמוג
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        requestDelete(
                          selectedId,
                          form.full_name || detail.auth.email || selectedId,
                        )
                      }
                      disabled={saving || deleting}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl border border-coral-600/35 bg-surface/85 px-4 py-3 text-sm font-bold text-coral-800 backdrop-blur-md transition hover:bg-coral-100/80 disabled:opacity-60"
                      aria-label="מחיקה מלאה"
                    >
                      {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      מחיקה
                    </button>
                  </div>
                  {message ? (
                    <p
                      className={cn(
                        'mt-2 flex items-center gap-1.5 text-xs font-semibold',
                        message.kind === 'ok' ? 'text-primary-800' : 'text-coral-800',
                      )}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      {message.text}
                    </p>
                  ) : null}
                </footer>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const inputClass =
  'w-full rounded-xl border border-hairline bg-background-card/60 px-3 py-2.5 text-sm font-medium text-ink outline-hidden backdrop-blur-sm transition focus:border-primary-300/70 focus:ring-2 focus:ring-primary-400/40';

function SelectInput({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      className={cn(inputClass, 'appearance-none bg-size-[1rem] bg-position-[left_0.75rem_center] bg-no-repeat pl-9')}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='4 6 8 10 12 6'/%3E%3C/svg%3E\")",
      }}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const SECTION_TONES = {
  emerald: 'from-primary-500 to-secondary-600 text-primary-800',
  sky: 'from-secondary-500 to-secondary-600 text-secondary-800',
  violet: 'from-iris-500 to-iris-600 text-iris-700',
  amber: 'from-accent-500 to-energy-600 text-accent-800',
} as const;

function Section({
  icon: Icon,
  title,
  tone,
  children,
}: {
  icon: typeof User;
  title: string;
  tone: keyof typeof SECTION_TONES;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-hairline bg-background-card/30 p-3.5 backdrop-blur-md sm:p-4">
      <div className="mb-3 flex items-center gap-2">
        <span
          className={cn(
            'flex h-8 w-8 items-center justify-center rounded-xl bg-linear-to-br text-gc shadow-xs',
            SECTION_TONES[tone].split(' ').slice(0, 2).join(' '),
          )}
        >
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <h3 className="font-display text-sm font-black text-ink">{title}</h3>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-xs font-bold text-ink-soft">{label}</span>
      {children}
    </label>
  );
}

const CHIP_TONES = {
  slate: 'border-hairline/70 bg-surface-sunken/70 text-ink-soft',
  emerald: 'border-hairline border-s-4 border-s-primary-600 bg-surface/85 text-primary-800',
  sky: 'border-hairline border-s-4 border-s-secondary-600 bg-surface/85 text-secondary-800',
  violet: 'border-hairline border-s-4 border-s-iris-600 bg-surface/85 text-iris-800',
} as const;

function StatChip({ label, value, tone }: { label: string; value: number; tone: keyof typeof CHIP_TONES }) {
  return (
    <div className={cn('rounded-2xl border px-3 py-2.5 text-center backdrop-blur-md', CHIP_TONES[tone])}>
      <p className="font-display text-xl font-black tabular-nums">{value}</p>
      <p className="mt-0.5 text-[11px] font-semibold opacity-80">{label}</p>
    </div>
  );
}

/**
 * משתמש בדיקה להתראות: admins לא מקבלים התראות אוטומטיות אלא אם הדגל מסומן.
 * נשמר בצד שרת (POST /api/v1/admin/users/[id]/notify-test, admin-only).
 */
function NotifyTestToggle({
  userId,
  initial,
  isAdminAccount,
}: {
  userId: string | null;
  initial: boolean;
  isAdminAccount: boolean;
}) {
  const [enabled, setEnabled] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setEnabled(initial), [initial, userId]);
  if (!userId) return null;

  const toggle = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${userId}/notify-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const data = (await res.json()) as { notify_test_opt_in?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'שגיאה');
      setEnabled(data.notify_test_opt_in === true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-hairline bg-gc px-4 py-3 shadow-xs">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">משתמש בדיקה להתראות</p>
        <p className="text-xs text-ink-faint">
          {isAdminAccount
            ? 'חשבון אדמין — מקבל התראות אוטומטיות רק כשהמתג פעיל.'
            : 'משתמש רגיל מקבל התראות בכל מקרה; המתג מסמן אותו כחשבון בדיקה.'}
        </p>
        {err ? <p className="mt-1 text-xs text-coral-800">{err}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="משתמש בדיקה להתראות"
        disabled={busy}
        onClick={toggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
          enabled ? 'bg-primary-500' : 'bg-ink-300'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-gc shadow transition-transform ${
            enabled ? '-translate-x-5' : '-translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}
