import { describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint } from '../lib/push/endpoint-allowlist';

describe('isAllowedPushEndpoint', () => {
  it('accepts the real push services', () => {
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isAllowedPushEndpoint('https://web.push.apple.com/QAbc')).toBe(true);
    expect(isAllowedPushEndpoint('https://wns2-db5p.notify.windows.com/w/?token=x')).toBe(true);
  });
  it('rejects anything that could be used for SSRF', () => {
    for (const u of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'https://evilfcm.googleapis.com.attacker.io/x',
      'https://notfcm.googleapis.com.evil/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'not a url',
    ]) expect([u, isAllowedPushEndpoint(u)]).toEqual([u, false]);
  });
});
