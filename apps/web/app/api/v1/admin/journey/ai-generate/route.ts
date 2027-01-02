import { NextResponse } from 'next/server';
import { z } from 'zod';

import { AI_MODELS, groq, openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { withDefaultAiFeature } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { readJsonBody } from '@/lib/api/json-request';
import { createAdminClient } from '@/lib/supabase/admin';
import { consumeMultiRateLimits, rateLimitResponse } from '@/lib/api/rate-limit';
import { isGroqLaneAvailable } from '@/lib/module-api/agent/lib-ai-groq-compat';
import { aiErrorHebrew, withHebrewRetry } from '@/lib/text/ai-hebrew';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const bodySchema = z.object({
  /** תיאור חופשי של המסע הרצוי: נושא, אורך, קהל יעד וכו'. */
  prompt: z.string().min(10).max(4000),
  /** מספר תחנות מבוקש (ברירת מחדל: לפי שיקול המודל) */
  stations: z.number().int().min(1).max(12).optional(),
  /** מספר צעדים משוער לכל תחנה */
  stepsPerStation: z.number().int().min(1).max(12).optional(),
  /** אם true — לכתוב את התחנות והצעדים כטיוטה (is_published=false) */
  persist: z.boolean().optional(),
});

type BlueprintStep = {
  title: string;
  description: string;
  learning_objective: string;
  quiz_theme: string | null;
  commitment_idea: string | null;
};
type BlueprintStation = {
  title: string;
  description: string;
  steps: BlueprintStep[];
};
type JourneyBlueprint = {
  journey_title: string;
  journey_summary: string;
  stations: BlueprintStation[];
};

const SYSTEM_PROMPT = `אתה מתכנן תוכן בכיר ב-NuraWell — מומחה לליווי בריאות, הרגלים ושינוי התנהגותי. אתה בונה "מסע" שלם מתוך בקשה של מנהל.
מסע = רצף תחנות; כל תחנה = רצף צעדים (שיעורים). כל צעד מלמד רעיון אחד ומוביל לפעולה.

החזר JSON בלבד (בלי markdown):
{
  "journey_title": "שם המסע — קצר וקולע בעברית",
  "journey_summary": "2-3 משפטים שמתארים את המסע ואת מי שהוא משרת",
  "stations": [
    {
      "title": "שם התחנה",
      "description": "מה התחנה מלמדת — משפט-שניים",
      "steps": [
        {
          "title": "כותרת הצעד",
          "description": "תיאור קצר של הצעד",
          "learning_objective": "מה המשתמש ייקח מהצעד הזה — משפט אחד ממוקד",
          "quiz_theme": "נושא לשאלון קצר שמתאים לצעד (או null)",
          "commitment_idea": "רעיון להתחייבות קטנה וריאלית בסוף הצעד (או null)"
        }
      ]
    }
  ]
}

כללים:
- בעברית טבעית וחמה, בקול של NuraWell — אנושי, מעודד, מבוסס מדע אך לא יבש.
- בנה התקדמות הגיונית: מהבסיס למתקדם, כל תחנה נשענת על הקודמת.
- צעדים קונקרטיים וברי-ביצוע, לא כותרות מעורפלות.
- אם המנהל ציין מספר תחנות/צעדים — כבד אותו. אחרת בחר מספר סביר (3-6 תחנות, 3-5 צעדים לתחנה).
- אל תמציא מחקרים או ציטוטים מספריים — זה ימולא בשלב הבא.`;

function coerceBlueprint(raw: unknown): JourneyBlueprint | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const stationsRaw = Array.isArray(r.stations) ? r.stations : [];
  const stations: BlueprintStation[] = [];

  for (const s of stationsRaw) {
    if (!s || typeof s !== 'object') continue;
    const sr = s as Record<string, unknown>;
    const title = typeof sr.title === 'string' ? sr.title.trim() : '';
    if (!title) continue;
    const stepsRaw = Array.isArray(sr.steps) ? sr.steps : [];
    const steps: BlueprintStep[] = [];
    for (const st of stepsRaw) {
      if (!st || typeof st !== 'object') continue;
      const str = st as Record<string, unknown>;
      const stTitle = typeof str.title === 'string' ? str.title.trim() : '';
      if (!stTitle) continue;
      steps.push({
        title: stTitle.slice(0, 200),
        description: typeof str.description === 'string' ? str.description.trim().slice(0, 600) : '',
        learning_objective:
          typeof str.learning_objective === 'string' ? str.learning_objective.trim().slice(0, 400) : '',
        quiz_theme:
          typeof str.quiz_theme === 'string' && str.quiz_theme.trim() && str.quiz_theme.trim() !== 'null'
            ? str.quiz_theme.trim().slice(0, 200)
            : null,
        commitment_idea:
          typeof str.commitment_idea === 'string' &&
          str.commitment_idea.trim() &&
          str.commitment_idea.trim() !== 'null'
            ? str.commitment_idea.trim().slice(0, 300)
            : null,
      });
    }
    if (steps.length === 0) continue;
    stations.push({
      title: title.slice(0, 200),
      description: typeof sr.description === 'string' ? sr.description.trim().slice(0, 600) : '',
      steps,
    });
  }

  if (stations.length === 0) return null;
  return {
    journey_title: typeof r.journey_title === 'string' ? r.journey_title.trim().slice(0, 200) : 'מסע חדש',
    journey_summary: typeof r.journey_summary === 'string' ? r.journey_summary.trim().slice(0, 600) : '',
    stations,
  };
}

function pickJsonObject(text: string): string {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return '{}';
  return text.slice(start, end + 1);
}

/** All model calls together stay under the 120s limit, so the admin gets an answer and not a gateway page. */
const LLM_BUDGET_MS = 110_000;

