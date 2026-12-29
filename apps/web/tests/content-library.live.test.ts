/**
 * Reads every source of every evidence card again from the web and checks the quotes word for word.
 * Skipped unless asked for (needs network): LIVE_SOURCES=1 npx vitest run tests/content-library.live.test.ts
 * UPDATE_CARDS=1 also saves the credits (title, authors, year, date read) into card.json.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkCard, createPubmed, refreshCard, toStored, type StoredCard } from '@platform/content-engine';
import { OFFICIAL_HOSTS } from '@/lib/journey/engine-content';

const ROOT = join(__dirname, '../../../content');
const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(20_000) });
const pubmed = createPubmed(get);

it.runIf(process.env.LIVE_SOURCES).each(readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name))('%s: every quote is in its source', async (dir) => {
  const file = join(ROOT, dir, 'card.json');
  const card = await refreshCard(JSON.parse(readFileSync(file, 'utf8')) as StoredCard, {
    readStudies: pubmed.read,
    readPage: async (url) => {
      const res = await get(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return res.text();
    },
  });
  expect(checkCard(card, { now: new Date(), officialHosts: OFFICIAL_HOSTS })).toEqual([]);
  if (process.env.UPDATE_CARDS) writeFileSync(file, `${JSON.stringify(toStored(card), null, 2)}\n`);
}, 60_000);
