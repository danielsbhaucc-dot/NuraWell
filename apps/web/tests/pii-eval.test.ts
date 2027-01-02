/**
 * PII detector eval over a labelled synthetic set (tests/fixtures/pii-eval.json).
 * Negatives (expect: []) must stay untouched: any detector hit on one fails.
 * Positives: recall over all expected {kind, value} pairs must stay above the floor.
 *
 * Measured 2026-12-19: recall 98/107 = 91.6% before the detector pass, 107/107 after it. The detectors were
 * tuned on these misses, so 100% here is not independent: add new real-world shapes to the fixture first. Floor = 95%.
 * All IDs / cards / IBANs are generated checksum-valid fakes or published documentation examples.
 */
import { describe, expect, it } from 'vitest';
import { applyPiiDetectors, type PiiKind } from '@/lib/ai/privacy/pii-patterns';
import cases from './fixtures/pii-eval.json';

type PiiCase = { text: string; expect: Array<{ kind: PiiKind; value: string }>; note?: string };
const SET = cases as PiiCase[];
const RECALL_FLOOR = 0.95;

const hitsOf = (text: string) => {
  const hits: Array<{ kind: PiiKind; value: string }> = [];
  applyPiiDetectors(text, (value, kind) => {
    hits.push({ kind, value });
    return `[[${kind}]]`;
  });
  return hits;
};
/** separators and case don't matter; a hit may be a little wider or narrower than the label ("בהרצל 12" ~ "הרצל 12") */
const norm = (s: string) => s.toLowerCase().replace(/[\s\-.()]/g, '');
const sameValue = (a: string, b: string) => norm(a).includes(norm(b)) || norm(b).includes(norm(a));

describe('pii eval', () => {
  const negatives = SET.filter((c) => c.expect.length === 0);
  const positives = SET.filter((c) => c.expect.length > 0);

  it('fixture has enough positives and negatives', () => {
    expect(positives.length).toBeGreaterThanOrEqual(90);
    expect(negatives.length).toBeGreaterThanOrEqual(45);
  });

  it('no false positives on negatives', () => {
    const flagged = negatives.map((c) => ({ text: c.text, hits: hitsOf(c.text) })).filter((r) => r.hits.length > 0);
    expect(flagged).toEqual([]);
  });

  it(`recall on positives ≥ ${RECALL_FLOOR * 100}%`, () => {
    let total = 0;
    let found = 0;
    for (const c of positives) {
      const hits = hitsOf(c.text);
      for (const e of c.expect) {
        total += 1;
        if (hits.some((h) => h.kind === e.kind && sameValue(h.value, e.value))) found += 1;
      }
    }
    expect(found / total).toBeGreaterThanOrEqual(RECALL_FLOOR);
  });
});
