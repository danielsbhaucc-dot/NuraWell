'use client';

import { useState } from 'react';
import { Accessibility } from 'lucide-react';
import { openAccessibilityMenu } from './AccessibilityToolbarClient';

/** Statement page: opens the accessibility menu (same as the round button or Alt+A). */
// skipcq: JS-0067 -- ES module export, not a global
export function OpenAccessibilityMenuButton() {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setUnavailable(!openAccessibilityMenu())}
        className="mt-1 inline-flex min-h-11 items-center gap-2 rounded-xl bg-secondary-700 px-4 py-2.5 text-sm font-bold text-on-dark hover:bg-secondary-800"
      >
        <Accessibility className="h-4 w-4" aria-hidden />
        פתיחת תפריט הנגישות
      </button>
      {unavailable ? (
        <p role="status" className="mt-2 text-sm">
          התפריט כבוי כרגע באתר. אפשר לפנות אלינו בפרטים שבהמשך העמוד.
        </p>
      ) : null}
    </div>
  );
}
