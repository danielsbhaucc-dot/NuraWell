import { randomUUID } from 'node:crypto';

type WindowResult<T> = { data: T[] | null; error: { message: string } | null };
export type RotatingBound = { op: 'gte' | 'lt'; pivot: string; limit: number };

/**
 * A capped user scan that is fair across runs. `.limit(N)` with no order (or always by id) hands the same
 * N users the slots every run, and everyone past them never gets a turn. Here every run starts at a random
 * id and wraps: rows with id >= pivot (by id), then from the start up to the pivot.
 * `run` must apply `[op]('id', pivot)`, `.order('id')` and `.limit(limit)` to its query.
 */
export async function selectRotatingWindow<T>(
  run: (bound: RotatingBound) => PromiseLike<WindowResult<T>>,
  limit: number,
  pivot: string = randomUUID()
): Promise<WindowResult<T>> {
  const head = await run({ op: 'gte', pivot, limit });
  if (head.error) return head;
  const first = head.data ?? [];
  if (first.length >= limit) return { data: first, error: null };
  const tail = await run({ op: 'lt', pivot, limit: limit - first.length });
  if (tail.error) return tail;
  return { data: [...first, ...(tail.data ?? [])], error: null };
}

/**
 * Fair order before a per-run cap (`.slice(0, max)`): a fixed order (by id, or by plan order) let the same users
 * take every capped slot while the rest were never reached. Fisher–Yates on a copy.
 */
export function shuffledForCap<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
