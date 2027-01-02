/**
 * What to show when an action failed: the server's own words when they are written for people (in Hebrew),
 * otherwise the fallback. Keeps "Unauthorized", "Unexpected token '<'" and error codes off the screen.
 */
export function hebrewError(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message : error;
  return typeof text === 'string' && /[א-ת]/.test(text) ? text : fallback;
}
