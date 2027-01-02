import { limitIp } from '@/lib/module-api/gideon/lib-ceo-stepup-http';
import { sealProfilePatch } from '@/lib/crypto/pii-seal';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { enterAiUsage } from '@/lib/ai/usage-meter';
import { NextResponse } from 'next/server';
import { aiRouteGuard } from '@/lib/ai/ai-route-guard';
import { clientUserTurnsOnly } from '@/lib/ai/server-history';
import { detectCrisisSignals } from '@/lib/safety/crisis-detector';
import { recordCrisisSignal } from '@/lib/safety/record-crisis';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';

import { readJsonBody } from '../../../../../lib/api/json-request';
import { requireApiSession } from '../../../../../lib/api/route-guards';
import {
  runOnboardingChatTurn,
  type OnboardingChatResult,
  type OnboardingChatTurn,
  type OnboardingExtracted,
  type OnboardingPath,
} from '../../../../../lib/ai/onboarding-chat-llm';
import { buildPrivacySafeProfileSummary } from '../../../../../lib/ai/onboarding-privacy-summary';
import { createProfileUpdateSession } from '../../../../../lib/ai/chat-sessions/create-profile-update-session';
import {
  buildFieldFlags,
  redactExtractedForClient,
  type ProfileFieldFlags,
} from '@/lib/module-api/auth-signup/lib-profile-extracted-field-flags';
import {
  buildFlagsFromProfileRow,
  buildOnboardingResponseFlags,
  buildPublicExtractedFromProfileRow,
  mergeProfileFlags,
} from '@/lib/module-api/auth-signup/lib-profile-profile-chat-bootstrap';
import { firstNameFrom } from '@/lib/module-api/auth-signup/lib-profile-personalized-copy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const fieldFlagsSchema = z.object({
  has_full_name: z.boolean().optional(),
  has_gender: z.boolean().optional(),
  has_main_goal: z.boolean().optional(),
  has_current_weight: z.boolean().optional(),
  has_goal_weight: z.boolean().optional(),
  has_weakest_time: z.boolean().optional(),
  has_main_obstacle: z.boolean().optional(),
  has_wake_time: z.boolean().optional(),
  has_sleep_time: z.boolean().optional(),
});

const bodySchema = z.object({
  user_id: z.string().uuid().optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(4000),
      })
    )
    .max(40)
    .optional(),
  path: z.enum(['quick', 'fun']).optional(),
  is_opening: z.boolean().optional(),
  extracted_public: z.object({
    full_name: z.string().trim().max(80).optional(),
    gender: z.enum(['male', 'female']).optional(),
    main_goal: z.enum(['weight_loss', 'healthy_lifestyle', 'both']).optional(),
    current_weight_kg: z.number().min(20).max(500).optional(),
    goal_weight_kg: z.number().min(20).max(500).optional(),
    weakest_time_of_day: z.enum(['morning', 'noon', 'afternoon', 'evening_night']).optional(),
    main_obstacle: z.enum(['no_time', 'emotional_eating', 'lack_of_consistency', 'no_support', 'other']).optional(),
    main_obstacle_detail: z.string().trim().max(1000).optional(),
    wake_up_time: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).optional(),
    sleep_time: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).optional(),
  }).optional(),
  field_flags: fieldFlagsSchema.optional(),
  persist: z.boolean().optional(),
  update_mode: z.boolean().optional(),
});

function mergeExtracted(
  base: OnboardingExtracted,
  patch: OnboardingExtracted
): OnboardingExtracted {
  return { ...base, ...patch };
}

function publicExtractedToProfilePatch(e: OnboardingExtracted): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (e.gender) patch.gender = e.gender;
  if (e.main_goal) patch.main_goal = e.main_goal;
  if (e.weakest_time_of_day) patch.weakest_time_of_day = e.weakest_time_of_day;
  if (e.main_obstacle) patch.main_obstacle = e.main_obstacle;
  if (e.main_obstacle_detail) patch.main_obstacle_detail = e.main_obstacle_detail;
  return patch;
}

