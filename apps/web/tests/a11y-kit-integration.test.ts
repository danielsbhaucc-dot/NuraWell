// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import axe from 'axe-core';
import { mountA11yWidget, NURAWELL_THEME, type A11yWidgetHandle } from '@core/a11y-kit';
import {
  A11Y_STORAGE_KEY, LEGACY_A11Y_STORAGE_KEY, accessibilityBootstrapScript, migrateLegacyPreferences, migrateLegacyStorage,
} from '@/lib/a11y/kit';

const web = path.resolve(__dirname, '..');
const read = (p: string) => readFileSync(path.join(web, p), 'utf8');

describe('NuraWell runs the shared widget (@core/a11y-kit)', () => {
  let widget: A11yWidgetHandle | null = null;
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'; document.title = 'NuraWell';
    document.body.innerHTML = '<a href="#main-content">דלג לתוכן הראשי</a><main id="main-content" tabindex="-1"><h1>בית</h1><p class="text-[13px]">טקסט</p></main><nav aria-label="ניווט ראשי" data-a11y-avoid><a href="/home">בית</a></nav>';
  });
  afterEach(() => { widget?.destroy(); widget = null; });

  it('mounts with the NuraWell theme, links the statement, and passes axe open and closed', async () => {
    const opened = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY, statementHref: '/accessibility' });
    widget = opened;
    expect(document.querySelector('#ca11y-root a[href="/accessibility"]')).not.toBeNull();
    for (const step of ['closed', 'open']) {
      if (step === 'open') opened.open();
      const results = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'], rules: { 'color-contrast': { enabled: false } } });
      expect(results.violations.map((violation) => `${step}:${violation.id}`)).toEqual([]);
    }
  });

  it('StrictMode double mount leaves exactly one widget', () => {
    const first = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY });
    first.destroy();
    widget = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY });
    const second = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY });
    expect(document.querySelectorAll('#ca11y-root')).toHaveLength(1);
    second.destroy();
    expect(document.querySelectorAll('#ca11y-root')).toHaveLength(1);
  });

  it('the bootstrap script reads the widget key, so saved settings paint before hydration', () => {
    const saved = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY });
    saved.set({ contrast: 'blackYellow' });
    saved.destroy();
    new Function(accessibilityBootstrapScript())();
    expect(document.getElementById('ca11y-effects')?.textContent).toContain('#FFE600');
  });
});

describe('one-time migration from the old widget', () => {
  it('maps every old preference that has an equivalent', () => {
    expect(migrateLegacyPreferences({
      fontScale: 'xl', lineSpacing: 'lg', letterSpacing: true, highContrast: true, monochrome: true, enhancedFocus: true,
      underlineLinks: true, highlightHeadings: true, highlightElements: true, readableFont: true, reduceMotion: true,
      largeCursor: true, muteMedia: true, widgetHidden: true, showLandmarks: true,
    })).toEqual({
      fontSize: 4, lineHeight: 1, letterSpacing: 1, contrast: 'light', saturation: 'mono', highlightFocus: true,
      underlineLinks: true, highlightHeadings: true, highlightLinks: true, readableFont: true, stopAnimations: true,
      bigCursor: true, muteMedia: true,
    });
    expect(migrateLegacyPreferences({ saturation: 'low', fontScale: 'lg' })).toEqual({ saturation: 'low', fontSize: 2 });
    expect(migrateLegacyPreferences('evil')).toEqual({});
    expect(migrateLegacyPreferences({ fontScale: 'huge', __proto__: { contrast: 'x' } })).toEqual({});
  });

  it('moves the old key once, never overwrites new settings, and survives corrupt JSON', () => {
    localStorage.clear();
    localStorage.setItem(LEGACY_A11Y_STORAGE_KEY, JSON.stringify({ fontScale: 'lg', reduceMotion: true }));
    migrateLegacyStorage(localStorage);
    expect(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY) ?? 'null')).toEqual({ fontSize: 2, stopAnimations: true });
    expect(localStorage.getItem(LEGACY_A11Y_STORAGE_KEY)).toBeNull();

    localStorage.setItem(LEGACY_A11Y_STORAGE_KEY, JSON.stringify({ highContrast: true }));
    migrateLegacyStorage(localStorage);
    expect(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY) ?? 'null')).toEqual({ fontSize: 2, stopAnimations: true });

    localStorage.clear();
    localStorage.setItem(LEGACY_A11Y_STORAGE_KEY, '{not json');
    migrateLegacyStorage(localStorage);
    expect(localStorage.getItem(A11Y_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_A11Y_STORAGE_KEY)).toBeNull();
  });

  it('migrated settings are loaded by the widget', () => {
    localStorage.clear();
    localStorage.setItem(LEGACY_A11Y_STORAGE_KEY, JSON.stringify({ largeCursor: true }));
    migrateLegacyStorage(localStorage);
    const loaded = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY });
    expect(loaded.get().bigCursor).toBe(true);
    loaded.destroy();
  });
});

describe('host wiring', () => {
  it('serves the Alef dyslexia font from /a11y-fonts, byte-identical to the kit', () => {
    const kit = path.resolve(web, '../../packages/@core/a11y-kit/assets/fonts');
    const files = readdirSync(kit);
    expect(files.filter((file) => file.endsWith('.woff2'))).toHaveLength(4);
    // Fonts byte for byte; the licence text ignoring line endings (a Windows checkout may turn it to CRLF).
    const bytes = (dir: string, file: string) => (file.endsWith('.txt') ? Buffer.from(readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n')) : readFileSync(path.join(dir, file)));
    for (const file of files) expect(bytes(path.join(web, 'public/a11y-fonts'), file).equals(bytes(kit, file))).toBe(true);
  });
  it('BottomNav is an obstacle the FAB lifts above', () => {
    expect(read('components/shared/BottomNav.tsx')).toMatch(/<nav [^>]*data-a11y-avoid/);
  });
  it('legal pages use main#main-content, so the global skip link works there', () => {
    for (const file of ['components/legal/LegalShell.tsx', 'components/legal/v2/LegalDoc.tsx']) {
      expect(read(file)).toContain('<main id="main-content"');
      expect(read(file)).not.toContain('id="ld-main"');
    }
    expect(read('components/legal/v2/LdChrome.tsx')).toContain('href="#main-content"');
  });
  it('the old widget and its CSS are gone', () => {
    const css = read('app/globals.css');
    expect(css).not.toMatch(/html\.a11y-(high-contrast|font-lg|monochrome|reduce-motion)/);
    expect(read('app/layout.tsx')).not.toContain('apply-preferences');
    for (const file of ['components/a11y/AccessibilityWidget.tsx', 'components/a11y/AccessibilityProvider.tsx', 'lib/a11y/apply-preferences.ts']) {
      expect(() => read(file)).toThrow();
    }
    // No test may still import the removed helpers (an unused import is dropped at build time, so it would not fail).
    for (const file of readdirSync(path.join(web, 'tests')).filter((name) => /\.tsx?$/.test(name))) {
      expect(read(path.join('tests', file))).not.toMatch(/from '@\/lib\/a11y\/(apply-preferences|constants|storage|count-active-preferences)'/);
    }
  });
  it('the wrapper mounts once and destroys on unmount, with the statement link', () => {
    const src = read('components/a11y/AccessibilityToolbarClient.tsx');
    expect(src).toMatch(/^'use client';/);
    expect(src).toContain("statementHref: '/accessibility'");
    expect(src).toContain('handle.destroy()');
    expect(src).toContain('migrateLegacyStorage(window.localStorage)');
  });
});
