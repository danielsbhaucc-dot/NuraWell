// NuraWell's settings for the shared accessibility widget (@core/a11y-kit). Server-safe: no DOM at import time.
import { a11yBootstrapScript, type A11ySettings } from '@core/a11y-kit';

/** localStorage key of the shared widget for the NuraWell theme (the kit's default for theme id "nurawell"). */
export const A11Y_STORAGE_KEY = 'core-a11y:v1:nurawell';
/** Key of the widget NuraWell used before the shared kit. Read once, migrated, then removed. */
export const LEGACY_A11Y_STORAGE_KEY = 'nurawell-a11y-preferences';

/** Inline <head> script (with the CSP nonce): paints saved settings before hydration so nothing flashes. */
// skipcq: JS-0067 -- ES module export, not a global
export function accessibilityBootstrapScript(): string {
  return a11yBootstrapScript(A11Y_STORAGE_KEY);
}

type Patch = Partial<A11ySettings>;
/** A plain object, or an empty one for anything else (null, arrays, strings). */
const asRecord = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
/** Old enumerated values -> new settings. */
const LEGACY_VALUES: ReadonlyArray<readonly [string, unknown, Patch]> = [
  ['fontScale', 'lg', { fontSize: 2 }],
  ['fontScale', 'xl', { fontSize: 4 }],
  ['lineSpacing', 'lg', { lineHeight: 1 }],
  ['lineSpacing', 'xl', { lineHeight: 2 }],
  ['saturation', 'low', { saturation: 'low' }],
];
/** Old on/off switches -> new settings. Listed after LEGACY_VALUES so monochrome wins over low saturation. */
const LEGACY_SWITCHES: ReadonlyArray<readonly [string, Patch]> = [
  ['letterSpacing', { letterSpacing: 1 }],
  ['highContrast', { contrast: 'light' }],
  ['monochrome', { saturation: 'mono' }],
  ['enhancedFocus', { highlightFocus: true }],
  ['underlineLinks', { underlineLinks: true }],
  ['highlightHeadings', { highlightHeadings: true }],
  ['highlightElements', { highlightLinks: true }],
  ['readableFont', { readableFont: true }],
  ['reduceMotion', { stopAnimations: true }],
  ['largeCursor', { bigCursor: true }],
  ['muteMedia', { muteMedia: true }],
];

/**
 * Maps the old widget's saved preferences to the shared widget's settings. Values with no equivalent
 * (landmark outlines, "high" saturation, hiding the widget) are dropped. Unknown or malformed input gives {}.
 */
// skipcq: JS-0067 -- ES module export, not a global
export function migrateLegacyPreferences(raw: unknown): Patch {
  const prefs = asRecord(raw);
  const rules = [...LEGACY_VALUES, ...LEGACY_SWITCHES.map(([key, patch]) => [key, true, patch] as const)];
  return Object.assign({}, ...rules.filter(([key, value]) => prefs[key] === value).map(([, , patch]) => patch)) as Patch;
}

/** The new settings for an old stored value, or null when there is nothing to carry over. */
const migratedValue = (old: string): string | null => {
  let parsed: unknown = null;
  try { parsed = JSON.parse(old); } catch { /* corrupt: nothing to carry over */ }
  const next = migrateLegacyPreferences(parsed);
  return Object.keys(next).length ? JSON.stringify(next) : null;
};

/**
 * One-time move from the old key to the new one, before the widget mounts. Never overwrites settings
 * already saved by the shared widget. The old key is removed either way, so this runs once per browser.
 */
// skipcq: JS-0067 -- ES module export, not a global
export function migrateLegacyStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): void {
  try {
    const old = storage.getItem(LEGACY_A11Y_STORAGE_KEY);
    if (old === null) return;
    const next = storage.getItem(A11Y_STORAGE_KEY) === null ? migratedValue(old) : null;
    if (next) storage.setItem(A11Y_STORAGE_KEY, next);
    storage.removeItem(LEGACY_A11Y_STORAGE_KEY);
  } catch { /* storage blocked (private mode): nothing to migrate */ }
}
