import { describe, expect, it } from 'vitest';
import { deployEnv, outboundAllowed } from '@/lib/env/deploy-env';

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

describe('deployEnv', () => {
  it('maps Vercel envs', () => {
    expect(deployEnv(env({ VERCEL_ENV: 'production' }))).toBe('production');
    expect(deployEnv(env({ VERCEL_ENV: 'preview' }))).toBe('preview');
    expect(deployEnv(env({ VERCEL_ENV: 'preview', APP_ENV: 'staging' }))).toBe('staging');
    expect(deployEnv(env({}))).toBe('development');
  });
});

describe('outboundAllowed', () => {
  it('allows everything in production and local dev', () => {
    expect(outboundAllowed('a@b.co', env({ VERCEL_ENV: 'production' }))).toBe(true);
    expect(outboundAllowed('a@b.co', env({}))).toBe(true);
  });
  it('blocks preview/staging unless the recipient is allow-listed', () => {
    const e = env({ VERCEL_ENV: 'preview', APP_ENV: 'staging', STAGING_OUTBOUND_ALLOWLIST: 'Tester@x.co, user-1' });
    expect(outboundAllowed('real@user.co', e)).toBe(false);
    expect(outboundAllowed('tester@X.co', e)).toBe(true);
    expect(outboundAllowed('user-1', e)).toBe(true);
    expect(outboundAllowed(null, e)).toBe(false);
    expect(outboundAllowed('tester@x.co', env({ VERCEL_ENV: 'preview' }))).toBe(false);
  });
});
