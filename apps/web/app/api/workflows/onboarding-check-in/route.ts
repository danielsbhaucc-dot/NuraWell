import { decProfileResult } from '@/lib/crypto/pii-fields';
import { serve } from '@upstash/workflow/nextjs';
import { qstashWorkflowOptions } from '@/lib/api/qstash-receivers';
import { requireQstashConfigured } from '../../../../lib/workflows/require-qstash-configured';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { gateOnboardingCheckIn } from '../../../../lib/workflows/onboarding-check-in-gates';
import {
  parseOnboardingCheckInPayload,
  type OnboardingCheckInPayload,
} from '../../../../lib/workflows/onboarding-check-in-payload';
import { sendOnboardingCheckInNotification } from '../../../../lib/workflows/send-onboarding-check-in';
import { claimNotificationSend } from '../../../../lib/notifications/send-claim';
import { checkInIdempotencyKey } from '../../../../lib/notifications/check-in-tick';

export const runtime = 'nodejs';
export const maxDuration = 120;
export const dynamic = 'force-dynamic';

type WorkflowBody = OnboardingCheckInPayload;

async function loadSystemPrompt(userId: string): Promise<string> {
  const { data } = await createAdminClient()
    .from('profiles')
    .select('ai_system_prompt')
    .eq('id', userId)
    .maybeSingle().then(decProfileResult(userId));
  return ((data?.ai_system_prompt as string | null) ?? '').trim();
}

const { POST: workflowPost } = serve<WorkflowBody>(async (context) => {
  const raw = context.requestPayload;
  const payload = parseOnboardingCheckInPayload(raw);
  /**
   * Upstash persists every context.run() result. Only a boolean leaves this step — the decrypted
   * ai_system_prompt is loaded again inside the step that uses it (almog-notify), never returned.
   */
  const hasPrompt = await context.run('check-profile-prompt', async () => {
    return Boolean(await loadSystemPrompt(payload.userId));
  });

  if (!hasPrompt) {
    return { skipped: true as const, reason: 'missing_system_prompt' };
  }

  const gate = await context.run('gate', async () => {
    const admin = createAdminClient();
    return gateOnboardingCheckIn(
      admin,
      payload.userId,
      payload.checkInTime,
      payload.checkpointDate
    );
  });

  if (!gate.ok) {
    return { skipped: true as const, reason: gate.reason };
  }

  /** claim the slot BEFORE paying for the LLM: a second run for the same user × day × slot stops here */
  const claimed = await context.run('claim-slot', async () => {
    return claimNotificationSend(
      createAdminClient(),
      payload.userId,
      checkInIdempotencyKey(payload.checkpointDate, payload.checkInIndex)
    );
  });
  if (!claimed) {
    return { skipped: true as const, reason: 'already_claimed' };
  }

  const sent = await context.run('almog-notify', async () => {
    const admin = createAdminClient();
    const aiSystemPrompt = await loadSystemPrompt(payload.userId);
    if (!aiSystemPrompt) return false;
    const result = await sendOnboardingCheckInNotification(admin, payload, aiSystemPrompt);
    return Boolean(result.inserted);
  });

  return { ok: true as const, reminded: sent };
}, qstashWorkflowOptions());

export const POST = requireQstashConfigured(workflowPost);
