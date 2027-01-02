import { z } from 'zod';
import { readDraft } from '@platform/content-engine';

const text = (max: number) => z.string().trim().min(1).max(max);
const cardSchema = z.object({
  topic: text(200),
  habitKey: text(60),
  sources: z.array(z.object({
    id: text(40), design: z.enum(['review', 'trial', 'official', 'other']), url: z.string().url().max(500),
    title: z.string().max(600).optional(), by: z.string().max(300).optional(), year: z.string().max(4).optional(),
    journal: z.string().max(200).optional(), readAt: z.string().max(10).optional(),
  }).strict()).min(1).max(15),
  claims: z.array(z.object({
    id: text(40), text: text(600), use: z.enum(['why', 'how', 'limits', 'care']).optional(), strength: z.enum(['strong', 'moderate', 'weak']), caveat: z.string().max(600).optional(),
    evidence: z.array(z.object({ sourceId: text(40), quote: text(1500) }).strict()).min(1).max(12),
  }).strict()).min(1).max(12),
  askFirst: z.array(z.string().max(200)).max(12),
  facts: z.array(z.object({ claim: text(40), text: text(600) }).strict()).max(4).optional(),
}).strict();

const draftSchema = z.unknown().transform((x, ctx) => {
  const draft = readDraft(JSON.stringify(x ?? null));
  if (!draft) ctx.addIssue({ code: 'custom', message: 'draft' });
  return draft ?? z.NEVER;
});
const issueSchema = z.object({
  code: z.enum(['card', 'structure', 'uncited', 'unknown_claim', 'promise', 'safety', 'language', 'review', 'quality', 'audit']),
  where: z.string().max(1000), message: z.string().max(1000),
}).strict();
const kind = z.enum(['lesson', 'chapter']).default('lesson');

/** What the content-draft route accepts. The card is the one the research stage returned, so every field that stage writes must be listed here. */
export const contentDraftBody = z.discriminatedUnion('stage', [
  z.object({ stage: z.literal('research'), topic: text(200), habitKey: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/) }).strict(),
  z.object({ stage: z.literal('write'), card: cardSchema, kind, brief: z.string().max(1000).optional(), previous: z.object({ draft: draftSchema, issues: z.array(issueSchema).max(60) }).strict().optional() }).strict(),
  z.object({ stage: z.literal('check'), card: cardSchema, kind, draft: draftSchema, station: text(500).optional() }).strict(),
]);
