// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { mountA11yWidget, NURAWELL_THEME } from '@core/a11y-kit';
// styles: 'constructed' is for sites whose CSP has style-src 'self' with no unsafe-inline (the studio site):
// the widget's CSS goes through CSSStyleSheet + adoptedStyleSheets, never through <style> elements.
type P = { replaceSync?: (t: string) => void; __t?: string };
const proto = window.CSSStyleSheet.prototype as unknown as P;
const had = 'replaceSync' in proto;
afterEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; localStorage.clear(); });
describe('a11y widget: constructed stylesheets', () => {
  it('falls back to <style> elements when the browser has no constructable sheets', () => {
    if (had) return; // jsdom without the API: the fallback path
    const w = mountA11yWidget({ theme: NURAWELL_THEME, styles: 'constructed' });
    expect(document.querySelectorAll('style').length).toBeGreaterThan(0);
    w.destroy();
  });
  it('adopts two sheets, adds no <style> element, and removes them on destroy', () => {
    let adopted: unknown[] = [];
    if (!had) proto.replaceSync = function (this: P, t: string) { this.__t = t; };
    if (!('adoptedStyleSheets' in document)) Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, get: () => adopted, set: v => { adopted = v; } });
    const w = mountA11yWidget({ theme: NURAWELL_THEME, styles: 'constructed' });
    const sheets = (document as unknown as { adoptedStyleSheets: P[] }).adoptedStyleSheets;
    expect(sheets).toHaveLength(2);
    expect(document.querySelectorAll('style')).toHaveLength(0);
    if (!had) expect(sheets[0]!.__t).toContain('ca11y');
    w.destroy();
    expect((document as unknown as { adoptedStyleSheets: unknown[] }).adoptedStyleSheets).toHaveLength(0);
    if (!had) delete proto.replaceSync;
  });
});
