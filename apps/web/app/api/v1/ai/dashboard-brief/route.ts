import { aiRouteGuard } from '@/lib/ai/ai-route-guard';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { enterAiUsage } from '@/lib/ai/usage-meter';
import { NextResponse } from 'next/server';

import { requireApiSession } from '../../../../../lib/api/route-guards';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import {
  buildDashboardBrief,
  type DashboardBrief,
} from '../../../../../lib/ai/dashboard-brief-llm';
import {
  israelDateKeyForAiContext,
  updateAiContext,
  type AiUserContext,
} from '../../../../../lib/ai/memory';
import { findForeignScript } from '@/lib/text/hebrew-guard';
import { firstNameFromFull } from '@/lib/module-api/auth-signup/lib-onboarding-profile-summary-rows';

/** Node — משתמש ב-admin client (service role) + OpenRouter SDK singleton. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type DashboardBriefResponse = {
  brief: DashboardBrief;
  cached: boolean;
  used_fallback: boolean;
  model: string | null;
};

export async function GET(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;

    const { supabase, user } = auth;
    const url = new URL(request.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const today = israelDateKeyForAiContext();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: profileRow } = await supabase
      .from('profiles')
      .select('full_name, gender, ai_context')
      .eq('id', user.id)
      .maybeSingle().then(decProfileResult(user.id));

    const profile = (profileRow ?? null) as {
      full_name: string | null;
      gender: string | null;
      ai_context: AiUserContext | null;
    } | null;

    const cache = profile?.ai_context?.dashboard_brief ?? null;
    // A brief saved before the language check existed may still hold a foreign word: write a new one instead.
    if (!forceRefresh && cache && cache.date === today && cache.brief && findForeignScript(cache.brief) === null) {
      return NextResponse.json({
        brief: cache.brief as DashboardBrief,
        cached: true,
        used_fallback: false,
        model: cache.model ?? null,
      } satisfies DashboardBriefResponse);
    }

    // cache miss or forced refresh → an LLM call: rate limit (refresh ≤ 5/day) + spend cap
    const guarded = await aiRouteGuard(user, 'dashboard_brief', { windows: forceRefresh ? [{ limit: 3, windowSeconds: 60 }, { limit: 5, windowSeconds: 86_400 }] : [{ limit: 10, windowSeconds: 60 }, { limit: 30, windowSeconds: 86_400 }] });
    if (guarded) return guarded;

    const fullName =
      profile?.full_name?.trim() ||
      user.email?.split('@')[0] ||
      'משתמש';
    const firstName = firstNameFromFull(fullName) || 'משתמש';

    const admin = createAdminClient();
    enterAiUsage({ feature: 'dashboard_brief', userId: user.id });
    const { brief, used_fallback, model } = await buildDashboardBrief({
      supabase,
      admin,
      userId: user.id,
      firstName,
      gender: profile?.gender === 'female' || profile?.gender === 'male' ? profile.gender : null,
    });

    // שמירת מטמון יומי — לא חוסם את התגובה אם נכשל.
    // fallback לא נשמר: אחרת תקלה רגעית במודל נתקעת כל היום.
    if (!used_fallback) {
      void updateAiContext(supabase, user.id, {
        dashboard_brief: { date: today, brief, model },
      }).catch((err) => {
        console.error('[dashboard-brief] cache write failed', err);
      });
    }

    return NextResponse.json({
      brief,
      cached: false,
      used_fallback,
      model,
    } satisfies DashboardBriefResponse);
  } catch (error) {
    console.error('[API /v1/ai/dashboard-brief GET]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
