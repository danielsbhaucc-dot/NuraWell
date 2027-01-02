/**
 * ✍️ בונה ההצעה היזומה (proposal) של ה-Program Orchestrator.
 *
 * הקלט הוא ההכרעה הדטרמיניסטית (ProgramStateDecision) + קונטקסט אישי.
 * הפלט הוא אובייקט ProgramProposal מוכן שנשמר ב-profiles.pending_ai_proposal
 * וה-Dumb UI מצייר. ה-LLM (Groq/Llama, JSON mode) מנסח רק את הטקסט; המבנה,
 * ה-CTA וה-requires_buyin נקבעים בקוד.
 *
 * 🛡️ דוקטרינת בטיחות (מתוך מפרט "רגע לפני", פרק 2): אלמוג הוא *מלווה, לא
 * מטפל*. אסור מסגור של "שמירה/משטור" סביב אוכל, אסור אבחון, אסור אשמה.
 * המסגור תמיד תומך וחברי. הבלוק הזה מוזרק לכל פרומפט כאן.
 */

import { randomUUID } from 'node:crypto';

import { groq, AI_MODELS } from '../client';
import type {
  ProgramProposal,
  ProgramProposalNextStep,
  ProgramStateDecision,
} from './program-state';
import type { JourneyCompanionContext } from '@/lib/module-api/reminders/lib-workflows-journey-companion';
import type { AiUserContext } from '../memory';
import { isGroqLaneAvailable } from '../groq-compat';
import { HEBREW_JSON_VALUES_RULE } from '../hebrew-output-rules';
import { tinyStepTitle } from './shrink-task-title';
import { notifySafetyFromContext, notifySafetyPromptBlock, notifySafetyViolation } from '@/lib/module-api/notifications/lib-notifications-notify-safety';
import { ALMOG_NUTRITION_SAFETY_RULES, findNutritionSafetyViolation } from '../safety/nutrition-safety';

export type BuildProposalInput = {
  decision: ProgramStateDecision;
  firstName: string;
  aiCtx: AiUserContext;
  companion: JourneyCompanionContext | null;
  /** רצף הימים — לשיקוף "מגיע לך" ב-level_up. */
  consecutiveCompletedDays: number;
  /** pivot: the user's actual open task that is hard right now (exact title) — what gets shrunk and restored. */
  targetTaskTitle?: string | null;
};

/** The concrete task a pivot is about (never a vague step name when we know the real task). */
function pivotFocus(input: BuildProposalInput): string {
  return (
    input.targetTaskTitle?.trim() ||
    input.aiCtx.current_focus ||
    input.companion?.stepTitle ||
    'ההרגל שלך'
  );
}

/** Reject generic / unchanged / overlong LLM tiny-step titles. */
export function isGoodTinyTitle(title: string | null, original: string): title is string {
  if (!title) return false;
  const t = title.trim();
  if (t.length < 4 || t.length > 70) return false;
  if (/גרסה\s+(זעירה|קטנה|מוקטנת)|מיקרו/.test(t)) return false;
  return t.replace(/\s+/g, ' ') !== original.replace(/\s+/g, ' ').trim();
}

const SAFETY_BLOCK = `אתה אלמוג — מאמן הרגלים וחבר תומך, *לא* מטפל/דיאטן/רופא. אלמוג הוא גבר: כשאתה מדבר על עצמך — תמיד בלשון זכר (אני מבין, אני שמח, הייתי בטוח), גם כשהמשתמשת היא אישה. הפנייה למשתמש — לפי המגדר שלו.
אסור: לאבחן, לתת ייעוץ קליני, לדבר בשפת "שמירה/איסור אוכל", או להאשים. אכילה היא לא כישלון.
מותר ורצוי: חום, נוכחות, חיבור הצעד ל"למה" של המשתמש, והצעת צעד אחד קטן וקונקרטי.
כתוב בעברית טבעית, גוף שני, קצר (1-3 משפטים), בלי קלישאות ובלי שפת מערכת.`;

