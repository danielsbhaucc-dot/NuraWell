/**
 * Reading aids that need the page itself: the text to read aloud and the page outline (headings and landmarks).
 * Pure DOM reads, no network. Speech runs in the browser through the Web Speech API (the widget calls it).
 */

/** Long utterances are cut off by some engines (Chrome stops after ~15s), so text is spoken in sentence chunks. */
export function speechChunks(text: string, max = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?:;\n]+[.!?:;]*\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = '';
  for (const raw of sentences) {
    let part = raw.trim();
    while (part.length > max) { // one very long sentence: cut at the last space before max
      const cut = part.lastIndexOf(' ', max);
      const at = cut > max / 2 ? cut : max;
      if (cur) { out.push(cur); cur = ''; }
      out.push(part.slice(0, at).trim()); part = part.slice(at).trim();
    }
    if (!part) continue;
    if ((cur + ' ' + part).trim().length > max) { if (cur) out.push(cur); cur = part; }
    else cur = (cur + ' ' + part).trim();
  }
  if (cur) out.push(cur);
  return out;
}

/** What "read the page" reads: the user's selection if there is one, else the main content, capped at 8000 characters. */
export function readableText(doc: Document, rootId: string, cap = 8000): string {
  const sel = doc.defaultView?.getSelection?.()?.toString().trim();
  if (sel) return sel.slice(0, cap);
  const main = doc.querySelector<HTMLElement>('main, [role="main"]');
  const scopes = main ? [main] : (Array.from(doc.body.children) as HTMLElement[]).filter((el) => el.id !== rootId && !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName));
  return scopes.map((el) => el.innerText ?? el.textContent ?? '').join('\n').trim().slice(0, cap);
}

export interface OutlineItem { el: HTMLElement; kind: string; label: string; level: number }

const LANDMARKS: ReadonlyArray<[string, string]> = [
  ['header, [role="banner"]', 'כותרת עליונה'],
  ['nav, [role="navigation"]', 'ניווט'],
  ['main, [role="main"]', 'תוכן ראשי'],
  ['aside, [role="complementary"]', 'תוכן משלים'],
  ['form[aria-label], form[aria-labelledby], [role="search"]', 'טופס'],
  ['footer, [role="contentinfo"]', 'כותרת תחתונה'],
];

const isShown = (el: HTMLElement) => {
  // [inert] is not checked: the open sheet makes the whole page inert while the outline is built.
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  const view = el.ownerDocument.defaultView;
  const cs = view?.getComputedStyle(el);
  return !cs || (cs.display !== 'none' && cs.visibility !== 'hidden');
};

const nameOf = (el: HTMLElement): string => {
  const doc = el.ownerDocument;
  const by = el.getAttribute('aria-labelledby');
  const fromIds = by ? by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' ') : '';
  return (el.getAttribute('aria-label') || fromIds || '').replace(/\s+/g, ' ').trim();
};

/**
 * Landmarks first (in page order), then headings h1–h3, at most 60 entries. Each entry keeps its element,
 * so the widget can move focus there. Nested landmarks inside header/footer are kept: they are real regions.
 */
export function pageOutline(doc: Document, rootId: string, limit = 60): OutlineItem[] {
  const skip = (el: Element) => !!el.closest(`#${rootId}`);
  const out: OutlineItem[] = [];
  const seen = new Set<Element>();
  for (const [sel, kind] of LANDMARKS) {
    for (const el of Array.from(doc.querySelectorAll<HTMLElement>(sel))) {
      if (seen.has(el) || skip(el) || !isShown(el)) continue;
      seen.add(el);
      out.push({ el, kind, label: nameOf(el) || kind, level: 0 });
    }
  }
  out.sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 /* FOLLOWING */ ? -1 : 1));
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('h1, h2, h3, [role="heading"][aria-level="1"], [role="heading"][aria-level="2"], [role="heading"][aria-level="3"]'))) {
    if (skip(el) || !isShown(el)) continue;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const level = /^H[1-6]$/.test(el.tagName) ? Number(el.tagName[1]) : Number(el.getAttribute('aria-level') ?? 2);
    out.push({ el, kind: `כותרת ${level}`, label: text.slice(0, 90), level });
  }
  return out.slice(0, limit);
}
