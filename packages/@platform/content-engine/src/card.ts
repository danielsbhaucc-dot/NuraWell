import { fold } from './text';
import type { EvidenceCard, Issue, Source, Strength } from './types';

const RANK: Record<Strength, number> = { weak: 0, moderate: 1, strong: 2 };
const CAP: Record<Source['design'], Strength> = { review: 'strong', official: 'strong', trial: 'moderate', other: 'weak' };
const DAY = 86_400_000;
/** The strongest wording these kinds of source allow. */
export const capFor = (designs: Source['design'][]): Strength => designs.map((d) => CAP[d]).reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'weak');

export type CardRules = {
  now: Date;
  /** Hosts an official page may come from. Studies must come from PubMed. */
  officialHosts: readonly string[];
  /** A source must be re-read after this many days. */
  maxAgeDays?: number;
};

const hostOf = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname : '';
  } catch {
    return '';
  }
};

/** Everything that must hold before a word is written. Empty list = the card may be used. */
export function checkCard(card: EvidenceCard, rules: CardRules): Issue[] {
  const issues: Issue[] = [];
  const add = (where: string, message: string) => issues.push({ code: 'card', where, message });
  const sources = new Map(card.sources.map((s) => [s.id, s]));

  if (sources.size !== card.sources.length) add('sources', 'duplicate source id');
  if (new Set(card.sources.map((s) => fold(s.by))).size < 2) add('sources', 'needs at least two independent sources');
  if (!card.claims.length) add('claims', 'no claims');
  if (new Set(card.claims.map((c) => c.id)).size !== card.claims.length) add('claims', 'duplicate claim id');

  for (const s of card.sources) {
    const host = hostOf(s.url);
    const trusted = s.design === 'official'
      ? rules.officialHosts.some((h) => host === h || host.endsWith(`.${h}`))
      : host === 'pubmed.ncbi.nlm.nih.gov';
    if (!trusted) add(s.id, `source is not on the trusted list: ${host || s.url}`);
    if (!s.title.trim() || !s.by.trim() || !/^\d{4}$/.test(s.year)) add(s.id, 'title, author and year are required for the credit');
    const age = (rules.now.getTime() - Date.parse(s.readAt)) / DAY;
    if (!(age >= -1 && age <= (rules.maxAgeDays ?? 365))) add(s.id, 'source must be read again');
  }

  for (const c of card.claims) {
    if (!c.evidence.length) add(c.id, 'claim has no evidence');
    let cap = -1;
    for (const e of c.evidence) {
      const s = sources.get(e.sourceId);
      if (!s) {
        add(c.id, `unknown source ${e.sourceId}`);
        continue;
      }
      if (e.quote.trim().length < 15 || !fold(s.text).includes(fold(e.quote))) add(c.id, `quote is not in ${s.id}: "${e.quote.slice(0, 60)}"`);
      cap = Math.max(cap, RANK[CAP[s.design]]);
    }
    if (cap >= 0 && RANK[c.strength] > cap) add(c.id, `"${c.strength}" is more than its sources allow`);
    if (c.strength !== 'strong' && !c.caveat?.trim()) add(c.id, 'a claim that is not strong needs a caveat');
  }
  return issues;
}
