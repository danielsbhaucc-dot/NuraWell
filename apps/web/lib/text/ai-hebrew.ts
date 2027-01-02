import { findForeignScript } from '@/lib/text/hebrew-guard';

/** Shown to the admin when the model still mixed another script into the Hebrew after a retry. */
export const FOREIGN_SCRIPT_ERROR = 'ה-AI ערבב שפה זרה בתוך הטקסט, אז התוצאה לא נשמרה. אפשר לנסות שוב.';

const HEBREW_ONLY_HINT =
  '\n\nחשוב: בתשובה הקודמת הופיעו אותיות משפה זרה (כמו ערבית או רוסית). לכתוב הפעם את כל הטקסט בעברית בלבד.';

/**
 * Runs a model call and checks the Hebrew it wrote (`written` picks the generated strings, so source titles
 * and links can stay in their language). One retry when `canRetry` says there is time, then a Hebrew error.
 * `hint` is empty on the first call; append it to the prompt.
 */
export async function withHebrewRetry<T>(
  run: (hint: string) => Promise<T>,
  written: (value: T) => unknown,
  canRetry: () => boolean = () => true
): Promise<T> {
  const first = await run('');
  if (findForeignScript(written(first)) === null) return first;
  if (canRetry()) {
    const second = await run(HEBREW_ONLY_HINT);
    if (findForeignScript(written(second)) === null) return second;
  }
  throw new Error(FOREIGN_SCRIPT_ERROR);
}

/** A model / network failure as short Hebrew. Our own Hebrew messages pass through; raw English or JSON never does. */
export function aiErrorHebrew(e: unknown, fallback = 'משהו השתבש ביצירה. אפשר לנסות שוב.'): string {
  const message = e instanceof Error ? e.message : '';
  if (/[\u0590-\u05FF]/.test(message) && !message.trim().startsWith('[')) return message;
  const name = e instanceof Error ? e.name : '';
  if (/timed? ?out|timeout|abort/i.test(`${name} ${message}`)) return 'ה-AI לא ענה בזמן. אפשר לנסות שוב.';
  if (name === 'SyntaxError' || name === 'ZodError' || name === '$ZodError') return 'ה-AI החזיר תשובה לא תקינה. אפשר לנסות שוב.';
  return fallback;
}
