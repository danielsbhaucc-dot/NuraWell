import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { allowedChatIds, type CeoButton } from './channel';
import { DEV_FORWARD_REPO, isMorningBatchTime, notifyDoneForwards } from './dev-forward';
import { digestRecipients, readGideonSettings } from './settings';
import { createTelegramChannel, resolveBotToken } from './telegram';

/** Who gets the morning updates; empty outside the morning window or when Telegram is not set up. */
async function morningChats(db: SupabaseClient, now: Date): Promise<string[]> {
  if (!isMorningBatchTime(now)) return [];
  if (!(await resolveBotToken())) return [];
  return digestRecipients(await readGideonSettings(db), allowedChatIds());
}

/** Cron hook (hourly): Ori's finished items → one morning update ~07:30 IL, through the gated send (Shabbat/quiet). */
export async function notifyDevForwardsDone(db: SupabaseClient, now = new Date()): Promise<number> {
  const chats = await morningChats(db, now);
  if (!chats.length) return 0;
  const ch = createTelegramChannel();
  return notifyDoneForwards(db, async (text) => {
    for (const c of chats) await ch.send(c, text, undefined, { kind: 'report', topic: 'dev_forward' }); // gated (Shabbat / quiet hours)
  });
}

/* ---- weekly AI model check (.github/workflows/model-updates.yml) → Telegram ---- */

type ModelIssue = { title: string; body: string | null; html_url: string; user: { login: string } | null; pull_request?: unknown };
export type ModelMessage = { text: string; buttons: CeoButton[][] };

const MODEL_ISSUE_TITLE = 'עדכון מודלי AI';
const MODEL_COMPARE_URL = `https://github.com/${DEV_FORWARD_REPO}/compare/main...auto/model-updates?expand=1`;
const MODEL_ROW = /^\| \w+ \| `([~\w./:-]+)` \| `([~\w./:-]+)` \| (\$[\d.]+ \/ \$[\d.]+) \| (\$[\d.]+ \/ \$[\d.]+) \|$/gm;
const RETIRING_ROW = /^- \w+: `([~\w./:-]+)`, עד (\d{4})-(\d{2})-(\d{2})/gm;

/** The weekly report → a short Telegram message; null when it holds nothing to tell. Only known rows are used, never free text. */
export function modelUpdatesMessage(body: string, issueUrl: string): ModelMessage | null {
  const section = (title: string) => body.replace(/\r/g, '').split(/^## /m).find((s) => s.split('\n', 1)[0].includes(title)) ?? '';
  // several roles can share one model → one line
  const rows = (title: string) => [
    ...new Set([...section(title).matchAll(MODEL_ROW)].map(([, from, to, was, now]) => `- \`${to}\` במקום \`${from}\`. מחיר: ${now}${now === was ? ' (ללא שינוי)' : `, היום ${was}`}`)),
  ];
  const ready = rows('באותו מחיר');
  const retiring = [...new Set([...section('יוצאים משימוש').matchAll(RETIRING_ROW)].map(([, slug, y, m, d]) => `- \`${slug}\`: עד ${Number(d)}.${Number(m)}.${y}`))];
  const blocks = (
    [
      ['מוכנות לעדכון, באותו מחיר או בזול יותר', ready],
      ['עולות יותר', rows('עולות יותר')],
      ['דורשות קודם התאמה בקוד', rows('דורשות התאמה בקוד')],
      ['מודלים שיוצאים משימוש', retiring],
    ] as const
  ).filter(([, lines]) => lines.length);
  if (!blocks.length) return null;
  const text = [
    '🤖 **מודלי ה-AI: העדכון השבועי**',
    ...blocks.map(([title, lines]) => `**${title}**\n${lines.join('\n')}`),
    'המחירים בדולר למיליון טוקנים (קלט / פלט). שום דבר לא התעדכן לבד.',
  ].join('\n\n');
  const buttons: CeoButton[][] = [[{ text: 'לפרטים המלאים', data: '', url: issueUrl }]];
  if (ready.length) buttons.unshift([{ text: 'לפתיחת העדכון', data: '', url: MODEL_COMPARE_URL }]);
  return { text, buttons };
}

async function openModelIssue(fetchImpl: typeof fetch): Promise<ModelIssue | null> {
  const token = process.env.GIDEON_GITHUB_TOKEN?.trim();
  const res = await fetchImpl(`https://api.github.com/repos/${DEV_FORWARD_REPO}/issues?state=open&sort=updated&per_page=100`, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const list = (await res.json()) as ModelIssue[];
  // anyone can open an issue in a public repo → only the one our own workflow wrote
  return list.find((i) => i.user?.login === 'github-actions[bot]' && i.title === MODEL_ISSUE_TITLE && !i.pull_request) ?? null;
}

const MODEL_EVENT = 'model_update_notified';

/** Records this exact message once and returns the row id. Null = already sent, or it cannot be recorded (then it is not sent, so it never repeats every hour). */
async function claimModelMessage(db: SupabaseClient, key: string): Promise<number | null> {
  const first = () => db.from('ceo_audit_log').select('id').eq('event', MODEL_EVENT).eq('tool', key).order('id', { ascending: true }).limit(1);
  const { data: sent, error } = await first();
  if (error || sent?.length) return null;
  const { data: row } = await db.from('ceo_audit_log').insert({ actor: 'cron', event: MODEL_EVENT, tool: key }).select('id').single();
  if (!row) return null;
  const { data: winner } = await first(); // two runs at once: the first row wins
  return winner?.[0]?.id === row.id ? (row.id as number) : null;
}

/** Cron hook (hourly): a new weekly model report → one morning message, through the gated send (Shabbat/quiet/muted topic). */
export async function notifyModelUpdates(db: SupabaseClient, now = new Date(), deps: { fetch?: typeof fetch } = {}): Promise<number> {
  const chats = await morningChats(db, now);
  if (!chats.length) return 0;
  const issue = await openModelIssue(deps.fetch ?? fetch);
  const message = issue && modelUpdatesMessage(issue.body ?? '', issue.html_url);
  if (!message) return 0;
  const id = await claimModelMessage(db, `model_updates:${createHash('sha256').update(message.text).digest('hex').slice(0, 16)}`);
  if (id === null) return 0;
  const ch = createTelegramChannel();
  let sent = 0;
  for (const c of chats) {
    await ch.send(c, message.text, message.buttons, { kind: 'report', topic: 'model_updates' }).then(
      () => { sent += 1; },
      () => undefined,
    );
  }
  // nobody got it → release the claim, the next hour tries again
  if (!sent) await db.from('ceo_audit_log').update({ event: 'model_update_failed' }).eq('id', id);
  return sent;
}
