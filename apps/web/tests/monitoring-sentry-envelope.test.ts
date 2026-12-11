import { describe, expect, it } from 'vitest';
import { buildSentryEnvelope, parseSentryDsn } from '@/lib/monitoring/report-error';

describe('Sentry envelope (no SDK)', () => {
  it('parses a DSN into the envelope endpoint and public key', () => {
    expect(parseSentryDsn('https://abc123@o42.ingest.de.sentry.io/4507')).toEqual({ url: 'https://o42.ingest.de.sentry.io/api/4507/envelope/', key: 'abc123' });
    expect(parseSentryDsn('https://k@sentry.example.com/prefix/9')).toEqual({ url: 'https://sentry.example.com/prefix/api/9/envelope/', key: 'k' });
    expect(parseSentryDsn('http://k@x.io/1')).toBeNull();
    expect(parseSentryDsn('not a dsn')).toBeNull();
    expect(parseSentryDsn(undefined)).toBeNull();
  });

  it('hashes the user id, keeps only allowlisted tags and builds three envelope lines', async () => {
    const uid = '11111111-2222-4333-8444-555555555555';
    const env = await buildSentryEnvelope({
      service: 'nurawell-web', environment: 'production', severity: 'error', message: 'boom [email]', source: 'api/x', userId: uid,
      tags: { route: '/api/x', note: 'free text that must not leave' }, stack: 'Error: boom\n    at fn (/var/task/a.js:1:2)', timestamp: new Date().toISOString(),
    }, 'https://k@o1.ingest.sentry.io/2');
    const [header, item, body] = env.trim().split('\n');
    expect(JSON.parse(header!).dsn).toContain('ingest.sentry.io');
    expect(JSON.parse(item!).type).toBe('event');
    const ev = JSON.parse(body!);
    expect(env).not.toContain(uid);
    expect(ev.user.id).toMatch(/^[0-9a-f]{24}$/);
    expect(ev.tags).toEqual({ service: 'nurawell-web', route: '/api/x', source: 'api/x' });
    expect(ev.exception.values[0].stacktrace.frames[0]).toMatchObject({ filename: '/var/task/a.js', lineno: 1 });
    expect(JSON.parse(item!).length).toBe(new TextEncoder().encode(body!).length);
  });
});
