/**
 * אזור שמור לכפתור הצף + בדיקת חפיפה.
 * שורש הבעיה "הכפתור מכסה כפתור": הכפתור הצף יושב ב־position:fixed מעל תוכן שהמארח לא יודע עליו.
 * הפתרון בשתי שכבות:
 *  1. חוזה CSS: הערכה מפרסמת על <html> את --a11y-fab-reserve-block / --a11y-fab-reserve-inline,
 *     והמארח מרפד בהם תחתית של טפסים/סרגלים קבועים (או משתמש ב־fabReserveCss()).
 *  2. הרמה אוטומטית: אלמנטים קבועים/דביקים בתחתית ו־[data-a11y-avoid] נמדדים, והכפתור עולה מעליהם.
 * ובבדיקות: findFabOverlaps() מחזיר כל חפיפה — 0 זה התנאי לשחרור.
 */
export interface Box { left: number; top: number; right: number; bottom: number }

const INTERACTIVE = 'a[href],button,input,select,textarea,[role="button"],[tabindex]';
export const DEFAULT_AVOID = '[data-a11y-avoid], button[type="submit"], [data-a11y-primary]';

export function boxesOverlap(a: Box, b: Box, margin = 0): boolean {
  return a.left < b.right + margin && a.right + margin > b.left && a.top < b.bottom + margin && a.bottom + margin > b.top;
}

export function fabReserve(size: number, gap: number): { block: number; inline: number } {
  return { block: size + gap * 2, inline: size + gap * 2 };
}

/** CSS למארח: מחלקה שמרפדת את התחתית בדיוק בגובה האזור השמור (כולל safe-area של המכשיר). */
export function fabReserveCss(cls = 'a11y-fab-safe'): string {
  if (!/^[a-zA-Z][\w-]{0,60}$/.test(cls)) throw new Error('invalid class');
  return `.${cls}{padding-block-end:calc(var(--a11y-fab-reserve-block, 88px) + var(--a11y-fab-lift, 0px) + env(safe-area-inset-bottom, 0px));}`;
}

/**
 * כמה להרים את הכפתור (px מעל המיקום הבסיסי) כדי שלא יחפוף אף מכשול.
 * fab: המלבן של הכפתור במיקום הבסיסי. מוגבל ל־maxLift כדי שלא יברח מהמסך.
 */
export function liftToClear(fab: Box, obstacles: Box[], gap: number, maxLift: number): number {
  let lift = 0;
  for (let i = 0; i < 8; i++) {
    const cur: Box = { ...fab, top: fab.top - lift, bottom: fab.bottom - lift };
    const hits = obstacles.filter((o) => boxesOverlap(cur, o, gap / 2));
    if (!hits.length) return lift;
    const need = Math.max(...hits.map((o) => cur.bottom - o.top + gap / 2));
    lift += Math.max(1, Math.ceil(need));
    if (lift > maxLift) return maxLift;
  }
  return Math.min(lift, maxLift);
}

/**
 * The lowest lift (0…maxLift) at which the FAB overlaps no obstacle. Candidates are "stay" and "just above
 * each obstacle", so the FAB can land in a gap between a bottom sheet and a sticky header instead of only
 * climbing until it hits the next thing. When no candidate is free, falls back to liftToClear.
 */
export function findFreeLift(fab: Box, obstacles: Box[], gap: number, maxLift: number, soft: Box[] = []): number {
  const at = (lift: number): Box => ({ ...fab, top: fab.top - lift, bottom: fab.bottom - lift });
  const clear = (lift: number, list: Box[]) => !list.some((o) => boxesOverlap(at(lift), o, gap / 2));
  const h = fab.bottom - fab.top;
  // Slots: stay put, just above each obstacle, or just below it (the gap under a sticky header).
  const candidates = [0, ...[...obstacles, ...soft].flatMap((o) => [Math.ceil(fab.bottom - o.top + gap / 2) + 1, Math.floor(fab.top - o.bottom - gap / 2) - 1])]
    .filter((l) => l >= 0 && l <= maxLift)
    .sort((a, b) => a - b);
  // Hard obstacles (pinned controls) must be cleared. Soft ones (page text under the FAB) are avoided
  // only when a slot clears both: climbing a column of text must never land the FAB on a sticky header.
  for (const l of candidates) if (clear(l, obstacles) && clear(l, soft)) return l;
  for (const l of candidates) if (clear(l, obstacles)) return l;
  if (!candidates.length) return liftToClear(fab, obstacles, gap, maxLift);
  // Nothing is free (a notice that fills the screen at large text): cover as little of the controls as
  // possible, instead of climbing to the top edge.
  const area = (l: number) => obstacles.reduce((sum, o) => {
    const b = at(l), w = Math.min(b.right, o.right) - Math.max(b.left, o.left), v = Math.min(b.bottom, o.bottom) - Math.max(b.top, o.top);
    return sum + (w > 0 && v > 0 ? w * v : 0);
  }, 0);
  let best = candidates[0]!, bestArea = area(best);
  for (const l of candidates) { const a = area(l); if (a < bestArea) { best = l; bestArea = a; } }
  return best;
}

