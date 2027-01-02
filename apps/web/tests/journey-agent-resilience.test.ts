import { afterEach, describe, expect, it, vi } from 'vitest';
import { Analysis, Review, STALE_WORKING_MS, STOPPED_MIDWAY, draftWritten, normalizeSession, parseJson } from '@/lib/admin/journey-agent/agent';
import type { AiFilledStep } from '@/lib/admin/journey-agent/fill-core';
import { fetchResearchText, stripHtml } from '@/lib/admin/research-scan';
import { findForeignScript } from '@/lib/text/hebrew-guard';

describe('model answers with nulls and extras', () => {
  it('analysis: keeps up to 3 usable questions, accepts null fields', () => {
    const a = parseJson(
      JSON.stringify({ summary: null, opinion: 'טוב', concerns: null, key_ideas: ['א', null], questions: [{ id: 1, label: 'א?', why: null }, { label: 'ב?' }, 'ג?', { id: 'q4', label: 'ד?' }, null] }),
      Analysis
    );
    expect(a.questions).toEqual([{ id: '1', label: 'א?', why: '' }, { id: 'q2', label: 'ב?', why: '' }, { id: 'q3', label: 'ג?', why: '' }]);
    expect(a).toMatchObject({ summary: '', opinion: 'טוב', concerns: [], key_ideas: ['א'], has_lesson_transcript: true });
  });
  it('empty objects still give full defaults', () => {
    expect(Analysis.parse({})).toMatchObject({ questions: [], concerns: [], rounds: 1 });
    expect(Review.parse({})).toEqual({ score: 6, verdict: '', strengths: [], issues: [], suggestions: [] });
    expect(Review.parse({ score: '8', issues: null }).score).toBe(8);
  });
});

describe('a session stuck on "working"', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const row = (ageMs: number, status = 'working') => ({ id: 's', status, events: [], updated_at: new Date(now - ageMs).toISOString() });
  it('is an error the admin can continue once it is stale', () => {
    const s = normalizeSession(row(STALE_WORKING_MS + 1000), now);
    expect(s.status).toBe('error');
    expect(s.events.at(-1)).toMatchObject({ type: 'error', text: STOPPED_MIDWAY });
  });
  it('stays locked while it is still running, and other states never change', () => {
    expect(normalizeSession(row(60_000), now).status).toBe('working');
    expect(normalizeSession(row(STALE_WORKING_MS * 9, 'waiting'), now)).toMatchObject({ status: 'waiting', events: [] });
  });
});

describe('draftWritten', () => {
  it('ignores the language of source titles, not of our summary', () => {
    const step = (ai_summary: string) =>
      ({ title: 'צעד', researches: [{ title: '日本の研究', authors: 'Иванов', journal: '', url: 'https://a.jp/研究', finding: '', ai_summary, key_findings: [], practical_takeaway: '', limitations: '' }] }) as unknown as AiFilledStep;
    expect(findForeignScript(draftWritten(step('סיכום')))).toBeNull();
    expect(findForeignScript(draftWritten(step('סיכום ظاهر')))).not.toBeNull();
  });
});

describe('fetchResearchText', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('sends a time limit and turns a failure into a Hebrew result instead of throwing', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => { throw new DOMException('timed out', 'TimeoutError'); });
    vi.stubGlobal('fetch', f);
    expect(await fetchResearchText('https://1.1.1.1/paper')) // public IP literal: no DNS in the test sandbox.toMatchObject({ ok: false, error: expect.stringContaining('לא הצלחתי') });
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('stripHtml', () => {
  it('drops scripts and styles, also when the end tag has a space', () => {
    expect(stripHtml('<p>before</p><script>track()</script ><style>p{}</style\n><p>after</p>')).toBe('before after');
  });
  it('decodes each entity once', () => {
    expect(stripHtml('A &amp; B &amp;quot;C&amp;quot; &quot;D&quot;')).toBe('A & B &quot;C&quot; "D"');
  });
});
