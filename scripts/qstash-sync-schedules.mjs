#!/usr/bin/env node
/**
 * Sync the declared QStash Schedules (scripts/qstash-schedules.mjs) to the Upstash account.
 *
 *   node scripts/qstash-sync-schedules.mjs                 # dry run (default): prints the plan, changes nothing
 *   node scripts/qstash-sync-schedules.mjs --apply         # creates / updates the declared schedules
 *   node scripts/qstash-sync-schedules.mjs --apply --delete-unmanaged
 *                                                          # also deletes hand-made schedules that hit the same
 *                                                          # route (they would double-fire next to ours)
 *
 * Env: QSTASH_TOKEN (required; for a dry run it is only used to read the current schedules — without it the
 *      plan is printed against an empty account), APP_URL (required with --apply, e.g. https://nurawell.ai),
 *      QSTASH_URL (optional, region base URL; default https://qstash.upstash.io).
 *
 * Idempotent: each schedule has a fixed scheduleId (Upstash-Schedule-Id), so re-running updates in place.
 * Unmanaged schedules (created in the console) whose destination is one of our routes are reported; with
 * --apply they block the run unless --delete-unmanaged is given, so a sync never silently doubles a job.
 */
import { pathToFileURL } from 'node:url';
import { SCHEDULES, qstashCron } from './qstash-schedules.mjs';

const args = new Set(process.argv.slice(2));
const APPLY = args.has('--apply');
const DELETE_UNMANAGED = args.has('--delete-unmanaged');
const QSTASH_BASE = (process.env.QSTASH_URL?.trim() || 'https://qstash.upstash.io').replace(/\/+$/, '');
// The bearer token must only ever go to Upstash over https.
if (!/^https:\/\/[a-z0-9-]+\.upstash\.io$/i.test(QSTASH_BASE)) {
  console.error(`refusing QSTASH_URL (must be https://*.upstash.io): ${QSTASH_BASE}`);
  process.exit(2);
}
const TOKEN = process.env.QSTASH_TOKEN?.trim() || '';

export function normalizeAppUrl(raw) {
  const v = (raw ?? '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v)) return null;
  return v;
}

/** route identity of a destination, independent of host: path + sorted query */
export function routeKey(destination) {
  try {
    const u = new URL(destination);
    const q = [...u.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&');
    return `${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch {
    return destination;
  }
}

/**
 * Pure planner: declared × existing → actions.
 * existing: [{ scheduleId, destination, cron, method, isPaused }]
 */
export function planSync(declared, existing, appUrl) {
  const byId = new Map(existing.map((s) => [s.scheduleId, s]));
  const declaredIds = new Set(declared.map((d) => d.scheduleId));
  const declaredRoutes = new Map(declared.map((d) => [routeKey(`${appUrl}${d.path}`), d.scheduleId]));
  const actions = [];
  for (const d of declared) {
    const want = { destination: `${appUrl}${d.path}`, cron: qstashCron(d.cron), method: d.method };
    const have = byId.get(d.scheduleId);
    if (!have) {
      actions.push({ type: 'create', scheduleId: d.scheduleId, want });
      continue;
    }
    const diff = [];
    if (have.destination !== want.destination) diff.push(`destination ${have.destination} → ${want.destination}`);
    if ((have.cron ?? '').trim() !== want.cron) diff.push(`cron ${have.cron} → ${want.cron}`);
    if ((have.method ?? 'POST').toUpperCase() !== want.method) diff.push(`method ${have.method} → ${want.method}`);
    if (have.isPaused) diff.push('paused → resumed');
    actions.push(diff.length ? { type: 'update', scheduleId: d.scheduleId, want, diff } : { type: 'unchanged', scheduleId: d.scheduleId });
  }
  for (const s of existing) {
    if (declaredIds.has(s.scheduleId)) continue;
    const owner = declaredRoutes.get(routeKey(s.destination));
    if (owner) actions.push({ type: 'unmanaged-duplicate', scheduleId: s.scheduleId, destination: s.destination, cron: s.cron, replacedBy: owner });
  }
  return actions;
}

async function qstash(method, path, headers = {}) {
  const res = await fetch(`${QSTASH_BASE}${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, ...headers } });
  const text = await res.text();
  if (!res.ok) throw new Error(`QStash ${method} ${path.split('?')[0]} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function listSchedules() {
  if (!TOKEN) return [];
  const rows = await qstash('GET', '/v2/schedules');
  return (Array.isArray(rows) ? rows : []).map((s) => ({
    scheduleId: s.scheduleId,
    destination: s.destination,
    cron: s.cron,
    method: s.method,
    isPaused: Boolean(s.isPaused),
  }));
}

async function upsertSchedule(a) {
  await qstash('POST', `/v2/schedules/${a.want.destination}`, {
    'Upstash-Cron': a.want.cron,
    'Upstash-Method': a.want.method,
    'Upstash-Schedule-Id': a.scheduleId,
    'Upstash-Retries': '2',
  });
  if (a.type === 'update' && a.diff.includes('paused → resumed')) {
    await qstash('PATCH', `/v2/schedules/${encodeURIComponent(a.scheduleId)}/resume`);
  }
}

function printPlan(actions, appUrl) {
  console.log(`QStash schedules — ${APPLY ? 'APPLY' : 'dry run'} (app ${appUrl})`);
  for (const a of actions) {
    if (a.type === 'create') console.log(`  + create   ${a.scheduleId}  ${a.want.cron}  ${a.want.method} ${a.want.destination}`);
    else if (a.type === 'update') console.log(`  ~ update   ${a.scheduleId}\n      ${a.diff.join('\n      ')}`);
    else if (a.type === 'unchanged') console.log(`  = ok       ${a.scheduleId}`);
    else console.log(`  ! unmanaged ${a.scheduleId}  ${a.cron}  ${a.destination}  (duplicates ${a.replacedBy})`);
  }
}

async function main() {
  const appUrl = normalizeAppUrl(process.env.APP_URL) ?? (APPLY ? null : 'https://<APP_URL>');
  if (APPLY && (!TOKEN || !appUrl)) {
    console.error('--apply needs QSTASH_TOKEN and APP_URL (https://host, no path).');
    process.exit(2);
  }
  if (!TOKEN) console.warn('(no QSTASH_TOKEN: planning against an empty account)');
  const existing = await listSchedules();
  const actions = planSync(SCHEDULES, existing, appUrl);
  printPlan(actions, appUrl);

  if (!APPLY) {
    console.log('\nDry run only. Re-run with --apply to change the account.');
    return;
  }
  const unmanaged = actions.filter((a) => a.type === 'unmanaged-duplicate');
  if (unmanaged.length > 0 && !DELETE_UNMANAGED) {
    console.error(`\n${unmanaged.length} hand-made schedule(s) hit the same routes. Re-run with --delete-unmanaged to replace them, or delete them in the console.`);
    process.exit(3);
  }
  for (const a of actions) {
    if (a.type === 'create' || a.type === 'update') await upsertSchedule(a);
  }
  for (const a of unmanaged) await qstash('DELETE', `/v2/schedules/${encodeURIComponent(a.scheduleId)}`);
  console.log('\nApplied.');
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
