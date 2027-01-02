'use client';

import { useEffect, useState } from 'react';

/** prefers-reduced-motion, or "stop animations" in the accessibility widget (`html[data-a11y-reduce-motion]`). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const check = () => setReduced(mq.matches || document.documentElement.hasAttribute('data-a11y-reduce-motion'));
    check();
    mq.addEventListener('change', check);
    const obs = new MutationObserver(check);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-a11y-reduce-motion'] });
    return () => {
      mq.removeEventListener('change', check);
      obs.disconnect();
    };
  }, []);

  return reduced;
}
