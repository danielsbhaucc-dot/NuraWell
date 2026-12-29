/** One way to write spaces, dashes and quote marks. */
const tidy = (s: string): string =>
  s
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u05F3]/g, "'")
    .replace(/[\u201C\u201D\u05F4]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/** Loose equality for quotes: case, whitespace, dashes and quote marks do not matter. Words and numbers do. */
export const fold = (s: string): string => tidy(s).toLowerCase();

/**
 * The passage of the source that a quote was taken from, or null. Copying a study, a model often leaves out the statistics in
 * brackets. Only that is forgiven, and what comes back is the source's own passage, brackets included, so nothing left out stays hidden.
 */
export function passageOf(quote: string, source: string): string | null {
  const text = tidy(source);
  const q = tidy(quote);
  if (!q) return null;
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at >= 0) return text.slice(at, at + q.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const aside = '(?: \\([^()]{1,300}\\))?';
  const words = q.split(' ').map((w) => { const end = /[.,;:]$/.exec(w)?.[0] ?? ''; return esc(end ? w.slice(0, -1) : w) + (end ? aside + esc(end) : ''); });
  return new RegExp(words.join(`${aside} `), 'i').exec(text)?.[0] ?? null;
}

/** A model often joins two parts of a passage with "...", or wraps it in quote marks. Each part is a quote of its own, to be found word for word. */
export const quoteParts = (quote: string, min: number): string[] => {
  const text = quote.trim();
  const mark = (c: string | undefined) => !!c && '"\'“”״'.includes(c);
  let from = 0;
  let to = text.length;
  while (from < to && mark(text[from])) from++;
  while (to > from && mark(text[to - 1])) to--;
  return text.slice(from, to).split(/\.{3,}|…/).map((q) => q.trim()).filter((q) => q.length >= min);
};

/** First JSON object in a model reply (code fences and chatter allowed), or null. */
export function readJson(raw: string): unknown {
  const from = raw.indexOf('{');
  const to = raw.lastIndexOf('}');
  if (from < 0 || to <= from) return null;
  try {
    return JSON.parse(raw.slice(from, to + 1));
  } catch {
    return null;
  }
}

/** Letters of a script that is neither Hebrew nor Latin (models sometimes slip one in). */
const FOREIGN = /(?![\p{Script=Hebrew}\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u;
/** Mostly Hebrew. A study name or an abbreviation in Latin letters is fine. */
export const isHebrew = (s: string): boolean => (s.match(/[\u05D0-\u05EA]/g)?.length ?? 0) > (s.match(/[A-Za-z]/g)?.length ?? 0);
export const foreignLetter = (s: string): string | null => FOREIGN.exec(s)?.[0] ?? null;
