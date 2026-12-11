import { describe, expect, it } from 'vitest';
import {
  claimedIdList,
  failedReminderPatch,
  orderClaimedReminders,
  REMINDER_MAX_ATTEMPTS,
} from '../lib/ai/almog-commitments/drain-reminders';

describe('reminder claim helpers', () => {
  it('reads the RPC result (setof {id}) and ignores junk', () => {
    expect(claimedIdList([{ id: 'a' }, { id: 'b' }, 'c', null, { id: 3 }])).toEqual(['a', 'b', 'c']);
    expect(claimedIdList(null)).toEqual([]);
  });
  it('sends claimed rows oldest fire_at first (RETURNING has no order)', () => {
    const rows = [
      { id: 'z', fire_at: '2026-12-01T10:00:00Z' },
      { id: 'a', fire_at: '2026-12-01T09:00:00Z' },
      { id: 'b', fire_at: '2026-12-01T10:00:00Z' },
    ];
    expect(orderClaimedReminders(rows).map((r) => r.id)).toEqual(['a', 'b', 'z']);
  });
  it('releases a failed send back to pending until the attempt cap, then marks it failed', () => {
    expect(failedReminderPatch(1)).toEqual({ status: 'pending', claimed_at: null });
    expect(failedReminderPatch(REMINDER_MAX_ATTEMPTS - 1).status).toBe('pending');
    expect(failedReminderPatch(REMINDER_MAX_ATTEMPTS).status).toBe('failed');
  });
});
