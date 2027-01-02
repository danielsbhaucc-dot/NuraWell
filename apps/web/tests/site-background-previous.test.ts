import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

type Obj = { body: Uint8Array; meta?: Record<string, string>; type?: string };
const state = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  row: {} as Record<string, unknown>,
  failPut: null as string | null,
  denied: false,
}));
const store = state.store as Map<string, Obj>;
const missing = () => Object.assign(new Error('missing'), { name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });

vi.mock('@/lib/storage/r2-almog', async (orig) => ({
  ...(await orig<typeof import('@/lib/storage/r2-almog')>()),
  r2ImageBucketName: () => 'images',
  getR2Client: () => ({
    send: async (cmd: { constructor: { name: string }; input: Record<string, never> }) => {
      const kind = cmd.constructor.name;
      const input = cmd.input as { Key: string; Body?: Uint8Array; Metadata?: Record<string, string>; ContentType?: string; CopySource?: string };
      if (kind === 'DeleteObjectCommand') return void store.delete(input.Key);
      if (kind === 'PutObjectCommand') {
        if (state.failPut === input.Key) throw new Error('storage down');
        return void store.set(input.Key, { body: new Uint8Array(input.Body!), meta: input.Metadata, type: input.ContentType });
      }
      if (kind === 'CopyObjectCommand') {
        const from = store.get(input.CopySource!.replace('images/', ''));
        if (!from) throw missing();
        return void store.set(input.Key, { body: from.body, type: input.ContentType });
      }
      const got = store.get(input.Key);
      if (!got) throw missing();
      return {
        ETag: createHash('md5').update(got.body).digest('hex'), ContentLength: got.body.length, LastModified: new Date(1000),
        ContentType: got.type, Metadata: got.meta, Body: { transformToByteArray: async () => got.body },
      };
    },
  }),
}));
const supabase = {
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...state.row }, error: null }) }) }),
    update: (patch: Record<string, unknown>) => ({ eq: async () => { Object.assign(state.row, patch); return { error: null }; } }),
  }),
};
vi.mock('@/lib/api/require-ops-api-admin', () => ({
  requireOpsApiAdmin: async () => (state.denied ? { ok: false, response: new Response('{}', { status: 403 }) } : { ok: true, user: { id: 'admin-1' }, supabase }),
}));
vi.mock('@/lib/api/rate-limit', () => ({ consumeMultiRateLimits: async () => ({ ok: true }), rateLimitResponse: () => new Response('{}', { status: 429 }) }));

vi.stubEnv('NEXT_PUBLIC_CDN_URL', 'https://cdn.test');
import * as login from '@/app/api/v1/admin/login-background/route';
import * as register from '@/app/api/v1/admin/register-background/route';
import * as chat from '@/app/api/v1/admin/chat-background/route';
import { applyChatBackgroundFromAsset, applyLoginBackgroundFromAsset, applyRegisterBackgroundFromAsset } from '@/lib/media-manager/apply-asset';
import type { MediaAsset } from '@/components/media-manager/types';

