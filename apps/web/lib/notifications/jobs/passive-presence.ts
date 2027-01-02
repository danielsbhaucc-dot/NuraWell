import { selectRotatingWindow } from '@/lib/notifications/rotating-window';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/lib/api/authorize-cron';
import { maybeReturnCronIdleSkip } from '@/lib/api/cron-idle-guard';
import { createAdminClient } from '@/lib/supabase/admin';
import { isAvoidPushActive } from '@/lib/module-api/agent/lib-ai-avoid-push';
import { isPassivePresenceEnabled } from '@/lib/module-api/reminders/lib-churn-feature-flags';
import { daysBetween, fetchTrueLastActiveByUser, isActivityLookupIncomplete } from '@/lib/module-api/reminders/lib-workflows-habit-checkpoint-batch';
import {
  passivePresenceAllowed,
  passivePresenceGateDays,
  planPassiveTouchForUser,
} from '@/lib/module-api/reminders/lib-churn-passive-presence-batch';
import { patchPassiveTouch } from '@/lib/module-api/reminders/lib-churn-patch-reengagement-context';
import { sendPassivePresenceNotification } from '@/lib/module-api/reminders/lib-churn-send-passive-presence-notification';
import { afterAlmogInAppNotification } from '@/lib/notifications/after-almog-insert';


/**
 * Passive Presence cron (מערכת הנטישה, פרק 8). רץ פעם ביום; שולח לכל היותר
 * touch פסיבי אחד למשתמש churned, עם gate קשיח של הודעה אחת ל-7 ימים.
 *
 * הפעלה רק כש-CHURN_PASSIVE_PRESENCE_ENABLED=1. POST בלבד (Upstash Schedules).
 */
async function runPassivePresenceCron(request: Request) {
  const url = new URL(request.url);
  const dryRunRaw = url.searchParams.get('dryRun') ?? url.searchParams.get('dry_run');
  const isDryRun = dryRunRaw === '1' || dryRunRaw === 'true';

  if (!isPassivePresenceEnabled()) {
    return NextResponse.json({
      ok: true,
      skipped: 'feature_disabled',
      hint_he: 'הפעל CHURN_PASSIVE_PRESENCE_ENABLED=1 כדי להריץ.',
    });
  }

  const now = new Date();
  const admin = createAdminClient();

  const maxSends = Math.min(
    500,
    Math.max(1, Number(process.env.CRON_MAX_PASSIVE_PRESENCE_SENDS) || 200)
  );

  /** churned בלבד (14+ ימים). אינדקס idx_profiles_engagement_status תומך בשאילתה. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // a rotating window, not the same arbitrary 2000 every run (past 2000 churned users the rest never got a touch)
  const { data: rows, error } = await selectRotatingWindow<{ id: string; ai_context?: Record<string, unknown> | null }>(
    ({ op, pivot, limit }) =>
      admin
        .from('profiles')
        .select('id, ai_context')
        .eq('engagement_status', 'churned')
        [op]('id', pivot)
        .order('id', { ascending: true })
        .limit(limit)
        .then(decProfileResult()),
    2000
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const profiles = (rows ?? []) as Array<{
    id: string;
    ai_context?: Record<string, unknown> | null;
  }>;

  /** ימי היעדרות אמיתיים → gate שבועי (14–41) או חודשי (42+, dormant_long). */
  const lastActiveMap = await fetchTrueLastActiveByUser(
    admin,
    profiles.map((p) => p.id),
    now
  );

  if (isActivityLookupIncomplete(lastActiveMap)) {
    return NextResponse.json({ ok: false, error: 'activity lookup incomplete: no passive touches this run' }, { status: 503 });
  }

  let sent = 0;
  let skippedGate = 0;
  let skippedAvoid = 0;
  const errors: string[] = [];
  const sampleBodies: string[] = [];

  for (const profile of profiles) {
    if (sent >= maxSends) break;
    const userId = profile.id;
    try {
      if (isAvoidPushActive(profile.ai_context)) {
        skippedAvoid++;
        continue;
      }

      const days = daysBetween(lastActiveMap.get(userId) ?? null, now);
      /** חזר לפעילות אבל הסטטוס עוד לא עודכן — לא שולחים נוכחות פסיבית. */
      if (days < 14) {
        skippedGate++;
        continue;
      }
      const allowed = await passivePresenceAllowed(
        admin,
        userId,
        now,
        passivePresenceGateDays(days)
      );
      if (!allowed) {
        skippedGate++;
        continue;
      }

      const plan = planPassiveTouchForUser({ now, aiContext: profile.ai_context });
      if (!plan) continue;

      if (isDryRun) {
        if (sampleBodies.length < 5) {
          sampleBodies.push(`${plan.kind}${plan.trigger ? `/${plan.trigger}` : ''}: [LLM — dry run]`);
        }
        sent++;
        continue;
      }

      const result = await sendPassivePresenceNotification(admin, {
        userId,
        kind: plan.kind,
        trigger: plan.trigger,
        now,
      });

      if (!result?.inserted) {
        // תקרת יום / gate — לא שגיאה; דילוג שקט.
        skippedGate += 1;
        continue;
      }
      const { body, inserted } = result;

      await patchPassiveTouch(admin, userId, plan.kind, now);
      const title = typeof inserted.title === 'string' ? inserted.title : `${userId} 🌿`;
      afterAlmogInAppNotification(userId, title, body, { notificationId: typeof inserted.id === 'string' ? inserted.id : null });
      sent++;
    } catch (e) {
      errors.push(`${userId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const summary = {
    // errors with nothing sent → ok:false, so the heartbeat flags it instead of a quiet green run
    ok: errors.length === 0 || sent > 0,
    mode: isDryRun ? 'dry_run' : 'live',
    churned_candidates: profiles.length,
    sent,
    skipped_gate: skippedGate,
    skipped_avoid_push: skippedAvoid,
    errors_count: errors.length,
    ...(isDryRun ? { sample_bodies: sampleBodies } : {}),
  };

  console.log('[passive-presence CRON]', JSON.stringify(summary));
  if (errors.length > 0) {
    console.error('[passive-presence CRON errors]', JSON.stringify(errors));
  }

  return NextResponse.json({ ...summary, errors: errors.length ? errors : undefined });
}

export async function handleGet(request: Request) {
  /** GET runs the same job behind the same cron auth (handlePost → authorizeCronRequest): some
   *  Upstash schedules are plain URL calls (GET), and a 405 here meant the job silently never ran.
   *  An unauthenticated prefetch/monitor GET is still rejected by the auth check. */
  return handlePost(request);
}

export async function handlePost(request: Request) {
  const denied = await authorizeCronRequest(request);
  if (denied) return denied;

  const idleSkip = await maybeReturnCronIdleSkip(
    request,
    createAdminClient(),
    'passive-presence'
  );
  if (idleSkip) return idleSkip;

  return runPassivePresenceCron(request);
}
