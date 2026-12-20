import { genderFromInstruction } from '@/lib/module-api/notifications/lib-notifications-notify-hebrew-lint';
import { withTouchBudgetScope } from '@/lib/module-api/notifications/lib-notifications-touch-budget-scope';
import { decProfileResult } from '@/lib/crypto/pii-fields';
import { withAiUser } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { insertNotification, israelDayKey } from '@/lib/module-api/notifications/lib-notifications-deliver';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_MODELS } from '@/lib/module-api/agent/lib-ai-client';
import {
  buildSlotDaypartPromptBlock,
  fetchTodayAlmogTouches,
  formatTodayTouchesCooldownBlock,
} from '@/lib/module-api/agent/lib-ai-almog-notify-day-context';
import { completeEmpathyNotifyBody } from '@/lib/module-api/agent/lib-ai-empathy-notify-completion';
import { fetchNotifyUserProfile } from '@/lib/module-api/agent/lib-ai-notify-user-profile';
import { buildCoachingStylePromptBlock } from '@/lib/module-api/agent/lib-ai-almog-coaching-style';
import type { AiUserContext } from '@/lib/module-api/agent/lib-ai-memory';
import { ALMOG_NOTIFY_MAX_OUTPUT_TOKENS, buildAlmogNotifySystemPrompt } from '@/lib/module-api/agent/lib-ai-prompts';
import {
  gateAlmogUserFacingTouch,
  releaseAlmogTouchBudget,
} from '@/lib/module-api/notifications/lib-notifications-almog-touch-send-gate';
import type { AlmogFollowupUserState } from './almog-followup-state';
import { habitSlotFromCheckInTime } from './personalized-check-in-journey';

const TASK_FOLLOWUP_SYSTEM = buildAlmogNotifySystemPrompt(
  `מגע ראשון אחרי זמן — חבר ששולח וואטסאפ, לא בקרת ביצוע.
חוקים:
1. אסור: "תזכורת", "האם עשית", "ביקשתי", "סיכמנו", "אם נרצה", "כדאי ש". חבר לא מנהל מעקב ולא נואם.
2. פותח עם השם של המשתמש בטבעיות ("[שם]," / "היי [שם]") — בלי הארכות ובלי "!!"; עברית של יום-יום; כינויי חיבה רק אם המשתמש עצמו מדבר ככה, מותאם מגדר.
3. שאלה ישירה וחיה בסוף — "מה קורה?", "איך הולך?", "נתקעת?", "מה היה היום?". לא "האם", לא כן/לא.
4. אימוג'י 1–2 — כדי להעביר רגש או להחליף מילה (💧 במקום מים, 🥲 במקום "נעלמת לי", 🔥/💪 לעידוד). לא לקישוט.
5. 1–2 משפטים קצרים, כמו וואטסאפ אמיתי. בלי רשימות, בלי מקפים, בלי "ניתן ל".
6. אם הנושא הרגל יומי — אל תניח שהוא נכשל; שאלה רכה כמו חבר שדואג, לא בודק.

דוגמאות לטון:
✓ "[שם] מה קורה? איך מתקדם עם [נושא]? 💧"
✓ "[שם]! נעלמת לי 🥲 איך הולך עם [נושא]?"
✓ "[שם] 🔥 איך זה הלך עם [נושא]?"
✓ "היי [שם], איך מתקדם עם [נושא]?"
✗ "אם נרצה להתקדם עם הנושא, אפשר לבדוק..."
✗ "האם עשית את [נושא] השבוע?"
✗ "בוא ננסה לעבד יחד את הנושא."`
);

function formatStateForPrompt(state: AlmogFollowupUserState): string {
  const taskTitle = state.taskStepTitle ?? state.currentStepTitle ?? 'נושא במסע';
  const habit =
    state.activeHabits[0]?.title ?? state.ingrainedHabits[0]?.title ?? null;
  return habit ? `נושא: ${taskTitle} · רקע: ${habit}` : `נושא: ${taskTitle}`;
}

/**
 * יוצר טקסט עם OpenRouter ושומר נוטיפיקציה (service role).
 */
