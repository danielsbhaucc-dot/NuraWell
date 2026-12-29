import type { z } from 'zod';

/** Validation issues as short Hebrew. Our own Hebrew messages pass through; zod's English ones become "<field>: ערך לא תקין". */
export function issuesHe(error: z.ZodError, labels: Record<string, string> = {}): string {
  const lines = error.issues.map((i) => {
    if (/[א-ת]/.test(i.message)) return i.message;
    const field = i.path.map((p) => labels[String(p)]).find(Boolean);
    return field ? `${field}: ערך לא תקין` : 'אחד השדות לא תקין';
  });
  return [...new Set(lines)].join('. ');
}
