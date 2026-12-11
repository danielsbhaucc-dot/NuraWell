// NuraWell's settings for the shared accessibility widget (@core/a11y-kit). Server-safe: no DOM at import time.
import { a11yBootstrapScript, type A11ySettings } from '@core/a11y-kit';

/** localStorage key of the shared widget for the NuraWell theme (the kit's default for theme id "nurawell"). */
export const A11Y_STORAGE_KEY = 'core-a11y:v1:nurawell';
/** Key of the widget NuraWell used before the shared kit. Read once, migrated, then removed. */
export const LEGACY_A11Y_STORAGE_KEY = 'nurawell-a11y-preferences';

/** Inline <head> script (with the CSP nonce): paints saved settings before hydration so nothing flashes. */
export function accessibilityBootstrapScript(): string {
  return a11yBootstrapScript(A11Y_STORAGE_KEY);
}

/**
 * Maps the old widget's saved preferences to the shared widget's settings. Values with no equivalent
 * (landmark outlines, "high" saturation, hiding the widget) are dropped. Unknown or malformed input gives {}.
 */
export function migrateLegacyPreferences(raw: unknown): Partial<A11ySettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const p = raw as Record<string, unknown>;
  const out: Partial<A11ySettings> = {};
  if (p.fontScale === 'lg') out.fontSize = 2;
  if (p.fontScale === 'xl') out.fontSize = 4;
  if (p.lineSpacing === 'lg') out.lineHeight = 1;
  if (p.lineSpacing === 'xl') out.lineHeight = 2;
  if (p.letterSpacing === true) out.letterSpacing = 1;
  if (p.highContrast === true) out.contrast = 'light';
  if (p.monochrome === true) out.saturation = 'mono';
  else if (p.saturation === 'low') out.saturation = 'low';
  if (p.enhancedFocus === true) out.highlightFocus = true;
  if (p.underlineLinks === true) out.underlineLinks = true;
  if (p.highlightHeadings === true) out.highlightHeadings = true;
  if (p.highlightElements === true) out.highlightLinks = true;
  if (p.readableFont === true) out.readableFont = true;
  if (p.reduceMotion === true) out.stopAnimations = true;
  if (p.largeCursor === true) out.bigCursor = true;
  if (p.muteMedia === true) out.muteMedia = true;
  return out;
}

/**
 * One-time move from the old key to the new one, before the widget mounts. Never overwrites settings
 * already saved by the shared widget. The old key is removed either way, so this runs once per browser.
 */
export function migrateLegacyStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): void {
  try {
    const old = storage.getItem(LEGACY_A11Y_STORAGE_KEY);
    if (old === null) return;
    if (storage.getItem(A11Y_STORAGE_KEY) === null) {
      let parsed: unknown = null;
      try { parsed = JSON.parse(old); } catch { /* corrupt: nothing to carry over */ }
      const next = migrateLegacyPreferences(parsed);
      if (Object.keys(next).length) storage.setItem(A11Y_STORAGE_KEY, JSON.stringify(next));
    }
    storage.removeItem(LEGACY_A11Y_STORAGE_KEY);
  } catch { /* storage blocked (private mode): nothing to migrate */ }
}