/** a touch-budget unit taken by the gate is given back if this send ends without an insert */
export const sendAlmogTaskFollowupNotification: typeof sendAlmogTaskFollowupNotificationUnscoped = (...args) => withTouchBudgetScope(() => sendAlmogTaskFollowupNotificationUnscoped(...args));

async function sendAlmogTaskFollowupNotificationUnscoped(
  admin: SupabaseClient,
  userId: string,
  taskId: string,
  state: AlmogFollowupUserState
): Promise<{ body: string } | null> {
  const habitIds = [
    ...state.activeHabits.map((h) => h.id),
    ...state.ingrainedHabits.map((h) => h.id),
  ].filter((id): id is string => typeof id === 'string' && id.length > 0);

  const touchGate = await gateAlmogUserFacingTouch(admin, userId, { habitIds, respectQuietHours: true });
  if (!touchGate.ok) return null;

  const slot = habitSlotFromCheckInTime(
    new Date().toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Jerusalem',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  );

  const [{ firstName, genderInstruction }, styleBlock, todayTouches] = await Promise.all([
    fetchNotifyUserProfile(admin, userId),
    fetchCoachingStyle(admin, userId),
    fetchTodayAlmogTouches(admin, userId),
  ]);

  const cooldownBlock = formatTodayTouchesCooldownBlock(todayTouches, slot);

  const systemPrompt = `${TASK_FOLLOWUP_SYSTEM}
${buildSlotDaypartPromptBlock(slot)}
${styleBlock}
${cooldownBlock ?? ''}
קונטקסט: ${formatStateForPrompt(state)}`;

  const body = await withAiUser(userId, 'workflow:task-followup', () => completeEmpathyNotifyBody({
    // name + gender: wrong-name / gender lint, name masking and the QC editor need them
    recipientFirstName: firstName && firstName !== 'שם' ? firstName : undefined,
    recipientGender: genderFromInstruction(genderInstruction),
    userId: userId,
    label: 'task_followup',
    temperature: 0.78,
    presencePenalty: 0.45,
    frequencyPenalty: 0.5,
    maxTokens: ALMOG_NOTIFY_MAX_OUTPUT_TOKENS,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `פרטי פנייה למשתמש:
- שם פרטי לשימוש בהודעה (אפשר להאריך/לסיים בסימני קריאה): ${firstName}
- ${genderInstruction}

כתוב את גוף ההודעה לנוטיפיקציה בלבד — 1–2 משפטים קצרים כמו וואטסאפ של חבר, אימוג'י לפעמים, שאלה ישירה ("מה קורה?", "איך הולך?") בסוף. עברית חיה וטבעית.`,
      },
    ],
  }));

  const title = `${firstName} · מאלמוג`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: inserted, error, deduped } = await insertNotification(admin, {
    user_id: userId,
    type: 'ai_message',
    title,
    body,
    icon_emoji: '🌿',
    action_url: '/journey',
    is_read: false,
    is_sent: false,
    send_at: new Date().toISOString(),
    metadata: {
      source: 'almog_followup_workflow',
      expects_reply: true,
      task_id: taskId,
      habit_ids: habitIds,
      model: AI_MODELS.empathy,
    },
  }, {
    select: 'id',
    single: 'maybeSingle',
    /** /almog-followup/start schedules one run per user × task × day; a workflow retry must not send twice */
    idempotencyKey: `followup:${taskId}:${israelDayKey()}`,
  });

  if (deduped) {
    await releaseAlmogTouchBudget(admin, userId);
    return null;
  }
  if (error) throw new Error(error.message);

  const { afterAlmogInAppNotification } = await import('@/lib/module-api/notifications/lib-notifications-after-almog-insert');
  afterAlmogInAppNotification(userId, title, body, { notificationId: (inserted as { id?: string } | null)?.id ?? null });

  return { body };
}

async function fetchCoachingStyle(admin: SupabaseClient, userId: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await admin
    .from('profiles')
    .select('ai_context')
    .eq('id', userId)
    .maybeSingle().then(decProfileResult(userId));
  const ctx = (data as { ai_context?: AiUserContext | null } | null)?.ai_context ?? null;
  return buildCoachingStylePromptBlock(ctx);
}
