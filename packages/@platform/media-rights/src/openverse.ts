import { CC0_URL } from './policy';

/** CC0 image search through Openverse. Works without a key, up to 10 searches a day. */
export type Cc0Hit = { title: string; author: string; authorUrl?: string; provider: string; sourceUrl: string; fileUrl: string; width: number; height: number };
type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const isHttps = (u: unknown): u is string => typeof u === 'string' && u.startsWith('https://');

export async function searchCc0(q: string, fetchJson: Fetch, limit = 10): Promise<Cc0Hit[]> {
  const res = await fetchJson(`https://api.openverse.org/v1/images/?${new URLSearchParams({ q, license: 'cc0', mature: 'false', page_size: String(limit) })}`);
  if (!res.ok) throw new Error(`openverse: HTTP ${res.status}`);
  const rows = ((await res.json()) as { results?: Array<Record<string, unknown>> }).results ?? [];
  // the index can be wrong or stale: keep only complete rows that say CC0, and confirm on the source page before use
  return rows.flatMap((r) =>
    r.license === 'cc0' && r.license_url === CC0_URL && r.mature === false && isHttps(r.foreign_landing_url) && isHttps(r.url) && typeof r.creator === 'string' && r.creator.trim()
      ? [{
          title: String(r.title ?? ''), author: r.creator, authorUrl: isHttps(r.creator_url) ? r.creator_url : undefined, provider: String(r.source ?? ''),
          sourceUrl: r.foreign_landing_url, fileUrl: r.url, width: Number(r.width) || 0, height: Number(r.height) || 0,
        }]
      : []
  );
}
