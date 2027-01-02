import { userWriteRateLimit } from '@/lib/api/rate-limit';
import { NextResponse } from 'next/server';

import { readJsonBody } from '../../../../lib/api/json-request';
import { requireApiSession } from '../../../../lib/api/route-guards';
import {
  taskExecutionDeleteSchema,
  taskExecutionInsertSchema,
} from '../../../../lib/validation/task-execution';
import { jsonZodError } from '../../../../lib/validation/zod-http';
import { jerusalemDateKey } from '../../../../lib/journey/task-schedule';
import { encryptString } from '@/lib/crypto/pii';
import { decTableResult } from '@/lib/crypto/pii-fields';

export const runtime = 'nodejs';
// Edge runs next to the user by default (fra1) — every Supabase round-trip then crosses to Sydney. Pin next to the DB.
export const preferredRegion = 'fra1';
export const dynamic = 'force-dynamic';

const TASK_EXECUTION_SELECT =
  'id, user_id, step_id, task_id, date_key, slot, completed_at, source, outcome, note';

/**
 * מחזיר ללקוח תגובת שגיאה. ב-production מחזירים רק "ידידותי + code"
 * (כדי לזהות table-missing) כדי לא להדליף schema/RLS hints. ב-development
 * שומרים על הצגה מלאה עם code/message/details/hint שעוזרים לאבחן באוויר.
 */
function supabaseErrorPayload(
  error: { code?: string; message?: string; details?: string | null; hint?: string | null } | null
) {
  if (!error) return { error: 'Unknown Supabase error' };
  const tableMissing = error.code === '42P01';
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    /**
     * code='42P01' (relation missing) הוא מצב deploy שדורש מיגרציה — נחזיר
     * אותו ללא message/hint כדי שהלקוח יוכל להציג גרסת UI מצומצמת בלי
     * לחשוף שם migration.
     */
    return {
      error: 'Failed to save execution',
      code: error.code ?? null,
    };
  }

  const baseHint = tableMissing
    ? 'הטבלה journey_task_executions לא קיימת ב-DB. הריצו את המיגרציה 000023_journey_task_executions.sql ב-Supabase Studio.'
    : (error.hint ?? undefined);
  return {
    error: error.message?.split(/Failing row contains/i)[0].trim() || 'Failed to save execution',
    code: error.code ?? null,
    hint: baseHint,
  };
}

/**
 * רושם אות פעילות-משתמש אמיתי על ה-step (journey_progress.last_engaged_at).
 *
 * 🔑 קריטי ל-dormancy: כל אינטראקציה עם סלוט — *סימון או ביטול* — היא הוכחה
 * שהמשתמש פעיל עכשיו. בלי זה, ביטול סימון (DELETE) מוחק את שורת הביצוע ואיתה
 * את `completed_at` שמנוע הדורמנסי קורא, וכך mark→unmark מאבד לגמרי את אות
 * הפעילות והמערכת חושבת שהמשתמש "נעלם". כתיבת last_engaged_at מנתקת את אות
 * הפעילות מקיום שורת הביצוע. no-op בשקט אם אין שורת progress לצעד.
 */
async function touchStepEngagement(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
  stepId: string,
  nowIso: string
): Promise<void> {
  try {
    await supabase
      .from('journey_progress')
      .update({ last_engaged_at: nowIso })
      .eq('user_id', userId)
      .eq('step_id', stepId);
  } catch {
    /* אות פעילות בלבד — לא מפילים את הבקשה אם נכשל */
  }
}

/**
 * POST /api/v1/task-executions
 *   תיעוד ביצוע סלוט יומי של משימה (journey_task_executions).
 *   UNIQUE(user_id, step_id, task_id, date_key, slot) — אם המשתמש לוחץ שוב באותו slot,
 *   onConflict do nothing ומחזיר 200 (idempotent).
 */
