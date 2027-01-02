/**
 * זיהוי מצב רגשי רגיש — מפשט את ה-UI (מסתיר מטריקות מורכבות).
 */

import type { MentorshipStrategy } from './schema';

const SENSITIVE_KEYWORDS = [
  'פחד',
  'חרדה',
  'לחץ',
  'עומס',
  'כישלון',
  'ייאוש',
  'עצב',
  'דיכאון',
  'מתוסכל',
  'לחוץ',
  'stress',
  'anxiety',
  'fear',
  'failure',
  'overwhelm',
  'burnout',
  'depress',
];

/** A mood read from weeks ago must not keep simplifying today's screen. */
export const SENSITIVE_STATE_MAX_AGE_DAYS = 14;

export function isStrategyRecent(updatedAt: string, now = Date.now()): boolean {
  return now - Date.parse(updatedAt) <= SENSITIVE_STATE_MAX_AGE_DAYS * 86_400_000;
}

export function isSensitiveMentalState(strategy: MentorshipStrategy): boolean {
  if (strategy.active_blockers.length > 0) return true;

  const haystack = strategy.psychological_approach.toLowerCase();
  return SENSITIVE_KEYWORDS.some((kw) => haystack.includes(kw.toLowerCase()));
}
