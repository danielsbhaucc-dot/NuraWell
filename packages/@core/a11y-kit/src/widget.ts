/**
 * ווידג'ט נגישות ל־web, בלי תלות במסגרת (React/Next/סטטי): mountA11yWidget({ theme }) ⇒ handle.
 * כפתור צף עגול בתחילת השורה + גיליון תחתון (role=dialog, לא דיאלוג מקורי של הדפדפן) שנסגר בגרירה למטה,
 * ב־Esc, בכפתור סגירה ובלחיצה על הרקע. כל הטקסט בעברית, בלשון יחיד/ניטרלית.
 * מקורות: Maaser PR #6 (C1) + סקירה — ראו README.he.md לטבלת ההתאמה.
 */
import { effectiveFeatures, themeToCssVars, type A11yTheme, type Feature } from './core.ts';
import {
  DEFAULT_SETTINGS, LEVELS, ROOT_ID, SETTING_FEATURE, activeCount, applyMediaMute, applyOpaque, applyPxTextScale, buildEffectsCss,
  cssCacheKey, fontScaleFor, isAltShortcut, panelZoomFor, sanitizeSettings, settleScriptAnimations, type A11ySettings,
} from './effects.ts';
import { DEFAULT_AVOID, collectObstacles, collectFlowOverlaps, fabReserve, findFreeLift, type Box } from './safe-area.ts';
import { swipeToDismiss } from './swipe.ts';
import { pageOutline, readableText, speechChunks, type OutlineItem } from './reading.ts';
import { ACCESSIBILITY_PROFILES, profileSettings } from './profiles.ts';
import { MAASER_YASHAR_THEME } from './themes.ts';

export interface MountOptions {
  theme?: Readonly<A11yTheme>;
  doc?: Document;
  /** מפתח localStorage; ברירת מחדל core-a11y:v1:<theme.id> */
  storageKey?: string;
  /**
   * Same-origin path where the host serves assets/fonts (Alef), default /a11y-fonts.
   * null: the host serves no fonts, so the dyslexia-font control is not offered (instead of a control that does nothing).
   */
  fontBase?: string | null;
  /** קישור להצהרת הנגישות של המוצר (נתיב פנימי). */
  statementHref?: string;
  /** gating מהקונסולה; fail-open, ורצפת החובה תמיד מוצגת. */
  gate?: (f: Feature) => boolean;
  /** סלקטור למכשולים שהכפתור הצף חייב לעקוף (בנוסף לסרגלים קבועים בתחתית). */
  avoid?: string;
  onChange?: (s: Readonly<A11ySettings>) => void;
  /** איך הסגנונות נכנסים לדף. 'element' (ברירת מחדל): תגיות style. 'constructed': גיליונות CSSStyleSheet דרך adoptedStyleSheets,
   *  לאתרים עם CSP קשיח (style-src 'self' בלי unsafe-inline). דפדפן בלי תמיכה חוזר ל־'element'. */
  styles?: 'element' | 'constructed';
}

export interface A11yWidgetHandle {
  readonly root: HTMLElement;
  open(): void; close(): void; reset(): void; isOpen(): boolean;
  get(): Readonly<A11ySettings>; set(p: Partial<A11ySettings>): void;
  /** מחשב מחדש את מיקום הכפתור הצף (למשל אחרי ניווט ב־SPA). */
  relayout(): void;
  /** Releases this handle. The widget is removed when the last handle on the document is released. */
  destroy(): void;
}

/** Event dispatched on the document after every change, for hosts that do not hold the handle (e.g. a motion library config). */
export const CHANGE_EVENT = 'ca11y:change';

/** One widget per document. A second mount (React StrictMode, HMR, two islands) shares it instead of throwing. */
const mounted = new WeakMap<Document, { handle: A11yWidgetHandle; refs: number; destroy: () => void }>();
function share(doc: Document): A11yWidgetHandle {
  const entry = mounted.get(doc)!;
  entry.refs++;
  let released = false;
  return {
    ...entry.handle,
    destroy: () => {
      if (released) return; released = true;
      if (--entry.refs <= 0) { mounted.delete(doc); entry.destroy(); }
    },
  };
}

type Attrs = Record<string, string | boolean | undefined>;
function h<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Attrs = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === false || v === undefined) continue; el.setAttribute(k, v === true ? '' : v); }
  for (const c of kids) el.append(typeof c === 'string' ? doc.createTextNode(c) : c);
  return el;
}

const ICON_A11Y = '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><circle cx="12" cy="4.2" r="2.2" fill="currentColor"/><path d="M4 8.2c2.6.8 5.3 1.2 8 1.2s5.4-.4 8-1.2l.5 1.9c-2 .6-4.1 1-6.2 1.2v3.1l2.3 7.1-1.9.6L12.6 16h-1.2l-2.1 6.1-1.9-.6 2.3-7.1v-3.1c-2.1-.2-4.2-.6-6.2-1.2z" fill="currentColor"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

const levelText = (v: number, n: number) => (v === 0 ? 'רגיל' : `רמה ${v} מתוך ${n}`);
const activeLabel = (n: number) => (n === 0 ? '' : n === 1 ? ', התאמה פעילה אחת' : `, ${n} התאמות פעילות`);

