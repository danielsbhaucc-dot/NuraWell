import { describe, expect, it } from 'vitest';
import { almogAgentTickKey } from '@/lib/notifications/almog-agent-kick';

describe('almog agent cycle kick (rides the 30-min onboarding-check-ins tick)', () => {
  it('owns the :30 half-hour of 10 / 15 / 18 Israel time', () => {
    expect(almogAgentTickKey(new Date('2026-12-20T08:30:05Z'))).toBe('2026-12-20-10'); // 10:30 IST
    expect(almogAgentTickKey(new Date('2026-12-20T13:31:00Z'))).toBe('2026-12-20-15');
    expect(almogAgentTickKey(new Date('2026-12-20T16:59:00Z'))).toBe('2026-12-20-18');
  });
  it('does not fire on the :00 tick or other hours', () => {
    expect(almogAgentTickKey(new Date('2026-12-20T08:00:05Z'))).toBeNull(); // 10:00
    expect(almogAgentTickKey(new Date('2026-12-20T09:30:00Z'))).toBeNull(); // 11:30
    expect(almogAgentTickKey(new Date('2026-12-20T22:30:00Z'))).toBeNull(); // 00:30
  });
  it('follows DST (summer 10:30 IDT = 07:30 UTC)', () => {
    expect(almogAgentTickKey(new Date('2026-07-01T07:30:00Z'))).toBe('2026-07-01-10');
    expect(almogAgentTickKey(new Date('2026-07-01T08:30:00Z'))).toBeNull();
  });
});
