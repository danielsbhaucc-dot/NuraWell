import { describe, expect, it } from 'vitest';
import { isNotifyQuietTime } from '../lib/notifications/notify-recipients';

describe('isNotifyQuietTime (Israel time, DST-safe)', () => {
  it('is quiet at night, 22:00–07:00', () => {
    expect(isNotifyQuietTime(new Date('2026-07-01T19:30:00Z'))).toBe(true); // 22:30 IDT
    expect(isNotifyQuietTime(new Date('2026-07-01T02:00:00Z'))).toBe(true); // 05:00 IDT (old master slot)
    expect(isNotifyQuietTime(new Date('2026-12-01T04:30:00Z'))).toBe(true); // 06:30 IST
  });
  it('is open during the day, including the 08:00 and 20:00 habit slots', () => {
    expect(isNotifyQuietTime(new Date('2026-07-01T05:00:00Z'))).toBe(false); // 08:00 IDT
    expect(isNotifyQuietTime(new Date('2026-12-01T18:00:00Z'))).toBe(false); // 20:00 IST
    expect(isNotifyQuietTime(new Date('2026-12-04T11:00:00Z'))).toBe(false); // Friday 13:00 — Shabbat is not a default quiet window
  });
});