/** הנחיות פר-מצב — *מה* אלמוג מציע בכל אחד מהשלושה. */
function stateInstruction(input: BuildProposalInput): string {
  const focus =
    input.aiCtx.current_focus ||
    input.companion?.stepTitle ||
    'ההרגל הנוכחי';
  const goal = input.aiCtx.current_goal && !notifySafetyViolation(input.aiCtx.current_goal, notifySafetyFromContext({ ...input.aiCtx })) ? ` המטרה האישית שלו: "${input.aiCtx.current_goal}".` : '';

  switch (input.decision.proposalKind) {
    case 'level_up':
      return `מצב: READY_TO_ADVANCE. המשתמש שמר על עקביות ${input.consecutiveCompletedDays} ימים ב-"${focus}".${goal}
המשימה: לחגוג בקצרה את ההצלחה ולהציע את *הצעד ההגיוני הבא* בתוכנית (לבנות מעל מה שכבר שלט בו — לדוגמה: "שלטת במים, בוא נוסיף הליכה קצרה של 5 דקות").
הצעד הבא חייב להיות מיקרו, מדיד וקל. שאל בעדינות אם הוא בעניין (buy-in), אל תכפה.`;
    case 'daily_kickoff':
      return `מצב: MAINTAINING. המשתמש מתקדם תקין ב-"${focus}".${goal}
המשימה: פתיחת יום חמה וקצרה שמחזקת מומנטום בלי להוסיף עומס. בלי משימה חדשה — רק נוכחות מעודדת ותזכורת עדינה ל"למה".`;
    case 'pivot': {
      const task = pivotFocus(input);
      return `מצב: STRUGGLING. למשתמש קשה כרגע עם המשימה "${task}" (${input.decision.reason}).${goal}
המשימה: בלי לחץ ובלי אשמה. ולידציה רכה קודם, ואז הצע להקטין זמנית את *אותה משימה בדיוק* לצעד שאי-אפשר להיכשל בו.
next_step_title = שם המשימה המוקטנת עצמה, כמו שתופיע ברשימת המשימות: אותו הרגל, אותו הקשר, רק קטן יותר באופן מדיד —
חצי מהכמות, חצי מהזמן, או תנאי קל יותר. עד 8 מילים, עברית טבעית, בלי "גרסה זעירה"/"מיקרו"/"צעד קטן של".
דוגמאות: "שתיה של 2 כוסות מים לפני צהריים" → "כוס מים אחת לפני צהריים"; "הליכה של 20 דקות אחרי ארוחת ערב" → "הליכה של 5 דקות אחרי ארוחת ערב";
"לאכול ירק בכל ארוחה" → "ירק אחד בארוחת הצהריים"; "לכתוב יומן אכילה כל ערב" → "לרשום ארוחה אחת ביומן".`;
    }
  }
}

const CTA_BY_KIND: Record<
  ProgramStateDecision['proposalKind'],
  { accept: string; decline: string }
> = {
  level_up: { accept: 'כן, ממשיכים', decline: 'עוד לא עכשיו' },
  daily_kickoff: { accept: 'קדימה ליום', decline: 'תודה, הבנתי' },
  pivot: { accept: 'בוא ננסה ככה', decline: 'לא היום' },
};

/** ניסוח דטרמיניסטי — fallback כשאין LLM / נכשל. לעולם לא משאירים בלי טקסט. */
function fallbackProposalText(input: BuildProposalInput): {
  headline: string;
  body: string;
  nextStep: ProgramProposalNextStep | null;
} {
  const name = input.firstName?.trim() || 'היי';
  const focus = input.aiCtx.current_focus || input.companion?.stepTitle || 'ההרגל שלך';
  switch (input.decision.proposalKind) {
    case 'level_up':
      return {
        headline: 'הגיע הזמן לשלב הבא? 🚀',
        body: `${name}, שמרת על ${focus} ${input.consecutiveCompletedDays} ימים ברצף — זה בדיוק הרגע להוסיף צעד קטן חדש. בוא נבנה על המומנטום.`,
        nextStep: {
          title: 'נוסיף מיקרו-צעד אחד קטן מעל מה שכבר עובד',
          detail: 'משהו של דקות בודדות, שקל להצליח בו כל יום.',
          next_step_id: null,
          habit_hint: null,
        },
      };
    case 'daily_kickoff':
      return {
        headline: 'בוקר טוב, ממשיכים 💪',
        body: `${name}, אתה בקצב טוב עם ${focus}. אותו דבר היום — צעד קטן אחד, ואני פה.`,
        nextStep: null,
      };
    case 'pivot':
    {
      const task = pivotFocus(input);
      const tiny = tinyStepTitle(task);
      return {
        headline: 'בוא ניקח את זה קטן יותר 💙',
        body: `${name}, אם „${task}” קשה כרגע — זה לגמרי בסדר. בוא נתחיל מ„${tiny}”, ונחזור בהדרגה כשזה ירגיש קל.`,
        nextStep: {
          title: tiny,
          detail: 'אחרי 3 ימים טובים נחזור למשימה המלאה.',
          next_step_id: null,
          habit_hint: null,
          restore_to: task,
        },
      };
    }
  }
}

