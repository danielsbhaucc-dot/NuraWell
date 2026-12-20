/**
 * The ONE list of Upstash QStash Schedules that drive NuraWell's proactive jobs.
 * Synced to the QStash account by scripts/qstash-sync-schedules.mjs (dry-run by default).
 *
 *  - scheduleId: stable id we own → the sync is an idempotent upsert (Upstash-Schedule-Id).
 *  - path:       appended to APP_URL. Query params are part of the destination.
 *  - cron:       Israel wall-clock time (sent as `CRON_TZ=Asia/Jerusalem <cron>`), so DST needs no edits.
 *  - heartbeat:  the cron_runs job key the route records (lib/notifications/cron-heartbeat.ts) and the
 *                interval (minutes) the overdue check expects — keep in step with CRON_HEARTBEAT_JOBS.
 *
 * Changing a time here + `--apply` is the whole deploy of a schedule change. Do not edit them in the console.
 */
export const CRON_TZ = 'Asia/Jerusalem';

/** @type {ReadonlyArray<{ scheduleId: string; path: string; cron: string; method: 'POST'; heartbeat: string; intervalMinutes: number; note: string }>} */
export const SCHEDULES = Object.freeze([
  {
    scheduleId: 'nurawell-master-daily',
    path: '/api/v1/ai/cron/master',
    // 09:00, not 05:00: at 05:00 the 22:00–07:00 quiet hours blocked every celebration / churn nudge
    cron: '0 9 * * *',
    method: 'POST',
    heartbeat: 'master',
    intervalMinutes: 1440,
    note: 'cron_ops celebrations + churn nudges, kickoff watchdog, journey companion, maintenance',
  },
  {
    scheduleId: 'nurawell-habit-checkpoints-morning',
    path: '/api/v1/ai/cron/habit-checkpoints?slot=morning',
    cron: '0 8 * * *',
    method: 'POST',
    heartbeat: 'habit-checkpoints:morning',
    intervalMinutes: 1440,
    note: 'fixed 08:00 task reminders',
  },
  {
    scheduleId: 'nurawell-habit-checkpoints-midday',
    path: '/api/v1/ai/cron/habit-checkpoints?slot=midday',
    cron: '0 13 * * *',
    method: 'POST',
    heartbeat: 'habit-checkpoints:midday',
    intervalMinutes: 1440,
    note: 'fixed 13:00 task reminders',
  },
  {
    scheduleId: 'nurawell-habit-checkpoints-evening',
    path: '/api/v1/ai/cron/habit-checkpoints?slot=evening',
    cron: '0 20 * * *',
    method: 'POST',
    heartbeat: 'habit-checkpoints:evening',
    intervalMinutes: 1440,
    note: 'fixed 20:00 task reminders',
  },
  {
    scheduleId: 'nurawell-onboarding-check-ins',
    path: '/api/v1/ai/cron/onboarding-check-ins',
    // the job's window_minutes (30) must equal this tick: each personal check-in slot belongs to one tick
    cron: '0,30 * * * *',
    method: 'POST',
    heartbeat: 'onboarding-check-ins',
    intervalMinutes: 30,
    note: 'personal check-ins + Almog reminders drain + orchestrator + challenge + Almog agent cycle kick (10:30/15:30/18:30)',
  },
  {
    scheduleId: 'nurawell-passive-presence',
    path: '/api/v1/ai/cron/passive-presence',
    cron: '0 13 * * *',
    method: 'POST',
    heartbeat: 'passive-presence',
    intervalMinutes: 1440,
    note: 'churned users: at most one passive touch per 7 days (CHURN_PASSIVE_PRESENCE_ENABLED=1)',
  },
  {
    scheduleId: 'nurawell-almog-agent',
    path: '/api/v1/ai/cron/almog-agent',
    cron: '30 10,15,18 * * *',
    method: 'POST',
    heartbeat: 'almog-agent',
    intervalMinutes: 1440,
    note: 'Almog agent brain: per-user whole-state decision → autonomous actions (undoable) + proactive message',
  },
]);

/** QStash cron string with the timezone prefix. */
export function qstashCron(cron) {
  return `CRON_TZ=${CRON_TZ} ${cron}`;
}