export async function POST(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;
    const limited = await userWriteRateLimit(auth.user.id, 'task-executions-write', [{ limit: 120, windowSeconds: 60 }, { limit: 2000, windowSeconds: 3600 }]);
    if (limited) return limited;

    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;

    const parsed = taskExecutionInsertSchema.safeParse(raw.value);
    if (!parsed.success) return jsonZodError(parsed.error);

    const { step_id, task_id, slot, date_key, source, note, outcome } = parsed.data;
    const { supabase, user } = auth;

    const dk = date_key || jerusalemDateKey();
    const nowIso = new Date().toISOString();

    /**
     * outcome — האם המשתמש דיווח על "בוצע" או "ניסיתי ונכשלתי".
     * עמודה נוספה במיגרציה 000030. אם ה-DB טרם עודכן, ההשמה תיכשל
     * בשגיאת `column does not exist` ונחזיר את ההודעה כפי שהיא ל-UI.
     */
    const row = {
      user_id: user.id,
      step_id,
      task_id,
      date_key: dk,
      slot: slot ?? 'full_day',
      completed_at: nowIso,
      source: source ?? 'manual',
      outcome: outcome ?? 'completed',
      ...(note ? { note: encryptString(note, user.id) } : {}),
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await supabase
      .from('journey_task_executions')
      .upsert(row, {
        onConflict: 'user_id,step_id,task_id,date_key,slot',
        ignoreDuplicates: false,
      })
      .select(TASK_EXECUTION_SELECT)
      .maybeSingle()
      .then(decTableResult('journey_task_executions', user.id));

    if (error) {
      console.error('task-executions POST error:', (error as { code?: string }).code ?? '');
      return NextResponse.json(supabaseErrorPayload(error), { status: 500 });
    }

    await touchStepEngagement(supabase, user.id, step_id, nowIso);

    return NextResponse.json({ success: true, execution: data });
  } catch (err) {
    console.error('task-executions POST exception:', err);
    return NextResponse.json(
      {
        error: 'Internal server error',
        ...(process.env.NODE_ENV !== 'production' && err instanceof Error
          ? { debug: { message: err.message } }
          : {}),
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/v1/task-executions
 *   ביטול slot ספציפי ביום מסוים. ה-payload מגיע ב-body כדי לעקוף הגבלות
 *   query-string על תווי Unicode.
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;
    const limited = await userWriteRateLimit(auth.user.id, 'task-executions-write', [{ limit: 120, windowSeconds: 60 }, { limit: 2000, windowSeconds: 3600 }]);
    if (limited) return limited;

    const raw = await readJsonBody(request);
    if (!raw.ok) return raw.response;

    const parsed = taskExecutionDeleteSchema.safeParse(raw.value);
    if (!parsed.success) return jsonZodError(parsed.error);

    const { step_id, task_id, slot, date_key } = parsed.data;
    const { supabase, user } = auth;
    const dk = date_key || jerusalemDateKey();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase
      .from('journey_task_executions')
      .delete()
      .eq('user_id', user.id)
      .eq('step_id', step_id)
      .eq('task_id', task_id)
      .eq('date_key', dk)
      .eq('slot', slot ?? 'full_day');

    if (error) {
      console.error('task-executions DELETE error:', error);
      return NextResponse.json(supabaseErrorPayload(error), { status: 500 });
    }

    /**
     * ביטול סימון = אינטראקציה פעילה. רושמים אות פעילות כדי שמחיקת שורת
     * הביצוע לא תגרום למערכת לחשוב שהמשתמש "נעלם" / נכשל.
     */
    await touchStepEngagement(supabase, user.id, step_id, new Date().toISOString());

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('task-executions DELETE exception:', err);
    return NextResponse.json(
      {
        error: 'Internal server error',
        ...(process.env.NODE_ENV !== 'production' && err instanceof Error
          ? { debug: { message: err.message } }
          : {}),
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/v1/task-executions?days=30&task_id=...&step_id=...
 *   מחזיר רשימת executions של המשתמש (ברירת מחדל: 30 ימים אחרונים).
 */
export async function GET(request: Request) {
  try {
    const auth = await requireApiSession(request);
    if (!auth.ok) return auth.response;

    const { supabase, user } = auth;
    const url = new URL(request.url);
    const daysParam = url.searchParams.get('days');
    const days = Math.max(1, Math.min(365, Number(daysParam) >= 1 ? Number(daysParam) : 30));
    const taskId = url.searchParams.get('task_id') ?? undefined;
    const stepId = url.searchParams.get('step_id') ?? undefined;

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const sinceKey = jerusalemDateKey(since);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query = supabase
      .from('journey_task_executions')
      .select(TASK_EXECUTION_SELECT)
      .eq('user_id', user.id)
      .gte('date_key', sinceKey)
      .order('date_key', { ascending: false })
      .order('completed_at', { ascending: false })
      .limit(1000);

    if (taskId) query = query.eq('task_id', taskId);
    if (stepId) query = query.eq('step_id', stepId);

    const { data, error } = await query.then(decTableResult('journey_task_executions', user.id));
    if (error) {
      console.error('task-executions GET error:', error);
      return NextResponse.json(supabaseErrorPayload(error), { status: 500 });
    }

    /**
     * משימות אישיות שאלמוג נתן — מאחדים את אירועי ה"בוצע" שלהן (history jsonb)
     * להיסטוריה, כדי שיתנהגו כמו משימה רגילה. רק כשאין סינון task/step ספציפי
     * (מסך ההיסטוריה הכללי). נכשל בשקט אם הטבלה עדיין לא קיימת ב-DB.
     */
    const almogCompletions: Array<{
      id: string;
      title: string;
      reason: string | null;
      completed_at: string;
      date_key: string;
    }> = [];
    if (!taskId && !stepId) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: aRows } = await supabase
          .from('almog_assignments')
          .select('id, title, reason, history')
          .eq('user_id', user.id)
          .limit(50);
        const sinceMs = since.getTime();
        for (const a of (aRows ?? []) as Array<{
          id: string;
          title: string;
          reason: string | null;
          history: unknown;
        }>) {
          const hist = Array.isArray(a.history) ? a.history : [];
          for (const h of hist) {
            if (!h || typeof h !== 'object') continue;
            const entry = h as { at?: unknown; action?: unknown };
            if (entry.action !== 'done' || typeof entry.at !== 'string') continue;
            const t = new Date(entry.at).getTime();
            if (!Number.isFinite(t) || t < sinceMs) continue;
            almogCompletions.push({
              id: `${a.id}::${entry.at}`,
              title: a.title,
              reason: a.reason ?? null,
              completed_at: entry.at,
              date_key: jerusalemDateKey(new Date(t)),
            });
          }
        }
      } catch {
        /* שקט — לא שוברים את מסך ההיסטוריה אם טבלת almog_assignments חסרה */
      }
    }

    return NextResponse.json({ executions: data ?? [], almogCompletions });
  } catch (err) {
    console.error('task-executions GET exception:', err);
    return NextResponse.json(
      {
        error: 'Internal server error',
        ...(process.env.NODE_ENV !== 'production' && err instanceof Error
          ? { debug: { message: err.message } }
          : {}),
      },
      { status: 500 }
    );
  }
}
