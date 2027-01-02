import type { Source, EvidenceCard } from './types';

/** What a product keeps: credits and quotes. The studies' own text is never stored or republished. */
export type StoredSource = Pick<Source, 'id' | 'design' | 'url'> & Partial<Pick<Source, 'title' | 'by' | 'year' | 'journal' | 'readAt'>>;
export type StoredCard = Omit<EvidenceCard, 'sources'> & { sources: StoredSource[] };

const NAMED: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", rsquo: "'", lsquo: "'", ndash: '-', mdash: '-', lt: '<', gt: '>' };
/** Readable text of an official page. */
export function pageText(html: string): string {
  let out = '';
  let skip = '';
  for (const part of html.split('<')) {
    const end = part.indexOf('>');
    const tag = /^\/?([a-z0-9]+)/i.exec(part)?.[0].toLowerCase() ?? '';
    if (skip) {
      if (tag === `/${skip}`) skip = '';
      else continue;
    } else if (tag === 'script' || tag === 'style') {
      skip = tag;
      continue;
    }
    out += ` ${end >= 0 ? part.slice(end + 1) : part}`;
  }
  return out
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (all, e: string) => {
      if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
      const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reads every source again from where it lives. Run before writing, and once a year. */
export async function refreshCard(
  stored: StoredCard,
  o: { readStudies: (pmids: string[]) => Promise<Source[]>; readPage: (url: string) => Promise<string>; now?: Date }
): Promise<EvidenceCard> {
  const pmids = stored.sources.filter((s) => s.design !== 'official').map((s) => s.id.replace('pmid-', ''));
  const studies = new Map((await o.readStudies(pmids)).map((s) => [s.id, s]));
  const sources = await Promise.all(stored.sources.map(async (s): Promise<Source> => {
    if (s.design !== 'official') {
      const study = studies.get(s.id);
      if (!study) throw new Error(`study not found: ${s.id}`);
      return study; // design, title and year always come from the library
    }
    return { ...s, title: s.title ?? '', by: s.by ?? '', year: s.year ?? '', text: pageText(await o.readPage(s.url)), readAt: (o.now ?? new Date()).toISOString().slice(0, 10) };
  }));
  return { ...stored, sources };
}

export const toStored = (card: EvidenceCard): StoredCard => ({ ...card, sources: card.sources.map(({ text: _text, ...s }) => s) });
