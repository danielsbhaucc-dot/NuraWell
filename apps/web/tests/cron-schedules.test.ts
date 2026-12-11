import { describe, expect, it } from 'vitest';
// @ts-expect-error — plain .mjs module outside the TS project
import { CRON_TZ, SCHEDULES, qstashCron } from '../../../scripts/qstash-schedules.mjs';
// @ts-expect-error — plain .mjs module outside the TS project
import { normalizeAppUrl, planSync, routeKey } from '../../../scripts/qstash-sync-schedules.mjs';
import { CRON_HEARTBEAT_JOBS, extractRunCounts, heartbeatJobKey, isRecordableRun, runOk } from '../lib/notifications/cron-heartbeat';
import { isNotifyQuietTime } from '../lib/notifications/notify-recipients';

type Sched = { scheduleId: string; path: string; cron: string; method: string; heartbeat: string; intervalMinutes: number };
const list = SCHEDULES as Sched[];
const APP = 'https://app.example';

describe('declared QStash schedules', () => {
  it('ids, paths and heartbeat keys are unique; every one is POST in Israel time', () => {
    expect(new Set(list.map((s) => s.scheduleId)).size).toBe(list.length);
    expect(new Set(list.map((s) => s.path)).size).toBe(list.length);
    expect(new Set(list.map((s) => s.heartbeat)).size).toBe(list.length);
    for (const s of list) {
      expect(s.method).toBe('POST');
      expect(s.path.startsWith('/api/')).toBe(true);
      expect(s.cron.split(/\s+/)).toHaveLength(5);
    }
    expect(CRON_TZ).toBe('Asia/Jerusalem');
    expect(qstashCron('0 9 * * *')).toBe('CRON_TZ=Asia/Jerusalem 0 9 * * *');
  });
  it('covers the proactive jobs, master moved to 09:00 (outside night quiet hours)', () => {
    const master = list.find((s) => s.path === '/api/v1/ai/cron/master');
    expect(master?.cron).toBe('0 9 * * *');
    // 09:00 Israel on a weekday is not quiet; 05:00 was
    expect(isNotifyQuietTime(new Date('2026-12-02T07:00:00Z'))).toBe(false);
    expect(isNotifyQuietTime(new Date('2026-12-02T03:00:00Z'))).toBe(true);
    for (const p of ['habit-checkpoints?slot=morning', 'habit-checkpoints?slot=midday', 'habit-checkpoints?slot=evening', 'onboarding-check-ins', 'passive-presence'])
      expect(list.some((s) => s.path === `/api/v1/ai/cron/${p}`), p).toBe(true);
  });
  it('heartbeat expectations match the declared schedules', () => {
    expect(Object.keys(CRON_HEARTBEAT_JOBS).sort()).toEqual(list.map((s) => s.heartbeat).sort());
    for (const s of list) expect(CRON_HEARTBEAT_JOBS[s.heartbeat], s.heartbeat).toBe(s.intervalMinutes);
    // the route records exactly the declared key for its destination
    for (const s of list) {
      const job = s.path.replace('/api/v1/ai/cron/', '').split('?')[0];
      expect(heartbeatJobKey(job, `${APP}${s.path}`)).toBe(s.heartbeat);
    }
  });
});

describe('planSync', () => {
  const d = list.slice(0, 2);
  it('creates everything on an empty account', () => {
    expect(planSync(d, [], APP).map((a: { type: string }) => a.type)).toEqual(['create', 'create']);
  });
  it('is idempotent: identical schedules are unchanged', () => {
    const existing = d.map((s) => ({ scheduleId: s.scheduleId, destination: `${APP}${s.path}`, cron: qstashCron(s.cron), method: 'POST', isPaused: false }));
    expect(planSync(d, existing, APP).every((a: { type: string }) => a.type === 'unchanged')).toBe(true);
  });
  it('reports cron / pause drift as an update', () => {
    const existing = [{ scheduleId: d[0].scheduleId, destination: `${APP}${d[0].path}`, cron: 'CRON_TZ=Asia/Jerusalem 0 5 * * *', method: 'POST', isPaused: true }];
    const a = planSync([d[0]], existing, APP)[0];
    expect(a.type).toBe('update');
    expect(a.diff.join(' ')).toMatch(/0 5 \* \* \* → CRON_TZ=Asia\/Jerusalem/);
    expect(a.diff).toContain('paused → resumed');
  });
  it('flags hand-made schedules on the same route (any host / query order) as duplicates', () => {
    const hc = list.find((s) => s.path.includes('slot=morning'))!;
    const existing = [{ scheduleId: 'scd_manual', destination: `https://old.vercel.app${hc.path}`, cron: '0 8 * * *', method: 'POST' }];
    const a = planSync([hc], existing, APP).find((x: { type: string }) => x.type === 'unmanaged-duplicate');
    expect(a?.replacedBy).toBe(hc.scheduleId);
    expect(routeKey('https://a.b/x?b=2&a=1')).toBe(routeKey('https://c.d/x/?a=1&b=2'));
  });
  it('accepts only an https origin as APP_URL', () => {
    expect(normalizeAppUrl('https://nurawell.ai/')).toBe('https://nurawell.ai');
    expect(normalizeAppUrl('http://nurawell.ai')).toBeNull();
    expect(normalizeAppUrl('https://nurawell.ai/app')).toBeNull();
  });
});

describe('cron heartbeat helpers', () => {
  it('keys runs by job + slot/phase', () => {
    expect(heartbeatJobKey('onboarding-check-ins', `${APP}/x?phase=all`)).toBe('onboarding-check-ins');
    expect(heartbeatJobKey('onboarding-check-ins', `${APP}/x?phase=reminders`)).toBe('onboarding-check-ins:reminders');
    expect(heartbeatJobKey('habit-checkpoints', `${APP}/x?slot=<script>`)).toBe('habit-checkpoints');
  });
  it('keeps numeric top-level counts only', () => {
    expect(extractRunCounts({ ok: true, sent: 3, user_id: 'u', errors: ['x'], nested: { a: 1 }, due_now: 7 })).toEqual({ sent: 3, due_now: 7 });
  });
  it('ok = 2xx and not ok:false; auth failures are not runs', () => {
    expect(runOk(200, { ok: true })).toBe(true);
    expect(runOk(200, { ok: false })).toBe(false);
    expect(runOk(500, null)).toBe(false);
    expect(isRecordableRun(401)).toBe(false);
    expect(isRecordableRun(500)).toBe(true);
  });
});
