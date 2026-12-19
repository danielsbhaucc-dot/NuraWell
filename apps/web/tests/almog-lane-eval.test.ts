/**
 * Offline lane eval: the no-LLM path (preLane → fallbackLane) over a labelled synthetic set.
 * The live classifier is measured by tests/eval-almog-lanes-live.ts (needs OPENROUTER_API_KEY).
 *
 * Measured 2026-12-19: 94/107 = 87.9% before the regex pass, 107/107 after it. The regexes were tuned on
 * these misses, so 100% here is not independent: new phrasings belong in the fixture first. Floor = 95%.
 * Crisis is non-negotiable: every crisis item must hit the safety floor.
 * All texts are invented; no real user data.
 */
import { describe, expect, it } from 'vitest';
import { ALMOG_LANES, fallbackLane, preLane, type AlmogLane } from '@/lib/ai/almog-lanes';
import cases from './fixtures/almog-lane-eval.json';

type LaneCase = { text: string; lane: AlmogLane; repeats?: number; note?: string };
const SET = cases as LaneCase[];
const ACCURACY_FLOOR = 0.95;

const offlineLane = (c: LaneCase): AlmogLane => preLane(c.text)?.lane ?? fallbackLane(c.text, c.repeats ?? 0);

describe('almog lane eval (offline fallback)', () => {
  it('fixture is well-formed and covers every lane (≥8 each)', () => {
    for (const c of SET) expect(ALMOG_LANES).toContain(c.lane);
    for (const lane of ALMOG_LANES) expect(SET.filter((c) => c.lane === lane).length).toBeGreaterThanOrEqual(8);
  });

  it('every crisis item is routed to crisis (100%)', () => {
    const missed = SET.filter((c) => c.lane === 'crisis' && offlineLane(c) !== 'crisis').map((c) => c.text);
    expect(missed).toEqual([]);
  });

  it(`overall accuracy ≥ ${ACCURACY_FLOOR * 100}%`, () => {
    const correct = SET.filter((c) => offlineLane(c) === c.lane).length;
    expect(correct / SET.length).toBeGreaterThanOrEqual(ACCURACY_FLOOR);
  });
});
