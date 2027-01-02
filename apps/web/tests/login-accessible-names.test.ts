import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const page = readFileSync(join(__dirname, '../app/(auth)/login/page.tsx'), 'utf8');

/** People who use voice control say what they see, so the accessible name must start with the visible text. */
describe('login buttons: the name starts with the visible text (WCAG 2.5.3)', () => {
  it.each([
    ['זיהוי ביומטרי: כניסה עם Face ID או טביעת אצבע', 'זיהוי ביומטרי'],
    ['קוד מהטלפון: כניסה בסריקת קוד', 'קוד מהטלפון'],
  ])('%s', (label, visible) => {
    const at = page.indexOf(`aria-label="${label}"`);
    expect(at).toBeGreaterThan(-1);
    const content = page.slice(page.indexOf('>', at), page.indexOf('</Button>', at));
    expect(content).toContain(visible);
    expect(label.startsWith(visible)).toBe(true);
  });
});