type ChatMessages = Parameters<typeof openrouter.chat.completions.create>[0]['messages'];

/** One model's answer as a blueprint; null when the call failed or the answer cannot be used. */
async function askForBlueprint(
  provider: 'openrouter' | 'groq',
  messages: ChatMessages,
  timeout: number
): Promise<JourneyBlueprint | null> {
  const main = provider === 'openrouter';
  try {
    const completion = await withDefaultAiFeature('journey_ai_generate', () => (main ? openrouter : groq).chat.completions.create({
      model: main ? AI_MODELS.critical : AI_MODELS.background_groq_strong,
      temperature: 0.6,
      max_tokens: 16000, // reasoning models spend part of the budget thinking — headroom avoids truncated JSON
      response_format: { type: 'json_object' },
      messages,
    }, { timeout, maxRetries: 0 }));
    return coerceBlueprint(JSON.parse(pickJsonObject(completion.choices[0]?.message?.content ?? '{}')));
  } catch (error) {
    console.error(`[journey/ai-generate] ${provider} failed`, error);
    return null;
  }
}

async function generateBlueprint(userPrompt: string, timeLeft: () => number): Promise<JourneyBlueprint | null> {
  const messages: ChatMessages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ];
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    const blueprint = await askForBlueprint('openrouter', messages, timeLeft());
    if (blueprint) return blueprint;
  }
  if (!isGroqLaneAvailable() || timeLeft() <= 10_000) return null;
  return askForBlueprint('groq', messages, timeLeft());
}

/** כתיבת המסע כטיוטה: תחנות + צעדים (is_published=false). */
async function persistBlueprint(blueprint: JourneyBlueprint): Promise<{
  stationIds: string[];
  stepIds: string[];
  failed: { stations: number; steps: number };
}> {
  const admin = createAdminClient();
  const stationIds: string[] = [];
  const stepIds: string[] = [];
  const failed = { stations: 0, steps: 0 };

  // נקודת התחלה ל-sort_order ו-step_number כדי לא להתנגש בקיים.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: lastStation } = await admin
    .from('journey_stations')
    .select('sort_order')
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: lastStep } = await admin
    .from('journey_steps')
    .select('step_number')
    .order('step_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  let sortOrder = (lastStation?.sort_order ?? 0) + 1;
  let stepNumber = (lastStep?.step_number ?? 0) + 1;

  for (const station of blueprint.stations) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: stationRow, error: stationErr } = await admin
      .from('journey_stations')
      .insert({
        title: station.title,
        description: station.description || null,
        sort_order: sortOrder,
      })
      .select('id')
      .single();

    if (stationErr || !stationRow) {
      console.error('[journey/ai-generate] station insert failed', stationErr);
      failed.stations += 1;
      failed.steps += station.steps.length;
      continue;
    }
    stationIds.push(stationRow.id);
    sortOrder += 1;

    for (const step of station.steps) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: stepRow, error: stepErr } = await admin
        .from('journey_steps')
        .insert({
          station_id: stationRow.id,
          title: step.title,
          description: step.description || null,
          step_number: stepNumber,
          is_published: false,
          summary_text: step.learning_objective || null,
        })
        .select('id')
        .single();

      if (!stepErr && stepRow) {
        stepIds.push(stepRow.id);
      } else {
        console.error('[journey/ai-generate] step insert failed', stepErr);
        failed.steps += 1;
      }
      stepNumber += 1;
    }
  }

  return { stationIds, stepIds, failed };
}

/** What the admin asked for, with the requested size, as one message for the model. */
function journeyRequest({ prompt, stations, stepsPerStation }: z.infer<typeof bodySchema>): string {
  return [
    prompt,
    stations ? `מספר תחנות מבוקש: ${stations}` : null,
    stepsPerStation ? `מספר צעדים לכל תחנה: ${stepsPerStation}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

async function saveAndRespond(blueprint: JourneyBlueprint): Promise<NextResponse> {
  try {
    const { stationIds, stepIds, failed } = await persistBlueprint(blueprint);
    if (stepIds.length === 0) {
      return NextResponse.json(
        { blueprint, persisted: false, error: 'המסע נוצר, אבל לא הצלחנו לשמור אותו. אפשר לנסות שוב.' },
        { status: 500 }
      );
    }
    return NextResponse.json({
      blueprint,
      persisted: true,
      created: { stations: stationIds.length, steps: stepIds.length },
      failed,
      station_ids: stationIds,
      step_ids: stepIds,
    });
  } catch (error) {
    console.error('[journey/ai-generate] persist failed', error);
    return NextResponse.json({ blueprint, persisted: false, error: 'המסע נוצר, אבל לא הצלחנו לשמור אותו. אפשר לנסות שוב.' }, { status: 500 });
  }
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

  const parsed = bodySchema.safeParse(raw.value);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'צריך prompt (לפחות 10 תווים) לתיאור המסע', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const fullPrompt = journeyRequest(parsed.data);

  const startedAt = Date.now();
  const timeLeft = () => LLM_BUDGET_MS - (Date.now() - startedAt);
  let blueprint: JourneyBlueprint | null;
  try {
    blueprint = await withHebrewRetry(
      (hint) => generateBlueprint(fullPrompt + hint, timeLeft),
      (b) => b,
      () => timeLeft() > 50_000
    );
  } catch (error) {
    return NextResponse.json({ error: aiErrorHebrew(error) }, { status: 502 });
  }
  if (!blueprint) {
    return NextResponse.json(
      { error: 'לא הצלחנו לייצר מסע. נסה לנסח את הבקשה אחרת.' },
      { status: 502 }
    );
  }

  if (!parsed.data.persist) {
    return NextResponse.json({ blueprint, persisted: false });
  }
  return saveAndRespond(blueprint);
}