const visible = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
};

/** סרגל תחתון: fixed/sticky, או absolute שיושב על תחתית חלון התצוגה (למשל תפריט תחתון ב־React Native Web). */
export function isViewportBottomBar(pos: string, r: Box, vh: number): boolean {
  const h = r.bottom - r.top;
  // A fixed sheet anchored to the bottom edge (cookie notice, bottom drawer) counts however tall it is,
  // up to a full-screen overlay. It used to be ignored above 60% of the viewport, so the FAB sat on its links.
  if ((pos === 'fixed' || pos === 'sticky') && r.bottom >= vh - 24 && r.bottom <= vh + 24 && h < vh * 0.9) return true;
  if (h >= vh * 0.6 || r.top <= vh * 0.45) return false;
  if (pos === 'fixed' || pos === 'sticky') return r.bottom > vh / 2;
  if (pos === 'absolute') return r.bottom >= vh - 16;
  return false;
}

/** מכשולים: [data-a11y-avoid]/submit/ראשי + סרגלים בתחתית החלון (כולל position:absolute). */
export function collectObstacles(doc: Document, avoid = DEFAULT_AVOID, rootId = 'ca11y-root'): Box[] {
  const out: Box[] = [];
  const vh = doc.defaultView?.innerHeight ?? 800;
  const skip = (el: Element) => !!el.closest(`#${rootId}`);
  for (const el of Array.from(doc.querySelectorAll(avoid))) if (!skip(el) && visible(el)) out.push(el.getBoundingClientRect());
  for (const el of Array.from(doc.querySelectorAll('body *'))) {
    if (skip(el)) continue;
    const pos = getComputedStyle(el).position;
    const r = el.getBoundingClientRect();
    if (isViewportBottomBar(pos, r, vh) && visible(el)) {
      // מכשול = הילדים האינטראקטיביים שלו (סרגל רחב לא אמור לדחוף אם יש בו רווח ריק מול הכפתור)
      // A tall sheet (over 30% of the viewport) is one obstacle: the FAB goes above it, not onto its copy.
      const kids = r.bottom - r.top > vh * 0.3 ? [] : Array.from(el.querySelectorAll(INTERACTIVE)).filter(visible);
      if (kids.length) for (const k of kids) out.push(k.getBoundingClientRect());
      else out.push(r);
    } else if ((pos === 'fixed' || pos === 'sticky') && r.bottom > 0 && r.top < vh && visible(el)) {
      // Any other pinned element in view (a sticky header, a side rail, a notice that fills the screen
      // at large text): its controls stay put while the page scrolls, so the FAB must not land on them.
      for (const k of Array.from(el.querySelectorAll(INTERACTIVE))) {
        if (skip(k) || !visible(k)) continue;
        const kr = k.getBoundingClientRect();
        if (kr.bottom > 0 && kr.top < vh) out.push(kr);
      }
    }
  }
  return out;
}

const FLOW_SEL = 'a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"],p,h1,h2,h3,h4,h5,h6,span,label,li,img,[data-a11y-avoid]';

/**
 * In-flow interactive elements and text that currently sit under the FAB box.
 * Used so auto-lift also clears scrollable content (chips, captions), not only pinned bars.
 * Large page-section boxes are skipped so a full-width card does not shove the FAB off-screen.
 */
export function collectFlowOverlaps(doc: Document, fab: Box, gap = 16, rootId = 'ca11y-root'): Box[] {
  const out: Box[] = [];
  const vw = doc.defaultView?.innerWidth ?? 400;
  const vh = doc.defaultView?.innerHeight ?? 800;
  const pad: Box = { left: fab.left - gap, right: fab.right + gap, top: fab.top - gap, bottom: fab.bottom + gap };
  const fast = hitTestOverlaps(doc, pad, vw, vh, rootId);
  if (fast) return fast;
  for (const el of Array.from(doc.querySelectorAll(FLOW_SEL))) {
    if (el.closest(`#${rootId}`) || !visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.height >= vh * 0.4 || r.width >= vw * 0.9) continue;
    if (boxesOverlap(pad, r, 0)) out.push(r);
  }
  // RN Web <Text> is often a bare div, which FLOW_SEL misses. Use the text range.
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const text = (n.textContent || '').trim();
    if (!text) continue;
    const parent = n.parentElement;
    if (!parent || parent.closest(`#${rootId}`) || !visible(parent)) continue;
    if (typeof doc.createRange !== 'function') break;
    const range = doc.createRange();
    range.selectNodeContents(n);
    if (typeof range.getBoundingClientRect !== 'function') break;
    const r = range.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (r.height >= vh * 0.4 || r.width >= vw * 0.9) continue;
    if (boxesOverlap(pad, r, 0)) out.push(r);
  }
  return out;
}

