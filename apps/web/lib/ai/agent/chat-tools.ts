import 'server-only';
import { tool } from 'ai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { agentAddTask, agentScheduleReminder, agentSetGoal } from './actions';

/**
 * 🤖 Almog chat tools — Almog acts DURING the conversation instead of only promising.
 *
 *  • add_task_to_plan   — the user agreed on a concrete habit/task → it is in the plan now. Deduped against the plan.
 *  • schedule_reminder  — "תזכיר לי…" / Almog's own follow-up → a real scheduled push (precise ≤25 min, else the
 *                         30-minute drain).
 *  • set_main_goal      — the user states / changes their main goal.
 *
 * Almog is always a full agent (Daniel, 2026-12-20: no autonomy levels). Every action is logged in
 * almog_agent_actions and can be undone from settings.
 */

export const AGENT_CHAT_TOOL_PROMPT = `אתה מאמן אמיתי — מה שאתה אומר שתעשה, אתה עושה עכשיו, בלי לבקש רשות:
- add_task_to_plan: כשסיכמתם על משהו קטן וקונקרטי והוא הסכים ("כן", "סגור", "בוא נעשה את זה") — תכניס לתוכנית שלו. אחד בכל פעם. לא רעיון שהוא לא הסכים עליו.
- schedule_reminder: כשהוא מבקש "תזכיר לי", או כשאתה אומר שתבדוק איתו — תקבע את זה באמת. kind=followup כשאתה תבדוק איתו, reminder כשהוא ביקש. זמן: in_minutes לזמן יחסי, או israel_local "YYYY-MM-DD HH:MM" (שעון ישראל). את הטקסט כתוב כמו הודעה שאתה שולח לו בוואטסאפ, בגוף ראשון.
- set_main_goal: כשהוא אומר במפורש מה המטרה החדשה שלו.
אחרי שעשית — תגיד את זה כמו בן אדם, בחצי משפט בתוך התשובה ("רשמתי לך את זה", "אני אציק לך מחר בשמונה 😉"). לא "בוצע", לא "המשימה נוספה למערכת". אם זה כבר היה — "זה כבר אצלך". אל תגיד שעשית משהו שלא עשית.`;

/** Pure: does this user message ask Almog to DO something (so the turn should get the agent tools)? */
const ACTION_INTENT =
  /(?:תזכיר(?:י)?\s*לי|תזכורת|תקבע|תקבעי|תוסיף|תוסיפי|תכניס|תכניסי|תרשום|תרשמי|תשים\s+לי|תבדוק\s+איתי|תשאל\s+אותי|בוא\s+נ(?:קבע|וסיף|עשה|נסה)|ננסה|סגור|סגרנו|מסכים|מסכימה|יאללה|קבענו|המטרה\s+(?:שלי|החדשה)|רוצה\s+(?:להוסיף|לקבוע|מטרה|להתחיל)|אני\s+(?:אנסה|אתחיל|מתחיל|מתחילה)|נשמע\s+(?:טוב|מעולה|לי)|remind\s+me)/i;

/** a short reply that is mostly agreement ("כן", "אוקיי בוא", "סבבה 👍") — the answer to Almog's suggestion */
const AGREEMENT_REPLY = /^(?:כן|כן כן|בטח|ברור|אוקיי|אוקי|אוקיי?\s*בוא|סבבה|בסדר|מעולה|נכון|דיל|אחלה|יופי|ok|okay|yes|👍|💪)(?:[\s,.!🙂😊👍💪]|$)/iu;

export function hasAgentActionIntent(userMessage: string): boolean {
  const t = (userMessage ?? '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 2000) return false;
  if (t.length <= 40 && AGREEMENT_REPLY.test(t)) return true;
  return ACTION_INTENT.test(t);
}

/**
 * Pure: the user is answering a suggestion of Almog's ("כן" / "סגור" / "יאללה" after "נכניס כוס מים לפני ארוחה?").
 * Such a turn must reach the main writer WITH the agent tools — a short "כן" would otherwise be treated as a trivial
 * acknowledgement and Almog would promise without doing.
 */
export function isAnswerToAlmogOffer(userMessage: string, lastAlmogMessage: string | null | undefined): boolean {
  const prev = (lastAlmogMessage ?? '').trim();
  if (!prev || !/[?؟]/.test(prev.slice(-220))) return false;
  return hasAgentActionIntent(userMessage);
}

export function agentChatToolsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AI_AGENT_CHAT_TOOLS?.trim() !== '0';
}

