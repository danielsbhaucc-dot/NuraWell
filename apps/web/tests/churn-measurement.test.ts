import { describe, expect, it } from 'vitest';
import { churnTouchLabel, parseChurnReport, pct } from '../lib/admin/churn-measurement';
import { churnTouchCode } from '../lib/churn/log-touch';
import { updateEngagementStatuses } from '../lib/churn/update-engagement-status';

describe('churn measurement', () => {
  it('builds touch codes that the 000279 CHECK accepts, and nothing for none/garbage', () => {
    expect(churnTouchCode('move', 'open_door')).toBe('move:open_door');
    expect(churnTouchCode('passive', 'soft')).toBe('passive:soft');
    expect(churnTouchCode('move', 'none')).toBeNull();
    expect(churnTouchCode('move', 'DROP TABLE x')).toBeNull();
    expect(churnTouchCode('move', undefined)).toBeNull();
  });

  it('parses the report defensively and formats rates', () => {
    const r = parseChurnReport({
      by_touch: [{ touch: 'move:open_door', sent: '5', matured_3d: 4, returned_3d: 1, matured_7d: 0, returned_7d: 0 }],
      reactivation: { went_inactive: 10, reactivated: 3, reactivated_7d: 2, by_status: { at_risk: { went: 6, back: 2 } } },
      survey: null,
      status_now: { active: 7, churned: -1 },
    });
    expect(r.by_touch[0]!.sent).toBe(5);
    expect(r.survey).toEqual({ sent: 0, answered: 0, by_reason: {} });
    expect(r.status_now.churned).toBe(0);
    expect(pct(1, 4)).toBe('25%');
    expect(pct(0, 0)).toBe('—');
    expect(churnTouchLabel('move:open_door')).toContain('דלת פתוחה');
  });

  it('logs each status change to engagement_status_log', async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const admin = {
      from(table: string) {
        return {
          update: () => ({ eq: () => Promise.resolve({ error: null }) }),
          insert: (rows: Array<Record<string, unknown>>) => {
            if (table === 'engagement_status_log') inserted.push(...rows);
            return Promise.resolve({ error: null });
          },
        };
      },
    };
    const now = new Date('2026-12-19T10:00:00Z');
    const res = await updateEngagementStatuses(admin, {
      profileRows: [
        { id: 'a', engagement_status: 'active', ai_context: { reengagement: { sent_moves: ['open_door'] } } },
        { id: 'b', engagement_status: 'at_risk', ai_context: {} },
      ],
      lastActiveByUser: new Map([
        ['a', '2026-12-14T10:00:00Z'],
        ['b', '2026-12-19T09:00:00Z'],
      ]),
      now,
    });
    expect(res.logged).toBe(2);
    expect(inserted).toEqual([
      expect.objectContaining({ user_id: 'a', from_status: 'active', to_status: 'at_risk', days_inactive: 5, last_move: 'open_door' }),
      expect.objectContaining({ user_id: 'b', from_status: 'at_risk', to_status: 'active', days_inactive: 0 }),
    ]);
  });
});
