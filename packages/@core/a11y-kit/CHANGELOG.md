# @core/a11y-kit

## 0.3.1
- `a11yBootstrapScript` escapes the storage key with `scriptJson` (no `<`, `>`, `/`, U+2028/2029 inside the inline script). The key was already restricted to `[\w:.-]`; this makes the guarantee explicit for code scanners.

## 0.3.0
- **Mount is idempotent.** A second `mountA11yWidget` on the same document returns a shared, ref-counted handle (React StrictMode mounts twice). A stale `#ca11y-root` left by a crashed mount is replaced.
- **Saturation filters sit on `<html>`.** A filter on body's children made them a containing block, so `position:fixed` bars scrolled away.
- **Hide images** hides media only. Sections with a background image keep their text: the image is removed, the section stays.
- **Text size reaches px classes.** Elements whose font-size is fixed in px (`text-[15px]`) are scaled inline and restored on reset (`applyPxTextScale`).
- **Text rules are scoped.** Spacing, readable font and bold apply to text elements, not to every node with `!important`; icons, SVG and code keep their font.
- **Stop animations** also settles Web Animations (framer-motion), sets `html[data-a11y-reduce-motion]` and `scroll-behavior:auto`.
- **The open panel makes the page `inert`**: focus moves in, Tab is trapped, Escape closes and releases. Host-set `inert` is preserved.
- **No flash after hydration.** The generated CSS is cached in localStorage; `a11yBootstrapScript(key)` injects it before paint. `isSafeCachedCss` rejects `@import`, outside `url()` and script-like input.
- **FAB placement.** Fixed sheets anchored to the bottom edge count as obstacles however tall; a tall sheet is one obstacle, not its links. `findFreeLift` puts the button in the lowest free slot, so it also clears the links of a sticky header or side rail (page text under it is avoided only when a slot exists). It re-measures when a sheet finishes sliding in. When no slot is free (a notice that fills the screen at large text), it covers as little of the controls as possible.
- **Relayout is cheap.** Pinned obstacles are cached; scrolling only re-checks in-flow content (debounced); relayout is throttled and skipped while the panel is open.
- **New controls:** content spacing, keyboard navigation (focus scrolls clear of the FAB), read page aloud and click-to-speak (Web Speech, he-IL; shown only when supported), and a page-structure list that jumps to landmarks and headings.
- `fontBase: null` hides the dyslexia font for hosts that do not serve `/a11y-fonts`; a missing font is announced instead of failing silently.
- `zoomLevel`, `readingMode` and `screenReaderHints` are listed in `RESERVED_FEATURES` and never shown until implemented.
- New media is muted when added while "mute media" is on; the widget never unmutes media on load.
- `CHANGE_EVENT` (`ca11y:change`) is dispatched with the settings after every change.

## 0.2.4
- In-flow overlaps are collected once against the nav-cleared FAB, then the lift stops. Iterating again was climbing a column of chips (each raise uncovered the chip above).
- `scroll` is observed on `document` in the capture phase so overflow scrollers (React Native Web `ScrollView`) trigger relayout, not only `window`.

## 0.2.3
- Auto-lift gathers in-flow overlaps against the already-raised FAB (after clearing the bottom nav), so chips and copy just above the nav are cleared too.
- Text ranges are included, not only `button`/`span` nodes (React Native Web `<Text>` is often a bare `div`).

## 0.2.2
- Auto-lift also clears in-flow interactive elements and text that currently sit under the FAB (not only pinned bottom bars).
- Host attribute `html[data-a11y-fab-hide]` hides the widget (full-screen drawers/sheets) so the FAB cannot cover them.

## 0.2.1
- FAB auto-lift also treats `position:absolute` bars that sit on the viewport floor (React Native Web bottom navs), not only `fixed`/`sticky`.
- Optional host token `--a11y-fab-offset-bottom` is added to the FAB `bottom` calc.
- `isViewportBottomBar` uses `bottom - top` (the `Box` type has no `height`).

## 0.2.0
- `mountA11yWidget`: framework-agnostic widget (round FAB + swipe-down bottom sheet, Hebrew copy, no native dialogs, no outside fonts).
- All 12 Maaser Yashar PR #6 fixes ported (see README mapping table), plus HC status colors and Space double-fire fix.
- FAB safe area: `--a11y-fab-reserve-*` / `--a11y-fab-lift` vars, `fabReserveCss`, auto-lift over pinned bottom controls, `findFabOverlaps` test helper.
- Themes: `NURAWELL_THEME` (dark green/teal glass, Heebo/Rubik via host vars), `NEHORA_THEME` placeholder; theme `fab` and `glass` tokens.
- Self-hosted Alef (OFL) in `assets/fonts`.
- Demo + Playwright e2e (axe 0, no overflow at 320/360/390 × text/zoom 130% and 1440, keyboard, swipe), run in CI.

## 0.1.0
- First release, extracted from the Maaser Yashar accessibility panel (fix/a11y-core-c1).
- `defineA11yTheme`, `validateTheme`, `applyConsoleOverrides`, `CONSOLE_FIELDS`, `themeToCssVars`, `themeToCss`, `panelZoom`, `effectiveFeatures`.
- Contrast rules (AA 4.5 / UI 3, high contrast 7:1), real light high-contrast palette, legal floor always on, fail-open gating.
