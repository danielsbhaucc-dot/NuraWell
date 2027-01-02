import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AI_MODELS, groq, openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { withDefaultAiFeature } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { modelSlug } from '@/lib/module-api/agent/lib-ai-models';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readJsonBody } from '@/lib/api/json-request';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { isGroqLaneAvailable } from '@/lib/module-api/agent/lib-ai-groq-compat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_SOURCE_CHARS = 60_000;

const sessionSchema = z.object({
  action: z.enum(['start', 'answer']),
  sourceText: z.string().min(40).max(MAX_SOURCE_CHARS).optional(),
  sessionId: z.string().max(120).optional(),
  answers: z.record(z.string(), z.string().max(12000)).optional(),
  phase: z.enum(['research', 'lesson_transcript', 'user_goal']).optional(),
  summarySoFar: z.string().max(20000).optional(),
});

export type AiFillClarificationPhase = 'research' | 'lesson_transcript' | 'user_goal';

export type AiFillClarificationQuestion = {
  id: string;
  label: string;
  help_text?: string;
  input_type: 'textarea' | 'text' | 'select';
  required: boolean;
};

const CLARIFICATION_SYSTEM_PROMPT = `אתה עוזר למנהל תוכן ב-NuraWell לבנות צעד במסע בריאות.
המנהל מדביק טקסט גולמי (מחקרים, תמלול, חומרים מעורבים). אל תמלא עדיין את הצעד המלא.

עליך לנתח בשלושה שלבים:
1. research — מה המחקרים אומרים, מגבלות, מה לא להפריז.
2. lesson_transcript — מה תמלול/תוכן השיעור, מה התלמיד מקבל. אם אין בטקסט תמלול/תוכן שיעור ברור (רק מחקרים או טקסט חלקי) — *בקש מפורשות מהמנהל את התמלול המלא של השיעור*, כי בלעדיו אי אפשר לבנות שאלות הבנה ונקודות קשב איכותיות.
3. user_goal — מה היעד ההתנהגותי, המשימה העיקרית, ההרגל, וסולם הקושי.

ניתוח פסיכולוגי-פדגוגי: על בסיס התמליל, חשוב כמה שאלות הבנה, טענות משחק ונקודות קשב באמת נכון לבנות לפי עושר התוכן ומספר הרעיונות המרכזיים. אם התמליל דליל מכדי לבנות תוכן איכותי — שאל על כך.

מטרת שאלות החידוד: לא "לשאול בשביל לשאול", אלא להשיג את המידע שחסר כדי למלא את הצעד
בצורה נכונה, איכותית ומדויקת. כל שאלה חייבת לשפר החלטה מעשית אחת במילוי הצעד:
- מה המסר המרכזי שהמשתמש אמור להבין.
- איזו פעולה התנהגותית אחת המשתמש אמור לבצע.
- איך לתרגם את הפעולה למשימה/הרגל מדידים וברורים.
- איך לבנות סולם קושי בטוח ולא מוגזם.
- איפה המחקר מוגבל, לא ודאי, או דורש ניסוח זהיר.
- מה חשוב לא להכניס לצעד כדי לא ליצור הבטחות שווא או עומס.

אם חסר מידע קריטי לשלב הנוכחי, החזר JSON:
{
  "status": "needs_clarification",
  "phase": "research|lesson_transcript|user_goal",
  "summary_so_far": "סיכום קצר של מה כבר ידוע",
  "questions": [
    { "id": "q1", "label": "שאלה", "help_text": "רמז (אופציונלי)", "input_type": "textarea", "required": true }
  ]
}

החזר status "ready" *רק* אחרי שהמנהל כבר ענה על שאלות חידוד (כשמופיע בהודעה "תשובות המנהל"):
{
  "status": "ready",
  "summary_so_far": "סיכום מלא של ההבנה",
  "phase": "user_goal"
}

חוקים:
- בהדבקה ראשונה (כשעדיין אין "תשובות המנהל" בהודעה) — *חובה* להחזיר status "needs_clarification" עם 3-4 שאלות חידוד חכמות. אל תחזיר "ready" בהדבקה ראשונה גם אם הטקסט נראה מלא.
- שאל רק שאלות שהן high-leverage: התשובה אליהן תשנה בפועל את הכותרת, הסיכום, המשימה, ההרגל, סולם הקושי, המחקרים, או האזהרות.
- אל תשאל שאלות גנריות כמו "מה חסר?" או "יש עוד משהו?". שאל שאלה ספציפית שמצביעה על פער שזיהית בטקסט.
- העדף שאלות שמכריחות בחירה/דיוק: קהל יעד, תוצאה התנהגותית, מדד הצלחה, רמת קושי, גבולות המחקר.
- שאל 3-4 שאלות ממוקדות, לא יותר.
- כתוב בעברית.
- אל תמציא עובדות.
- input_type: textarea / text / select בלבד.`;

function pickJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

function str(value: unknown, max = 8000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function normalizeQuestions(value: unknown): AiFillClarificationQuestion[] {
  if (!Array.isArray(value)) return [];
  const out: AiFillClarificationQuestion[] = [];
  for (let i = 0; i < Math.min(6, value.length); i++) {
    const q = value[i];
    const row = q && typeof q === 'object' ? (q as Record<string, unknown>) : {};
    const label = str(row.label, 2000);
    if (!label) continue;
    const inputRaw = str(row.input_type, 16);
    const input_type: AiFillClarificationQuestion['input_type'] =
      inputRaw === 'text' || inputRaw === 'select' ? inputRaw : 'textarea';
    out.push({
      id: str(row.id, 120) || `q-${i + 1}`,
      label,
      help_text: str(row.help_text, 2000) || undefined,
      input_type,
      required: row.required !== false,
    });
  }
  return out;
}

function normalizePhase(value: unknown): AiFillClarificationPhase {
  const p = str(value, 32);
  if (p === 'research' || p === 'lesson_transcript' || p === 'user_goal') return p;
  return 'research';
}

async function runClarificationLLM(payload: {
  sourceText: string;
  currentPhase?: AiFillClarificationPhase;
  summarySoFar?: string;
  answers?: Record<string, string>;
}): Promise<{
  status: 'needs_clarification' | 'ready';
  phase: AiFillClarificationPhase;
  summary_so_far: string;
  questions: AiFillClarificationQuestion[];
  model: string;
  provider: 'openrouter' | 'groq';
}> {
  let userContent = `טקסט המקור:\n\n${payload.sourceText.slice(0, MAX_SOURCE_CHARS)}`;
  if (payload.summarySoFar?.trim()) {
    userContent += `\n\nסיכום עד כה:\n${payload.summarySoFar.trim()}`;
  }
  if (payload.currentPhase) {
    userContent += `\n\nשלב נוכחי: ${payload.currentPhase}`;
  }
  if (payload.answers && Object.keys(payload.answers).length > 0) {
    userContent += `\n\nתשובות המנהל:\n${Object.entries(payload.answers)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n')}`;
  }
  userContent +=
    '\n\nהחלט: האם צריך עוד שאלות חידוד לשלב הנוכחי/הבא, או שיש מספיק מידע (ready)?';

  const openrouterModel = modelSlug('stepFill');
  const groqModel = process.env.STEP_AIFILL_GROQ_MODEL?.trim() || AI_MODELS.background_groq_strong;
  const groqEnabled = isGroqLaneAvailable();

  const call = async (provider: 'openrouter' | 'groq') => {
    const model = provider === 'openrouter' ? openrouterModel : groqModel;
    const client = provider === 'openrouter' ? openrouter : groq;
    const completion = await withDefaultAiFeature('step_ai_fill', () => client.chat.completions.create({
      model,
      temperature: 0.25,
      max_tokens: 3000,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: CLARIFICATION_SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ],
      // maxDuration is 60s: a slow main model must leave room for the backup
    }, { timeout: 26_000, maxRetries: 0 }));
    const content = completion.choices[0]?.message?.content ?? '{}';
    const parsed = JSON.parse(pickJsonObject(content)) as Record<string, unknown>;
    const statusRaw = str(parsed.status, 32);
    const status: 'needs_clarification' | 'ready' =
      statusRaw === 'ready' ? 'ready' : 'needs_clarification';
    return {
      status,
      phase: normalizePhase(parsed.phase),
      summary_so_far: str(parsed.summary_so_far, 20000),
      questions: status === 'needs_clarification' ? normalizeQuestions(parsed.questions) : [],
      model,
      provider,
    };
  };

  if (process.env.OPENROUTER_API_KEY?.trim()) {
    try {
      return await call('openrouter');
    } catch (err) {
      console.warn('[step-fill session] main model failed, trying the backup', { model: openrouterModel, error: err instanceof Error ? err.name : 'unknown' });
      if (!groqEnabled) throw err;
    }
  }

  if (!groqEnabled) {
    throw new Error('חסר OPENROUTER_API_KEY או GROQ_API_KEY למילוי אוטומטי');
  }

  return call('groq');
}

