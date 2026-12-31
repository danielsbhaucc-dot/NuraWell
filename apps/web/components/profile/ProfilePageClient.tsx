'use client';

import { useState, useTransition } from 'react';
import { ParentAccountNotice } from '@/lib/module-api/legal/components-legal-ParentAccountNotice';
import { motion } from 'framer-motion';
import {
  User, Award, BookOpen, Flame, LogOut, ChevronDown, ChevronLeft, Shield, Settings, Save, X, Bell,
  MessageCircle, Pencil, Camera, ShoppingBag, ExternalLink,
} from 'lucide-react';
import { connectionText } from '../../lib/auth/connection-text';
import { ProfileRhythmCard, type ProfileRhythmInitial } from './ProfileRhythmCard';
import { signOutClient } from '../../lib/auth/sign-out-client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { OnboardingChat } from './OnboardingChat';
import { ProfileAvatarUpload } from './ProfileAvatarUpload';
import { ProfileSettingsDrawer } from './ProfileSettingsDrawer';
import { LegalLinksRow } from '@/lib/module-api/legal/components-legal-LegalLinksRow';
import { AnimatedDialog } from '../shared/AnimatedDialog';
import { useProfileAvatarUrl } from '@/lib/client/useProfileAvatarUrl';
import {
  firstNameFrom,
  profileSubtitle,
  profileChatCta,
  genderLabel,
  memberSinceLabel,
} from '@/lib/profile/personalized-copy';
import { buildProfileSummaryRows } from '@/lib/onboarding/profile-summary-rows';
import { MemberPage, MemberPageHeader } from '@/components/shared/MemberPage';
import { CardSeam } from '@/components/shared/SectionTitle';
import { SectionTabs } from '@/components/shared/SectionTabs';

interface ProfileData {
  id: string;
  full_name: string | null;
  role: string;
  avatar_url: string | null;
  created_at: string;
  streak_days: number | null;
  onboarding_completed: boolean | null;
  goal_weight_kg: number | null;
  current_weight_kg: number | null;
  height_cm: number | null;
  activity_level: string | null;
  gender: 'male' | 'female' | null;
  main_goal: string | null;
  main_obstacle: string | null;
  main_obstacle_detail: string | null;
  weakest_time_of_day: string | null;
  wake_up_time: string | null;
  sleep_time: string | null;
}

interface ProfilePageClientProps {
  profile: ProfileData | null;
  email: string;
  totalCompleted: number;
  enrolledCount: number;
  rhythm: ProfileRhythmInitial;
  /** כרטיס המנוי, מרונדר בשרת */
  planCard?: React.ReactNode;
  /** סשן קישור דמו פעיל — מציג «משתמש דמו» וחוסם קישור לפאנל ניהול */
  isDemoAccess?: boolean;
}

const activityLabels: Record<string, string> = {
  sedentary: 'יושבני',
  light: 'פעילות קלה',
  moderate: 'פעילות בינונית',
  active: 'פעיל',
  very_active: 'פעיל מאוד',
};

type EditField = 'name' | 'gender' | 'weight' | 'height' | 'activity' | null;

/** The outside account page, when the sign-in connection has one. */
const AccountLink = () => {
  const { account } = connectionText;
  if (!account) return null;
  return (
    <a
      href={account.href}
      className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-primary-50/60 border-t border-primary-950/10"
    >
      <div className="crystal-pill w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0">
        <ShoppingBag className="w-4 h-4 text-primary-800" />
      </div>
      <span className="flex-1 min-w-0 text-start">
        <span className="block text-sm font-semibold text-ink-700">{account.label}</span>
        <span className="block text-xs text-ink-soft">{account.hint}</span>
      </span>
      <ExternalLink aria-hidden="true" className="w-4 h-4 text-ink-soft" />
    </a>
  );
};

