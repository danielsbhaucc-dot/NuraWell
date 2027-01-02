#!/usr/bin/env node
/**
 * Finds a newer version of each model in apps/web/lib/ai/models.ts, inside the same family and never at a higher price.
 *
 *   node scripts/model-updates.mjs            report only (Hebrew markdown)
 *   node scripts/model-updates.mjs --write    also write the updates into apps/web/lib/ai/models.ts
 *
 * .github/workflows/model-updates.yml runs it every week. Slugs that start with `~` always point to the newest
 * version by themselves (OpenRouter alias) and are skipped. No API key needed; sends no user data.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DAY = 86_400_000;
/** a new version waits this long, so early problems surface elsewhere first */
export const MIN_AGE_DAYS = 14;
export const RETIRE_WARNING_DAYS = 90;

/** 'openai/gpt-5.6-terra' → { family: 'openai/gpt-*-terra', version: [5, 6] }; null when the name has no version */
export function parseSlug(slug) {
  const m = slug.match(/^([a-z][a-z0-9-]*\/[a-z]+(?:-[a-z]+)*)-(\d{1,2}(?:\.\d{1,2})?)((?:-[a-z0-9]+)*)$/);
  if (!m || /-(?:\d{3,}|preview|beta|exp)/.test(m[3])) return null;
  return { family: `${m[1]}-*${m[3]}`, version: m[2].split('.').map(Number) };
}

const newer = (a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0);
const price = (m) => [Number(m.pricing?.prompt), Number(m.pricing?.completion)];
/** request options this app sends; other listed options do not matter */
const USED = new Set(['response_format', 'structured_outputs', 'tools', 'temperature', 'reasoning', 'max_tokens']);
const includesAll = (have = [], need = []) => need.every((x) => have.includes(x));
/** The app asks some models for no thinking or little thinking; a version that rejects that needs a code change first. */
const needsCode = (from, to) =>
  Boolean(to.reasoning?.mandatory && !from.reasoning?.mandatory) ||
  ['none', 'minimal', 'low'].some((e) => from.reasoning?.supported_efforts?.includes(e) && !to.reasoning?.supported_efforts?.includes(e));

/** entries: [{ key, slug }], models: OpenRouter's list → what to change, what costs more, what is retiring */
export function planUpdates(entries, models, now = Date.now()) {
  const byId = new Map(models.map((m) => [m.id, m]));
  const updates = [];
  const pricier = [];
  const manual = [];
  const retiring = [];
  for (const { key, slug } of entries) {
    const current = byId.get(slug);
    const parsed = parseSlug(slug);
    if (!current) continue;
    if (current.expiration_date && Date.parse(current.expiration_date) - now < RETIRE_WARNING_DAYS * DAY) {
      retiring.push({ key, slug, date: current.expiration_date });
    }
    if (!parsed) continue;
    const candidates = models
      .map((m) => ({ m, p: parseSlug(m.id) }))
      .filter(
        ({ m, p }) =>
          p?.family === parsed.family &&
          newer(p.version, parsed.version) > 0 &&
          m.created > current.created && // x-ai/grok-4.20 is older than grok-4.5
          !m.expiration_date &&
          now - m.created * 1000 >= MIN_AGE_DAYS * DAY &&
          m.context_length >= Math.min(current.context_length, 200_000) &&
          includesAll(m.supported_parameters, current.supported_parameters?.filter((x) => USED.has(x))) &&
          includesAll(m.architecture?.input_modalities, current.architecture?.input_modalities) &&
          price(m).every((x) => Number.isFinite(x) && x >= 0)
      )
      .sort((a, b) => b.m.created - a.m.created || newer(b.p.version, a.p.version));
    const [cIn, cOut] = price(current);
    const ready = candidates.filter(({ m }) => !needsCode(current, m));
    const same = ready.find(({ m }) => price(m)[0] <= cIn && price(m)[1] <= cOut);
    const row = (m) => ({ key, from: slug, to: m.id, fromPrice: [cIn, cOut], toPrice: price(m) });
    if (same) updates.push(row(same.m));
    const top = candidates[0];
    if (top && top !== same) (needsCode(current, top.m) ? manual : pricier).push(row(top.m));
  }
  return { updates, pricier, manual, retiring };
}

export function readEntries(src) {
  return [...src.matchAll(/^\s*(\w+):\s*\{\s*slug:\s*'([^']+)'/gm)].map((m) => ({ key: m[1], slug: m[2] }));
}

export function applyUpdates(src, updates) {
  let out = src;
  for (const u of updates) out = out.replace(`${u.key}: { slug: '${u.from}'`, () => `${u.key}: { slug: '${u.to}'`);
  return out;
}

const usd = ([i, o]) => `$${(i * 1e6).toFixed(2)} / $${(o * 1e6).toFixed(2)}`;
const table = (rows) =>
  ['| תפקיד | היום | חדש | מחיר היום | מחיר חדש |', '|---|---|---|---|---|', ...rows.map((r) => `| ${r.key} | \`${r.from}\` | \`${r.to}\` | ${usd(r.fromPrice)} | ${usd(r.toPrice)} |`)].join('\n');

/** The section titles are read by Gideon's message (apps/web/lib/ceo/dev-forward-notify.ts). */
export function report({ updates, pricier, manual, retiring }) {
  const parts = [];
  if (updates.length) parts.push(`## גרסאות חדשות, באותו מחיר או בזול יותר\n\n${table(updates)}`);
  if (pricier.length) parts.push(`## גרסאות חדשות שעולות יותר (לא מתעדכנות לבד)\n\n${table(pricier)}`);
  if (manual.length) parts.push(`## גרסאות חדשות שדורשות התאמה בקוד (לא מתעדכנות לבד)\n\n${table(manual)}`);
  if (retiring.length) parts.push(`## יוצאים משימוש בקרוב\n\n${retiring.map((r) => `- ${r.key}: \`${r.slug}\`, עד ${r.date}`).join('\n')}`);
  if (parts.length) parts.push('המחירים הם למיליון טוקנים (קלט / פלט).');
  return parts.join('\n\n');
}

async function main() {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'lib', 'ai', 'models.ts');
  const src = readFileSync(file, 'utf8');
  const res = await fetch('https://openrouter.ai/api/v1/models', {
    headers: { 'User-Agent': 'model-slug-check/1' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`OpenRouter model list: HTTP ${res.status}`);
  const plan = planUpdates(readEntries(src), (await res.json()).data ?? []);
  if (process.argv.includes('--write') && plan.updates.length) writeFileSync(file, applyUpdates(src, plan.updates));
  console.log(report(plan) || 'כל המודלים מעודכנים.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
