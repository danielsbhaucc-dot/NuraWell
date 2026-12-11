/**
 * Which personal check-in slots belong to THIS cron tick.
 *
 * The cron runs every `tickMinutes` (30). isCheckInDueNow(time, now, 30) used ±30 minutes, so a slot was "due"
 * on three consecutive ticks (07:45 → 07:30, 08:00 and even 07:00/08:30 edges) and only the DB dedupe stopped
 * the extra sends — after the LLM had already been paid for. Here each slot maps to exactly one tick: the
 * half-open window [now − tick/2, now + tick/2).
 */
function israelMinutes(now: Date): number {
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

function parseHHMM(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

export function isCheckInDueInTick(checkInTime: string, now: Date, tickMinutes = 30): boolean {
  const slot = parseHHMM(checkInTime);
  if (slot == null) return false;
  const tick = Math.max(1, tickMinutes);
  const half = tick / 2;
  // snap to the scheduled tick (QStash may fire a minute or two late: 08:01 is still the 08:00 tick)
  const tickAt = Math.round(israelMinutes(now) / tick) * tick;
  // signed distance slot − tick on the 24h circle, in [−720, 720)
  let d = (slot - tickAt) % 1440;
  if (d < -720) d += 1440;
  if (d >= 720) d -= 1440;
  return d >= -half && d < half;
}

/** One workflow run per user × Israel day × slot index: overlapping ticks / manual re-runs collapse. */
export function checkInWorkflowRunId(userId: string, checkpointDate: string, checkInIndex: number): string {
  return `checkin-${userId.replace(/[^a-zA-Z0-9_-]/g, '')}-${checkpointDate}-${checkInIndex}`;
}

/** Idempotency key of the check-in notification and of its pre-LLM claim. */
export function checkInIdempotencyKey(checkpointDate: string, checkInIndex: number): string {
  return `checkin:${checkpointDate}:${checkInIndex}`;
}