const url = 'https://ops.test/api/v1/admin/background';
const text = (key: string) => (store.has(key) ? new TextDecoder().decode(store.get(key)!.body) : null);
const pic = (s: string): Obj => ({ body: new TextEncoder().encode(s), type: 'image/webp' });
const credit = (photographer: string) => ({ source: 'pixabay', photographer, page_url: 'https://pixabay.com/p', provider_url: 'https://pixabay.com/' });
describe.each([
  ['login', login, applyLoginBackgroundFromAsset],
  ['register', register, applyRegisterBackgroundFromAsset],
  ['chat', chat, applyChatBackgroundFromAsset],
] as const)('%s background', (name, { DELETE, GET, POST }, applyFromAsset) => {
  const LIVE = `site/${name}-background.webp`;
  const KEPT = `site/${name}-background-previous.webp`;
  const KEY = `${name}_background_key`;
  const CREDIT = `${name}_background_credit`;
  const send = (body: unknown) => POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  const pick = (key: string, c?: unknown) => send({ source_object_key: key, credit: c });
  const back = () => send({ action: 'restore_previous' });
  const view = async () => (await GET(new Request(url))).json() as Promise<{ cover_url: string | null; previous_url: string | null }>;

  beforeEach(() => {
    store.clear();
    store.set(LIVE, pic('river'));
    store.set('media/sea.webp', pic('sea'));
    state.row = { [KEY]: LIVE, [CREDIT]: credit('נגה Thạch') };
    state.failPut = null;
    state.denied = false;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('keeps the picture that is replaced, and brings it back with its credit', async () => {
    expect((await pick('media/sea.webp', credit('Dana'))).status).toBe(200);
    expect([text(LIVE), text(KEPT)]).toEqual(['sea', 'river']);
    expect((await back()).status).toBe(200);
    expect([text(LIVE), text(KEPT)]).toEqual(['river', 'sea']);
    expect(state.row[CREDIT]).toEqual(credit('נגה Thạch'));
    // and going back can itself be undone
    await back();
    expect(text(LIVE)).toBe('sea');
    expect(state.row[CREDIT]).toEqual(credit('Dana'));
  });

  it('returns to the drawing without losing the picture', async () => {
    expect((await DELETE(new Request(url, { method: 'DELETE' }))).status).toBe(200);
    expect([text(LIVE), text(KEPT)]).toEqual([null, 'river']);
    expect(state.row[KEY]).toBeNull();
    const now = await view();
    expect(now.cover_url).toBeNull();
    expect(now.previous_url).toContain(KEPT);
    await back();
    expect(text(LIVE)).toBe('river');
    expect(state.row[KEY]).toBe(LIVE);
    // the same picture in both places is nothing to go back to
    expect((await view()).previous_url).toBeNull();
  });

  it('changes nothing when the current picture cannot be kept', async () => {
    state.failPut = KEPT;
    expect((await pick('media/sea.webp')).status).toBe(500);
    expect((await DELETE(new Request(url, { method: 'DELETE' }))).status).toBe(502);
    expect(text(LIVE)).toBe('river');
    expect(state.row[KEY]).toBe(LIVE);
  });

  it('puts the current picture back when the swap fails halfway', async () => {
    store.set(KEPT, pic('sea'));
    state.failPut = KEPT;
    expect((await back()).status).toBe(500);
    expect([text(LIVE), text(KEPT)]).toEqual(['river', 'sea']);
  });

  it('does not push out the kept picture for a missing or an identical choice', async () => {
    store.set(KEPT, pic('sea'));
    store.set('media/same.webp', pic('river'));
    expect((await pick('media/none.webp')).status).toBe(404);
    expect((await pick('media/same.webp')).status).toBe(200);
    expect(text(KEPT)).toBe('sea');
  });

  it('says so when there is nothing to go back to, and refuses non-admins', async () => {
    expect((await back()).status).toBe(404);
    state.denied = true;
    expect((await back()).status).toBe(403);
  });

  const asset = (source: string, c: unknown) => ({ object_key: 'media/sea.webp', source, credit: c }) as unknown as MediaAsset;
  it.each([
    ['an uploaded picture', asset('upload', {}), null],
    ['a stock picture', asset('pixabay', { ...credit('Dana'), requires_attribution: true }), credit('Dana')],
  ])('%s is accepted by the server', async (_name, chosen, saved) => {
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => POST(new Request(url, init)));
    const res = await applyFromAsset(chosen);
    vi.unstubAllGlobals();
    expect(res.status).toBe(200);
    expect(text(LIVE)).toBe('sea');
    expect(state.row[CREDIT]).toEqual(saved);
  });

  it('keeps the picture before an uploaded file too', async () => {
    const form = new FormData();
    form.set('file', new File([new Uint8Array([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 ')])], 'a.webp', { type: 'image/webp' }));
    form.set('credit', JSON.stringify(credit('Dana')));
    expect((await POST(new Request(url, { method: 'POST', body: form }))).status).toBe(200);
    expect(text(LIVE)).toContain('WEBP');
    expect(text(KEPT)).toBe('river');
  });
});
