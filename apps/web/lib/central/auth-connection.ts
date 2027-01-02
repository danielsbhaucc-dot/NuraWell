import 'server-only';
import type { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthConnection } from '@platform/auth';

/**
 * The internal connection: the shared AuthConnection face over the sign-in code that already runs. It decides nothing
 * itself; every answer comes from the functions the routes call today (tests/auth-connection.test.ts compares the two).
 * Routes reach it through lib/auth/connection.ts and move to it one at a time.
 * Loaded on demand, so the proxy bundle does not pull in the password and deletion code.
 */
type DataPlane = typeof import('./parent-data-plane');

export type InternalConnectionTypes = {
  request: NextRequest;
  user: Parameters<DataPlane['enforceParentSessionPage']>[0];
  client: Parameters<DataPlane['refuseParentSession']>[1];
  admin: SupabaseClient;
  pageRequest: Parameters<DataPlane['rememberParentSession']>[0];
  pageResponse: Parameters<DataPlane['rememberParentSession']>[1];
};

export const internalConnection: AuthConnection<InternalConnectionTypes> = {
  kind: 'internal',
  async credentialsOwner() {
    const { accessClosed, signinMode } = await import('./parent-signin');
    return accessClosed(await signinMode()) ? 'external' : 'product';
  },
  async signInWithPassword(request) {
    return (await import('./parent-password')).centralPasswordLogin(request);
  },
  async changePassword(request) {
    return (await import('./parent-password-change')).changePassword(request);
  },
  async passwordReset(user) {
    const { sessionProofRequired, signinMode } = await import('./parent-signin');
    if (!sessionProofRequired(await signinMode(), user.app_metadata)) return { owner: 'product' };
    const { PARENT } = await import('./parent-connect');
    return {
      owner: 'external',
      url: `${PARENT}/account/reset/`,
      mail: {
        html: 'הכניסה ל-NuraWell נעשית עם החשבון המרכזי, ולכן את הסיסמה מאפסים שם:',
        text: 'הכניסה ל-NuraWell נעשית עם החשבון המרכזי. לאיפוס הסיסמה:',
      },
    };
  },
  async deleteAccount({ admin, userId, email }) {
    const r = await (await import('./parent-leave')).deleteWithParent(admin, userId, email);
    if (!r.ok) return r;
    return { ok: true, removed: { vectors: r.vectorsRemoved }, external: { state: r.parent, deletionAt: r.scheduledFor } };
  },
  session: {
    async enforcePage(user) {
      await (await import('./parent-data-plane')).enforceParentSessionPage(user);
    },
    async refuseRequest(request, client, user) {
      return (await import('./parent-data-plane')).refuseParentSession(request, client, user);
    },
    async allowAction() {
      return (await import('./parent-data-plane')).allowUserServerAction();
    },
    async renew(request, response, client, user) {
      await (await import('./parent-data-plane')).rememberParentSession(request, response, client, user);
    },
    async end() {
      await (await import('./parent-data-plane')).revokeBrowserParentSession();
    },
  },
};
