import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => ({ main: vi.fn(), backup: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/module-api/agent/lib-ai-client', () => ({
  AI_MODELS: { background_groq_strong: 'openai/gpt-oss-120b' },
  openrouter: { chat: { completions: { create: create.main } } },
  groq: { chat: { completions: { create: create.backup } } },
}));

import { fallbackLiveConversationFile } from '@/lib/ai/chat-conversation-file';
import { digestFromUserLines } from '@/lib/ai/chat-sessions/summarize-session';
import { titleFromSummaryFallback } from '@/lib/ai/chat-sessions/session-title';
import { parseInterviewInsights } from '@/lib/challenge/interview-llm';
import { chatJson, ensureMinimums } from '@/lib/admin/journey-agent/fill-core';
import { MODEL_DEFAULTS } from '@/lib/ai/models';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('live conversation file without a model', () => {
  it('keeps the opening and the newest turns when it is full', () => {
    let file: string | null = null;
    for (let i = 1; i <= 30; i += 1) {
      file = fallbackLiveConversationFile({ previousFile: file, userMessage: `הודעה ${i} ${'א'.repeat(200)}`, assistantMessage: `תשובה ${i} ${'ב'.repeat(200)}` });
      expect(file.length).toBeLessThanOrEqual(3200);
      expect(file).toContain(`תשובה ${i} `);
    }
    expect(file).toMatch(/^נפתח:/);
    expect(file).toContain('הודעה 29 ');
    expect(file).not.toContain('הודעה 10 ');
    expect(file!.split('…[קוצר]…').length).toBe(2);
  });
});

describe('session summary without a model', () => {
  const turn = (role: 'user' | 'assistant', content: string) => ({ role, content, created_at: '2026-12-29T08:00:00Z' }) as never;
  it('uses what the user wrote, never a "not available" text', () => {
    const s = digestFromUserLines([turn('user', 'הפסקתי לרוץ בגלל הברך'), turn('assistant', 'מה קרה?'), turn('user', 'כן')], '2026-12-29');
    expect(s).toBe('• [2026-12-29] המשתמש כתב: הפסקתי לרוץ בגלל הברך');
    expect(titleFromSummaryFallback(s)).toBe('הפסקתי לרוץ בגלל הברך');
    expect(digestFromUserLines([], '2026-12-29')).not.toMatch(/לא זמין/);
  });
});

describe('challenge interview insights', () => {
  it('takes only the known fields', () => {
    expect(parseInterviewInsights('\n{"motivation":"אנרגיה","other":"x","core_struggles":3}')).toEqual({ motivation: 'אנרגיה' });
  });
  it('a reply cut in the middle is not saved as raw text', () => {
    expect(parseInterviewInsights('{"motivation":"אנר')).toBeNull();
  });
});

describe('lesson fill model call', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    create.main.mockReset();
    create.backup.mockReset();
  });
  it('the backup gets only the time that is left', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test');
    vi.stubEnv('STEP_AIFILL_MODEL', '');
    vi.useFakeTimers();
    create.main.mockImplementation(async () => {
      vi.advanceTimersByTime(30_000);
      throw new Error('slow');
    });
    create.backup.mockResolvedValue({ choices: [{ message: { content: '{"a":1}' } }] });
    const r = await chatJson('s', 'u', { maxTokens: 10, temperature: 0, timeoutMs: 50_000 });
    expect(r.provider).toBe('groq');
    expect(create.main.mock.calls[0][0].model).toBe(MODEL_DEFAULTS.stepFill.slug);
    expect(create.backup.mock.calls[0][1]).toEqual({ timeout: 20_000, maxRetries: 0 });
  });
  it('no time left: a clear message instead of a call that cannot finish', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test');
    vi.useFakeTimers();
    create.main.mockImplementation(async () => {
      vi.advanceTimersByTime(49_000);
      throw new Error('slow');
    });
    await expect(chatJson('s', 'u', { maxTokens: 10, temperature: 0, timeoutMs: 50_000 })).rejects.toThrow('המודל לא ענה בזמן');
    expect(create.backup).not.toHaveBeenCalled();
  });
});

describe('every model call goes through the privacy filter and the cost log', () => {
  it('no AI SDK call without .chat(): the short form uses /responses, which is not covered', () => {
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && /model:\s*(?:openrouter|groq|provider|openrouterProvider|createAiProvider\([^)]*\))\(/.test(readFileSync(p, 'utf8'))) bad.push(p);
      }
    };
    walk(join(root, 'lib'));
    walk(join(root, 'app'));
    expect(bad).toEqual([]);
  });
  it('reasoning models in small-budget helpers get token headroom', () => {
    for (const f of ['app/api/v1/ai/lesson-feedback/route.ts', 'lib/ai/mentorship/synthesize-profile.ts', 'lib/ai/insights/extract-insights.ts', 'lib/ai/insights/patterns/llm.ts', 'lib/ai/memory-consolidation/openrouter.ts']) {
      expect(read(f)).toMatch(/createAiProvider\(\{ fetch: groqCompatFetch/);
    }
  });
});

describe('completing a lesson that came back short', () => {
  it('gives the extra call only the time it was handed', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test');
    create.main.mockReset().mockResolvedValue({ choices: [{ message: { content: '{}' } }] });
    await ensureMinimums('טקסט', { quiz_questions: [], game_items: [], attention_stops: [] } as never, { timeoutMs: 12_000 });
    expect(create.main).toHaveBeenCalledTimes(1);
    expect(create.main.mock.calls[0]![1]).toMatchObject({ timeout: 12_000 });
  });
});
