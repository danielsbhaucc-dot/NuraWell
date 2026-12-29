import { aiRouteGuard } from '@/lib/ai/ai-route-guard';
import { enterAiUsage } from '@/lib/ai/usage-meter';
import { createAiProvider } from '@/lib/ai/provider-factory';
import { groqCompatFetch } from '@/lib/ai/groq-compat';
import { z } from 'zod';
import { generateText } from 'ai';
import { buildUserContext } from '../../../../../lib/ai/memory';
import { buildCoachingStylePromptBlock } from '../../../../../lib/ai/almog-coaching-style';
import { insertAiInteraction } from '../../../../../lib/ai/insert-ai-interaction';
import { LESSON_FEEDBACK_PROMPT } from '../../../../../lib/ai/prompts';
import { readJsonBody } from '../../../../../lib/api/json-request';
import { requireApiSession } from '../../../../../lib/api/route-guards';
import { MODEL_DEFAULTS } from '@/lib/ai/models';

/** Vercel Edge — תגובת משוב AI מהירה */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1'; // next to Supabase (Frankfurt, eu-central-1)

const lessonFeedbackSchema = z.object({
  step_id: z.string().uuid().optional(),
  lesson_id: z.string().uuid().optional(),
  /** Optional: must match the authenticated user. */
  user_id: z.string().uuid().optional(),
  interaction_type: z.enum(['quiz', 'game', 'commitment']),
  score: z.number().min(0).max(100).optional(),
  is_correct: z.boolean().optional(),
  commitment_text: z.string().trim().max(500).optional(),
  summary: z.string().trim().max(1200).optional(),
});

type LessonEvent = z.infer<typeof lessonFeedbackSchema>;

function buildFallbackFeedback(payload: LessonEvent): string {
  if (payload.interaction_type === 'quiz') {
    if ((payload.score ?? 0) >= 80) {
      return 'אהבתי את הדרך שבה שמרת פוקוס בחידון. רואים שאתה כבר תופס את העיקר, ועכשיו מספיק לחזק נקודה אחת קטנה כדי לעגן את זה סופית.';
    }
    return 'זה ממש בסדר שזה עוד לא יושב חלק לגמרי. בוא ניקח רק נקודה אחת מהחידון וניישם אותה כבר בארוחה הבאה.';
  }

  if (payload.interaction_type === 'game') {
    if ((payload.score ?? 0) >= 80) {
      return 'יפה, קלטת טוב את הניואנסים במשחק. זה בדיוק הבסיס שמתחיל להפוך ידע לאוטומט ביום-יום.';
    }
    return 'גם כשהמשחק מאתגר זה סימן שאתה לומד באמת. צעד קטן עכשיו: עצור לשתי שניות לפני החלטה הבאה ותן לעצמך תשובה מודעת.';
  }

  if (payload.commitment_text) {
    return `אהבתי את ההתחייבות שבחרת: "${payload.commitment_text}". לא צריך מושלם, צריך עקבי - מספיק צעד קטן אחד כבר היום כדי לנעוץ את זה.`;
  }
  return 'טוב שהמשכת גם בלי התחייבות מלאה כרגע. לפעמים מספיק רק להשאיר דלת פתוחה לצעד קטן בהמשך היום.';
}

/** groqCompatFetch: low reasoning + token headroom, so the thinking never eats the whole answer budget */
const openrouter = createAiProvider({ fetch: groqCompatFetch, timeoutMs: 20_000 });

/** What happened in the lesson, as the message the model answers. */
function describeEvent(payload: LessonEvent): string {
  return [
    `סוג אינטראקציה: ${payload.interaction_type}`,
    payload.score !== undefined ? `ציון: ${payload.score}` : null,
    payload.is_correct !== undefined ? `תשובה נכונה: ${payload.is_correct ? 'כן' : 'לא'}` : null,
    payload.commitment_text ? `התחייבות שנבחרה: ${payload.commitment_text}` : null,
    payload.summary ? `פירוט נוסף מהלקוח: ${payload.summary}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

type ModelAnswer = {
  /** empty when the call failed or came back blank: the caller shows the canned text */
  text: string;
  usage?: { totalTokens?: number; promptTokens?: number; completionTokens?: number };
};

async function askModel(instructions: string, event: string): Promise<ModelAnswer> {
  try {
    const out = await generateText({
      model: openrouter.chat(MODEL_DEFAULTS.cheapCard.slug),
      temperature: 0.72,
      maxOutputTokens: 180,
      instructions,
      messages: [{ role: 'user', content: event }],
    });
    return { text: (out.text ?? '').trim(), usage: out.usage };
  } catch (e) {
    console.warn('[lesson-feedback] model call failed, canned text used', { error: e instanceof Error ? e.name : 'unknown' });
    return { text: '' };
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;
    {
      const user = auth.user;
      const guarded = await aiRouteGuard(user, 'lesson_feedback');
      if (guarded) return guarded;
    }

    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;

    const parsed = lessonFeedbackSchema.safeParse(raw.value);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: 'Invalid request body', details: parsed.error.flatten() }),
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const { supabase, user } = auth;

    if (payload.user_id && payload.user_id !== user.id) {
      return new Response(JSON.stringify({ error: 'Forbidden: user_id does not match session' }), {
        status: 403,
      });
    }
    const sessionId = crypto.randomUUID();
    const contextId = payload.step_id ?? payload.lesson_id;

    enterAiUsage({ feature: 'lesson_feedback', userId: user.id });
    const { contextString, raw: userCtx } = await buildUserContext(supabase, user.id);
    const coachingBlock = buildCoachingStylePromptBlock(userCtx.aiContext);
    const systemPrompt = [LESSON_FEEDBACK_PROMPT, coachingBlock, contextString]
      .filter(Boolean)
      .join('\n\n');

    const userEventText = describeEvent(payload);

    await insertAiInteraction(supabase, {
      user_id: user.id,
      session_id: sessionId,
      role: 'user',
      content: userEventText,
      context_type: 'lesson',
      context_id: contextId,
      model_name: MODEL_DEFAULTS.cheapCard.slug,
      metadata: {
        interaction_type: payload.interaction_type,
      },
    });

    const answer = await askModel(systemPrompt, userEventText);
    const assistantReply = answer.text || buildFallbackFeedback(payload);
    const { usage } = answer;

    await insertAiInteraction(supabase, {
      user_id: user.id,
      session_id: sessionId,
      role: 'assistant',
      content: assistantReply,
      context_type: 'lesson',
      context_id: contextId,
      model_name: MODEL_DEFAULTS.cheapCard.slug,
      tokens_used: usage?.totalTokens,
      metadata: {
        interaction_type: payload.interaction_type,
        input_tokens: usage?.promptTokens,
        output_tokens: usage?.completionTokens,
        fallback_used: !answer.text,
      },
    });

    return new Response(JSON.stringify({ reply: assistantReply, session_id: sessionId }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('[API /v1/ai/lesson-feedback POST]', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
  }
}
