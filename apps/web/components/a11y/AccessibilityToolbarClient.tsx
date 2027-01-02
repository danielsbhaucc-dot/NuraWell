'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { MotionConfig } from 'framer-motion';
import { CHANGE_EVENT, NURAWELL_THEME, mountA11yWidget, type A11yWidgetHandle } from '@core/a11y-kit';
import { A11Y_STORAGE_KEY, migrateLegacyStorage } from '@/lib/a11y/kit';

let current: A11yWidgetHandle | null = null;

/** Opens the accessibility menu from anywhere in the app (e.g. the accessibility statement). False if it is off. */
// skipcq: JS-0067 -- ES module export, not a global
export function openAccessibilityMenu(): boolean {
  if (!current) return false;
  current.open();
  return true;
}

/**
 * Thin client wrapper around the shared widget (@core/a11y-kit). `enabled` = central module state for 'a11y'
 * (console toggle). The widget mounts once and is destroyed on unmount; a StrictMode double mount is safe.
 * It also tells framer-motion to stop animating when the user turns on "stop animations".
 */
// skipcq: JS-0067 -- ES module export, not a global
export function AccessibilityToolbarClient({ children, enabled = true }: { children?: ReactNode; enabled?: boolean }) {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const sync = () => setReduceMotion(document.documentElement.hasAttribute('data-a11y-reduce-motion'));
    document.addEventListener(CHANGE_EVENT, sync);
    sync();
    return () => document.removeEventListener(CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    migrateLegacyStorage(window.localStorage);
    const handle = mountA11yWidget({ theme: NURAWELL_THEME, storageKey: A11Y_STORAGE_KEY, statementHref: '/accessibility' });
    current = handle;
    return () => {
      if (current === handle) current = null;
      handle.destroy();
    };
  }, [enabled]);

  return <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>{children}</MotionConfig>;
}
