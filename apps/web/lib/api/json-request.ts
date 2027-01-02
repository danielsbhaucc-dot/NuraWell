import { NextResponse } from 'next/server';

/** Default JSON body cap for API routes (no route uploads files as JSON). */
export const DEFAULT_JSON_BODY_MAX_BYTES = 1024 * 1024;

/**
 * קריאת גוף JSON בצורה בטוחה: שגיאת תחביר → 400, גוף גדול מהתקרה → 413.
 * The cap is checked on Content-Length first (cheap reject) and again on the actual bytes read.
 */
export async function readJsonBody(
  request: Request,
  opts: { maxBytes?: number } = {}
): Promise<{ ok: true; value: unknown } | { ok: false; response: NextResponse }> {
  const maxBytes = opts.maxBytes ?? DEFAULT_JSON_BODY_MAX_BYTES;
  const tooLarge = () => ({
    ok: false as const,
    response: NextResponse.json({ error: 'Request body too large' }, { status: 413 }),
  });
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > maxBytes) return tooLarge();
    if (!text.trim()) {
      return { ok: true, value: {} };
    }
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }),
    };
  }
}
