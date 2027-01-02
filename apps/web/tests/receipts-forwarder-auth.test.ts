import { describe, expect, it } from 'vitest';
import { forwarderAuthenticated, type ForwarderAuth } from '@/lib/legal/media/receipts-core';

const SEALERS = ['cloudflare.net'];
const none: ForwarderAuth = { dkim: [], spf: null, arc: null };
const arcPass = (mailfrom: string, spf = 'pass', sealer = 'cloudflare.net'): ForwarderAuth => ({ dkim: [], spf: null, arc: { pass: true, sealer, spf, mailfrom } });

describe('forwarderAuthenticated', () => {
  const allowed = ['daniel@gmail.com', 'billing@acme.co.il'];
  it('rejects an allowlisted envelope with no SPF/DKIM/ARC evidence', () => {
    expect(forwarderAuthenticated('daniel+caf_=receipts=nurawell.ai@gmail.com', allowed, none, SEALERS)).toBe(false);
  });
  it('accepts when the trusted MX recorded SPF pass for the same mailbox', () => {
    expect(forwarderAuthenticated('daniel+caf_=receipts=nurawell.ai@gmail.com', allowed, arcPass('daniel+caf_=receipts=nurawell.ai@gmail.com'), SEALERS)).toBe(true);
  });
  it('ignores ARC from an untrusted sealer, a failed SPF, or another mailbox', () => {
    const env = 'daniel@gmail.com';
    expect(forwarderAuthenticated(env, allowed, arcPass(env, 'pass', 'evil.example'), SEALERS)).toBe(false);
    expect(forwarderAuthenticated(env, allowed, arcPass(env, 'fail'), SEALERS)).toBe(false);
    expect(forwarderAuthenticated(env, allowed, arcPass('attacker@gmail.com'), SEALERS)).toBe(false);
  });
  it('never trusts DKIM alone on a shared mailbox domain', () => {
    expect(forwarderAuthenticated('daniel@gmail.com', allowed, { ...none, dkim: [{ domain: 'gmail.com', result: 'pass' }] }, SEALERS)).toBe(false);
  });
  it('accepts aligned DKIM on an own domain', () => {
    expect(forwarderAuthenticated('billing@acme.co.il', allowed, { ...none, dkim: [{ domain: 'acme.co.il', result: 'pass' }] }, SEALERS)).toBe(true);
    expect(forwarderAuthenticated('billing@acme.co.il', allowed, { ...none, dkim: [{ domain: 'other.co.il', result: 'pass' }] }, SEALERS)).toBe(false);
  });
  it('rejects envelopes that are not on the allowlist, whatever passes', () => {
    expect(forwarderAuthenticated('attacker@evil.com', allowed, { dkim: [{ domain: 'evil.com', result: 'pass' }], spf: 'pass', arc: null }, SEALERS)).toBe(false);
  });
});
