'use client';

import { hebrewError } from '@/lib/client/hebrew-error';
import { OpsArea } from '@/components/admin/OpsArea';
import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ImagePlus,
  Link2,
  Loader2,
  Power,
  Trash2,
  Unplug,
} from 'lucide-react';
import { opsGlassBtnClass, opsGlassBtnDangerClass,
  opsGlassBtnWarnClass, opsGlassBtnPrimaryClass, opsGlassCardClass, opsInputClass } from '@/components/admin/OpsPanel';
import { cn } from '@/lib/cn';
import { encodeImageToWebpBlob, isWebpEncodeUnsupportedError } from '@/lib/client/encodeAlmogAvatarWebp';
import { confirmDialog } from '@/components/shared/dialogs';

type UserOption = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string;
};

type LinkRow = {
  id: string;
  target_user_id: string;
  guest_name: string | null;
  reason: string;
  expires_at: string;
  revoked_at: string | null;
  claim_count: number;
  max_claims: number | null;
  requires_password: boolean;
  target_name: string | null;
  target_role: string | null;
  target_email: string | null;
  active_sessions: number;
  welcome_image_url: string | null;
  created_at: string;
};

const TTL_OPTIONS = [
  { minutes: 60, label: 'שעה' },
  { minutes: 120, label: 'שעתיים' },
  { minutes: 360, label: '6 שעות' },
  { minutes: 1440, label: 'יום' },
  { minutes: 4320, label: '3 ימים' },
  { minutes: 10080, label: 'שבוע' },
];