// skipcq: JS-0067, JS-R1005 -- ES module export (Next.js route handler), not a global
export async function POST(request: Request) {
  const limited = await limitIp(request, 'ai-onboarding-chat', 60);
  if (limited) return limited;
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;

    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;

    const parsed = bodySchema.safeParse(raw.value);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request body', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { supabase, user } = auth;
    if (parsed.data.user_id && parsed.data.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const guarded = await aiRouteGuard(user, parsed.data.persist ? 'onboarding_persist' : 'onboarding_chat', { windows: [{ limit: 20, windowSeconds: 60 }, { limit: 200, windowSeconds: 86_400 }], spendCap: !parsed.data.persist });
    if (guarded) return guarded;

    const publicExtracted = (parsed.data.extracted_public ?? {}) as OnboardingExtracted;
    const fieldFlags = (parsed.data.field_flags ?? {}) as ProfileFieldFlags;
    const path = (parsed.data.path ?? null) as OnboardingPath | null;

    const { data: profileRow } = await supabase
      .from('profiles')
      .select(
        'gender, full_name, main_goal, current_weight_kg, goal_weight_kg, weakest_time_of_day, main_obstacle, main_obstacle_detail, wake_up_time, sleep_time'
      )
      .eq('id', user.id)
      .maybeSingle().then(decProfileResult(user.id));

    const dbFlags = buildFlagsFromProfileRow(profileRow);
    const dbPublic = buildPublicExtractedFromProfileRow(profileRow);
    const knownExtracted = mergeExtracted(dbPublic, publicExtracted);

    const gender =
      profileRow?.gender === 'male' || profileRow?.gender === 'female'
        ? profileRow.gender
        : knownExtracted.gender ?? null;

    const resolvedFlags = mergeProfileFlags(fieldFlags, dbFlags);

    /**
     * Only the user's own turns go to the model. This route keeps no server transcript, so client-supplied
     * 'assistant' turns cannot be verified — a forged "Almog said …" could steer extraction into the profile.
     * The model still knows what is collected (knownExtracted + field flags) and what to ask next.
     */
    const messages = clientUserTurnsOnly((parsed.data.messages ?? []) as OnboardingChatTurn[]);
    if (!parsed.data.is_opening && messages.length === 0 && !parsed.data.persist) {
      return NextResponse.json({ error: 'messages required' }, { status: 400 });
    }

    /** crisis safety net — same as the main chat: deterministic reply, category recorded (never the text), no model. */
    const lastUserTurn = messages[messages.length - 1]?.content ?? '';
    const crisis = parsed.data.persist ? null : detectCrisisSignals(lastUserTurn);
    if (crisis?.redFlag) {
      void recordCrisisSignal(createAdminClient(), user.id, 'onboarding', crisis).catch(() => {});
      return NextResponse.json({
        reply: crisis.escalationMessage ?? '',
        extracted_public: redactExtractedForClient(knownExtracted),
        field_flags: buildOnboardingResponseFlags(knownExtracted, dbFlags),
        request_discrete_field: null,
        ready_for_summary: false,
        summary: null,
        persisted: false,
        profile_session_id: null,
        used_fallback: true,
        model: null,
        blocked_sensitive_leak: false,
        crisis: true,
        crisis_resources: crisis.resources,
      });
    }

    let result: OnboardingChatResult = {
      reply: '',
      extracted: {} as OnboardingExtracted,
      request_discrete_field: null as import('../../../../../lib/ai/onboarding-discrete-fields').DiscreteFieldKey | null,
      ready_for_summary: false,
      summary: null as string | null,
      used_fallback: false,
      model: null as string | null,
      blocked_sensitive_leak: false,
    };

    if (!parsed.data.persist) {
      enterAiUsage({ feature: 'onboarding_chat', userId: user.id });
      result = await runOnboardingChatTurn({
        messages,
        path,
        knownExtracted,
        fieldFlags: resolvedFlags,
        isOpening: parsed.data.is_opening,
        firstNameHint: firstNameFrom(profileRow?.full_name ?? null, ''),
        profileGender: gender,
        updateMode: parsed.data.update_mode === true,
      });
    }

    const mergedPublic = mergeExtracted(knownExtracted, result.extracted);

    let persisted = false;
    let profile_session_id: string | null = null;

    if (parsed.data.persist) {
      const patch = publicExtractedToProfilePatch(mergedPublic);
      if (Object.keys(patch).length > 0) {
        const { error } = await supabase.from('profiles').update(await sealProfilePatch(patch, user.id)).eq('id', user.id);
        persisted = !error;
      } else {
        persisted = true;
      }

      if (persisted) {
        const summaryExtracted: OnboardingExtracted = {
          ...mergedPublic,
          full_name: profileRow?.full_name ?? undefined,
          current_weight_kg: profileRow?.current_weight_kg ?? undefined,
          goal_weight_kg: profileRow?.goal_weight_kg ?? undefined,
          wake_up_time: profileRow?.wake_up_time?.slice(0, 5) ?? undefined,
          sleep_time: profileRow?.sleep_time?.slice(0, 5) ?? undefined,
        };
        const summary = buildPrivacySafeProfileSummary(summaryExtracted, gender);
        const session = await createProfileUpdateSession(supabase, {
          userId: user.id,
          summary,
        });
        profile_session_id = session.id;
      }
    }

    const responseFlags = buildOnboardingResponseFlags(mergedPublic, dbFlags);

    return NextResponse.json({
      reply: parsed.data.persist
        ? '✦ נשמר! תיעוד סגור נוסף להיסטוריה — בלי פרטים אישיים.'
        : result.reply,
      extracted_public: redactExtractedForClient(mergedPublic),
      field_flags: responseFlags,
      request_discrete_field: result.request_discrete_field,
      ready_for_summary: parsed.data.persist
        ? false
        : result.ready_for_summary ||
          (responseFlags.has_full_name &&
            responseFlags.has_main_goal &&
            (responseFlags.has_main_obstacle || responseFlags.has_weakest_time)),
      summary: result.summary,
      persisted,
      profile_session_id,
      used_fallback: result.used_fallback,
      model: result.model,
      blocked_sensitive_leak: result.blocked_sensitive_leak === true,
    });
  } catch (error) {
    console.error('[API /v1/ai/onboarding-chat POST]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
