import { describe, expect, it, vi } from 'vitest';
import { FOREIGN_SCRIPT_ERROR, aiErrorHebrew, withHebrewRetry } from '@/lib/text/ai-hebrew';
import { readNdjson } from '@/lib/text/ndjson';

const isHebrew = (s: string) => /[\u0590-\u05FF]/.test(s) && !/[a-z]{4}/i.test(s);

describe('withHebrewRetry', () => {
  it('returns a clean answer without a second call', async () => {
    const run = vi.fn(async () => 'שלום');
    expect(await withHebrewRetry(run, (v) => v)).toBe('שלום');
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('asks again once, with a hint, when Arabic slipped in', async () => {
    const run = vi.fn(async (hint: string) => (hint ? 'לא רואים' : 'לא ظاهر לך'));
    expect(await withHebrewRetry(run, (v) => v)).toBe('לא רואים');
    expect(run).toHaveBeenCalledTimes(2);
  });
  it('gives a Hebrew error when the retry is bad too, and never retries without time', async () => {
    const run = vi.fn(async () => 'привет');
    await expect(withHebrewRetry(run, (v) => v)).rejects.toThrow(FOREIGN_SCRIPT_ERROR);
    expect(run).toHaveBeenCalledTimes(2);
    run.mockClear();
    await expect(withHebrewRetry(run, (v) => v, () => false)).rejects.toThrow(FOREIGN_SCRIPT_ERROR);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('checks only the written text, so a foreign source title passes', async () => {
    const v = { title: '日本の研究', summary: 'סיכום' };
    expect(await withHebrewRetry(async () => v, (r) => r.summary)).toBe(v);
  });
});

describe('aiErrorHebrew', () => {
  it('never shows raw English or JSON', () => {
    const syntax = (() => { try { JSON.parse('{'); } catch (e) { return e; } })();
    const zodLike = Object.assign(new Error('[{"code":"too_big","message":"עד 3"}]'), { name: 'ZodError' });
    for (const e of [syntax, zodLike, new Error('Request timed out.'), new TypeError('fetch failed'), 'x', undefined]) {
      expect(isHebrew(aiErrorHebrew(e)), String(e)).toBe(true);
    }
    expect(aiErrorHebrew(new Error('Request timed out.'))).toContain('בזמן');
  });
  it('keeps our own Hebrew message', () => expect(aiErrorHebrew(new Error('חסר מפתח'))).toBe('חסר מפתח'));
});

describe('readNdjson', () => {
  it('handles split chunks, a broken line and a last line without newline', async () => {
    const bytes = new TextEncoder().encode('{"a":"שלום"}\nnot json\n{"a":2}');
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3));
        c.close();
      },
    });
    const got: unknown[] = [];
    await readNdjson(body, (e) => got.push(e));
    expect(got).toEqual([{ a: 'שלום' }, { a: 2 }]);
  });
});
