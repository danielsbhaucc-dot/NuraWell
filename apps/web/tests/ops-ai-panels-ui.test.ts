// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ceo/ops-decide', () => ({}));
vi.mock('@/lib/ai-testers/service', () => ({}));
vi.mock('@/components/shared/dialogs', () => ({ confirmDialog: vi.fn(async () => true) }));
vi.mock('@/components/gideon/GideonTelegramIdentities', () => ({ GideonTelegramIdentities: () => null }));

import { OpsAiTestersPanel } from '@/components/ai-testers/OpsAiTestersPanel';
import { PendingApprovals } from '@/components/gideon/Decisions';
import { GideonPrefsPanel } from '@/components/gideon/GideonPrefsPanel';
import { GideonSecurityPanel } from '@/components/gideon/GideonSecurityPanel';
import { GideonSettingsPanel } from '@/components/admin/GideonSettingsPanel';

let root: Root;
let host: HTMLDivElement;
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
const mount = async (el: Parameters<Root['render']>[0]) => {
  act(() => root.render(el));
  await tick();
};
const button = (text: string, within: ParentNode = host) => [...within.querySelectorAll('button')].find((b) => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!;
const click = async (b: HTMLElement) => {
  act(() => b.click());
  await tick();
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never; // phone
  // jsdom has no modal dialogs; like the browser, close() fires `close` a moment later
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    setTimeout(() => this.dispatchEvent(new Event('close')), 0);
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const TESTER = {
  id: 't1', name: 'Grok', persona: '', user_id: 'u', link_id: 'l', status: 'active', daily_message_cap: 40, monthly_budget_usd: 3, memory: '', memory_updated_at: null, last_seen_at: null,
  ends_at: '2999-01-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', link: null, unread_reports: 0, total_reports: 0, messages_today: 0, spend_month_usd: 0, avatar_url: null,
};

describe('AI testers on a phone', () => {
  const stub = (patch: () => Response) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return patch();
      return url.endsWith('/t1') ? json({ tester: TESTER, thread: [] }) : json({ testers: [TESTER] });
    }));

  it('the drawer closes and stays closed', async () => {
    stub(() => json({ ok: true }));
    await mount(createElement(OpsAiTestersPanel));
    await click(button('שיחה, זיכרון והגדרות'));
    const dialog = host.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    await click(button('סגירה', dialog));
    await tick();
    expect(dialog.open).toBe(false);
  });
  it('a failed pause is shown inside the card', async () => {
    stub(() => json({ error: 'ההשהיה לא הושלמה.' }, 500));
    await mount(createElement(OpsAiTestersPanel));
    await click(button('השהיה', host.querySelector('li')!));
    expect(host.querySelector('li [role="alert"]')?.textContent).toContain('ההשהיה לא הושלמה.');
  });
  it('a save error is shown inside the drawer', async () => {
    stub(() => json({ error: 'העדכון נכשל.' }, 500));
    await mount(createElement(OpsAiTestersPanel));
    await click(button('שיחה, זיכרון והגדרות'));
    const dialog = host.querySelector('dialog')!;
    await click(button('הגדרות', dialog));
    await click(button('שמירת ההגדרות', dialog));
    expect(dialog.textContent).toContain('העדכון נכשל.');
  });
  it('a list that failed to load offers a retry, not an endless spinner', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'טעינת הסוכנים נכשלה.' }, 500)));
    await mount(createElement(OpsAiTestersPanel));
    expect(host.textContent).toContain('הסוכנים לא נטענו');
    expect(host.textContent).not.toContain('טוען…');
    expect(button('לנסות שוב')).toBeTruthy();
  });
});

describe('approvals', () => {
  it('the one-time result stays on screen after the row is gone', async () => {
    const link = 'https://app.example/demo/abc';
    const decide = vi.fn(async () => ({ tone: 'success' as const, text: `✅ בוצע\n${link}` }));
    await mount(createElement(PendingApprovals, { decide, items: [{ id: 'a', summary: 'קישור דמו', tool: 'create_demo_link', when: 'היום' }] }));
    await click(button('אישור'));
    expect(decide).toHaveBeenCalledWith('a', true);
    await mount(createElement(PendingApprovals, { decide, items: [] }));
    expect(host.textContent).toContain(link);
    expect(button('העתקת הקישור')).toBeTruthy();
  });
});

describe('no "all good" before the data is here', () => {
  it('preferences: a load error shows no status and no form to save', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'לא נטען' }, 500)));
    await mount(createElement(GideonPrefsPanel));
    expect(host.textContent).not.toContain('אין שקט כרגע');
    expect(button('שמירה')).toBeUndefined();
    expect(button('לנסות שוב')).toBeTruthy();
  });
  it('security: unknown state is not "active", and the kill switch still works', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'לא נטען' }, 500)));
    await mount(createElement(GideonSecurityPanel));
    expect(host.textContent).not.toContain('✅ פעיל');
    expect(button('שמירה')).toBeUndefined();
    expect(button('כיבוי מיידי').disabled).toBe(false);
  });
  it('security: "turned off" is shown only when the state says so', async () => {
    const state = { disabled: false, locked_until: null, stepup_trust_minutes: 1, reverify_minutes: 1, trusted_until: null, last_verified_at: null };
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => (init?.method === 'POST' ? json({ ok: true }) : json({ state, devices: [], requests: [] }))));
    await mount(createElement(GideonSecurityPanel));
    await click(button('כיבוי מיידי'));
    await tick();
    expect(host.textContent).toContain('לא נכנסה לתוקף');
    expect(host.textContent).not.toContain('גדעון כובה');
  });
  it('settings: a load error replaces the spinner and leaves nothing to save', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'ההגדרות לא נטענו' }, 500)));
    await mount(createElement(GideonSettingsPanel));
    expect(host.textContent).not.toContain('טוען');
    expect(button('שמירה')).toBeUndefined();
    expect(button('לנסות שוב')).toBeTruthy();
  });
});
