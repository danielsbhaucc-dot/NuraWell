import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flattenStations, normalizeGuide } from '@/lib/guides/generated-guide';
import { isoToLocalInput, localInputToIso } from '@/lib/guides/unlock-at';
import { POST } from '@/app/api/v1/admin/guides/ai-generate/route';
import { PATCH } from '@/app/api/v1/admin/guides/[id]/route';

const llm = vi.hoisted(() => ({ create: vi.fn() }));
const db = vi.hoisted(() => ({ update: vi.fn(), insert: vi.fn(), failOn: null as string | null, failTitle: null as string | null }));
vi.mock('@/lib/module-api/agent/lib-ai-client', () => ({
  AI_MODELS: { empathy: 'm', background_groq_strong: 'g' },
  openrouter: { chat: { completions: { create: llm.create } } },
  groq: { chat: { completions: { create: llm.create } } },
}));
vi.mock('@/lib/api/require-ops-api-admin', () => ({
  requireOpsApiAdmin: async () => ({
    ok: true,
    user: { id: 'u' },
    supabase: {
      from: (table: string) => ({
        insert: (row: { title?: string }) => {
          db.insert(table, row);
          const result = db.failOn === table || (db.failTitle !== null && db.failTitle === row.title) ? { data: null, error: { message: 'db down' } } : { data: { id: `${table}-id` }, error: null };
          return { ...result, select: () => ({ single: async () => result }) };
        },
        select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }),
        update: (patch: unknown) => {
          db.update(patch);
          return { eq: () => ({ select: () => ({ single: async () => ({ data: { id: 'g', is_published: false }, error: null }) }) }) };
        },
      }),
    },
  }),
}));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: () => new Response() }));
vi.mock('@/lib/module-api/journey/lib-guides-sync-knowledge', () => ({ syncGuideToAlmogKnowledge: vi.fn(), deleteGuideFromAlmogKnowledge: vi.fn() }));
vi.mock('@/lib/module-api/site-content/lib-media-stock-image-download', () => ({ downloadStockImage: vi.fn(), computeContentHash: vi.fn(), cacheContentHash: vi.fn(), getCachedContentHash: vi.fn() }));
vi.mock('@/lib/module-api/site-content/lib-media-image-optimization', () => ({ optimizeImageToWebP: vi.fn() }));
vi.mock('@/lib/module-api/site-content/lib-storage-r2-almog', () => ({ getR2Client: vi.fn(), r2ImageBucketName: vi.fn() }));
vi.mock('@/lib/module-api/site-content/lib-cdn-public-images', () => ({ journeyStationCoverObjectKey: vi.fn(), imageExistsInR2: vi.fn() }));

const model = {
  title: 'שינה טובה',
  description: 'ת',
  clarification_questions: [],
  stations: [
    { title: 'ב', sort_order: 1, lessons: [{ title: 'ב1', lesson_type: 'article', duration_minutes: '7.6', sort_order: 0 }] },
    { title: 'א', sort_order: 0, lessons: [{ title: 'א2', sort_order: 1 }, { title: 'א1', lesson_type: 'audio', sort_order: 0 }] },
  ],
};

describe('guide generator output', () => {
  it('flattens stations into one list with running numbers and values the API accepts', () => {
    const lessons = flattenStations(normalizeGuide(model).stations);
    expect(lessons.map((l) => [l.title, l.sort_order])).toEqual([['א1', 0], ['א2', 1], ['ב1', 2]]);
    expect(lessons[2]).toMatchObject({ lesson_type: 'text', duration_minutes: 8 });
    expect(lessons[0].lesson_type).toBe('audio');
  });
  it('survives null and wrong types', () => {
    expect(normalizeGuide(null)).toMatchObject({ clarification_questions: [], stations: [] });
    const g = normalizeGuide({ title: null, clarification_questions: ['a', null, { q: 1 }], stations: [null, { lessons: [null, { title: 5, tasks: 'x' }] }] });
    expect(g.clarification_questions).toEqual(['a']);
    expect(g.stations[0].lessons[0]).toMatchObject({ title: 'פרק 1', tasks: [] });
  });
});

