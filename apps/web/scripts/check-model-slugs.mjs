#!/usr/bin/env node
/**
 * Validate the model slugs of lib/ai/models.ts (defaults + any env overrides set in this shell)
 * against OpenRouter's public model list. Not wired into CI — run by hand before a model change:
 *
 *   node scripts/check-model-slugs.mjs            (from apps/web)
 *
 * Exit 1 when a slug is not offered by OpenRouter (retired / typo), 0 otherwise.
 * No API key needed; sends no user data.
 */
import { readFileSync } from 'node:fs';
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

async function listIds(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'model-slug-check/1' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const j = await res.json();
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
  console.log(`${ok ? 'ok     ' : 'MISSING'}  ${c.key.padEnd(20)} ${c.slug}  (${c.source})`);
}
console.log(`\n${toCheck.length - missing}/${toCheck.length} slugs available on OpenRouter.`);
process.exit(missing ? 1 : 0);
