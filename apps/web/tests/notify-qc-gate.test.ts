import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { qcNotifyText, passesGateNoWorse } from '../lib/notifications/notify-qc';
import { applyAutoFixRulesSafely, type StyleRule } from '../lib/notifications/quality-learning';

const rule = (part: Partial<StyleRule>): StyleRule => ({ id: 1, avoid: 'x', prefer: '', category: 'unnatural', hits: 5, active: true, auto_fix: true, ...part });

const fakeEditor = (fixed: string): typeof fetch =>
  (() =>
    Promise.resolve(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ok: false, fixed }) } }] }), { status: 200 })
    )) as typeof fetch;

describe('notification QC: an edit never gets past the deterministic gate', () => {
  const prevKey = process.env.OPENROUTER_API_KEY;
  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = 'test-key';
  });
  afterEach(() => {
    process.env.OPENROUTER_API_KEY = prevKey;
  });

  const original = 'דנה, איך עבר עלייך היום? אני פה אם בא לך לספר לי משהו קטן.';

  it('rejects an edit that makes Almog speak in the feminine', async () => {
    const result = await qcNotifyText(original, {
      firstName: 'דנה',
      gender: 'female',
      fetchImpl: fakeEditor('[NAME], איך עבר עלייך היום? אני מבינה אותך, ספרי לי משהו קטן.'),
    });
    expect(result.status).toBe('rejected');
    expect(result.text).toBe(original);
  });

  it('rejects an edit that leaves an unresolved placeholder', async () => {
    const result = await qcNotifyText(original, {
      firstName: 'דנה',
      gender: 'female',
      fetchImpl: fakeEditor('[NAME], איך עבר עלייך היום? אני פה אם בא לך לספר על [TASK] הקטן.'),
    });
    expect(result.status).toBe('rejected');
  });

  it('accepts a clean edit', async () => {
    const result = await qcNotifyText(original, {
      firstName: 'דנה',
      gender: 'female',
      fetchImpl: fakeEditor('[NAME], איך עבר עלייך היום? אני כאן אם בא לך לספר לי משהו קטן.'),
    });
    expect(result.status).toBe('edited');
    expect(result.text.startsWith('דנה,')).toBe(true);
  });

  it('passesGateNoWorse allows a failure the original already had', () => {
    expect(passesGateNoWorse('קצר', 'קצר', {})).toBe(true);
    expect(passesGateNoWorse(original, `אני מבינה, ${original}`, {})).toBe(false);
  });
});

describe('learned auto-fix rules', () => {
  it('skips a rule whose replacement breaks the gate and keeps the good ones', () => {
    const text = 'וואלה, איך הולך עם שתי כוסות המים היום? אני כאן איתך.';
    const result = applyAutoFixRulesSafely(text, [
      rule({ id: 1, avoid: 'אני כאן איתך', prefer: 'אני מבינה אותך' }),
      rule({ id: 2, avoid: 'איך הולך', prefer: 'איך זה הולך' }),
    ]);
    expect(result.text).toBe('וואלה, איך זה הולך עם שתי כוסות המים היום? אני כאן איתך.');
    expect(result.applied.map((item) => item.id)).toEqual([2]);
    expect(result.skipped.map((item) => item.id)).toEqual([1]);
  });
});
