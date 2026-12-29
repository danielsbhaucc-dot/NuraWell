import { z } from 'zod';
import { readJsonBody } from '../../../../../lib/api/json-request';
import { requireApiAdmin } from '../../../../../lib/api/route-guards';
import { timingSafeEqualStr } from '../../../../../lib/api/timing-safe-equal';
import { ingestUserMessageIntoVectorMemory, previewVectorMemoryIngest } from '../../../../../lib/ai/vector-memory-ingest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1'; // next to Supabase (Frankfurt, eu-central-1)

const bodySchema = z.object({
  message: z.string().min(1).max(4000),
  /** אם true — מבצע upsert אמיתי ל-Upstash אחרי התצוגה המקדימה */
  write: z.boolean().optional(),
});

/**
 * בדיקת מסלול RAG: חילוץ, מועמדים לאיחוד, שליפה סמנטית — ובחירה לכתיבה.
 * Admin guard, like /rag-debug/status (an unmapped path, so IAM asks for owner.actions).
 * Optional extra lock: when RAG_SELF_TEST_SECRET is set, the x-rag-self-test-secret header must match too.
 */
export async function POST(request: Request) {
  const auth = await requireApiAdmin(request);
  if (!auth.ok) return auth.response;

  const expectedSecret = process.env.RAG_SELF_TEST_SECRET?.trim();
  if (expectedSecret) {
    const secret = request.headers.get('x-rag-self-test-secret');
    if (!secret || !timingSafeEqualStr(secret, expectedSecret)) {
      return new Response(
        JSON.stringify({
          error: secret ? 'קוד הבדיקה לא נכון' : 'נדרש קוד בדיקה',
          code: 'secret_required',
          hint: 'הקוד מוגדר בשרת במשתנה RAG_SELF_TEST_SECRET.',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }
      );
    }
  }

  const rawBody = await readJsonBody(request);
  if (!rawBody.ok) return rawBody.response;

  const parsed = bodySchema.safeParse(rawBody.value);
  if (!parsed.success) {
    return new Response(JSON.stringify({ error: 'Invalid body', details: parsed.error.flatten() }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const { message, write } = parsed.data;

  let preview: Awaited<ReturnType<typeof previewVectorMemoryIngest>>;
  let ingest_result: Awaited<ReturnType<typeof ingestUserMessageIntoVectorMemory>> | null = null;
  try {
    preview = await previewVectorMemoryIngest({
      userId: auth.user.id,
      userMessage: message,
    });
    if (write) {
      ingest_result = await ingestUserMessageIntoVectorMemory({
        userId: auth.user.id,
        userMessage: message,
      });
    }
  } catch (e) {
    return Response.json(
      { error: 'שירות הזיכרון לא ענה', hint: (e instanceof Error ? e.message : String(e)).slice(0, 200) },
      { status: 502 }
    );
  }

  return new Response(
    JSON.stringify({
      ok: true,
      preview,
      ingest_result,
      wrote_to_upstash: Boolean(ingest_result?.upserts.length),
    }),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
}
