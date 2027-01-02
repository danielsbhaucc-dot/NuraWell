import { describe, expect, it } from 'vitest';
import { loadNotifySafety, notifySafetyPromptBlock, notifySafetyViolation } from '../lib/notifications/notify-safety';
import { buildCronOpsNotification } from '../lib/ai/cron-ops-action';

describe('notification safety screening', () => {
  const fluid = { noWeight: false, fluidRestriction: true };
  const noWeight = { noWeight: true, fluidRestriction: false };

  it('flags drinking advice under a fluid restriction and weight talk under no-weight', () => {
    expect(notifySafetyViolation('כוס מים אחת עכשיו, רק זה 💧', fluid)).toBe('fluid');
    expect(notifySafetyViolation('איך הולך עם שתיית המים?', fluid)).toBe('fluid');
    expect(notifySafetyViolation('עוד צעד קטן לירידה במשקל', noWeight)).toBe('weight');
    expect(notifySafetyViolation('איך עבר היום? אני כאן', fluid)).toBeNull();
    expect(notifySafetyViolation('כוס מים אחת עכשיו', { noWeight: false, fluidRestriction: false })).toBeNull();
  });

  it('builds a prompt block only when a flag is set', () => {
    expect(notifySafetyPromptBlock({ noWeight: false, fluidRestriction: false })).toBeNull();
    expect(notifySafetyPromptBlock(fluid)).toContain('הגבלת נוזלים');
  });

  it('fails closed when the profile cannot be read', async () => {
    const admin = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'x' } }) }) }) }) };
    expect(await loadNotifySafety(admin as never, 'u1')).toEqual({ noWeight: true, fluidRestriction: true });
    expect(await loadNotifySafety(admin as never, null)).toEqual({ noWeight: false, fluidRestriction: false });
  });

  it('fixed templates never suggest water under a fluid restriction, and use neutral wording', () => {
    for (const [action, reason] of [
      ['crisis_reconnect', 'crisis_long_absence'],
      ['micro_win', 'habit_gap_water'],
      ['micro_win', 'ghosting_unanswered'],
      ['micro_win', 'needs_small_win'],
    ] as const) {
      const d = buildCronOpsNotification(action, 'דנה כהן', 3, reason, 9, { fluidRestriction: true });
      expect(d, `${action}/${reason}`).not.toBeNull();
      expect(notifySafetyViolation(d!.body, fluid), `${action}/${reason}: ${d!.body}`).toBeNull();
      expect(d!.body).not.toMatch(/אתה|בוא |ענית|היית|ספר לי/);
    }
  });
});
