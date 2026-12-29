import type { Source, StudyDesign } from './types';

/**
 * PubMed through the free NCBI E-utilities (no key, up to 3 requests a second).
 * Real records only: title, authors and abstract come from the library, never from a model.
 */
const BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
type Fetch = (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** Everything from "<" to the next ">" goes, and so does a tag that was cut off. In one pass, so nothing can be put together from what is left. */
const withoutTags = (xml: string): string => xml.split('<').map((part, i) => (i === 0 ? part : part.includes('>') ? part.slice(part.indexOf('>') + 1) : '')).join('');

function plain(xml: string): string {
  return withoutTags(xml)
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (all, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Text of every <tag> element. Splits on the closing tag, so it stays linear on large replies. */
function elements(xml: string, tag: string): string[] {
  const out: string[] = [];
  for (const part of xml.split(`</${tag}>`).slice(0, -1)) {
    const open = Math.max(part.lastIndexOf(`<${tag}>`), part.lastIndexOf(`<${tag} `));
    if (open >= 0) out.push(part.slice(part.indexOf('>', open) + 1));
  }
  return out;
}

function designOf(types: string[]): StudyDesign {
  const t = types.join('|').toLowerCase();
  if (/meta-analysis|systematic review/.test(t)) return 'review';
  if (/randomized controlled trial/.test(t)) return 'trial';
  return 'other';
}

export function parsePubmed(xml: string, readAt: string): Source[] {
  return elements(xml, 'PubmedArticle').flatMap((a) => {
    const pmid = plain(elements(a, 'PMID')[0] ?? '');
    const text = elements(a, 'AbstractText').map(plain).filter(Boolean).join(' ');
    if (!/^\d+$/.test(pmid) || !text) return []; // no abstract: nothing to check a quote against
    const names = elements(elements(a, 'AuthorList')[0] ?? '', 'LastName').map(plain);
    const pubDate = elements(a, 'PubDate')[0] ?? '';
    return [{
      id: `pmid-${pmid}`,
      design: designOf(elements(a, 'PublicationType').map(plain)),
      title: plain(elements(a, 'ArticleTitle')[0] ?? ''),
      by: names.length > 3 ? `${names.slice(0, 3).join(', ')} et al.` : names.join(', '),
      year: /\d{4}/.exec(pubDate)?.[0] ?? '',
      journal: plain(elements(a, 'ISOAbbreviation')[0] ?? ''),
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      text,
      readAt,
    }];
  });
}

/** The library allows three requests a second without a key, and answers 429 above that. */
const GAP_MS = 400;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createPubmed(fetchText: Fetch, now: () => Date = () => new Date(), pause: (ms: number) => Promise<void> = wait) {
  let first = true;
  const get = async (path: string, params: Record<string, string>) => {
    for (let attempt = 1; ; attempt++) {
      if (!first) await pause(GAP_MS);
      first = false;
      const res = await fetchText(`${BASE}/${path}?${new URLSearchParams({ db: 'pubmed', ...params })}`);
      if (res.ok) return res.text();
      if (attempt === 3 || (res.status !== 429 && res.status < 500)) throw new Error(`pubmed ${path}: HTTP ${res.status}`);
      await pause(1500 * attempt);
    }
  };
  return {
    /** Ids by relevance. Reviews only by default: one good review beats ten single trials. */
    async search(term: string, o: { limit?: number; kind?: 'reviews' | 'trials' | 'any' } = {}): Promise<string[]> {
      const only = { reviews: 'meta-analysis[pt] OR systematic review[pt]', trials: 'randomized controlled trial[pt]', any: '' }[o.kind ?? 'reviews'];
      const q = only ? `(${term}) AND (${only})` : term;
      const body = JSON.parse(await get('esearch.fcgi', { term: q, retmode: 'json', sort: 'relevance', retmax: String(o.limit ?? 8) })) as {
        esearchresult?: { idlist?: string[] };
      };
      return (body.esearchresult?.idlist ?? []).filter((id) => /^\d+$/.test(id));
    },
    async read(ids: string[]): Promise<Source[]> {
      if (!ids.length) return [];
      return parsePubmed(await get('efetch.fcgi', { id: ids.join(','), rettype: 'abstract', retmode: 'xml' }), now().toISOString().slice(0, 10));
    },
  };
}
