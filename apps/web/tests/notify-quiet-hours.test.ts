import { describe, expect, it } from 'vitest';
import { isNotifyCalendarQuiet, isNotifyNightTime, isNotifyQuietTime, notifyQuietReason } from '../lib/notifications/notify-recipients';
import { calendarQuietReason, israelWallTimeToDate, isQuietWindow, nextIsraelHour } from '../lib/time/hebrew-calendar';

describe('isNotifyQuietTime (Israel time, DST-safe)', () => {
  it('is quiet at night, 22:00–07:00', () => {
    expect(isNotifyQuietTime(new Date('2026-07-01T19:30:00Z'))).toBe(true); // Wed 22:30 IDT
    expect(isNotifyQuietTime(new Date('2026-07-01T02:00:00Z'))).toBe(true); // Wed 05:00 IDT (old master slot)
    expect(isNotifyQuietTime(new Date('2026-12-01T04:30:00Z'))).toBe(true); // Tue 06:30 IST
    expect(notifyQuietReason(new Date('2026-07-01T19:30:00Z'))).toBe('night');
  });
  it('is open on a weekday, including the 08:00 and 20:00 habit slots', () => {
    expect(isNotifyQuietTime(new Date('2026-07-01T05:00:00Z'))).toBe(false); // Wed 08:00 IDT
    expect(isNotifyQuietTime(new Date('2026-12-01T18:00:00Z'))).toBe(false); // Tue 20:00 IST
    expect(isNotifyQuietTime(new Date('2026-12-03T07:00:00Z'))).toBe(false); // Thu 09:00 IST
  });
  it('keeps the 07:00 night edge (not isQuietWindow 09:00)', () => {
    expect(isNotifyNightTime(new Date('2026-12-01T05:30:00Z'))).toBe(false); // 07:30 IST
    expect(isNotifyQuietTime(new Date('2026-12-01T05:30:00Z'))).toBe(false);
  });
});

describe('Shabbat / holiday quiet for system-initiated nudges', () => {
  it('Friday 13:00 is quiet (Shabbat eve from 12:00)', () => {
    expect(isNotifyQuietTime(new Date('2026-12-04T11:00:00Z'))).toBe(true); // Fri 13:00 IST
    expect(notifyQuietReason(new Date('2026-12-04T11:00:00Z'))).toBe('shabbat_eve');
  });
  it('Friday 11:00 is still open', () => {
    expect(isNotifyQuietTime(new Date('2026-12-04T09:00:00Z'))).toBe(false); // Fri 11:00 IST
  });
  it('Saturday afternoon and Saturday night are quiet, Sunday morning is open', () => {
    expect(notifyQuietReason(new Date('2026-12-05T12:00:00Z'))).toBe('shabbat'); // Sat 14:00
    expect(notifyQuietReason(new Date('2026-12-05T18:30:00Z'))).toBe('motzei_shabbat'); // Sat 20:30
    expect(isNotifyQuietTime(new Date('2026-12-06T06:00:00Z'))).toBe(false); // Sun 08:00
  });
  it('summer Shabbat (IDT) is quiet too', () => {
    expect(notifyQuietReason(new Date('2026-07-03T10:00:00Z'))).toBe('shabbat_eve'); // Fri 13:00 IDT
  });
  it('full holiday, holiday eve and memorial day are quiet', () => {
    expect(calendarQuietReason(new Date('2026-05-22T07:00:00Z'))).toBe('holiday'); // Shavuot (Fri 22 May 2026) 10:00
    expect(calendarQuietReason(new Date('2026-05-21T07:00:00Z'))).toBe('holiday_eve'); // erev Shavuot, Thu
    expect(calendarQuietReason(new Date('2026-04-21T08:00:00Z'))).toBe('memorial'); // Yom HaZikaron 5786, Tue
  });
  it('agrees with isQuietWindow during the day', () => {
    for (const iso of ['2026-12-04T11:00:00Z', '2026-12-05T12:00:00Z', '2026-05-22T07:00:00Z', '2026-12-03T09:00:00Z']) {
      const d = new Date(iso);
      expect(calendarQuietReason(d) != null, iso).toBe(isQuietWindow(d).quiet);
    }
  });
});

describe('nextIsraelHour / israelWallTimeToDate (DST-correct)', () => {
  it('winter (IST, +02:00): 09:00 Israel = 07:00Z', () => {
    expect(israelWallTimeToDate('2026-12-06', 9).toISOString()).toBe('2026-12-06T07:00:00.000Z');
    expect(nextIsraelHour(new Date('2026-12-06T04:00:00Z'), 9).toISOString()).toBe('2026-12-06T07:00:00.000Z');
  });
  it('summer (IDT, +03:00): 09:00 Israel = 06:00Z', () => {
    expect(israelWallTimeToDate('2026-07-05', 9).toISOString()).toBe('2026-07-05T06:00:00.000Z');
  });
  it('rolls to tomorrow when the hour has passed', () => {
    expect(nextIsraelHour(new Date('2026-12-06T10:00:00Z'), 9).toISOString()).toBe('2026-12-07T07:00:00.000Z');
  });
  it('across the autumn DST switch (25 Oct 2026, IDT → IST)', () => {
    // Sat 24 Oct 10:00 IDT → next 09:00 is Sun 25 Oct 09:00 IST = 07:00Z
    expect(nextIsraelHour(new Date('2026-10-24T07:00:00Z'), 9).toISOString()).toBe('2026-10-25T07:00:00.000Z');
  });
  it('across the spring DST switch (27 Mar 2026, IST → IDT)', () => {
    // Thu 26 Mar 12:00 IST → next 09:00 is Fri 27 Mar 09:00 IDT = 06:00Z
    expect(nextIsraelHour(new Date('2026-03-26T10:00:00Z'), 9).toISOString()).toBe('2026-03-27T06:00:00.000Z');
  });
});

describe('calendar-only quiet (fixed habit-checkpoint slots)', () => {
  it('is quiet on Shabbat midday but not on a plain weekday morning or a weekday night', () => {
    expect(isNotifyCalendarQuiet(new Date('2026-12-19T11:00:00Z'))).toBe(true); // Saturday 13:00 Israel
    expect(isNotifyCalendarQuiet(new Date('2026-12-16T06:00:00Z'))).toBe(false); // Wednesday 08:00
    expect(isNotifyCalendarQuiet(new Date('2026-12-16T21:30:00Z'))).toBe(false); // Wednesday 23:30: night is not "calendar"
  });
});