export function ProfilePageClient({
  profile,
  email,
  totalCompleted,
  enrolledCount,
  rhythm,
  planCard,
  isDemoAccess = false,
}: ProfilePageClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [editField, setEditField] = useState<EditField>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [nameInput, setNameInput] = useState(profile?.full_name ?? '');
  const [genderInput, setGenderInput] = useState<'male' | 'female' | ''>(profile?.gender ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAvatarOpen, setIsAvatarOpen] = useState(false);
  const [avatarRefreshKey, setAvatarRefreshKey] = useState(0);

  const { avatarUrl, refresh: refreshAvatar, applyUploadedUrl } = useProfileAvatarUrl(
    profile?.id,
    avatarRefreshKey
  );

  const handleSignOut = async () => {
    setSignOutError(null);
    setIsSigningOut(true);
    const result = await signOutClient('/');
    if (!result.ok) {
      setSignOutError(result.error ?? 'לא הצלחנו להתנתק. נסה שוב.');
      setIsSigningOut(false);
    }
  };

  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString('he-IL', { year: 'numeric', month: 'long' })
    : '';

  const firstName = firstNameFrom(profile?.full_name ?? null, email.split('@')[0] || 'חבר');
  const initials = profile?.full_name
    ? profile.full_name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
    : email[0]?.toUpperCase() ?? 'U';

  const summaryRows = profile
    ? buildProfileSummaryRows({
        full_name: profile.full_name,
        gender: profile.gender,
        main_goal: profile.main_goal as 'weight_loss' | 'healthy_lifestyle' | 'both' | null,
        current_weight_kg: profile.current_weight_kg,
        goal_weight_kg: profile.goal_weight_kg,
        weakest_time_of_day: profile.weakest_time_of_day as 'morning' | 'noon' | 'afternoon' | 'evening_night' | null,
        main_obstacle: profile.main_obstacle as 'no_time' | 'emotional_eating' | 'lack_of_consistency' | 'no_support' | 'other' | null,
        main_obstacle_detail: profile.main_obstacle_detail,
        wake_up_time: profile.wake_up_time,
        sleep_time: profile.sleep_time,
        meal_schedule: rhythm.meal_times.map((t, i) => ({
          time: t,
          label: `ארוחה ${i + 1}`,
        })),
      })
    : [];

  const stats = [
    { label: 'פרקים הושלמו', value: totalCompleted, icon: Award, color: '#047857' },
    { label: 'מדריכים פעילים', value: enrolledCount, icon: BookOpen, color: '#047857' },
    { label: 'רצף ימים', value: profile?.streak_days ?? 0, icon: Flame, color: '#f97316' },
  ];

  const navItems = [
    // admins only (server-checked again on the page; non-admins get a 404)
    ...(profile?.role === 'admin' && !isDemoAccess
      ? [{ label: 'פאנל ניהול', href: '/ops', emoji: '🛠️' }]
      : []),
    { label: 'בית', href: '/home', emoji: '🏠' },
    { label: 'ההתקדמות שלי', href: '/progress', emoji: '📊' },
    { label: 'המדריכים שלי', href: '/guides', emoji: '📚' },
  ];

  const saveProfile = async () => {
    const cleanName = nameInput.trim();
    if (editField === 'name' && cleanName.length < 2) {
      setSaveError('יש להזין שם מלא תקין.');
      return;
    }

    setSavingProfile(true);
    setSaveError(null);
    try {
      const res = await fetch('/api/v1/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: cleanName,
          gender: genderInput || null,
        }),
      });
      if (!res.ok) throw new Error('save_failed');
      setEditField(null);
      startTransition(() => router.refresh());
    } catch {
      setSaveError('לא הצלחנו לשמור כרגע. נסה שוב בעוד רגע.');
    } finally {
      setSavingProfile(false);
    }
  };

  const openEdit = (field: EditField) => {
    setNameInput(profile?.full_name ?? '');
    setGenderInput(profile?.gender ?? '');
    setSaveError(null);
    setEditField(field);
  };

  const onAvatarUploaded = (url: string | null) => {
    applyUploadedUrl(url);
    setAvatarRefreshKey((k) => k + 1);
    void refreshAvatar();
    startTransition(() => router.refresh());
  };

  return (
    <>
      <MemberPage>
        <MemberPageHeader
          title="הפרופיל שלי"
          subtitle={profileSubtitle(profile?.gender ?? null, firstName)}
          corner={
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="hero-glass inline-flex size-11 shrink-0 items-center justify-center rounded-2xl transition active:scale-95"
              aria-label="הגדרות"
            >
              <Settings className="h-5 w-5" />
            </button>
          }
        >
          <button
            type="button"
            onClick={() => setIsChatOpen(true)}
            className="hero-glass mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-2xl px-4 text-sm font-bold transition active:scale-[0.99]"
            aria-label="עדכון פרופיל בשיחה עם אלמוג"
          >
            {profileChatCta(profile?.gender ?? null)}
          </button>
        </MemberPageHeader>

        <OnboardingChat
          open={isChatOpen}
          onOpenChange={setIsChatOpen}
          onSaved={() => router.refresh()}
          profileSnapshot={profile}
          avatarRefreshKey={avatarRefreshKey}
        />
        <ProfileSettingsDrawer open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
        <ProfileAvatarUpload
          open={isAvatarOpen}
          onClose={() => setIsAvatarOpen(false)}
          currentInitials={initials}
          firstName={firstName}
          gender={profile?.gender ?? null}
          onUploaded={onAvatarUploaded}
        />

        <motion.div
          dir="rtl"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 }}
          className="crystal-surface rounded-[22px] p-5"
        >
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setIsAvatarOpen(true)}
              className="relative group shrink-0"
              aria-label="שנה תמונת פרופיל"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={profile?.full_name ?? 'פרופיל'}
                  className="w-[72px] h-[72px] rounded-2xl object-cover shadow-lg"
                  style={{ boxShadow: '0 8px 24px rgba(11,51,38,0.3)' }}
                  onError={() => {
                    void refreshAvatar();
                  }}
                />
              ) : (
                <div
                  className="w-[72px] h-[72px] rounded-2xl flex items-center justify-center text-2xl font-black text-on-dark"
                  style={{
                    background: 'linear-gradient(135deg, var(--color-header-from), var(--color-header-to))',
                    boxShadow: '0 8px 24px rgba(11,51,38,0.3)',
                  }}
                >
                  {initials}
                </div>
              )}
              <span className="absolute -bottom-1 -inset-e-1 flex h-7 w-7 items-center justify-center rounded-full bg-primary-600 text-on-dark shadow-md border-2 border-on-dark group-hover:scale-110 transition">
                <Camera className="h-3.5 w-3.5" />
              </span>
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1">
                <p className="text-lg font-black text-ink-900 line-clamp-1 flex-1">
                  {profile?.full_name || 'משתמש NuraWell'}
                </p>
                <button
                  type="button"
                  onClick={() => openEdit('name')}
                  className="shrink-0 p-1.5 rounded-lg text-ink-soft hover:text-primary-600 hover:bg-primary-50 transition"
                  aria-label="ערוך שם"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-sm text-ink-soft line-clamp-1">{email}</p>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className="text-xs font-semibold text-ink-soft">דרגת משתמש:</span>
                {isDemoAccess ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-accent-100 text-accent-900 border border-accent-200">
                    <Shield className="w-3 h-3" /> משתמש דמו
                  </span>
                ) : profile?.role === 'admin' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-iris-100 text-iris-800 border border-iris-200">
                    <Shield className="w-3 h-3" /> מנהל
                  </span>
                ) : profile?.role === 'test' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-secondary-100 text-secondary-800 border border-secondary-200">
                    <Shield className="w-3 h-3" /> בדיקות
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-primary-100 text-primary-800 border border-primary-200">
                    <Shield className="w-3 h-3" /> משתמש
                  </span>
                )}
                <span className="text-xs text-ink-soft flex items-center gap-1">
                  {memberSinceLabel(profile?.gender ?? null, memberSince)}
                  {genderLabel(profile?.gender ?? null) ? ` · ${genderLabel(profile?.gender ?? null)}` : ''}
                  <button
                    type="button"
                    onClick={() => openEdit('gender')}
                    className="p-0.5 rounded text-ink-soft hover:text-primary-600 relative after:absolute after:-inset-1.5 after:content-['']"
                    aria-label="ערוך מגדר"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="grid grid-cols-3 gap-3"
        >
          {stats.map((s) => (
            <div key={s.label} className="crystal-stat rounded-2xl p-3 text-center">
              <div
                className="w-9 h-9 rounded-xl mx-auto mb-1.5 flex items-center justify-center"
                style={{
                  background: 'var(--color-background-soft)',
                  border: '1px solid var(--color-hairline)',
                }}
              >
                <s.icon className="w-4 h-4" style={{ color: s.color }} strokeWidth={2.4} />
              </div>
              <p className="text-xl font-black text-ink-900 tabular-nums">{s.value}</p>
              <p className="text-xs text-ink-soft mt-0.5 leading-tight">{s.label}</p>
            </div>
          ))}
        </motion.div>

        <SectionTabs
          label="אזורי הפרופיל"
          tabs={[
            {
              id: 'details',
              label: 'הנתונים שלי',
              panel: (
                <>
        <section>
        <h2 className="sr-only">הנתונים שלי</h2>
        <ProfileRhythmCard
          initial={rhythm}
          onSaved={() => startTransition(() => router.refresh())}
        />

        {summaryRows.length > 0 ? <CardSeam /> : null}

        {summaryRows.length > 0 && (
          <motion.div
            dir="rtl"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.18 }}
            className="crystal-surface rounded-[22px] overflow-hidden"
          >
            <div className="px-4 pt-4 pb-2 flex items-center justify-between">
              <h3 className="font-display text-base font-black text-ink flex items-center gap-2">
                <User className="w-4 h-4 text-primary-600" />
                מה שאלמוג יודע עלייך
              </h3>
              <button
                type="button"
                onClick={() => setIsChatOpen(true)}
                className="text-xs font-bold text-primary-800 flex items-center gap-1 hover:underline relative after:absolute after:-inset-1.5 after:content-['']"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                עדכן
              </button>
            </div>
            <div className="crystal-divider mx-4" />
            <div className="px-4 py-3 space-y-1">
              {summaryRows.slice(0, 4).map((row) => (
                <EditableInfoRow
                  key={row.label}
                  label={row.label}
                  value={row.value}
                  onEdit={
                    row.label === 'שם'
                      ? () => openEdit('name')
                      : row.label === 'מין'
                        ? () => openEdit('gender')
                        : () => setIsChatOpen(true)
                  }
                />
              ))}
              <details className="group">
                <summary className="member-well mt-2 flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold text-primary-900 [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">כל הפרטים</span>
                  <span className="hidden group-open:inline">להציג פחות</span>
                  <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-1 pt-2">
{summaryRows.slice(4).map((row) => (
                    <EditableInfoRow
                      key={row.label}
                      label={row.label}
                      value={row.value}
                      onEdit={
                        row.label === 'שם'
                          ? () => openEdit('name')
                          : row.label === 'מין'
                            ? () => openEdit('gender')
                            : () => setIsChatOpen(true)
                      }
                    />
                  ))}
                  {profile?.height_cm ? (
                    <EditableInfoRow label="גובה" value={`${profile.height_cm} ס"מ`} onEdit={() => setIsChatOpen(true)} />
                  ) : null}
                  {profile?.activity_level ? (
                    <EditableInfoRow
                      label="רמת פעילות"
                      value={activityLabels[profile.activity_level] ?? profile.activity_level}
                      onEdit={() => setIsChatOpen(true)}
                    />
                  ) : null}
                </div>
              </details>
            </div>
          </motion.div>
        )}
        </section>
                </>
              ),
            },
            {
              id: 'shortcuts',
              label: 'קיצורי דרך',
              panel: (
                <>
        <section>
        <h2 className="sr-only">קיצורי דרך</h2>
        <motion.div
          dir="rtl"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.24 }}
          className="crystal-surface rounded-[22px] overflow-hidden"
        >
          {navItems.map((item, idx, arr) => (
            <Link
              key={`${item.href}-${item.label}`}
              href={item.href}
              prefetch
              className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-primary-50/60"
              style={idx < arr.length - 1 ? { borderBottom: '1px solid rgba(11,74,92,0.12)' } : {}}
            >
              <div className="crystal-pill w-9 h-9 rounded-xl flex items-center justify-center text-lg flex-shrink-0">
                {item.emoji}
              </div>
              <span className="flex-1 text-sm font-semibold text-ink-700 text-start">{item.label}</span>
              <ChevronLeft className="w-4 h-4 text-ink-soft" />
            </Link>
          ))}
          <AccountLink />
          <Link
            href="/settings/almog"
            className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-primary-50/60 border-t border-primary-950/10"
          >
            <div className="crystal-pill w-9 h-9 rounded-xl flex items-center justify-center text-lg">
              🔔
            </div>
            <span className="flex-1 text-sm font-semibold text-ink-700 text-start">התראות מאלמוג</span>
            <Bell className="w-4 h-4 text-ink-soft" />
          </Link>
        </motion.div>
        </section>
                </>
              ),
            },
            {
              id: 'account',
              label: 'החשבון שלי',
              panel: (
                <>
        <section>
        <h2 className="sr-only">החשבון שלי</h2>
        <div>
        {planCard}
        <CardSeam />
        <ParentAccountNotice />
        <CardSeam />
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}>
          <button
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="w-full flex items-center justify-center gap-2 rounded-[22px] p-4 font-bold text-coral-800 transition-all active:scale-98"
            style={{
              background: 'var(--member-glass)',
              border: '1px solid rgba(248,113,113,0.35)',
            }}
          >
            {isSigningOut ? (
              <div className="w-5 h-5 border-2 border-coral-700/30 border-t-coral-700 rounded-full animate-spin" />
            ) : (
              <LogOut className="w-4 h-4" />
            )}
            התנתקות
          </button>
          {signOutError ? (
            <p className="mt-2 text-center text-sm font-semibold text-coral-600">{signOutError}</p>
          ) : null}
        </motion.div>
        </div>
        </section>
                </>
              ),
            },
          ]}
        />

        <LegalLinksRow tone="light" className="pt-2 pb-1" />
      </MemberPage>

      <AnimatedDialog
        open={editField !== null}
        onClose={() => setEditField(null)}
        zIndex={280}
        aria-label="עריכת פרופיל"
        backdropClassName="absolute inset-0 bg-ink-900/45"
        panelClassName="crystal-surface max-w-md overflow-hidden rounded-2xl shadow-2xl"
      >
        <div className="crystal-header flex items-center justify-between px-4 py-3">
          <h3 className="text-lg font-black text-on-dark">
            {editField === 'gender' ? 'עריכת מגדר' : 'עריכת שם'}
          </h3>
          <button
            type="button"
            onClick={() => setEditField(null)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-dark/90 hover:bg-background-card/15"
            aria-label="סגור"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <div className="space-y-3">
            {(editField === 'name' || editField === 'gender') && editField === 'name' ? (
              <div>
                <label htmlFor="profile-edit-name" className="mb-1 block text-sm font-semibold text-ink-700 text-start">
                  שם מלא
                </label>
                <input
                  id="profile-edit-name"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="crystal-pill w-full rounded-xl px-3 py-2 text-sm text-ink-900 outline-hidden focus:ring-2 focus:ring-primary-400/40"
                  placeholder="איך קוראים לך?"
                  dir="rtl"
                />
              </div>
            ) : null}

            {editField === 'gender' ? (
              <div>
                <label htmlFor="profile-edit-gender" className="mb-1 block text-sm font-semibold text-ink-700 text-start">
                  מגדר
                </label>
                <select
                  id="profile-edit-gender"
                  value={genderInput}
                  onChange={(e) => setGenderInput((e.target.value as 'male' | 'female' | '') ?? '')}
                  className="crystal-pill w-full rounded-xl px-3 py-2 text-sm text-ink-900 outline-hidden focus:ring-2 focus:ring-primary-400/40"
                >
                  <option value="">ללא בחירה</option>
                  <option value="male">גבר</option>
                  <option value="female">אישה</option>
                </select>
              </div>
            ) : null}
          </div>

          {saveError ? <p className="mt-3 text-sm font-semibold text-coral-600">{saveError}</p> : null}

          <button
            type="button"
            onClick={saveProfile}
            disabled={savingProfile || isPending}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-600 px-4 py-3 text-sm font-bold text-on-dark transition hover:bg-primary-500 disabled:opacity-60"
          >
            {savingProfile ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-on-dark/40 border-t-on-dark" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            שמירה
          </button>
        </div>
      </AnimatedDialog>
    </>
  );
}

function EditableInfoRow({
  label,
  value,
  onEdit,
}: {
  label: string;
  value: string;
  onEdit: () => void;
}) {
  return (
    <div className="flex items-center justify-between py-2 group">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-sm text-ink-soft shrink-0">{label}</span>
        <button
          type="button"
          onClick={onEdit}
          className="p-1 rounded-md text-ink-soft opacity-60 group-hover:opacity-100 group-hover:text-primary-600 transition relative after:absolute after:-inset-1.5 after:content-['']"
          aria-label={`ערוך ${label}`}
        >
          <Pencil className="h-3 w-3" />
        </button>
      </div>
      <span className="text-sm font-semibold text-ink-800 text-left line-clamp-1">{value}</span>
    </div>
  );
}
