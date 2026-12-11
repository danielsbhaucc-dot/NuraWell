// @vitest-environment jsdom
// Regression tests for the production audit of the widget (December 2026): each block names the bug it pins.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mountA11yWidget, NURAWELL_THEME, DEFAULT_THEME, DEFAULT_SETTINGS, FEATURES, RESERVED_FEATURES, buildEffectsCss, effectiveFeatures,
  applyPxTextScale, a11yBootstrapScript, isViewportBottomBar, liftToClear, findFreeLift, isSafeCachedCss, cssCacheKey, collectObstacles, scriptJson, speechChunks, pageOutline, readableText, CHANGE_EVENT,
  type A11yWidgetHandle, type A11ySettings,
} from '@core/a11y-kit';

const css = (p: Partial<A11ySettings>) => buildEffectsCss({ ...DEFAULT_SETTINGS, ...p }, NURAWELL_THEME, { fontBase: '/a11y-fonts' });
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
let w: A11yWidgetHandle | null = null;

beforeEach(() => {
  localStorage.clear();
  document.head.querySelectorAll('style').forEach((s) => s.remove());
  document.body.innerHTML = '<header><h1>כותרת</h1></header><nav aria-label="ניווט ראשי"><a href="/">בית</a></nav><main><h2>חלק</h2><p>פסקה ראשונה. ועוד משפט!</p><section id="hero" style="background-image:url(/hero.webp)"><p>טקסט על תמונת רקע</p></section><img alt="תמונה" src="/x.png"></main>';
});
afterEach(() => { w?.destroy(); w = null; });

describe('mount is idempotent (React StrictMode, HMR)', () => {
  it('a second mount shares the widget instead of throwing; the last release removes it', () => {
    const a = mountA11yWidget({ theme: NURAWELL_THEME });
    const b = mountA11yWidget({ theme: NURAWELL_THEME });
    expect(document.querySelectorAll('#ca11y-root')).toHaveLength(1);
    a.destroy(); a.destroy(); // releasing twice counts once
    expect(document.getElementById('ca11y-root')).not.toBeNull();
    b.destroy();
    expect(document.getElementById('ca11y-root')).toBeNull();
  });
  it('mount → destroy → mount (StrictMode effect replay) leaves one working widget', () => {
    mountA11yWidget({ theme: NURAWELL_THEME }).destroy();
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    w.set({ boldText: true });
    expect(document.querySelectorAll('#ca11y-root')).toHaveLength(1);
    expect(document.getElementById('ca11y-effects')!.textContent).toContain('font-weight:700');
  });
  it('an orphaned root from another copy of the kit is replaced', () => {
    const stale = document.createElement('div'); stale.id = 'ca11y-root'; document.body.append(stale);
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    expect(document.querySelectorAll('#ca11y-root')).toHaveLength(1);
    expect(document.getElementById('ca11y-root')).not.toBe(stale);
  });
});

