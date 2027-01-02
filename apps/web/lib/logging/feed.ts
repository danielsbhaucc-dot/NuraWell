/** Server side of the Ops logs screens (activity feed + grouped errors). Everything returned here is redacted. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { groupIssues, type Issue, type IssueStatus } from './errors';
import { detectAnomalies, explain, groupStories, summarize, type Anomaly, type Explained, type Story, type Summary } from './insights';
import { knownPlaces, loadErrors, loadEvents } from './load';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Window shown → the period just before it that "usual" is measured on. */
const RANGES = { '1h': [HOUR, DAY], '24h': [DAY, 7 * DAY], '7d': [7 * DAY, 30 * DAY], '30d': [30 * DAY, 30 * DAY] } as const;
export type LogRange = keyof typeof RANGES;
export const isLogRange = (v: string): v is LogRange => Object.keys(RANGES).includes(v);

const LIMIT = 1000;

export type LogFeed = { events: Explained[]; stories: Story[]; anomalies: Anomaly[]; summary: Summary; nextBefore: string | null };

export async function buildFeed(db: SupabaseClient, range: LogRange, before?: string, now = Date.now()): Promise<LogFeed> {
  const [windowMs, baseMs] = RANGES[range];
  const since = new Date(now - windowMs).toISOString();
  const [raw, base, places] = await Promise.all([
    loadEvents(db, since, before, LIMIT),
    loadEvents(db, new Date(now - windowMs - baseMs).toISOString(), since, LIMIT),
    knownPlaces(db, new Date(now - DAY).toISOString()),
  ]);
  const events = raw.map(explain);
  return {
    events,
    stories: groupStories(events),
    anomalies: detectAnomalies(events, places, now),
    summary: summarize(events, base.map(explain)),
    nextBefore: events.length >= LIMIT ? events[events.length - 1].at : null,
  };
}

export async function listIssues(db: SupabaseClient): Promise<Issue[]> {
  const { rows, states } = await loadErrors(db);
  return groupIssues(rows, states);
}

async function saveState(db: SupabaseClient, row: { fingerprint: string; status: IssueStatus; forward_id?: string }): Promise<void> {
  const { error } = await db.from('error_issue_state').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'fingerprint' });
  if (error) throw new Error(error.message);
}

export const setIssueStatus = (db: SupabaseClient, fp: string, status: IssueStatus) => saveState(db, { fingerprint: fp, status });

/** Queue one error group for the developer team lead (existing Gideon pipeline, deduped there). null = no such error this week. */
export async function forwardIssue(db: SupabaseClient, fp: string): Promise<{ already: boolean } | null> {
  const issue = (await listIssues(db)).find((i) => i.fingerprint === fp);
  if (!issue) return null;
  const { autoForward } = await import('@/lib/module-api/gideon/lib-ceo-dev-forward');
  const sent = await autoForward(db, {
    // The fingerprint keeps two different errors from the same source apart in the dedupe key.
    title: `שגיאה ב-${issue.source.slice(0, 80)} (${fp})`,
    problem_he: `${issue.cause} ${issue.impact}`,
    problem_en: `Recurring error in ${issue.source}: ${issue.sample}`,
    evidence: `${issue.count} events, ${issue.users} users in 7 days. First ${issue.firstSeen}, last ${issue.lastSeen}. Severity ${issue.severity}/10.`,
    suggested_fix: '',
  }, { source: 'ops_errors' });
  if (!sent.deduped) await saveState(db, { fingerprint: fp, status: 'in_progress', forward_id: sent.id });
  return { already: sent.deduped };
}
