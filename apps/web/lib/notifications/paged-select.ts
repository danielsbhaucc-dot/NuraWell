/**
 * Paged reads for the proactive cron jobs.
 *
 * PostgREST caps every response at the project's max-rows (1000 by default): `.limit(20000)` silently returns
 * the first 1000, and a bare `.select()` on a growing table returns an arbitrary first page. These helpers walk
 * `.range()` pages (the query must carry a stable `.order()`), stop at `maxRows`, and THROW on any page error:
 * a proactive job must fail closed (skip the run, surface the error) rather than act on a partial picture.
 */
export type PageResult<T> = { data: T[] | null; error: { message: string } | null | unknown };
export type RangeQuery<T> = { range(from: number, to: number): PromiseLike<PageResult<T>> };

export const DEFAULT_PAGE_SIZE = 1000;

function errMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}

export class PagedSelectError extends Error {}

export async function selectAllPages<T>(
  makeQuery: () => RangeQuery<T>,
  opts: { pageSize?: number; maxRows?: number; label?: string } = {}
): Promise<{ rows: T[]; truncated: boolean }> {
  const pageSize = Math.max(1, Math.min(opts.pageSize ?? DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE));
  const maxRows = Math.max(1, opts.maxRows ?? 50_000);
  const rows: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1;
    const { data, error } = await makeQuery().range(from, to);
    if (error) throw new PagedSelectError(`${opts.label ?? 'paged select'}: ${errMessage(error)}`);
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < to - from + 1) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

/**
 * `.in(user_id, chunk)` queries for many users: chunks (URL length) × pages (max-rows), in parallel per chunk.
 * Any chunk error throws (fail closed) instead of being dropped.
 */
export async function selectForUserChunksPaged<T>(
  userIds: readonly string[],
  makeQuery: (ids: string[]) => RangeQuery<T>,
  opts: { chunkSize?: number; maxRowsPerChunk?: number; label?: string } = {}
): Promise<T[]> {
  if (userIds.length === 0) return [];
  const chunkSize = Math.max(1, opts.chunkSize ?? 300);
  const chunks: string[][] = [];
  for (let i = 0; i < userIds.length; i += chunkSize) chunks.push(userIds.slice(i, i + chunkSize));
  const results = await Promise.all(
    chunks.map((c) => selectAllPages(() => makeQuery(c), { maxRows: opts.maxRowsPerChunk ?? 50_000, label: opts.label }))
  );
  return results.flatMap((r) => r.rows);
}

/** Wall-clock budget for a job inside its function's maxDuration: stop starting new work past the deadline. */
export function makeDeadline(budgetMs: number, nowMs: () => number = Date.now): { expired: () => boolean; remainingMs: () => number } {
  const end = nowMs() + budgetMs;
  return { expired: () => nowMs() >= end, remainingMs: () => Math.max(0, end - nowMs()) };
}