describe('POST guides/ai-generate stream', () => {
  const answer = (content: unknown) => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] });
  const run = async (save = false) => {
    const res = await POST(
      new Request('http://localhost/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceText: 'טקסט '.repeat(20), save }) })
    );
    return (await res.text()).trim().split('\n').map((l) => JSON.parse(l) as Record<string, never>);
  };
  beforeEach(() => {
    llm.create.mockReset();
    db.insert.mockReset();
    db.failOn = null;
    db.failTitle = null;
    vi.stubEnv('OPENROUTER_API_KEY', 'k');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('done carries guide.lessons, the shape the preview renders', async () => {
    llm.create.mockResolvedValue(answer(model));
    const last = (await run()).at(-1)! as unknown as { phase: string; guide: { lessons: unknown[] } };
    expect(last.phase).toBe('done');
    expect(last.guide.lessons).toHaveLength(3);
  });
  it('delivers the questions event and ends cleanly', async () => {
    llm.create.mockResolvedValue(answer({ ...model, clarification_questions: ['למי המדריך?'] }));
    expect((await run()).at(-1)).toMatchObject({ phase: 'questions', questions: ['למי המדריך?'] });
  });
  it('delivers a Hebrew error for a broken answer', async () => {
    llm.create.mockResolvedValue(answer('סליחה'));
    expect((await run()).at(-1)).toMatchObject({ phase: 'error', message: expect.stringContaining('לא תקינה') });
  });
  it('saves a draft guide with its stations and lessons, also without cover photos', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    llm.create.mockResolvedValue(answer(model));
    const events = await run(true);
    expect(events.map((e) => e.phase)).toEqual(['analyzing', 'generating', 'saving', 'syncing_rag', 'done']);
    expect(events.at(-1)).toMatchObject({ guide_id: 'courses-id' });
    expect(db.insert.mock.calls.map((c) => c[0]).sort()).toEqual(['courses', 'journey_stations', 'journey_stations', 'lessons', 'lessons', 'lessons']);
    expect(db.insert).toHaveBeenCalledWith('courses', expect.objectContaining({ is_published: false, created_by: 'u' }));
  });
  it('ends with an error when a station was not saved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.failOn = 'journey_stations';
    llm.create.mockResolvedValue(answer(model));
    expect((await run(true)).at(-1)).toMatchObject({ phase: 'error', message: 'db down' });
  });
  it('says which part is missing when a lesson was not saved, and does not report done', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.failTitle = 'א1';
    llm.create.mockResolvedValue(answer(model));
    const events = await run(true);
    expect(events.at(-1)).toMatchObject({ phase: 'error', message: expect.stringContaining('נשמרו 2 מתוך 3'), guide_id: 'courses-id' });
    expect(events.map((e) => e.phase)).not.toContain('done');
    // the rest of the lessons are still attempted
    expect(db.insert.mock.calls.filter((c) => c[0] === 'lessons')).toHaveLength(3);
  });
  it('retries once when Arabic slipped in', async () => {
    llm.create.mockResolvedValueOnce(answer({ ...model, title: 'שינה ظاهر' })).mockResolvedValueOnce(answer(model));
    expect((await run()).at(-1)).toMatchObject({ phase: 'done' });
    expect(llm.create).toHaveBeenCalledTimes(2);
  });
});

describe('unlock_at', () => {
  it('local input and ISO round-trip, also from the +00:00 form the database returns', () => {
    const iso = localInputToIso('2026-12-29T10:30')!;
    expect(isoToLocalInput(iso)).toBe('2026-12-29T10:30');
    expect(isoToLocalInput(iso.replace('.000Z', '+00:00'))).toBe('2026-12-29T10:30');
    expect(isoToLocalInput(null)).toBe('');
    expect(isoToLocalInput('x')).toBe('');
    expect(localInputToIso('')).toBeNull();
  });
  it('PATCH accepts the value exactly as the database returned it', async () => {
    const res = await PATCH(
      new Request('http://localhost/x', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'א', unlock_at: '2026-12-29T10:00:00+00:00' }) }),
      { params: Promise.resolve({ id: 'g' }) }
    );
    expect(res.status).toBe(200);
    expect(db.update).toHaveBeenCalledWith({ title: 'א', unlock_at: '2026-12-29T10:00:00+00:00' });
  });
});