/**
 * Fast path for collectFlowOverlaps in a real browser: hit-test a 3×7 grid inside the padded FAB box
 * (rows ~15px apart, less than one line of text) instead of scanning the whole page. Returns null where
 * elementsFromPoint is missing (jsdom), so the caller falls back to the full scan.
 */
function hitTestOverlaps(doc: Document, pad: Box, vw: number, vh: number, rootId: string): Box[] | null {
  // axe-core installs an elementsFromPoint shim on jsdom that calls the missing elementFromPoint: treat as absent.
  if (typeof doc.elementsFromPoint !== 'function' || typeof doc.elementFromPoint !== 'function') return null;
  const xs = [0.1, 0.5, 0.9].map((f) => pad.left + (pad.right - pad.left) * f);
  const ys = Array.from({ length: 7 }, (_, i) => pad.top + ((pad.bottom - pad.top) * (i + 0.5)) / 7);
  const hits = new Set<Element>();
  for (const x of xs) for (const y of ys) {
    if (x < 0 || y < 0 || x > vw || y > vh) continue;
    let stack: Element[];
    try { stack = doc.elementsFromPoint(x, y); } catch { return null; }
    for (const el of stack) {
      if (el === doc.body || el === doc.documentElement || el.closest(`#${rootId}`)) continue;
      hits.add(el);
    }
  }
  const out: Box[] = [];
  const small = (r: DOMRect | Box) => r.right - r.left >= 1 && r.bottom - r.top >= 1 && r.bottom - r.top < vh * 0.4 && r.right - r.left < vw * 0.9;
  for (const el of hits) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (el.matches(FLOW_SEL) && small(r) && boxesOverlap(pad, r, 0)) out.push(r);
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType !== 3 || !(n.textContent ?? '').trim()) continue;
      const range = doc.createRange(); range.selectNodeContents(n);
      const tr = range.getBoundingClientRect();
      if (small(tr) && boxesOverlap(pad, tr, 0)) out.push(tr);
    }
  }
  return out;
}

export interface Overlap { selector: string; text: string; fab: Box; other: Box }

const pinned = (el: Element): boolean => {
  const vh = el.ownerDocument.defaultView?.innerHeight ?? 0;
  for (let n: Element | null = el; n && n !== n.ownerDocument.body; n = n.parentElement) {
    const p = getComputedStyle(n).position;
    if (p === 'fixed' || p === 'sticky') return true;
    if (p === 'absolute' && isViewportBottomBar(p, n.getBoundingClientRect(), vh)) return true;
  }
  return el.matches('[data-a11y-avoid]');
};

/**
 * עוזר לבדיקות (Playwright/jsdom): כל אלמנט אינטראקטיבי גלוי שהכפתור הצף חופף.
 * ריק ⇒ תקין. נקרא בתוך הדף (page.evaluate) או ב־jsdom.
 * pinnedOnly: רק אלמנטים קבועים/דביקים/[data-a11y-avoid] — אלה שהגלילה לא מזיזה ולכן חייבים להיות פנויים בכל מצב.
 * בלי pinnedOnly: הכול — להריץ אחרי גלילה לסוף הדף, כדי לוודא שהריפוד השמור (.a11y-fab-safe) מספיק.
 */
export function findFabOverlaps(doc: Document, opts: { fab?: string; targets?: string; margin?: number; pinnedOnly?: boolean } = {}): Overlap[] {
  const fab = doc.querySelector(opts.fab ?? '#ca11y-root .ca11y-fab');
  if (!fab || !visible(fab)) return [];
  const fr = fab.getBoundingClientRect();
  const sel = opts.targets ?? 'a[href],button,input,select,textarea,[role="button"],[role="link"],[data-a11y-avoid]';
  const out: Overlap[] = [];
  for (const el of Array.from(doc.querySelectorAll(sel))) {
    if (el.closest('#ca11y-root') || !visible(el) || (opts.pinnedOnly && !pinned(el))) continue;
    const r = el.getBoundingClientRect();
    if (boxesOverlap(fr, r, opts.margin ?? 0)) {
      const id = el.id ? `#${el.id}` : el.tagName.toLowerCase();
      out.push({ selector: id, text: (el.textContent ?? '').trim().slice(0, 40), fab: fr, other: r });
    }
  }
  return out;
}