function panelCss(t: Readonly<A11yTheme>): string {
  const R = `#${ROOT_ID}`;
  const side = t.panel.side === 'start' ? 'inset-inline-start' : 'inset-inline-end';
  return `
${R}{all:initial;position:static;direction:${t.dir};font-family:var(--a11y-font-body);color:var(--a11y-fg);}
${R} *, ${R} *::before, ${R} *::after{box-sizing:border-box;font-family:inherit;letter-spacing:normal;word-spacing:normal;line-height:1.45;text-align:start;}
${R} .ca11y-sr{position:absolute !important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;}
html[data-a11y-fab-hide] ${R}{visibility:hidden !important;pointer-events:none !important;}
${R} .ca11y-fab{position:fixed;z-index:2147483600;${side}:calc(var(--a11y-fab-gap) + env(safe-area-inset-${t.panel.side === 'start' ? (t.dir === 'rtl' ? 'right' : 'left') : (t.dir === 'rtl' ? 'left' : 'right')}, 0px));
  bottom:calc(var(--a11y-fab-gap) + env(safe-area-inset-bottom, 0px) + var(--ca11y-lift, 0px) + var(--a11y-fab-offset-bottom, 0px));
  width:var(--a11y-fab-size);height:var(--a11y-fab-size);border-radius:50%;border:2px solid color-mix(in srgb, var(--a11y-on-primary) 35%, transparent);
  background:var(--a11y-primary);color:var(--a11y-on-primary);display:grid;place-items:center;cursor:pointer;padding:0;
  box-shadow:0 8px 24px rgba(0,0,0,.35);transition:bottom .2s ease;}
${R} .ca11y-fab:focus-visible, ${R} button:focus-visible, ${R} a:focus-visible{outline:3px solid var(--a11y-focus);outline-offset:3px;}
${R} .ca11y-badge{position:absolute;top:-4px;inset-inline-end:-4px;min-width:22px;height:22px;border-radius:11px;padding:0 6px;font-size:13px;font-weight:700;
  background:var(--a11y-fg);color:var(--a11y-bg);display:grid;place-items:center;}
${R} .ca11y-backdrop{position:fixed;inset:0;z-index:2147483601;background:rgba(0,0,0,.55);}
${R} .ca11y-sheet{position:fixed;z-index:2147483602;bottom:0;${side}:0;zoom:var(--ca11y-zoom,1);
  width:min(var(--a11y-panel-max-width), calc(100vw / var(--ca11y-zoom,1)));max-height:calc(88dvh / var(--ca11y-zoom,1));
  display:flex;flex-direction:column;background:var(--a11y-surface);color:var(--a11y-fg);
  border-radius:var(--a11y-radius-lg) var(--a11y-radius-lg) 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.45);font-size:16px;overflow:hidden;
  border:1px solid color-mix(in srgb, var(--a11y-fg) 14%, transparent);border-bottom:0;}
${R}[data-glass] .ca11y-sheet{background:color-mix(in srgb, var(--a11y-surface) 93%, transparent);backdrop-filter:blur(18px) saturate(1.2);-webkit-backdrop-filter:blur(18px) saturate(1.2);}
@media (min-width: 720px){${R} .ca11y-sheet{bottom:var(--a11y-fab-gap);${side}:var(--a11y-fab-gap);border-radius:var(--a11y-radius-lg);border-bottom:1px solid color-mix(in srgb, var(--a11y-fg) 14%, transparent);}}
${R} [hidden]{display:none !important;}
${R} .ca11y-handle{display:block;width:100%;height:28px;padding:0;margin:0;border:0;background:transparent;cursor:grab;touch-action:none;}
${R} .ca11y-handle span{display:block;margin:10px auto 0;width:44px;height:5px;border-radius:3px;background:var(--a11y-fg-muted);}
${R} .ca11y-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 var(--a11y-panel-padding) 8px;touch-action:none;}
${R} .ca11y-head h2{margin:0;font-family:var(--a11y-font-heading);font-size:20px;font-weight:700;color:var(--a11y-fg);}
${R} .ca11y-iconbtn{width:44px;height:44px;border-radius:50%;border:1px solid color-mix(in srgb, var(--a11y-fg) 25%, transparent);background:transparent;color:var(--a11y-fg);display:grid;place-items:center;cursor:pointer;padding:0;}
${R} .ca11y-body{overflow:auto;overscroll-behavior:contain;padding:0 var(--a11y-panel-padding) 8px;flex:1 1 auto;}
${R} .ca11y-sec{border-top:1px solid color-mix(in srgb, var(--a11y-fg) 14%, transparent);}
${R} .ca11y-sec h3{margin:0;font-size:inherit;}
${R} .ca11y-acc{width:100%;min-height:52px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:transparent;border:0;color:var(--a11y-fg);font-size:17px;font-weight:700;cursor:pointer;padding:4px 2px;font-family:var(--a11y-font-heading);}
${R} .ca11y-acc .ca11y-chev{transition:transform .2s;}
${R} .ca11y-acc[aria-expanded="true"] .ca11y-chev{transform:rotate(180deg);}
${R} .ca11y-items{display:grid;gap:var(--a11y-tile-gap);padding:2px 0 14px;}
${R} .ca11y-row{width:100%;min-height:48px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 12px;
  border-radius:var(--a11y-radius-md);border:1px solid color-mix(in srgb, var(--a11y-fg) 18%, transparent);background:color-mix(in srgb, var(--a11y-bg) 55%, var(--a11y-surface));
  color:var(--a11y-fg);font-size:16px;cursor:pointer;text-align:start;}
${R} .ca11y-row[aria-checked="true"], ${R} .ca11y-row[aria-pressed="true"]{border-color:var(--a11y-primary);box-shadow:inset 0 0 0 1px var(--a11y-primary);}
${R} .ca11y-track{flex:none;width:44px;height:26px;border-radius:13px;background:transparent;border:2px solid var(--a11y-fg-muted);position:relative;}
${R} .ca11y-track::after{content:"";position:absolute;top:3px;inset-inline-start:3px;width:16px;height:16px;border-radius:50%;background:var(--a11y-fg-muted);transition:inset-inline-start .15s;}
${R} [aria-checked="true"] .ca11y-track{background:var(--a11y-primary);border-color:var(--a11y-primary);}
${R} [aria-checked="true"] .ca11y-track::after{inset-inline-start:21px;background:var(--a11y-on-primary);}
${R} .ca11y-lvl{flex:none;font-size:14px;color:var(--a11y-fg-muted);}
${R} [aria-pressed="true"] .ca11y-lvl{color:var(--a11y-fg);font-weight:700;}
${R} .ca11y-field{display:grid;gap:6px;}
${R} .ca11y-label{font-size:15px;color:var(--a11y-fg-muted);}
${R} .ca11y-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;padding:4px;border-radius:var(--a11y-radius-md);background:color-mix(in srgb, var(--a11y-bg) 70%, var(--a11y-surface));border:1px solid color-mix(in srgb, var(--a11y-fg) 18%, transparent);}
${R} .ca11y-seg button{min-height:44px;border:0;border-radius:calc(var(--a11y-radius-md) - 4px);background:transparent;color:var(--a11y-fg);font-size:15px;cursor:pointer;padding:4px 6px;text-align:center;}
${R} .ca11y-seg button[aria-checked="true"]{background:var(--a11y-primary);color:var(--a11y-on-primary);font-weight:700;}
${R} .ca11y-step{display:flex;align-items:center;gap:8px;}
${R} .ca11y-step button{width:48px;height:48px;border-radius:var(--a11y-radius-md);border:1px solid color-mix(in srgb, var(--a11y-fg) 25%, transparent);background:color-mix(in srgb, var(--a11y-bg) 55%, var(--a11y-surface));color:var(--a11y-fg);font-size:22px;font-weight:700;cursor:pointer;}
${R} .ca11y-step button[aria-disabled="true"]{opacity:.55;cursor:not-allowed;}
${R} .ca11y-step output{flex:1;text-align:center;font-size:16px;}
${R} .ca11y-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;padding:10px var(--a11y-panel-padding) calc(12px + env(safe-area-inset-bottom, 0px));border-top:1px solid color-mix(in srgb, var(--a11y-fg) 14%, transparent);}
${R} .ca11y-reset{min-height:44px;padding:0 16px;border-radius:var(--a11y-radius-pill);border:0;background:var(--a11y-primary);color:var(--a11y-on-primary);font-size:16px;font-weight:700;cursor:pointer;}
${R} .ca11y-foot a{color:var(--a11y-link);font-size:15px;text-decoration:underline;text-underline-offset:3px;min-height:44px;display:inline flex;align-items:center;}
${R} .ca11y-struct-list{list-style:none;margin:0;padding:0;display:grid;gap:6px;}
${R} .ca11y-struct-item{justify-content:flex-start;min-height:44px;font-size:15px;}
${R} .ca11y-struct-item[data-level="2"]{margin-inline-start:12px;width:calc(100% - 12px);}
${R} .ca11y-struct-item[data-level="3"]{margin-inline-start:24px;width:calc(100% - 24px);}
${R} .ca11y-struct-item .ca11y-lvl{min-width:72px;}
${R} .ca11y-guide{position:fixed;inset-inline:0;height:12px;z-index:2147483599;pointer-events:none;background:var(--a11y-focus);opacity:.45;border-block:2px solid #000;}
${R} .ca11y-mask{position:fixed;inset-inline:0;z-index:2147483599;pointer-events:none;background:rgba(0,0,0,.6);}
@media (prefers-reduced-motion: reduce){${R} *{transition:none !important;animation:none !important;}}
`;
}