describe('effects CSS', () => {
  it('saturation filters <html>, never body children (which broke position:fixed)', () => {
    const c = css({ saturation: 'mono' });
    expect(c).toContain('html{filter:grayscale(1) !important;}');
    expect(c).not.toMatch(/body > [^{]*\{filter/);
  });
  it('hide images keeps sections with a background image (only the image goes)', () => {
    const c = css({ hideImages: true });
    expect(c).toMatch(/\[style\*="background-image" i\][^{]*\{background-image:none !important;\}/);
    expect(c).not.toMatch(/background-image"[^{]*\{visibility:hidden/);
  });
  it('spacing, weight and font rules target text elements, not every box', () => {
    for (const p of [{ lineHeight: 2 }, { letterSpacing: 1 }, { wordSpacing: 1 }, { boldText: true }] as Partial<A11ySettings>[]) {
      const c = css(p);
      expect(c).not.toMatch(/, body > :not\(#ca11y-root\):not\(script\):not\(style\) \*\{/);
      expect(c).toContain(':is(p,li,');
    }
    const f = css({ readableFont: true });
    expect(f).toContain(':not(svg)'); expect(f).toContain(':not([class*="icon" i])');
  });
  it('big cursor keeps a distinct pointer cursor over clickable elements', () => {
    const c = css({ bigCursor: true });
    expect(c).toContain(', pointer !important');
    expect(c).toContain(', auto !important');
  });
  it('content spacing and click-to-speak add their own rules', () => {
    expect(css({ contentSpacing: 2 })).toContain('margin-block-end:1.5em');
    expect(css({ clickToSpeak: true })).toContain(':hover{outline:2px dashed');
  });
  it('keyboard navigation keeps the focused element clear of the reserved FAB strip', () => {
    expect(css({ keyboardNav: true })).toContain('scroll-margin-block:calc(var(--a11y-fab-reserve-block');
  });
});

describe('features are honest', () => {
  it('reserved ids validate but are never shown, and are not in the default theme', () => {
    for (const f of RESERVED_FEATURES) expect(FEATURES).toContain(f);
    for (const f of RESERVED_FEATURES) expect(DEFAULT_THEME.features).not.toContain(f);
    const all = { ...NURAWELL_THEME, features: [...FEATURES] };
    for (const f of RESERVED_FEATURES) expect(effectiveFeatures(all)).not.toContain(f);
  });
  it('page structure lists landmarks and headings, and moves focus to the chosen one', () => {
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    w.open();
    const acc = [...document.querySelectorAll<HTMLButtonElement>('.ca11y-acc')].find((b) => b.textContent?.includes('מבנה הדף'))!;
    acc.click();
    const items = [...document.querySelectorAll<HTMLButtonElement>('.ca11y-struct-item')];
    expect(items.map((b) => b.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('ניווט ראשי'), expect.stringContaining('חלק')]));
    items.find((b) => b.textContent?.includes('חלק'))!.click();
    expect(w.isOpen()).toBe(false);
    expect(document.activeElement?.textContent).toBe('חלק');
  });
  it('fontBase:null hides the dyslexia font control and ignores a saved value', () => {
    localStorage.setItem('core-a11y:v1:nurawell', JSON.stringify({ dyslexiaFont: true }));
    w = mountA11yWidget({ theme: NURAWELL_THEME, fontBase: null });
    expect(document.getElementById('ca11y-root')!.textContent).not.toContain('גופן ידידותי לדיסלקציה');
    expect(w.get().dyslexiaFont).toBe(false);
    expect(document.getElementById('ca11y-effects')!.textContent).not.toContain('CoreA11yAlef');
  });
});

describe('dialog', () => {
  it('the page behind the open sheet is inert, and released on close', () => {
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    w.open();
    expect(document.querySelector('main')!.hasAttribute('inert')).toBe(true);
    expect(document.getElementById('ca11y-root')!.hasAttribute('inert')).toBe(false);
    w.close();
    expect(document.querySelector('[inert]')).toBeNull();
  });
  it('a host element that was already inert stays inert after close', () => {
    document.querySelector('header')!.setAttribute('inert', '');
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    w.open(); w.close();
    expect(document.querySelector('header')!.hasAttribute('inert')).toBe(true);
  });
});

describe('px text', () => {
  it('scales text sized in px (utility classes), restores it, and leaves rem text to the root rule', () => {
    const style = document.createElement('style');
    style.textContent = '.px13{font-size:13px;line-height:18px}.rem{font-size:1rem}';
    document.head.append(style);
    document.body.insertAdjacentHTML('beforeend', '<p class="px13" id="a">קטן</p><p class="rem" id="b">רגיל</p><p class="px13" id="c" style="font-size:12px">inline</p>');
    const a = document.getElementById('a')!, b = document.getElementById('b')!, c = document.getElementById('c')!;
    applyPxTextScale(document, 1.5);
    expect(a.style.fontSize).toBe('19.5px'); expect(a.style.lineHeight).toBe('27px');
    expect(b.style.fontSize).toBe('');
    expect(c.style.fontSize).toBe('18px');
    applyPxTextScale(document, 1);
    expect(a.style.fontSize).toBe(''); expect(c.style.fontSize).toBe('12px');
    expect(document.querySelector('[data-ca11y-px]')).toBeNull();
  });
  it('the widget applies it when text size changes and undoes it on destroy', () => {
    document.body.insertAdjacentHTML('beforeend', '<span id="t" style="font-size:10px">טקסט</span>');
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    w.set({ fontSize: 4 });
    expect(document.getElementById('t')!.style.fontSize).toBe('16px');
    w.destroy(); w = null;
    expect(document.getElementById('t')!.style.fontSize).toBe('10px');
  });
});

describe('media and motion', () => {
  it('a video added after mute is muted too; nothing is unmuted on load', async () => {
    const v0 = document.createElement('video'); v0.id = 'v0'; v0.muted = true; document.body.append(v0);
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    expect((document.getElementById('v0') as HTMLVideoElement).muted).toBe(true);
    w.set({ muteMedia: true });
    const v = document.createElement('video'); document.querySelector('main')!.append(v);
    await tick(400);
    expect(v.muted).toBe(true);
  });
  it('stop animations marks <html> for script animation libraries and fires a change event', () => {
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    let seen: A11ySettings | null = null;
    document.addEventListener(CHANGE_EVENT, (e) => { seen = (e as CustomEvent<A11ySettings>).detail; }, { once: true });
    w.set({ stopAnimations: true });
    expect(document.documentElement.hasAttribute('data-a11y-reduce-motion')).toBe(true);
    expect(seen!.stopAnimations).toBe(true);
    w.set({ stopAnimations: false });
    expect(document.documentElement.hasAttribute('data-a11y-reduce-motion')).toBe(false);
  });
});

describe('no flash before hydration', () => {
  it('saved settings cache their CSS; the bootstrap script paints it before the widget mounts', () => {
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    w.set({ contrast: 'blackYellow' });
    const cached = localStorage.getItem(cssCacheKey('core-a11y:v1:nurawell'))!;
    expect(cached).toContain('#FFE600');
    w.destroy(); w = null;
    expect(document.getElementById('ca11y-effects')).toBeNull();
    new Function(a11yBootstrapScript('core-a11y:v1:nurawell'))();
    expect(document.getElementById('ca11y-effects')!.textContent).toBe(cached);
    w = mountA11yWidget({ theme: NURAWELL_THEME }); // reuses the element
    expect(document.querySelectorAll('#ca11y-effects')).toHaveLength(1);
    w.reset();
    expect(localStorage.getItem(cssCacheKey('core-a11y:v1:nurawell'))).toBeNull();
  });
  it('cached CSS that loads anything from another origin is refused', () => {
    expect(isSafeCachedCss('p{color:red}')).toBe(true);
    expect(isSafeCachedCss('@font-face{src:url("/a11y-fonts/a.woff2")}')).toBe(true);
    expect(isSafeCachedCss('a{background:url(https://evil.test/x)}')).toBe(false);
    expect(isSafeCachedCss('a{background:url(//evil.test/x)}')).toBe(false);
    expect(isSafeCachedCss('@import "x.css";')).toBe(false);
    localStorage.setItem(cssCacheKey('k'), 'a{background:url(https://evil.test/x)}');
    new Function(a11yBootstrapScript('k'))();
    expect(document.getElementById('ca11y-effects')).toBeNull();
    expect(() => a11yBootstrapScript('x"); alert(1); ("')).toThrow();
  });
});

describe('reading helpers', () => {
  it('speechChunks splits on sentences and never exceeds the limit', () => {
    const chunks = speechChunks('משפט ראשון. משפט שני! ' + 'מילה '.repeat(120), 100);
    expect(chunks[0]).toBe('משפט ראשון. משפט שני!');
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(100);
    expect(speechChunks('   ')).toEqual([]);
  });
  it('readableText prefers <main> and skips the widget', () => {
    w = mountA11yWidget({ theme: NURAWELL_THEME });
    const t = readableText(document, 'ca11y-root');
    expect(t).toContain('פסקה ראשונה'); expect(t).not.toContain('איפוס הכול'); expect(t).not.toContain('בית');
  });
  it('pageOutline returns landmarks in page order, then h1–h3', () => {
    const o = pageOutline(document, 'ca11y-root');
    expect(o.map((i) => i.kind)).toEqual(['כותרת עליונה', 'ניווט', 'תוכן ראשי', 'כותרת 1', 'כותרת 2']);
    expect(o[1]!.label).toBe('ניווט ראשי');
  });
});

describe('FAB and tall bottom sheets', () => {
  it('a fixed sheet anchored to the bottom counts as an obstacle however tall, a full-screen overlay does not', () => {
    const vh = 812;
    expect(isViewportBottomBar('fixed', { left: 12, right: 363, top: 301, bottom: 800 }, vh)).toBe(true); // cookie notice, 61%
    expect(isViewportBottomBar('fixed', { left: 0, right: 375, top: 0, bottom: 812 }, vh)).toBe(false); // full-screen modal
    expect(isViewportBottomBar('fixed', { left: 0, right: 375, top: 0, bottom: 64 }, vh)).toBe(false); // top header
  });
  it('the FAB can rise above a sheet taller than half the viewport', () => {
    const fab = { left: 303, right: 359, top: 740, bottom: 796 };
    const sheet = { left: 12, right: 363, top: 301, bottom: 800 };
    const lift = liftToClear(fab, [sheet], 16, fab.top - 64 - 16);
    expect(fab.bottom - lift).toBeLessThanOrEqual(sheet.top);
  });
  it('findFreeLift lands in the gap between a bottom sheet and a tall sticky header', () => {
    const fab = { left: 303, right: 359, top: 740, bottom: 796 };
    const sheet = { left: 12, right: 363, top: 301, bottom: 800 };
    const header = { left: 0, right: 375, top: 0, bottom: 216 };
    const lift = findFreeLift(fab, [sheet, header], 16, fab.top - 16);
    const box = { top: fab.top - lift, bottom: fab.bottom - lift };
    expect(box.bottom).toBeLessThanOrEqual(sheet.top);
    expect(box.top).toBeGreaterThanOrEqual(header.bottom);
    expect(findFreeLift(fab, [], 16, 400)).toBe(0);
  });

  it('collectObstacles includes the links of a sticky header in view', () => {
    document.body.insertAdjacentHTML('beforeend', '<header id="sh" style="position:sticky;top:0;opacity:1"><a id="shl" href="/a" style="opacity:1">נגישות</a></header>');
    const boxes: Record<string, DOMRect> = {
      sh: { x: 0, y: 12, width: 375, height: 205, top: 12, bottom: 217, left: 0, right: 375, toJSON() { return this; } } as DOMRect,
      shl: { x: 207, y: 164, width: 143, height: 44, top: 164, bottom: 208, left: 207, right: 350, toJSON() { return this; } } as DOMRect,
    };
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () { return boxes[(this as Element).id] ?? orig.call(this); };
    try {
      expect(collectObstacles(document).some((b) => b.top === 164 && b.bottom === 208)).toBe(true);
    } finally { Element.prototype.getBoundingClientRect = orig; }
  });

  it('scriptJson cannot end an inline script', () => {
    const out = scriptJson('</script><script>alert(1)</script>\u2028');
    expect(out).not.toMatch(/[<>\u2028]/);
    expect(JSON.parse(out)).toBe('</script><script>alert(1)</script>\u2028');
  });

  it('findFreeLift covers as little as possible when a notice fills the screen', () => {
    const fab = { left: 303, right: 359, top: 740, bottom: 796 };
    // Two buttons of a full-screen cookie notice at large text, and a link high up; no slot clears all.
    const ok = { left: 190, right: 340, top: 700, bottom: 790 };
    const more = { left: 40, right: 180, top: 700, bottom: 790 };
    const link = { left: 40, right: 360, top: 470, bottom: 700 };
    const head = { left: 0, right: 375, top: 0, bottom: 470 };
    const lift = findFreeLift(fab, [ok, more, link, head], 16, fab.top - 16);
    const box = { left: fab.left, right: fab.right, top: fab.top - lift, bottom: fab.bottom - lift };
    const overlap = (o: typeof ok) => Math.max(0, Math.min(box.right, o.right) - Math.max(box.left, o.left)) * Math.max(0, Math.min(box.bottom, o.bottom) - Math.max(box.top, o.top));
    // Staying put covers 37x50 of "ok"; any other slot covers a full 56px-wide strip of something.
    expect(overlap(ok) + overlap(more) + overlap(link) + overlap(head)).toBeLessThanOrEqual(37 * 50);
    expect(lift).toBeLessThan(fab.top - 16);
  });

  it('findFreeLift can use the gap just under a sticky header', () => {
    const fab = { left: 303, right: 359, top: 740, bottom: 796 };
    const header = { left: 0, right: 375, top: 0, bottom: 100 };
    const sheet = { left: 0, right: 375, top: 180, bottom: 812 };
    const lift = findFreeLift(fab, [header, sheet], 16, fab.top - 16);
    expect(fab.top - lift).toBeGreaterThanOrEqual(100);
    expect(fab.bottom - lift).toBeLessThanOrEqual(180);
  });

  it('findFreeLift never lets page text push the FAB onto a pinned header', () => {
    const fab = { left: 303, right: 359, top: 740, bottom: 796 };
    const sheet = { left: 12, right: 363, top: 301, bottom: 800 };
    const header = { left: 0, right: 375, top: 0, bottom: 216 };
    const text = { left: 0, right: 375, top: 200, bottom: 300 }; // a paragraph that fills the free gap
    const lift = findFreeLift(fab, [sheet, header], 16, fab.top - 16, [text]);
    const box = { top: fab.top - lift, bottom: fab.bottom - lift };
    expect(box.bottom).toBeLessThanOrEqual(sheet.top);
    expect(box.top).toBeGreaterThanOrEqual(header.bottom);
    // When a slot clears the text too, it is preferred.
    const low = { left: 0, right: 375, top: 760, bottom: 790 };
    expect(findFreeLift(fab, [], 16, 400, [low])).toBeGreaterThan(0);
  });
});