export function AdminDemoAccessPanel() {
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [targetUserId, setTargetUserId] = useState('');
  const [defaultTargetId, setDefaultTargetId] = useState('');
  const [reason, setReason] = useState('');
  const [guestName, setGuestName] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState(120);
  const [password, setPassword] = useState('');
  const [maxClaims, setMaxClaims] = useState('');
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [userQuery, setUserQuery] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const [linksRes, usersRes, settingsRes] = await Promise.all([
        fetch('/api/v1/admin/demo-access', { credentials: 'include' }),
        fetch('/api/v1/admin/users?limit=100', { credentials: 'include' }),
        fetch('/api/v1/admin/demo-access/settings', { credentials: 'include' }),
      ]);
      if (settingsRes.ok) {
        const st = await settingsRes.json();
        const d = st.default_target_user_id ?? '';
        setDefaultTargetId(d);
        setTargetUserId((cur) => cur || d);
      }
      const linksData = await linksRes.json();
      const usersData = await usersRes.json();
      if (!linksRes.ok) {
        setError(hebrewError(linksData.error, 'הקישורים לא נטענו. אפשר לנסות שוב.'));
        return;
      }
      setLinks(linksData.links ?? []);
      if (usersRes.ok) {
        setUsers(
          (usersData.users ?? []).map((u: UserOption) => ({
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            role: u.role,
          })),
        );
      }
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredUsers = users.filter((u) => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.full_name ?? '').toLowerCase().includes(q) ||
      (u.email ?? '').toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const saveDefaultTarget = async (id: string) => {
    setBusy('default');
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/demo-access/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ default_target_user_id: id || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'שמירה נכשלה'));
        return;
      }
      setDefaultTargetId(id);
      if (!targetUserId) setTargetUserId(id);
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setBusy(null);
    }
  };

  const createLink = async () => {
    setBusy('create');
    setError(null);
    setCreatedUrl(null);
    try {
      const res = await fetch('/api/v1/admin/demo-access', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_user_id: targetUserId,
          reason: reason.trim(),
          guest_name: guestName.trim() || null,
          ttl_minutes: ttlMinutes,
          password: password.trim() || null,
          max_claims: maxClaims.trim() ? Number(maxClaims) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'יצירה נכשלה'));
        return;
      }
      setCreatedUrl(data.demo_url);
      setReason('');
      setGuestName('');
      setPassword('');
      setMaxClaims('');
      await load();
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setBusy(null);
    }
  };

  const patchLink = async (id: string, action: 'revoke' | 'disconnect_sessions') => {
    setBusy(`${action}-${id}`);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/demo-access/${id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'הפעולה נכשלה'));
        return;
      }
      await load();
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setBusy(null);
    }
  };

  const deleteLink = async (id: string) => {
    if (!(await confirmDialog({ title: 'למחוק את הקישור?', message: 'מי שמחובר דרכו ינותק.', danger: true, confirmLabel: 'מחיקה' }))) return;
    setBusy(`delete-${id}`);
    try {
      const res = await fetch(`/api/v1/admin/demo-access/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const data = await res.json();
        setError(hebrewError(data.error, 'מחיקה נכשלה'));
        return;
      }
      await load();
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setBusy(null);
    }
  };

  const uploadWelcome = async (id: string, file: File) => {
    setBusy(`img-${id}`);
    setError(null);
    try {
      let blob: Blob;
      try {
        blob = await encodeImageToWebpBlob(file, 1600, 0.82);
      } catch (e) {
        setError(
          isWebpEncodeUnsupportedError(e)
            ? 'הדפדפן לא תומך בדחיסת WebP'
            : 'דחיסת התמונה נכשלה',
        );
        return;
      }
      const form = new FormData();
      form.append('file', blob, 'welcome.webp');
      const res = await fetch(`/api/v1/admin/demo-access/${id}/welcome-image`, {
        method: 'POST',
        credentials: 'include',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(hebrewError(data.error, 'העלאה נכשלה'));
        return;
      }
      await load();
    } catch {
      setError('אין תקשורת עם השרת. אפשר לנסות שוב.');
    } finally {
      setBusy(null);
    }
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('לא ניתן להעתיק ללוח');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-ink-soft">
        <Loader2 className="h-5 w-5 animate-spin" />
        טוען קישורים…
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {error ? (
        <p className="rounded-xl bg-coral-100 px-4 py-3 text-sm text-coral-800">{error}</p>
      ) : null}

      <OpsArea title="קישור חדש" description="מי שפותח את הקישור רואה את האפליקציה כמו המשתמש שנבחר, בלי הרשאות ניהול.">
      <section className={cn(opsGlassCardClass, 'ops-lead')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">
              משתמש קבוע לדמו (נבחר כאן לבד, וגם אצל גדעון)
            </span>
            <select
              value={defaultTargetId}
              disabled={busy === 'default'}
              onChange={(e) => void saveDefaultTarget(e.target.value)}
              className={opsInputClass}
            >
              <option value="">לא הוגדר</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {(u.full_name || 'ללא שם') + (u.email ? ` · ${u.email}` : '') + ` · ${u.role}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">חיפוש משתמש</span>
            <input
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="שם או מייל"
              className={opsInputClass}
            />
          </label>

          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">בשם מי לצפות</span>
            <select
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              className={opsInputClass}
            >
              <option value="">בחרו משתמש…</option>
              {filteredUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {(u.full_name || 'ללא שם') +
                    (u.email ? ` · ${u.email}` : '') +
                    ` · ${u.role}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">למה הקישור נפתח</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="למשל: הדגמה לרופאה"
              className={opsInputClass}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">שם אורח (לא חובה)</span>
            <input
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="דולב"
              className={opsInputClass}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">תוקף</span>
            <select
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(Number(e.target.value))}
              className={opsInputClass}
            >
              {TTL_OPTIONS.map((o) => (
                <option key={o.minutes} value={o.minutes}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">סיסמה זמנית (לא חובה)</span>
            <input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="למשל: welcome-dolev"
              className={opsInputClass}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink-soft">כמה פעמים אפשר להיכנס (לא חובה)</span>
            <input
              type="number"
              min={1}
              max={500}
              value={maxClaims}
              onChange={(e) => setMaxClaims(e.target.value)}
              placeholder="ללא הגבלה"
              className={opsInputClass}
            />
          </label>
        </div>

        <button
          type="button"
          disabled={busy === 'create' || !targetUserId || reason.trim().length < 2}
          onClick={createLink}
          className={cn(opsGlassBtnPrimaryClass, 'mt-5 w-full sm:w-auto')}
        >
          {busy === 'create' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
          יצירת קישור גישה
        </button>

        {createdUrl ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-surface/85 px-3 py-3">
            <code className="min-w-0 flex-1 break-all text-xs text-primary-950">{createdUrl}</code>
            <button
              type="button"
              onClick={() => copyUrl(createdUrl)}
              className="inline-flex items-center gap-1 rounded-xl bg-primary-700 px-3 py-2 text-xs font-bold text-on-dark"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'הועתק' : 'העתקה'}
            </button>
          </div>
        ) : null}
      </section>
      </OpsArea>

      <OpsArea title="קישורים קיימים">
        {links.length === 0 ? (
          <p className="text-sm text-ink-soft">עדיין אין קישורי דמו.</p>
        ) : (
          <div className="divide-y divide-hairline/70 overflow-hidden rounded-3xl bg-surface shadow-float ring-1 ring-hairline/70">
          {links.map((link) => {
            const expired = new Date(link.expires_at).getTime() <= Date.now();
            const revoked = Boolean(link.revoked_at);
            return (
              <article
                key={link.id}
                className="p-4 sm:p-5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-bold text-ink">
                      {link.guest_name ? `${link.guest_name} · ` : ''}
                      {link.reason}
                    </p>
                    <p className="mt-1 text-xs text-ink-soft wrap-break-word">
                      בשם {link.target_name || 'ללא שם'}
                      {link.target_email ? ` · ${link.target_email}` : ''}
                    </p>
                    <p className="mt-1 text-xs text-ink-soft">
                      תוקף: {new Date(link.expires_at).toLocaleString('he-IL')}
                      {expired ? ' (פג)' : ''}
                      {revoked ? ' · בוטל' : ''}
                      {' · '}
                      כניסות: {link.claim_count}
                      {link.max_claims != null ? `/${link.max_claims}` : ''}
                      {' · '}
                      מחוברים עכשיו: {link.active_sessions}
                      {link.requires_password ? ' · עם סיסמה' : ''}
                    </p>
                  </div>
                  <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                    <label className={cn(opsGlassBtnClass, 'cursor-pointer')}>
                      <ImagePlus className="h-3.5 w-3.5" />
                      רקע
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={busy === `img-${link.id}`}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void uploadWelcome(link.id, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => patchLink(link.id, 'disconnect_sessions')}
                      className={opsGlassBtnWarnClass}
                    >
                      {busy === `disconnect_sessions-${link.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Unplug className="h-3.5 w-3.5" />
                      )}
                      ניתוק מי שמחובר
                    </button>
                    <button
                      type="button"
                      disabled={!!busy || revoked}
                      onClick={() => patchLink(link.id, 'revoke')}
                      className={opsGlassBtnDangerClass}
                    >
                      {busy === `revoke-${link.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Power className="h-3.5 w-3.5" />
                      )}
                      ביטול קישור
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => deleteLink(link.id)}
                      className={opsGlassBtnDangerClass}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      מחיקה
                    </button>
                  </div>
                </div>
                {link.welcome_image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={link.welcome_image_url}
                    alt=""
                    className="mt-3 h-24 w-full rounded-2xl object-cover"
                  />
                ) : null}
              </article>
            );
          })}
          </div>
        )}
      </OpsArea>
    </div>
  );
}
