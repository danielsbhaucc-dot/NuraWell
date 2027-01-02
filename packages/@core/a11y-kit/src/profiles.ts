import { DEFAULT_SETTINGS, SETTING_FEATURE, sanitizeSettings, type A11ySettings } from './effects.ts';
import type { Feature } from './core.ts';

/** The Maaser Yashar profiles, restricted to features supported by the shared web widget. */
export const ACCESSIBILITY_PROFILES = [
  { id: 'motor', label: 'נגישות מוטורית', patch: { keyboardNav: true, highlightFocus: true, bigCursor: true, stopAnimations: true, fontSize: 1 } },
  { id: 'dyslexia', label: 'דיסלקציה', patch: { dyslexiaFont: true, readableFont: true, letterSpacing: 2, wordSpacing: 2, lineHeight: 2, underlineLinks: true, readingGuide: true } },
  { id: 'cognitive', label: 'קריאה ולמידה', patch: { hideImages: true, fontSize: 1, lineHeight: 2, readableFont: true, stopAnimations: true, highlightHeadings: true, lowTransparency: true } },
  { id: 'adhd', label: 'קשב וריכוז', patch: { readingMask: true, readingGuide: true, stopAnimations: true, highlightFocus: true, lowTransparency: true } },
  { id: 'vision', label: 'ראייה לקויה', patch: { contrast: 'blackYellow', fontSize: 3, lineHeight: 2, bigCursor: true, highlightLinks: true, highlightHeadings: true, highlightFocus: true, boldText: true } },
  { id: 'reduced-motion', label: 'רגישות לתנועה', patch: { stopAnimations: true, saturation: 'low', muteMedia: true } },
] as const satisfies ReadonlyArray<{ id: string; label: string; patch: Partial<A11ySettings> }>;

export function profileSettings(
  patch: Readonly<Partial<A11ySettings>>,
  available: ReadonlySet<Feature>,
  fontSteps: number,
): A11ySettings {
  const supported = Object.fromEntries(
    (Object.keys(patch) as (keyof A11ySettings)[]).filter(key => available.has(SETTING_FEATURE[key]))
      .map(key => [key, patch[key]]),
  );
  return sanitizeSettings({ ...DEFAULT_SETTINGS, ...supported }, fontSteps);
}
