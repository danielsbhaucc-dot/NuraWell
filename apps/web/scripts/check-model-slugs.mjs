#!/usr/bin/env node
/**
 * Validate the model slugs of lib/ai/models.ts (defaults + any env overrides set in this shell)
 * against OpenRouter's public model list. Not wired into CI — run by hand before a model change:
 *
 *   node scripts/check-model-slugs.mjs            (from apps/web)
 *
 * Also checks slugs written directly in lib/ and app/ (they are invisible to the registry), and warns about models
 * that OpenRouter is about to retire.
 *
 * Exit 1 when a slug is not offered by OpenRouter (retired / typo), 0 otherwise.
 * No API key needed; sends no user data.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'lib', 'ai', 'models.ts'), 'utf8');

/** `key: { slug: '…', env: '…' | null }` entries */
const entries = [...src.matchAll(/^\s*(\w+):\s*\{\s*slug:\s*'([^']+)',\s*env:\s*(?:'([^']+)'|null)\s*\}/gm)].map((m) => ({
  key: m[1],
  slug: m[2],
  env: m[3] ?? null,
}));
if (!entries.length) {
  console.error('check-model-slugs: no entries parsed from lib/ai/models.ts');
  process.exit(2);
}

const toCheck = [];
for (const e of entries) {
  toCheck.push({ key: e.key, slug: e.slug, source: 'default' });
  const override = e.env ? process.env[e.env]?.trim() : '';
  if (override && override !== e.slug) toCheck.push({ key: e.key, slug: override, source: `env ${e.env}` });
}

const known = new Set(toCheck.map((c) => c.slug));
const SLUG = /['"`](~?(?:openai|google|meta-llama|anthropic|x-ai|deepseek|qwen|mistralai|moonshotai|z-ai)\/[a-z0-9][a-z0-9.:_-]*)['"`]/g;
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(e.name) && !/\.generated\./.test(e.name)) {
      // comments may name old models
      const code = readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const [, slug] of code.matchAll(SLUG)) {
        if (known.has(slug) || slug === 'openai/gpt-oss') continue; // 'openai/gpt-oss' is a prefix test, not a model
        known.add(slug);
        toCheck.push({ key: '(in code)', slug, source: p.slice(join(here, '..').length + 1) });
      }
    }
  }
}
for (const d of ['lib', 'app']) walk(join(here, '..', d));

const expires = new Map();
async function listIds(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'model-slug-check/1' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const j = await res.json();
  for (const m of j.data ?? []) if (m.expiration_date) expires.set(m.id, m.expiration_date);
  return new Set((j.data ?? []).map((m) => m.id));
}

const available = await listIds('https://openrouter.ai/api/v1/models');
try {
  for (const id of await listIds('https://openrouter.ai/api/v1/embeddings/models')) available.add(id);
} catch {
  /* embeddings list is optional */
}

let missing = 0;
for (const c of toCheck) {
  const ok = available.has(c.slug);
  if (!ok) missing += 1;
  console.log(`${ok ? 'ok     ' : 'MISSING'}  ${c.key.padEnd(20)} ${c.slug}  (${c.source})${ok && expires.has(c.slug) ? `  RETIRES ${expires.get(c.slug)}` : ''}`);
}
console.log(`\n${toCheck.length - missing}/${toCheck.length} slugs available on OpenRouter.`);
process.exit(missing ? 1 : 0);