export function mountA11yWidget(o: MountOptions = {}): A11yWidgetHandle {
  const doc = o.doc ?? document, win = doc.defaultView ?? window, t = o.theme ?? MAASER_YASHAR_THEME;
  if (mounted.has(doc)) return share(doc);
  doc.getElementById(ROOT_ID)?.remove(); // left over by another copy of the kit or a hot reload
  const key = o.storageKey ?? `core-a11y:v1:${t.id}`;
  const fontBase = o.fontBase ?? '/a11y-fonts';
  const shown = new Set(effectiveFeatures(t, o.gate));
  if (o.fontBase === null) shown.delete('dyslexiaFont');
  const has = (k: keyof A11ySettings) => shown.has(SETTING_FEATURE[k]);
  // A setting whose control is not offered (gated off, no fonts) never applies, even if it was saved earlier.
  const clean = (raw: unknown): A11ySettings => {
    const v = sanitizeSettings(raw, t.fontScale.steps);
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof A11ySettings)[]) if (!has(k)) (v as unknown as Record<string, unknown>)[k] = DEFAULT_SETTINGS[k];
    return v;
  };
  let s: A11ySettings = (() => { try { return clean(JSON.parse(win.localStorage.getItem(key) ?? 'null')); } catch { return { ...DEFAULT_SETTINGS }; } })();
  const cleanups: (() => void)[] = [];
  const on = <E extends Event>(target: EventTarget, ev: string, fn: (e: E) => void, opt?: AddEventListenerOptions | boolean) => {
    target.addEventListener(ev, fn as EventListener, opt); cleanups.push(() => target.removeEventListener(ev, fn as EventListener, opt));
  };

  /* ---------- skeleton ---------- */
  const root = h(doc, 'div', { id: ROOT_ID, dir: t.dir, lang: t.lang, 'data-theme': t.id, 'data-glass': t.glass || undefined });
  for (const [k, v] of Object.entries(themeToCssVars(t))) root.style.setProperty(k, v);
  const css = h(doc, 'style', {}, panelCss(t));
  // a11yBootstrapScript may already have written the saved effects before hydration: reuse that element.
  const fx = (doc.getElementById('ca11y-effects') as HTMLStyleElement | null) ?? h(doc, 'style', { id: 'ca11y-effects' });
  type Adopting = Document & { adoptedStyleSheets: CSSStyleSheet[] };
  const Sheet = (win as unknown as { CSSStyleSheet?: { new(): CSSStyleSheet; prototype: object } }).CSSStyleSheet;
  const sheets: [CSSStyleSheet, CSSStyleSheet] | null = o.styles === 'constructed' && 'adoptedStyleSheets' in doc && Sheet && 'replaceSync' in Sheet.prototype
    ? [new Sheet(), new Sheet()] : null;
  if (sheets) { sheets[0].replaceSync(panelCss(t)); (doc as Adopting).adoptedStyleSheets = [...(doc as Adopting).adoptedStyleSheets, ...sheets]; }
  const fab = h(doc, 'button', { type: 'button', class: 'ca11y-fab', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'ca11y-sheet' });
  fab.innerHTML = ICON_A11Y; // קבוע, לא קלט
  const badge = h(doc, 'span', { class: 'ca11y-badge', 'aria-hidden': 'true', hidden: true });
  fab.append(badge);
  const backdrop = h(doc, 'div', { class: 'ca11y-backdrop', hidden: true });
  const sheet = h(doc, 'div', { id: 'ca11y-sheet', class: 'ca11y-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ca11y-title', hidden: true });
  const handle = h(doc, 'button', { type: 'button', class: 'ca11y-handle', 'data-swipe-handle': '', 'aria-label': 'סגירה, אפשר גם לגרור למטה' }, h(doc, 'span', { 'aria-hidden': 'true' }));
  const closeBtn = h(doc, 'button', { type: 'button', class: 'ca11y-iconbtn', 'aria-label': 'סגירת תפריט הנגישות' });
  closeBtn.innerHTML = ICON_X;
  const head = h(doc, 'div', { class: 'ca11y-head' }, h(doc, 'h2', { id: 'ca11y-title' }, 'נגישות'), closeBtn);
  const body = h(doc, 'div', { class: 'ca11y-body' });
  const live = h(doc, 'div', { class: 'ca11y-sr', 'aria-live': 'polite', role: 'status' });
  const guide = h(doc, 'div', { class: 'ca11y-guide', 'aria-hidden': 'true', hidden: true });
  const maskTop = h(doc, 'div', { class: 'ca11y-mask', 'aria-hidden': 'true', hidden: true });
  const maskBot = h(doc, 'div', { class: 'ca11y-mask', 'aria-hidden': 'true', hidden: true });

  const sync: (() => void)[] = [];
  const announce = (msg: string) => { live.textContent = ''; win.setTimeout(() => { live.textContent = msg; }, 30); };
  const set = (p: Partial<A11ySettings>, msg?: string) => {
    s = clean({ ...s, ...p }); persist(); applyAll(); if (msg) announce(msg);
    if (p.dyslexiaFont && s.dyslexiaFont) checkFont();
  };
  // The dyslexia font is served by the host. If the files are missing, say so instead of silently showing Arial.
  const checkFont = () => {
    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts?.load) return;
    fonts.load('16px "CoreA11yAlef"', 'אב').then((list) => { if (!list.length) announce('גופן הדיסלקציה לא זמין באתר הזה, מוצג גופן קריא חלופי'); }, () => { /* ignore */ });
  };

  /* ---------- controls ---------- */
  let uid = 0;
  const sw = (k: keyof A11ySettings, label: string) => {
    const b = h(doc, 'button', { type: 'button', class: 'ca11y-row', role: 'switch', 'aria-checked': 'false' }, h(doc, 'span', {}, label), h(doc, 'span', { class: 'ca11y-track', 'aria-hidden': 'true' }));
    // Space/Enter: הקליק המקורי של <button> בלבד — בלי מאזין keydown נוסף (תיקון "Space פעמיים")
    b.addEventListener('click', () => { const v = !s[k]; set({ [k]: v } as Partial<A11ySettings>, `${label}: ${v ? 'פועל' : 'כבוי'}`); });
    sync.push(() => b.setAttribute('aria-checked', String(!!s[k])));
    return b;
  };
  const cycle = (k: keyof typeof LEVELS, label: string) => {
    const n = LEVELS[k], lvl = h(doc, 'span', { class: 'ca11y-lvl' });
    const b = h(doc, 'button', { type: 'button', class: 'ca11y-row', 'aria-pressed': 'false' }, h(doc, 'span', {}, label + ' '), lvl);
    b.addEventListener('click', () => { const v = (s[k] + 1) % (n + 1); set({ [k]: v } as Partial<A11ySettings>, `${label}: ${levelText(v, n)}`); });
    sync.push(() => { b.setAttribute('aria-pressed', String(s[k] > 0)); lvl.textContent = levelText(s[k], n); });
    return b;
  };
  const seg = <K extends 'contrast' | 'saturation' | 'textAlign'>(k: K, label: string, opts: ReadonlyArray<[A11ySettings[K], string]>) => {
    const id = `ca11y-l${++uid}`;
    const group = h(doc, 'div', { class: 'ca11y-seg', role: 'radiogroup', 'aria-labelledby': id });
    const btns = opts.map(([v, text]) => {
      const b = h(doc, 'button', { type: 'button', role: 'radio', 'aria-checked': 'false', tabindex: '-1' }, text);
      b.addEventListener('click', () => set({ [k]: v } as Partial<A11ySettings>, `${label}: ${text}`));
      return b;
    });
    group.append(...btns);
    group.addEventListener('keydown', (e) => {
      const fwd = t.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight', back = t.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
      const i = opts.findIndex(([v]) => v === s[k]);
      let j = -1;
      if (e.key === fwd || e.key === 'ArrowDown') j = (i + 1) % opts.length;
      else if (e.key === back || e.key === 'ArrowUp') j = (i - 1 + opts.length) % opts.length;
      else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = opts.length - 1;
      if (j < 0) return;
      e.preventDefault(); btns[j]!.click(); btns[j]!.focus();
    });
    sync.push(() => btns.forEach((b, i) => { const on = opts[i]![0] === s[k]; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }));
    return h(doc, 'div', { class: 'ca11y-field' }, h(doc, 'span', { id, class: 'ca11y-label' }, label), group);
  };
  const stepper = () => {
    const n = t.fontScale.steps, id = `ca11y-l${++uid}`;
    const minus = h(doc, 'button', { type: 'button', 'aria-label': 'הקטנת טקסט' }, '−');
    const plus = h(doc, 'button', { type: 'button', 'aria-label': 'הגדלת טקסט' }, '+');
    const out = h(doc, 'output', { 'aria-live': 'polite' });
    const go = (d: number) => { const v = Math.min(n, Math.max(0, s.fontSize + d)); if (v !== s.fontSize) set({ fontSize: v }); };
    minus.addEventListener('click', () => go(-1)); plus.addEventListener('click', () => go(1));
    sync.push(() => { out.textContent = `גודל טקסט: ${levelText(s.fontSize, n)}`; minus.setAttribute('aria-disabled', String(s.fontSize === 0)); plus.setAttribute('aria-disabled', String(s.fontSize === n)); });
    return h(doc, 'div', { class: 'ca11y-field' }, h(doc, 'span', { id, class: 'ca11y-label' }, 'גודל טקסט'),
      h(doc, 'div', { class: 'ca11y-step', role: 'group', 'aria-labelledby': id }, minus, out, plus));
  };
  const section = (title: string, items: (HTMLElement | null)[], open = false, onOpen?: () => void) => {
    const list = items.filter((x): x is HTMLElement => !!x);
    if (!list.length) return null;
    const id = `ca11y-s${++uid}`;
    const btn = h(doc, 'button', { type: 'button', class: 'ca11y-acc', 'aria-expanded': String(open), 'aria-controls': id }, h(doc, 'span', {}, title), h(doc, 'span', { class: 'ca11y-chev', 'aria-hidden': 'true' }, '▾'));
    const region = h(doc, 'div', { id, class: 'ca11y-items', hidden: !open }, ...list);
    btn.addEventListener('click', () => { const v = btn.getAttribute('aria-expanded') !== 'true'; if (v) onOpen?.(); btn.setAttribute('aria-expanded', String(v)); region.hidden = !v; });
    return h(doc, 'div', { class: 'ca11y-sec' }, h(doc, 'h3', {}, btn), region);
  };

  /* ---------- text to speech (Web Speech API, on-device; nothing is sent by the kit) ---------- */
  const synth = (win as Window & { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  const Utter = (win as Window & { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance }).SpeechSynthesisUtterance;
  const canSpeak = !!synth && typeof Utter === 'function';
  const speechLang = t.lang === 'he' ? 'he-IL' : t.lang;
  let speaking = false;
  const speakSync: (() => void)[] = [];
  const setSpeaking = (v: boolean) => { speaking = v; for (const f of speakSync) f(); };
  const stopSpeech = () => { if (!canSpeak) return; try { synth!.cancel(); } catch { /* ignore */ } setSpeaking(false); };
  const speak = (text: string) => {
    if (!canSpeak) return false;
    const voices = synth!.getVoices();
    const base = speechLang.split('-')[0]!.toLowerCase();
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith(base));
    if (voices.length && !voice) { announce('במכשיר הזה אין קול להקראה בשפת הדף'); return false; }
    stopSpeech();
    const chunks = speechChunks(text);
    if (!chunks.length) { announce('לא נמצא טקסט להקראה'); return false; }
    chunks.forEach((c, i) => {
      const u = new Utter!(c); u.lang = speechLang; if (voice) u.voice = voice;
      if (i === chunks.length - 1) { u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false); }
      synth!.speak(u);
    });
    setSpeaking(true);
    return true;
  };
  const readPage = () => {
    const b = h(doc, 'button', { type: 'button', class: 'ca11y-row', 'aria-pressed': 'false' }, h(doc, 'span', {}, ''));
    const label = b.firstElementChild as HTMLSpanElement;
    b.addEventListener('click', () => { if (speaking) { stopSpeech(); announce('ההקראה נעצרה'); } else if (speak(readableText(doc, ROOT_ID))) announce('מתחילה הקראה'); });
    const paint = () => { b.setAttribute('aria-pressed', String(speaking)); label.textContent = speaking ? 'עצירת ההקראה' : 'הקראת הדף או הטקסט המסומן'; };
    speakSync.push(paint); paint();
    return b;
  };
  // Click to speak: pressing a paragraph, heading or list item reads it. The click itself still goes through.
  on<MouseEvent>(doc, 'click', (e) => {
    if (!s.clickToSpeak || !canSpeak) return;
    const el = (e.target as Element | null)?.closest?.('p,li,dt,dd,blockquote,figcaption,td,th,label,h1,h2,h3,h4,h5,h6,a,button');
    if (!el || el.closest(`#${ROOT_ID}`)) return;
    const text = (el as HTMLElement).innerText || el.textContent || '';
    if (text.trim()) speak(text);
  });

  /* ---------- page structure: headings and landmarks, each one a jump target ---------- */
  const structure = h(doc, 'div', { class: 'ca11y-struct' });
  const jumpTo = (item: OutlineItem) => {
    close();
    const el = item.el;
    if (!el.isConnected) return;
    if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    el.scrollIntoView?.({ block: 'start', behavior: s.stopAnimations ? 'auto' : 'smooth' });
  };
  const fillStructure = () => {
    const items = pageOutline(doc, ROOT_ID);
    structure.replaceChildren(...(items.length ? [h(doc, 'ul', { class: 'ca11y-struct-list' }, ...items.map((it) => {
      const b = h(doc, 'button', { type: 'button', class: 'ca11y-row ca11y-struct-item', 'data-level': String(it.level) }, ...(it.label === it.kind ? [h(doc, 'span', {}, it.label)] : [h(doc, 'span', { class: 'ca11y-lvl' }, it.kind), h(doc, 'span', {}, it.label)]));
      b.addEventListener('click', () => jumpTo(it));
      return h(doc, 'li', {}, b);
    }))] : [h(doc, 'p', { class: 'ca11y-label' }, 'לא נמצאו בדף כותרות או אזורים')]));
  };
  const side = t.dir === 'rtl' ? 'לימין' : 'לשמאל';
  const profiles = ACCESSIBILITY_PROFILES.map(profile => {
    const settings = profileSettings(profile.patch, shown, t.fontScale.steps);
    if (!activeCount(settings)) return null;
    const button = h(doc, 'button', { type: 'button', class: 'ca11y-row' }, profile.label);
    button.addEventListener('click', () => set(settings, `התאמות הופעלו: ${profile.label}`));
    return button;
  });
  const secs = [
    section('פרופילי נגישות', profiles),
    section('טקסט', [
      has('fontSize') ? stepper() : null,
      has('lineHeight') ? cycle('lineHeight', 'ריווח שורות') : null,
      has('letterSpacing') ? cycle('letterSpacing', 'ריווח אותיות') : null,
      has('wordSpacing') ? cycle('wordSpacing', 'ריווח מילים') : null,
      has('contentSpacing') ? cycle('contentSpacing', 'ריווח בין פסקאות') : null,
      has('readableFont') ? sw('readableFont', 'גופן קריא') : null,
      has('dyslexiaFont') ? sw('dyslexiaFont', 'גופן ידידותי לדיסלקציה') : null,
      has('boldText') ? sw('boldText', 'טקסט מודגש') : null,
      has('textAlign') ? seg('textAlign', 'יישור טקסט', [['off', 'רגיל'], ['start', side], ['center', 'למרכז']]) : null,
    ], true),
    section('צבע וניגודיות', [
      has('contrast') ? seg('contrast', 'ניגודיות', [['off', 'רגילה'], ['blackYellow', 'שחור־צהוב'], ['light', 'בהירה']]) : null,
      has('saturation') ? seg('saturation', 'צבעים', [['off', 'רגילים'], ['low', 'מעומעמים'], ['mono', 'שחור־לבן']]) : null,
      has('highlightLinks') ? sw('highlightLinks', 'הדגשת קישורים') : null,
      has('underlineLinks') ? sw('underlineLinks', 'קו תחתון לקישורים') : null,
      has('highlightHeadings') ? sw('highlightHeadings', 'הדגשת כותרות') : null,
      has('lowTransparency') ? sw('lowTransparency', 'הפחתת שקיפות') : null,
    ]),
    section('ניווט וקריאה', [
      has('keyboardNav') ? sw('keyboardNav', 'ניווט מקלדת: הפריט הממוקד תמיד גלוי') : null,
      has('highlightFocus') ? sw('highlightFocus', 'סימון בולט למיקום המקלדת') : null,
      has('readingGuide') ? sw('readingGuide', 'סרגל קריאה') : null,
      has('readingMask') ? sw('readingMask', 'מסכת קריאה') : null,
      has('bigCursor') ? sw('bigCursor', 'סמן עכבר גדול') : null,
    ]),
    canSpeak ? section('הקראה', [
      shown.has('textToSpeech') ? readPage() : null,
      has('clickToSpeak') ? sw('clickToSpeak', 'הקראה בלחיצה על טקסט') : null,
    ]) : null,
    shown.has('pageStructure') ? section('מבנה הדף', [structure], false, fillStructure) : null,
    section('תנועה ומדיה', [
      has('stopAnimations') ? sw('stopAnimations', 'עצירת אנימציות') : null,
      has('muteMedia') ? sw('muteMedia', 'השתקת וידאו ושמע') : null,
      has('hideImages') ? sw('hideImages', 'הסתרת תמונות') : null,
    ]),
  ].filter((x): x is HTMLDivElement => !!x);
  body.append(...secs);
  const resetBtn = h(doc, 'button', { type: 'button', class: 'ca11y-reset' }, 'איפוס הכול');
  resetBtn.addEventListener('click', () => reset());
  const foot = h(doc, 'div', { class: 'ca11y-foot' }, resetBtn);
  if (o.statementHref && shown.has('statement')) {
    if (!/^\/[\w\-/.#?=&]*$/.test(o.statementHref)) throw new Error('statementHref must be a same-origin path');
    foot.append(h(doc, 'a', { href: o.statementHref }, 'הצהרת נגישות'));
  }
  sheet.append(handle, head, body, foot);
  root.append(...(sheets ? [] : [css]), fab, backdrop, sheet, guide, maskTop, maskBot, live);
  if (!sheets) doc.head.append(fx);
  doc.body.append(root);

  /* ---------- safe area (root fix for FAB-over-button) ---------- */
  const res = fabReserve(t.fab.size, t.fab.gap);
  const html = doc.documentElement;
  html.style.setProperty('--a11y-fab-reserve-block', `${res.block}px`);
  html.style.setProperty('--a11y-fab-reserve-inline', `${res.inline}px`);
  html.setAttribute('data-a11y-fab-side', t.panel.side);
  // Pinned obstacles (fixed/sticky bars, [data-a11y-avoid]) need a full-page scan, so they are cached and
  // only re-collected after a structural change, a resize or every 2s at most. Scrolling never re-scans them.
  let lift = 0, relayoutT = 0, scrollT = 0, pinnedCache: Box[] | null = null, pinnedAt = 0;
  const relayout = () => {
    if (!fab.isConnected || isOpen()) return;
    const r = fab.getBoundingClientRect();
    if (r.width < 1) return;
    const base = { left: r.left, right: r.right, top: r.top + lift, bottom: r.bottom + lift };
    // The FAB may rise to the top edge: a tall bottom sheet can need more than half the viewport, and
    // findFreeLift picks the lowest slot that clears every pinned obstacle (a sticky header included).
    const gap = t.fab.gap, maxLift = Math.max(0, Math.round(base.top - gap));
    const now = Date.now();
    if (!pinnedCache || now - pinnedAt > 2000) { pinnedCache = collectObstacles(doc, o.avoid ?? DEFAULT_AVOID, ROOT_ID); pinnedAt = now; }
    const pinned = pinnedCache;
    // Flow overlaps are taken once against the nav-cleared box. The un-lifted
    // FAB sits on the nav, so chips/copy just above the nav would otherwise be
    // missed; iterating again after that lift would climb a column of chips.
    let next = findFreeLift(base, pinned, gap, maxLift);
    const cur = { ...base, top: base.top - next, bottom: base.bottom - next };
    next = findFreeLift(base, pinned, gap, maxLift, collectFlowOverlaps(doc, cur, gap, ROOT_ID));
    if (next !== lift) { lift = next; root.style.setProperty('--ca11y-lift', `${lift}px`); html.style.setProperty('--a11y-fab-lift', `${lift}px`); }
  };
  // Throttled, not debounced: a page that mutates without pause (an endless animation) still gets a relayout.
  const schedule = (invalidate = true) => {
    if (invalidate) pinnedCache = null;
    if (relayoutT) return;
    relayoutT = win.setTimeout(() => { relayoutT = 0; relayout(); }, 150);
  };
  // Scrolling moves only in-flow content: wait until it settles, then re-check that content (cheap path).
  const onScroll = () => { win.clearTimeout(scrollT); scrollT = win.setTimeout(() => schedule(false), 200); };
  on(win, 'resize', () => { schedule(); schedulePx(); }); on(win, 'scroll', onScroll, { passive: true }); on(doc, 'scroll', onScroll, { passive: true, capture: true });
  // A sheet that slides in moves without a DOM mutation: re-measure once its transition or animation ends.
  const onMotionEnd = (e: Event) => { if (!root.contains(e.target as Node)) schedule(); };
  on(doc, 'transitionend', onMotionEnd); on(doc, 'animationend', onMotionEnd);

  /* ---------- passes that follow DOM changes ---------- */
  let pxT = 0, domT = 0;
  const runPx = () => { pxT = 0; applyPxTextScale(doc, fontScaleFor(t, s.fontSize)); };
  const schedulePx = () => { if (s.fontSize === 0 || pxT) return; pxT = win.setTimeout(runPx, 250); };
  const scheduleDom = () => {
    if (domT || !(s.muteMedia || s.stopAnimations)) return;
    domT = win.setTimeout(() => { domT = 0; if (s.muteMedia) applyMediaMute(doc, true); if (s.stopAnimations) settleScriptAnimations(doc); }, 200);
  };
  if (typeof win.MutationObserver === 'function') {
    const mo = new win.MutationObserver((recs) => {
      const outside = recs.filter((r) => !root.contains(r.target) && r.target !== fx);
      if (!outside.length) return;
      const structural = outside.some((r) => r.type === 'childList' || r.attributeName !== 'style');
      schedule(structural);
      if (outside.some((r) => r.type === 'childList' && r.addedNodes.length)) { schedulePx(); scheduleDom(); }
    });
    mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
    // שינוי גודל טקסט/זום של המארח על <html> (class/style) משנה את הפריסה בלי resize
    mo.observe(html, { attributes: true, attributeFilter: ['class', 'lang', 'dir'] });
    cleanups.push(() => mo.disconnect());
  }
  if (typeof win.ResizeObserver === 'function') {
    const ro = new win.ResizeObserver(() => schedule()); ro.observe(doc.body); cleanups.push(() => ro.disconnect());
  }
  // Motion libraries start new script animations on hover or state changes without touching the DOM tree.
  const motionTimer = win.setInterval(() => { if (s.stopAnimations && !doc.hidden) settleScriptAnimations(doc); }, 1000);
  cleanups.push(() => win.clearInterval(motionTimer));

  /* ---------- reading guide / mask ---------- */
  let lastY = win.innerHeight / 2;
  const paintGuide = () => {
    guide.hidden = !s.readingGuide; maskTop.hidden = maskBot.hidden = !s.readingMask;
    if (s.readingGuide) guide.style.top = `${Math.max(0, lastY - 6)}px`;
    if (s.readingMask) { const band = 70; maskTop.style.top = '0'; maskTop.style.height = `${Math.max(0, lastY - band / 2)}px`; maskBot.style.top = `${lastY + band / 2}px`; maskBot.style.bottom = '0'; }
  };
  on<PointerEvent>(doc, 'pointermove', (e) => { if (s.readingGuide || s.readingMask) { lastY = e.clientY; paintGuide(); } }, { passive: true });

  /* ---------- apply ---------- */
  let pxScale = 1;
  function applyAll() {
    const cssText = buildEffectsCss(s, t, { fontBase });
    if (sheets) sheets[1].replaceSync(cssText); else if (fx.textContent !== cssText) fx.textContent = cssText;
    const scale = fontScaleFor(t, s.fontSize);
    if (scale !== pxScale) { pxScale = scale; win.clearTimeout(pxT); runPx(); }
    applyMediaMute(doc, s.muteMedia);
    if (s.stopAnimations) settleScriptAnimations(doc);
    html.toggleAttribute('data-a11y-reduce-motion', s.stopAnimations);
    applyOpaque(doc, false, t.colors.bg);
    if (s.lowTransparency) applyOpaque(doc, true, t.colors.bg);
    const z = panelZoomFor(t, s);
    root.style.setProperty('--ca11y-zoom', String(z));
    // ניגודיות גבוהה גם בתוך הפאנל: הפלטה מחליפה את טוקני הערכה
    const hc = s.contrast === 'off' ? null : t.highContrast[s.contrast];
    const base = themeToCssVars(t);
    const vars: Record<string, string> = hc
      ? { '--a11y-bg': hc.bg, '--a11y-surface': hc.bg, '--a11y-fg': hc.fg, '--a11y-fg-muted': hc.fg, '--a11y-primary': hc.fg, '--a11y-on-primary': hc.bg, '--a11y-link': hc.link, '--a11y-focus': hc.focus }
      : {};
    for (const k of ['--a11y-bg', '--a11y-surface', '--a11y-fg', '--a11y-fg-muted', '--a11y-primary', '--a11y-on-primary', '--a11y-link', '--a11y-focus']) root.style.setProperty(k, vars[k] ?? base[k]!);
    root.toggleAttribute('data-glass', t.glass && !hc && !s.lowTransparency);
    root.toggleAttribute('data-hc', !!hc);
    const n = activeCount(s);
    badge.hidden = n === 0; badge.textContent = String(n);
    fab.setAttribute('aria-label', `תפריט נגישות${activeLabel(n)}`);
    html.toggleAttribute('data-a11y-active', n > 0);
    for (const f of sync) f();
    paintGuide();
    o.onChange?.(s);
    try { doc.dispatchEvent(new (win as Window & typeof globalThis).CustomEvent(CHANGE_EVENT, { detail: { ...s } })); } catch { /* old engines */ }
  }
  function persist() {
    try {
      win.localStorage.setItem(key, JSON.stringify(s));
      // Cached CSS lets a11yBootstrapScript paint the saved effects before hydration (no flash on reload).
      if (activeCount(s)) win.localStorage.setItem(cssCacheKey(key), buildEffectsCss(s, t, { fontBase }));
      else win.localStorage.removeItem(cssCacheKey(key));
    } catch { /* מצב פרטי */ }
  }

  /* ---------- open / close / focus ---------- */
  let trigger: HTMLElement | null = null, offSwipe: (() => void) | null = null;
  const focusables = () => Array.from(sheet.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])')).filter((el) => !el.closest('[hidden]') && el.tabIndex >= 0);
  const isOpen = () => !sheet.hidden;
  // While the sheet is open the page behind it is inert: no Tab stops, no clicks, hidden from screen readers.
  let inerted: HTMLElement[] = [];
  const setBackgroundInert = (v: boolean) => {
    if (!v) { for (const el of inerted) el.removeAttribute('inert'); inerted = []; return; }
    for (const el of Array.from(doc.body.children) as HTMLElement[]) {
      if (el === root || el.hasAttribute('inert') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      el.setAttribute('inert', ''); inerted.push(el);
    }
  };
  function open() {
    if (isOpen()) return;
    trigger = (doc.activeElement as HTMLElement | null) ?? fab;
    sheet.style.transform = ''; sheet.style.transition = ''; sheet.removeAttribute('data-swipe'); backdrop.style.backgroundColor = '';
    sheet.hidden = false; backdrop.hidden = false; fab.setAttribute('aria-expanded', 'true');
    setBackgroundInert(true);
    offSwipe = swipeToDismiss({ sheet, backdrop, scroller: body, drag: '[data-swipe-handle], .ca11y-head', onDismiss: close });
    // ניסיונות חוזרים עד שהפוקוס באמת בפנים; עוצרים אם המשתמש הזיז בעצמו (תיקון C1)
    let tries = 0, moved = false;
    const mark = () => { moved = true; };
    sheet.addEventListener('pointerdown', mark, { once: true });
    const ensure = () => { if (moved || !isOpen() || sheet.contains(doc.activeElement)) return; closeBtn.focus(); if (++tries < 10) win.setTimeout(ensure, 50); };
    ensure();
  }
  function close() {
    if (!isOpen()) return;
    offSwipe?.(); offSwipe = null;
    sheet.hidden = true; backdrop.hidden = true; fab.setAttribute('aria-expanded', 'false');
    setBackgroundInert(false);
    schedule();
    const back = trigger && doc.contains(trigger) ? trigger : fab;
    try { back.focus(); } catch { fab.focus(); }
    trigger = null;
  }
  function reset() { s = { ...DEFAULT_SETTINGS }; persist(); applyAll(); announce('כל ההתאמות אופסו'); }

  fab.addEventListener('click', () => (isOpen() ? close() : open()));
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  on<KeyboardEvent>(doc, 'keydown', (e) => {
    if (isAltShortcut(e, 'a')) { e.preventDefault(); if (isOpen()) close(); else { open(); } return; }
    if (isAltShortcut(e, 'r')) { e.preventDefault(); reset(); return; }
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') {
      const f = focusables(); if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!, a = doc.activeElement;
      if (e.shiftKey && (a === first || !sheet.contains(a))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (a === last || !sheet.contains(a))) { e.preventDefault(); first.focus(); }
    }
  }, true);

  applyAll();
  if (activeCount(s)) persist(); // refresh the pre-hydration CSS cache for settings saved by an older version
  win.setTimeout(relayout, 0);

  const teardown = () => {
    close();
    stopSpeech();
    for (const c of cleanups.splice(0)) c();
    for (const id of [relayoutT, scrollT, pxT, domT]) win.clearTimeout(id);
    applyMediaMute(doc, false); applyOpaque(doc, false, t.colors.bg); applyPxTextScale(doc, 1);
    fx.remove(); root.remove();
    if (sheets) (doc as Adopting).adoptedStyleSheets = (doc as Adopting).adoptedStyleSheets.filter((x) => !sheets.includes(x));
    for (const p of ['--a11y-fab-reserve-block', '--a11y-fab-reserve-inline', '--a11y-fab-lift']) html.style.removeProperty(p);
    for (const a of ['data-a11y-fab-side', 'data-a11y-active', 'data-a11y-reduce-motion']) html.removeAttribute(a);
  };
  const api: A11yWidgetHandle = {
    root, open, close, reset, isOpen, relayout,
    get: () => ({ ...s }),
    set: (p) => { s = clean({ ...s, ...p }); persist(); applyAll(); },
    destroy: teardown,
  };
  mounted.set(doc, { handle: api, refs: 0, destroy: teardown });
  return share(doc);
}
