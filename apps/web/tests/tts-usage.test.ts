import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiFeatureLabel } from '@/lib/admin/cost-model';
import { buildAggregateCostReport } from '@/lib/admin/build-cost-report';
import { billedCharacters, synthesizeQuestionSpeech } from '@/lib/tts/elevenlabs';
import { prepareTtsPrompt } from '@/lib/tts/text';

type Row = Record<string, unknown>;
const TEXT = 'מה עוזר לך להתחיל את היום?';

describe('voice spending (ElevenLabs)', () => {
  const rows: Row[] = [];
  let voiceStatus = 200;
  let voiceHeaders: Record<string, string> = {};

  beforeEach(() => {
    rows.length = 0;
    voiceStatus = 200;
    voiceHeaders = {};
    vi.stubEnv('ELEVENLABS_API_KEY', 'test-key');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
    vi.stubGlobal('fetch', (url: string, init: { body: string }) => {
      if (url.startsWith('https://api.elevenlabs.io/')) return Promise.resolve(new Response('mp3', { status: voiceStatus, headers: voiceHeaders }));
      rows.push(JSON.parse(init.body) as Row);
      return Promise.resolve(new Response(null, { status: 201 }));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('records one row per generated file, in characters and without a price', async () => {
    voiceHeaders = { 'character-cost': '41' };
    expect((await synthesizeQuestionSpeech(TEXT, 'tts_sos')).toString()).toBe('mp3');
    expect(rows).toEqual([expect.objectContaining({ feature: 'tts_sos', model: 'elevenlabs/eleven_v3', prompt_tokens: 41, cost_usd: 0 })]);
  });

  it('records nothing when no audio was made', async () => {
    voiceStatus = 401;
    await expect(synthesizeQuestionSpeech(TEXT, 'tts_sos')).rejects.toThrow('ElevenLabs');
    expect(rows).toEqual([]);
  });

  it('counts the text that was sent when the header is missing or empty', () => {
    const sent = prepareTtsPrompt(TEXT);
    expect(billedCharacters(new Headers(), sent)).toBe(sent.length);
    expect(billedCharacters(new Headers({ 'character-cost': '' }), sent)).toBe(sent.length);
    expect(billedCharacters(new Headers({ 'x-character-count': '12' }), sent)).toBe(12);
  });

  it('has a Hebrew name for every voice action', () => {
    for (const name of ['tts_sos', 'tts_step_questions', 'tts_challenge_intro']) expect(aiFeatureLabel(name)).toMatch(/קריינות/);
  });

  it('adds up characters for voice only, and leaves the money as it was', async () => {
    const at = '2026-12-10T10:00:00.000Z';
    const usage = [
      { user_id: null, created_at: at, feature: 'tts_sos', model: 'elevenlabs/eleven_v3', cost_usd: 0, prompt_tokens: 40 },
      { user_id: null, created_at: at, feature: 'tts_sos', model: 'elevenlabs/eleven_v3', cost_usd: 0, prompt_tokens: 60 },
      { user_id: null, created_at: at, feature: 'embeddings', model: 'm', cost_usd: 0.02, prompt_tokens: 900 },
    ];
    const db = {
      from: (table: string) => {
        const data = table === 'ai_usage_events' ? usage : [];
        const q = {
          select: () => q, eq: () => q, gte: () => q,
          range: (a: number, b: number) => Promise.resolve({ data: data.slice(a, b + 1), error: null }),
          then: (done: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(done),
        };
        return q;
      },
    } as never;
    const report = await buildAggregateCostReport(db, '2026-12-01T00:00:00.000Z', 30);
    expect(report.byFeature).toEqual([
      { feature: 'embeddings', model: 'm', usd: 0.02, calls: 1 },
      { feature: 'tts_sos', model: 'elevenlabs/eleven_v3', usd: 0, calls: 2, characters: 100 },
    ]);
    expect(report.totals.totalUsd).toBeCloseTo(0.02, 9);
  });
});
