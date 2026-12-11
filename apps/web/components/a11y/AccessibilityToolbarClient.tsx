'use client';

import type { ReactNode } from 'react';
import { MotionConfig } from 'framer-motion';
import { AccessibilityProvider } from './AccessibilityProvider';
import { AccessibilityWidget } from './AccessibilityWidget';

/** `enabled` = central module state for 'a11y' (console toggle). Off → no widget; provider stays so children never break. */
// skipcq: JS-0067
export function AccessibilityToolbarClient({ children, enabled = true }: { children?: React.ReactNode; enabled?: boolean }) {
  return (
    <AccessibilityProvider>
      {/* honour the OS "reduce motion" setting for every framer-motion animation in the app */}
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
      {enabled ? <AccessibilityWidget /> : null}
    </AccessibilityProvider>
  );
}
