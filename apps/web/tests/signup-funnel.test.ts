import { describe, expect, it } from 'vitest';
import { funnelStepForRequest, funnelTotals, type FunnelDay } from '@/lib/monitoring/funnel';

const nav = (path: string, h: Record<string, string> = {}) =>
  new Request(`https://nurawell.ai${path}`, { headers: { accept: 'text/html', 'sec-fetch-dest': 'document', 'user-agent': 'Mozilla/5.0', ...h } });

describe('signup funnel (aggregate, no identifiers)', () => {
  it('counts only real page loads of / and /register', () => {
    expect(funnelStepForRequest(nav('/'), '/')).toBe('landing_view');
    expect(funnelStepForRequest(nav('/register'), '/register')).toBe('register_view');
    expect(funnelStepForRequest(nav('/login'), '/login')).toBeNull();
    expect(funnelStepForRequest(nav('/', { rsc: '1' }), '/')).toBeNull();
    expect(funnelStepForRequest(nav('/', { 'next-router-prefetch': '1' }), '/')).toBeNull();
    expect(funnelStepForRequest(nav('/', { 'user-agent': 'Googlebot/2.1' }), '/')).toBeNull();
    expect(funnelStepForRequest(nav('/', { 'sec-fetch-dest': 'image' }), '/')).toBeNull();
  });

  it('sums the period and gives conversion from the previous step', () => {
    const day = (o: Partial<FunnelDay>): FunnelDay => ({ day: '2026-12-01', landing_view: 0, register_view: 0, signed_up: 0, email_verified: 0, onboarding_completed: 0, first_chat: 0, day7_active: null, ...o });
    const t = funnelTotals([day({ landing_view: 100, register_view: 40, signed_up: 10, email_verified: 8 }), day({ landing_view: 100, register_view: 10, signed_up: 10, email_verified: 2, day7_active: 1 })]);
    expect(t.map((s) => s.total)).toEqual([200, 50, 20, 10, 0, 0, 1]);
    expect(t[1]!.fromPrev).toBe(25);
    expect(t[3]!.fromPrev).toBe(50);
    expect(t[0]!.fromPrev).toBeNull();
    expect(t[5]!.fromPrev).toBeNull();
  });
});
