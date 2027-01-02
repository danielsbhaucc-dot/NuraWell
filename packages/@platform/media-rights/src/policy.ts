/**
 * Proof of the right to use an image commercially. Travels inside the file itself.
 * An image without a complete record must not be used.
 */
type Base = {
  /** Page that proves where the file came from: the photo's own page, or the generation record. */
  sourceUrl: string;
  licenseName: string;
  /** Full terms, as they apply to this file. */
  licenseUrl: string;
  /** ISO date-time at which the file and its terms were fetched. */
  obtainedAt: string;
  /** SHA-256 of the file exactly as received, before resizing. */
  originalSha256: string;
};
export type StockRights = Base & { kind: 'cc0' | 'stock'; author: string; authorUrl?: string; provider: string };
export type AiRights = Base & { kind: 'ai'; model: string; prompt: string };
export type RightsRecord = StockRights | AiRights;

export type CommercialPolicy = {
  /** Stock sites whose licence was read and allows commercial use. */
  stock: Record<string, { hosts: readonly string[]; licenseUrl: string }>;
  /** Image models whose terms were read and allow commercial use. */
  aiModels: Record<string, { licenseUrl: string }>;
};

export const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

function httpsHost(url: string | undefined): string {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' && !u.username ? u.hostname : '';
  } catch {
    return '';
  }
}
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/** Why this record is not enough for commercial use. Empty = allowed. */
export function rightsProblems(r: RightsRecord, policy: CommercialPolicy): string[] {
  const out: string[] = [];
  if (!httpsHost(r.sourceUrl)) out.push('חסר קישור תקין למקור');
  if (!httpsHost(r.licenseUrl)) out.push('חסר קישור תקין לרישיון');
  if (!r.licenseName?.trim()) out.push('חסר שם רישיון');
  if (!Number.isFinite(Date.parse(r.obtainedAt))) out.push('חסר תאריך');
  if (!/^[0-9a-f]{64}$/.test(r.originalSha256 ?? '')) out.push('חסרה טביעת אצבע של הקובץ המקורי');
  if (r.kind === 'ai') {
    const m = own(policy.aiModels, r.model);
    if (!m) out.push(`המודל ${r.model || '(חסר)'} לא אושר לשימוש מסחרי`);
    else if (m.licenseUrl !== r.licenseUrl) out.push('תנאי השימוש לא תואמים למודל');
    if (!r.prompt?.trim()) out.push('חסר הטקסט שממנו נוצרה התמונה');
  } else {
    if (!r.author?.trim()) out.push('חסר שם היוצר');
    if (r.kind === 'cc0') {
      if (r.licenseUrl !== CC0_URL) out.push('הרישיון אינו CC0');
    } else {
      const s = own(policy.stock, r.provider);
      const host = httpsHost(r.sourceUrl);
      if (!s) out.push(`המאגר ${r.provider || '(חסר)'} לא אושר לשימוש מסחרי`);
      else {
        if (!s.hosts.some((h) => host === h || host.endsWith(`.${h}`))) out.push('הקישור למקור אינו מהמאגר');
        if (s.licenseUrl !== r.licenseUrl) out.push('הרישיון לא תואם למאגר');
      }
    }
  }
  return out;
}

export class RightsError extends Error {
  constructor(readonly problems: string[]) {
    super(`אין אישור לשימוש מסחרי בתמונה: ${problems.join(', ')}`);
    this.name = 'RightsError';
  }
}
export function assertCommercial(r: RightsRecord, policy: CommercialPolicy): void {
  const problems = rightsProblems(r, policy);
  if (problems.length) throw new RightsError(problems);
}

/** One line for the public credits page. */
export const creditLine = (r: RightsRecord): string =>
  r.kind === 'ai' ? `תמונה שנוצרה בבינה מלאכותית (${r.model})` : `צילום: ${r.author}, ${r.provider} (${r.licenseName})`;
