/**
 * Safe PostgREST `or()` ilike filter for a free-text search term.
 * The value is double-quoted (comma/parentheses are syntax in or-filters) and
 * LIKE wildcards are escaped, so user input can only ever be a literal substring.
 */
const SEARCH_ESCAPES: Record<string, string> = { '\\': '\\\\\\\\', '%': '\\\\%', _: '\\\\_', '"': '\\"' };

export function ilikeOrFilter(columns: string[], term: string): string {
  const quoted = `"%${term.trim().replace(/[\\%_"]/g, (c) => SEARCH_ESCAPES[c]!)}%"`;
  return columns.map((c) => `${c}.ilike.${quoted}`).join(',');
}
