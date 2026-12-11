import type { SupabaseClient } from '@supabase/supabase-js';

/** Roles that carry staff authority anywhere in the app or in RLS (mirrors public.nura_is_admin). */
const PRIVILEGED_ROLES = new Set(['admin', 'administrator', 'super_admin', 'superadmin', 'owner', 'ops']);

/**
 * True when the user is staff: a privileged profile role or any active IAM grant.
 * A demo link opens a real session as the target, so staff accounts are never valid targets.
 * Fails closed: a lookup error counts as privileged.
 */
export async function isPrivilegedDemoTarget(admin: SupabaseClient, userId: string): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as any;
  const { data: profile, error: pErr } = await db.from('profiles').select('role').eq('id', userId).maybeSingle();
  if (pErr) return true;
  const role = String((profile as { role?: string | null } | null)?.role ?? '').trim().toLowerCase();
  if (PRIVILEGED_ROLES.has(role)) return true;
  const nowIso = new Date().toISOString();
  const { data: grants, error: gErr } = await db
    .from('iam_grants')
    .select('id')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .limit(1);
  if (gErr) return true;
  return Array.isArray(grants) && grants.length > 0;
}

export const DEMO_TARGET_PRIVILEGED_ERROR = 'אי אפשר ליצור קישור דמו לחשבון צוות או מנהל.';
