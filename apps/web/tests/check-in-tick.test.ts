import { describe, expect, it } from 'vitest';
import { checkInIdempotencyKey, checkInWorkflowRunId, isCheckInDueInTick } from '../lib/notifications/check-in-tick';

/** Israel wall time in winter (IST, UTC+2) */
const ist = (hhmm: string) => new Date(`2026-12-03T${hhmm}:00+02:00`);
const TICKS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

describe('isCheckInDueInTick (30-minute tick)', () => {
  it('each slot is due on exactly one tick of the day', () => {
    for (const slot of ['07:45', '08:00', '08:14', '08:15', '12:29', '12:30', '21:59', '23:50', '00:05']) {
      const due = TICKS.filter((t) => isCheckInDueInTick(slot, ist(t), 30));
      expect(due, slot).toHaveLength(1);
    }
  });
  it('maps 07:45 to the 08:00 tick (half-open ±15)', () => {
    expect(isCheckInDueInTick('07:45', ist('07:30'))).toBe(false);
    expect(isCheckInDueInTick('07:45', ist('08:00'))).toBe(true);
    expect(isCheckInDueInTick('08:14', ist('08:00'))).toBe(true);
    expect(isCheckInDueInTick('08:15', ist('08:00'))).toBe(false);
    expect(isCheckInDueInTick('08:15', ist('08:30'))).toBe(true);
  });
  it('a tick delivered a few minutes late still covers its own slots', () => {
    expect(isCheckInDueInTick('07:45', ist('08:02'))).toBe(true);
    expect(isCheckInDueInTick('07:45', ist('07:32'))).toBe(false);
  });
  it('wraps around midnight', () => {
    expect(isCheckInDueInTick('23:50', ist('00:00'))).toBe(true);
    expect(isCheckInDueInTick('00:10', ist('00:00'))).toBe(true);
  });
  it('rejects malformed times', () => {
    expect(isCheckInDueInTick('25:00', ist('01:00'))).toBe(false);
    expect(isCheckInDueInTick('soon', ist('01:00'))).toBe(false);
  });
});

describe('deterministic ids', () => {
  it('one workflow run and one claim per user × day × slot', () => {
    expect(checkInWorkflowRunId('u-1', '2026-12-03', 2)).toBe('checkin-u-1-2026-12-03-2');
    expect(checkInIdempotencyKey('2026-12-03', 2)).toBe('checkin:2026-12-03:2');
  });
});