export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;

  const rl = await consumeMultiRateLimits(auth.user.id, 'admin-api', [
    { limit: 120, windowSeconds: 60 },
    { limit: 1000, windowSeconds: 3600 },
  ]);
  if (!rl.ok) return rateLimitResponse(rl);

  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;

  const parsed = sessionSchema.safeParse(raw.value);
  if (!parsed.success) {
    return NextResponse.json({ error: 'בקשה לא תקינה ל-session חידוד' }, { status: 400 });
  }

  const { action, sourceText, answers, phase, summarySoFar } = parsed.data;
  const sessionId =
    parsed.data.sessionId ||
    `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  if (action === 'start') {
    if (!sourceText || sourceText.trim().length < 40) {
      return NextResponse.json(
        { error: 'צריך טקסט מקור (לפחות 40 תווים) להתחלת session' },
        { status: 400 }
      );
    }

    try {
      const result = await runClarificationLLM({ sourceText: sourceText.trim() });
      /**
       * בהדבקה ראשונה תמיד מציגים שאלות חידוד למנהל — גם אם המודל החזיר
       * "ready". כך זרימת ה-AI אינטראקטיבית ולא קופצת ישר למילוי הצעד.
       * אם המודל לא סיפק שאלות (כי חשב שהטקסט מלא) — נופלים לשאלות ברירת מחדל.
       */
      const fallbackQuestions = [
        {
          id: 'core-outcome',
          label: 'מה התוצאה המדויקת שהמשתמש אמור לצאת איתה מהצעד הזה — להבין משהו, לשנות בחירה, או לבצע פעולה יומית?',
          help_text:
            'נסה לנסח במשפט אחד: "אחרי הצעד המשתמש ידע/יעשה/יבחר ___". זה יכוון את הכותרת, הסיכום והמשימות.',
          input_type: 'textarea' as const,
          required: true,
        },
        {
          id: 'behavior-design',
          label: 'מה הפעולה ההתנהגותית האחת שהכי נכון להפוך למשימה או להרגל, ואיך נמדוד שהיא בוצעה?',
          help_text:
            'לדוגמה: "לשתות כוס מים לפני קפה", "10 דקות הליכה אחרי ארוחה", "לסמן רעב 1-10 לפני נשנוש".',
          input_type: 'textarea' as const,
          required: true,
        },
        {
          id: 'research-limits',
          label: 'מה המחקר באמת מאפשר להגיד, ומה אסור להבטיח או להציג כוודאות?',
          help_text:
            'ציין מגבלות, אוכלוסייה, חוזק ראיות, ניסוחים שצריך לרכך, או טענות שעדיף לא לכלול.',
          input_type: 'textarea' as const,
          required: false,
        },
        {
          id: 'difficulty-ladder',
          label: 'איך לבנות סולם קושי בטוח ובר ביצוע — קל / רגיל / מאתגר — בלי להעמיס על המשתמש?',
          help_text:
            'כתוב 2-3 רמות. המטרה היא שה-AI ימלא משימות מדויקות שמתאימות גם למשתמש שמתחיל חלש.',
          input_type: 'textarea' as const,
          required: false,
        },
      ];
      return NextResponse.json({
        ok: true,
        status: 'needs_clarification',
        sessionId,
        phase: result.phase,
        summary_so_far: result.summary_so_far,
        questions: result.questions.length ? result.questions : fallbackQuestions,
        model: result.model,
        provider: result.provider,
      });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'שגיאה ב-session חידוד' },
        { status: 500 }
      );
    }
  }

  // action === 'answer'
  if (!sourceText || sourceText.trim().length < 40) {
    return NextResponse.json({ error: 'חסר sourceText ב-session' }, { status: 400 });
  }

  try {
    const result = await runClarificationLLM({
      sourceText: sourceText.trim(),
      currentPhase: phase ?? 'research',
      summarySoFar: summarySoFar ?? '',
      answers: answers ?? {},
    });

    if (result.status === 'ready') {
      return NextResponse.json({
        ok: true,
        status: 'ready',
        sessionId,
        summary_so_far: result.summary_so_far,
        phase: result.phase,
      });
    }

    return NextResponse.json({
      ok: true,
      status: 'needs_clarification',
      sessionId,
      phase: result.phase,
      summary_so_far: result.summary_so_far,
      questions: result.questions.length
        ? result.questions
        : [
            {
              id: 'follow-up',
              label: 'יש עוד פרטים שחשוב להוסיף?',
              input_type: 'textarea' as const,
              required: false,
            },
          ],
      model: result.model,
      provider: result.provider,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'שגיאה בעיבוד תשובות חידוד' },
      { status: 500 }
    );
  }
}