export function buildAgentChatTools(params: {
  admin: SupabaseClient;
  userId: string;
  sessionId?: string | null;
  /** PII shield: the model saw pseudonyms — what is SAVED (task titles, reminder texts) must carry the real words */
  detok?: ((text: string) => string) | null;
}) {
  const { admin, userId } = params;
  const real = (t: string) => (params.detok ? params.detok(t) : t);
  const realOpt = (t: string | undefined) => (t === undefined ? undefined : real(t));
  const sessionId = params.sessionId ?? null;
  let tasksThisTurn = 0;

  return {
    add_task_to_plan: tool({
      description:
        'Add ONE concrete, small habit/task the user just agreed to into their plan (Hebrew title, max ~10 words). Only after clear agreement. Returns added / duplicate.',
      inputSchema: z.object({
        title: z.string().min(4).max(120).describe('Short concrete task in Hebrew, e.g. "כוס מים לפני כל ארוחה"'),
        reason: z.string().min(3).max(280).describe('Why, in Hebrew, from the conversation'),
        schedule: z
          .enum(['daily', 'weekly', 'one_time'])
          .optional()
          .describe('daily habit (default), weekly, or one_time (a single thing to do, e.g. "לקבוע תור לרופאה")'),
        easier: z
          .string()
          .min(4)
          .max(120)
          .optional()
          .describe('A smaller version of the same task for a hard day, Hebrew, e.g. "חצי כוס מים לפני ארוחה"'),
      }),
      execute: async (args) => {
        const title = real(args.title);
        const reason = real(args.reason);
        const schedule = args.schedule;
        const easier = realOpt(args.easier);
        if (tasksThisTurn >= 1) return { ok: false as const, reason: 'one_task_per_turn' };
        tasksThisTurn += 1;
        const r = await agentAddTask(admin, {
          userId,
          title,
          reason,
          origin: 'chat',
          sessionId,
          schedule: schedule ?? 'daily',
          easier: easier ?? null,
        });
        if (!r.ok) return { ok: false as const, reason: r.reason };
        return r.duplicate
          ? { ok: true as const, duplicate: true, note: r.summary }
          : { ok: true as const, added: true, note: r.summary };
      },
    }),

    schedule_reminder: tool({
      description:
        'Schedule a real push reminder or a follow-up check-in from Almog. Use in_minutes for relative times ("בעוד שעה" → 60) or israel_local "YYYY-MM-DD HH:MM" (Israel time) for a clock time.',
      inputSchema: z.object({
        kind: z.enum(['reminder', 'followup']),
        text: z.string().min(4).max(220).describe("What the push will say, in Almog's warm Hebrew voice, 1 sentence"),
        in_minutes: z.number().int().min(1).max(20160).optional(),
        israel_local: z.string().max(20).optional(),
        reason: z.string().min(3).max(280),
      }),
      execute: async (args) => {
        const { kind, in_minutes, israel_local } = args;
        const text = real(args.text);
        const reason = real(args.reason);
        const r = await agentScheduleReminder(admin, {
          userId,
          kind,
          text,
          when: {
            in_minutes: in_minutes ?? null,
            israel_local: israel_local ?? null,
          },
          reason,
          origin: 'chat',
          sessionId,
        });
        if (!r.ok) return { ok: false as const, reason: r.reason };
        return {
          ok: true as const,
          duplicate: Boolean(r.duplicate),
          note: r.summary,
        };
      },
    }),

    set_main_goal: tool({
      description: "Set the user's main goal when they explicitly state a new one. Hebrew, short.",
      inputSchema: z.object({
        goal: z.string().min(4).max(160),
        reason: z.string().min(3).max(280),
      }),
      execute: async (args) => {
        const goal = real(args.goal);
        const reason = real(args.reason);
        const r = await agentSetGoal(admin, {
          userId,
          goal,
          reason,
          origin: 'chat',
        });
        if (!r.ok) return { ok: false as const, reason: r.reason };
        return {
          ok: true as const,
          duplicate: Boolean(r.duplicate),
          note: r.summary,
        };
      },
    }),
  };
}