type LlmProposalShape = {
  headline?: unknown;
  body?: unknown;
  next_step_title?: unknown;
  next_step_detail?: unknown;
};

function stripFences(text: string): string {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fence ? fence[1] : text).trim();
}

function parseJsonObject(raw: string): LlmProposalShape | null {
  const stripped = stripFences(raw);
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  const candidate = start !== -1 && end > start ? stripped.slice(start, end + 1) : stripped;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as LlmProposalShape)
      : null;
  } catch {
    return null;
  }
}

function asText(value: unknown, max = 320): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s+/g, ' ').replace(/^["'״׳`]+|["'״׳`]+$/g, '').trim();
  if (cleaned.length < 2) return null;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1).trimEnd()}…` : cleaned;
}

/**
 * בונה הצעה מלאה. מנסה Groq JSON; אם אין מפתח / נכשל / פלט לא תקין —
 * נופל לניסוח דטרמיניסטי. תמיד מחזיר ProgramProposal תקין.
 */
export async function buildProgramProposal(
  input: BuildProposalInput
): Promise<ProgramProposal> {
  const cta = CTA_BY_KIND[input.decision.proposalKind];
  const fallback = fallbackProposalText(input);

  let headline = fallback.headline;
  let body = fallback.body;
  let nextStep = fallback.nextStep;
  let model: string | null = null;

  if (isGroqLaneAvailable()) {
    const kind = input.decision.proposalKind;
    const wantsNextStep = kind === 'level_up' || kind === 'pivot';
    const restoreTo = kind === 'pivot' ? pivotFocus(input) : null;
    const safety = notifySafetyFromContext({ ...input.aiCtx });
    const system = `${[SAFETY_BLOCK, ALMOG_NUTRITION_SAFETY_RULES, notifySafetyPromptBlock(safety)].filter(Boolean).join('\n\n')}

${stateInstruction(input)}

החזר JSON תקין בלבד עם הסכימה:
{
  "headline": "כותרת קצרה מאוד לכרטיס (עד 6 מילים)",
  "body": "גוף ההודעה, 1-3 משפטים בקולו של אלמוג"${
    wantsNextStep
      ? `,
  "next_step_title": "ניסוח קצר של הצעד הבא המוצע",
  "next_step_detail": "משפט הסבר קצר אחד למה זה קטן וקל"`
      : ''
  }
}
${HEBREW_JSON_VALUES_RULE}`;

    try {
      const completion = await groq.chat.completions.create({
        model: AI_MODELS.background_groq_strong,
        temperature: 0.6,
        max_tokens: 400,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          {
            role: 'user',
            content: `שם המשתמש: ${input.firstName || 'המשתמש'}. נסח את ההצעה עכשיו.`,
          },
        ],
      }, { timeout: 30_000 });
      const parsed = parseJsonObject(completion.choices[0]?.message?.content ?? '');
      const h = parsed ? asText(parsed.headline, 60) : null;
      const b = parsed ? asText(parsed.body, 320) : null;
      // checked on the whole answer: a safe headline with an unsafe step is still an unsafe proposal
      const whole = [h, b, asText(parsed?.next_step_title, 120), asText(parsed?.next_step_detail, 160)].filter(Boolean).join(' ');
      const safe = notifySafetyViolation(whole, safety) === null && findNutritionSafetyViolation(whole) === null;
      if (h && b && safe) {
        headline = h;
        body = b;
        model = AI_MODELS.background_groq_strong;
        if (wantsNextStep) {
          const rawTitle = asText(parsed?.next_step_title, 120);
          const title =
            kind === 'pivot'
              ? isGoodTinyTitle(rawTitle, restoreTo ?? '')
                ? rawTitle
                : fallback.nextStep?.title ?? ''
              : rawTitle ?? fallback.nextStep?.title ?? '';
          const detail = asText(parsed?.next_step_detail, 160);
          nextStep = title
            ? {
                title,
                detail: detail ?? null,
                // ב-pivot אין קישור לצעד מסע פורמלי; ב-level_up מקשרים לצעד הנוכחי.
                next_step_id: kind === 'level_up' ? input.companion?.stepId ?? null : null,
                habit_hint: null,
                restore_to: restoreTo,
              }
            : fallback.nextStep;
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[program-orchestrator] proposal LLM failed, using fallback', err);
    }
  }

  return {
    id: randomUUID(),
    kind: input.decision.proposalKind,
    state: input.decision.state,
    headline,
    body,
    next_step: nextStep,
    cta_accept_label: cta.accept,
    cta_decline_label: cta.decline,
    requires_buyin: input.decision.requiresBuyin,
    created_at: new Date().toISOString(),
    model,
  };
}
