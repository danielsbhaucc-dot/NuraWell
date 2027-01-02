import { requireApiAdmin } from '../../../../../../lib/api/route-guards';
import { isUpstashVectorConfigured } from '../../../../../../lib/ai/upstash-vector-rest';
import { isSystemKnowledgeVectorConfigured } from '../../../../../../lib/ai/system-knowledge-vector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1'; // next to Supabase (Frankfurt, eu-central-1)

const PING_TIMEOUT_MS = 8000;

async function pingIndex(configured: boolean, url?: string, token?: string): Promise<{ ok: boolean; error?: string }> {
  if (!configured || !url || !token) return { ok: false };
  try {
    const res = await fetch(`${url.trim().replace(/\/+$/, '')}/list-namespaces`, {
      headers: { Authorization: `Bearer ${token.trim()}` },
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * בדיקת תצורה + נגישות Upstash (בלי חילוץ AI): אינדקס זיכרון המשתמשים, ואינדקס הידע של אלמוג.
 * Admin בלבד — חושף leakage של מפתחות מוגדרים/לא, כתובת Upstash, וקיום שגיאות
 * חיבור. אפילו ה-boolean של "האם OpenRouter מוגדר" הוא מידע אינפרסטרוקטורה
 * שעוזר לתוקף בתכנון.
 */
export async function GET(request: Request) {
  const auth = await requireApiAdmin(request);
  if (!auth.ok) return auth.response;

  const openrouterKey = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const upstashEnv = isUpstashVectorConfigured();
  const systemEnv = isSystemKnowledgeVectorConfigured();

  const [user, system] = await Promise.all([
    pingIndex(upstashEnv, process.env.UPSTASH_VECTOR_REST_URL, process.env.UPSTASH_VECTOR_REST_TOKEN),
    pingIndex(systemEnv, process.env.UPSTASH_SYSTEM_VECTOR_REST_URL, process.env.UPSTASH_SYSTEM_VECTOR_REST_TOKEN),
  ]);

  return Response.json({
    ok: openrouterKey && user.ok && system.ok,
    openrouter_key_configured: openrouterKey,
    upstash_env_configured: upstashEnv,
    upstash_reachable: user.ok,
    upstash_error: user.error,
    system_env_configured: systemEnv,
    system_reachable: system.ok,
    system_error: system.error,
  });
}
