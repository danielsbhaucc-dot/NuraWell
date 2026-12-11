import { beforeEach, describe, expect, it } from 'vitest';
import { dropLinkCreds, linkCreds } from '@/lib/central/link-creds';

const BASE = 'https://central.example.supabase.co';
const ok = (keyId: string) => (async () => new Response(JSON.stringify({ productId: 'nurawell', keyId, secret: 'derived' }), { status: 200 })) as unknown as typeof fetch;
const refuse = (async () => new Response('{"error":"not_bound"}', { status: 403 })) as unknown as typeof fetch;

describe('linkCreds: automatic connection first, env key as fallback', () => {
  beforeEach(() => dropLinkCreds());
  it('uses the Vercel identity when the deployment has one', async () => {
    const c = await linkCreds({ CENTRAL_SUPABASE_URL: BASE, VERCEL_OIDC_TOKEN: 'tok', PRODUCT_LINK_KEY_ID: 'pk_old', PRODUCT_LINK_SECRET: 'old' }, ok('pk_auto000000000001'));
    expect(c).toEqual({ base: BASE, keyId: 'pk_auto000000000001', secret: 'derived' });
  });
  it('falls back to the env key when central refuses or there is no identity', async () => {
    expect(await linkCreds({ CENTRAL_SUPABASE_URL: BASE, VERCEL_OIDC_TOKEN: 'tok', PRODUCT_LINK_KEY_ID: 'pk_old', PRODUCT_LINK_SECRET: 'old' }, refuse))
      .toEqual({ base: BASE, keyId: 'pk_old', secret: 'old' });
    expect(await linkCreds({ CENTRAL_SUPABASE_URL: BASE, PRODUCT_LINK_KEY_ID: 'pk_old', PRODUCT_LINK_SECRET: 'old' }, refuse))
      .toEqual({ base: BASE, keyId: 'pk_old', secret: 'old' });
  });
  it('is null without a central URL or any credential', async () => {
    expect(await linkCreds({ VERCEL_OIDC_TOKEN: 'tok' }, ok('pk_x'))).toBeNull();
    expect(await linkCreds({ CENTRAL_SUPABASE_URL: BASE }, refuse)).toBeNull();
  });
  it('enrolls again after dropLinkCreds (a revoked key is replaced)', async () => {
    const env = { CENTRAL_SUPABASE_URL: BASE, VERCEL_OIDC_TOKEN: 'tok' };
    expect((await linkCreds(env, ok('pk_first0000000001')))?.keyId).toBe('pk_first0000000001');
    expect((await linkCreds(env, ok('pk_second000000002')))?.keyId).toBe('pk_first0000000001');
    dropLinkCreds();
    expect((await linkCreds(env, ok('pk_second000000002')))?.keyId).toBe('pk_second000000002');
  });
});
