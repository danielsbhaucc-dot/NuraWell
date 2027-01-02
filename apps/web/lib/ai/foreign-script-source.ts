import { hasForeignScript } from '../text/hebrew-guard';

/** One entry per writing system, so a user who writes some Russian does not also open the door to Arabic. */
const SCRIPTS = [/\p{Script=Cyrillic}/u, /\p{Script=Arabic}/u, /\p{Script=Thai}/u, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, /\p{Script=Hangul}/u];

/** True when the model slipped in a script that the user's own words do not contain. */
export function addsForeignScript(text: string, userSource: string): boolean {
  return hasForeignScript(text) && SCRIPTS.some((s) => s.test(text) && !s.test(userSource));
}

/** Only what the user wrote in a "משתמש: … / אלמוג: …" transcript: the mentor's lines are model text too. */
export function userSideOfTranscript(transcript: string): string {
  const parts = transcript.split(/(?:^|\n)[ \t]*(?:\[[^\]\n]*\][ \t]*)?(משתמש|אלמוג):/);
  const out: string[] = [];
  for (let i = 1; i < parts.length; i += 2) if (parts[i] === 'משתמש') out.push(parts[i + 1] ?? '');
  return out.join('\n');
}

function isDirty(value: unknown, userSource: string): boolean {
  if (typeof value === 'string') return addsForeignScript(value, userSource);
  if (Array.isArray(value)) return value.some((v) => isDirty(v, userSource));
  return value !== null && typeof value === 'object' && Object.values(value).some((v) => isDirty(v, userSource));
}

/** Removes only the affected list item or field from structured model output; everything else stays as it was. */
export function dropForeignItems<T>(value: T, userSource: string): T {
  if (Array.isArray(value)) return value.filter((v) => !isDirty(v, userSource)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => typeof v !== 'string' || !addsForeignScript(v, userSource))
      .map(([k, v]) => [k, dropForeignItems(v, userSource)])
  ) as T;
}
