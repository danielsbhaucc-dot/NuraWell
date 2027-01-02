import { z } from 'zod';

/** Report kinds an agent can file; 'message' is a plain note, 'daily' the end-of-visit summary. */
export const TESTER_REPORT_KINDS = ['message', 'bug', 'ux', 'idea', 'praise', 'daily'] as const;
export type TesterReportKind = (typeof TESTER_REPORT_KINDS)[number];

export const TESTER_REPORT_LABELS: Record<TesterReportKind, string> = {
  message: 'הודעה',
  bug: 'באג',
  ux: 'חוויה / בלבול',
  idea: 'רעיון',
  praise: 'מה עבד טוב',
  daily: 'סיכום ביקור',
};

export const TESTER_MEMORY_MAX = 8000;
export const TESTER_BODY_MAX = 6000;
export const TESTER_MAX_DAYS = 180;

export const createTesterSchema = z.object({
  name: z.string().trim().min(1).max(60),
  persona: z.string().trim().max(4000).default(''),
  days: z.number().int().min(1).max(TESTER_MAX_DAYS).default(30),
  daily_message_cap: z.number().int().min(1).max(500).default(40),
  monthly_budget_usd: z.number().min(0.5).max(200).default(3),
});
export type CreateTesterInput = z.infer<typeof createTesterSchema>;

export const patchTesterSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('end') }),
  z.object({ action: z.literal('new_link') }),
  z.object({ action: z.literal('mark_read') }),
  z.object({
    action: z.literal('update'),
    persona: z.string().trim().max(4000).optional(),
    daily_message_cap: z.number().int().min(1).max(500).optional(),
    monthly_budget_usd: z.number().min(0.5).max(200).optional(),
    extend_days: z.number().int().min(1).max(TESTER_MAX_DAYS).optional(),
  }),
]);
export type PatchTesterInput = z.infer<typeof patchTesterSchema>;

export const staffMessageSchema = z.object({ body: z.string().trim().min(1).max(TESTER_BODY_MAX) });

/** Same-origin app path only (no scheme, no protocol-relative //host). */
const pagePath = z
  .string()
  .trim()
  .max(300)
  .transform((s) => (s === '' ? null : s))
  .refine((s) => s === null || (s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\')), 'page_path must be an app path like /home');

export const agentReportSchema = z.object({
  kind: z.enum(TESTER_REPORT_KINDS).default('message'),
  body: z.string().trim().min(1).max(TESTER_BODY_MAX),
  page_path: pagePath.nullable().optional(),
});

export const agentMemorySchema = z.object({ memory: z.string().max(TESTER_MEMORY_MAX) });

/** Days left until `endsAt` (0 once passed), rounded up. */
export function daysLeft(endsAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 86_400_000));
}
