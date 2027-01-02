import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ENTITLEMENT_KEYS, LEGACY_TIER_PLAN, PLAN_CATALOG, catalogPlan, planFeaturesJson, planIdFromDbCode, priceAgorot, soldPlans } from '@/lib/billing/catalog';
import { PLANS, getPlan, planIdFromCode } from '@/lib/billing/plans';
import { FREE_DAILY_CHAT_MESSAGES, FREE_STATIONS, TIER_PLAN, featuresOf, tierPriceIls, billingEnforceMode } from '@/lib/billing/tiers';

describe('unified plan catalog (single source of truth)', () => {
  it('every plan defines every entitlement key, with sane values', () => {
    for (const p of PLAN_CATALOG) {
      expect(Object.keys(p.entitlements).sort()).toEqual([...ENTITLEMENT_KEYS].sort());
      const e = p.entitlements;
      expect(e.sos).toBe(true); // safety is never sold
      expect(e.monthlyAiBudgetUsd).toBeGreaterThan(0);
      expect(e.dailyChatMessages === null || (Number.isInteger(e.dailyChatMessages) && e.dailyChatMessages > 0)).toBe(true);
      expect(e.journeyStations === 'all' || (Number.isInteger(e.journeyStations) && e.journeyStations > 0)).toBe(true);
      expect(p.nameHe).toMatch(/[֐-׿]/);
    }
  });

  it('prices: > 0 for every paid plan, 0 only for free; annual cheaper than 12 × monthly', () => {
    for (const p of PLAN_CATALOG) {
      if (p.id === 'free') {
        expect([p.monthlyIls, p.annualIls, p.sold, p.dbCode]).toEqual([0, 0, false, null]);
        continue;
      }
      expect(p.monthlyIls).toBeGreaterThan(0);
      expect(p.annualIls).toBeGreaterThan(0);
      expect(p.annualIls).toBeLessThan(p.monthlyIls * 12);
      expect(p.dbCode).toBeTruthy();
    }
  });

  it('plans rank upward: a higher plan never has less than a lower one', () => {
    const paid = PLAN_CATALOG.filter((p) => p.id !== 'free');
    const free = catalogPlan('free').entitlements;
    for (const p of paid) {
      expect(p.entitlements.monthlyAiBudgetUsd).toBeGreaterThan(free.monthlyAiBudgetUsd);
      expect(p.entitlements.dailyChatMessages).toBeNull(); // paid = no daily cap, fair use via the budget
    }
    const prem = catalogPlan('premium').entitlements;
    expect(prem.monthlyAiBudgetUsd).toBeGreaterThanOrEqual(catalogPlan('basic').entitlements.monthlyAiBudgetUsd);
  });

  it('whatsapp is in the data model but not sold; sold = basic + premium', () => {
    expect(soldPlans().map((p) => p.id)).toEqual(['basic', 'premium']);
    expect(catalogPlan('whatsapp').sold).toBe(false);
  });

  it('plans.ts and tiers.ts are views of the catalog (no second copy of prices or limits)', () => {
    for (const p of PLANS) {
      const c = catalogPlan(p.id);
      expect([p.name, p.monthlyIls, p.annualIls, p.entitlements]).toEqual([c.nameHe, c.monthlyIls, c.annualIls, c.entitlements]);
    }
    expect(FREE_DAILY_CHAT_MESSAGES).toBe(catalogPlan('free').entitlements.dailyChatMessages);
    expect(FREE_STATIONS).toBe(catalogPlan('free').entitlements.journeyStations);
    expect(featuresOf(catalogPlan('free').entitlements)).toEqual(['sos']);
    expect(featuresOf(catalogPlan(LEGACY_TIER_PLAN.premium).entitlements)).toContain('journey_all_stations');
    expect(TIER_PLAN).toEqual({ free: null, premium: 'basic', pro: 'whatsapp' });
    expect(tierPriceIls('premium', 'monthly')).toBe(getPlan('basic').monthlyIls);
    const src = readFileSync(new URL('../lib/billing/plans.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/monthlyIls:\s*\d/); // prices live only in catalog.ts
  });

  it('DB / purchase codes round-trip ("phone" is the premium plan; legacy tier "premium" is the basic plan)', () => {
    expect(planIdFromDbCode('phone')).toBe('premium');
    expect(planIdFromDbCode('basic')).toBe('basic');
    expect(planIdFromDbCode('nope')).toBeNull();
    expect(planIdFromCode('free')).toBeNull();
    expect(LEGACY_TIER_PLAN.premium).toBe('basic');
  });

  it('migration 000277 upserts billing_plans with exactly the catalog codes, prices, sold flags and entitlements', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/000277_billing_plans_unified_catalog.sql', import.meta.url), 'utf8');
    const rows = [...sql.matchAll(/\('nurawell', '([a-z]+)', '([^']+)', (\d+), 'monthly', true, (?:'[^']*'|null), '(\{[^']*\})'::jsonb, (true|false), \d+\)/g)];
    const dbPlans = PLAN_CATALOG.filter((p) => p.dbCode);
    expect(rows.map((r) => r[1])).toEqual(dbPlans.map((p) => p.dbCode));
    for (const p of dbPlans) {
      const r = rows.find((x) => x[1] === p.dbCode)!;
      expect(r[2]).toBe(p.nameHe);
      expect(Number(r[3])).toBe(priceAgorot(p, 'monthly'));
      expect(JSON.parse(r[4])).toEqual(planFeaturesJson(p));
      expect(r[5] === 'true').toBe(p.sold);
    }
  });

  it('BILLING_ENFORCE: off by default, shadow, on only for "1"', () => {
    expect(billingEnforceMode({})).toBe('off');
    expect(billingEnforceMode({ BILLING_ENFORCE: 'true' })).toBe('off');
    expect(billingEnforceMode({ BILLING_ENFORCE: 'shadow' })).toBe('shadow');
    expect(billingEnforceMode({ BILLING_ENFORCE: '1' })).toBe('on');
  });
});
