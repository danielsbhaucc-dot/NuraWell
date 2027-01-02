'use server';
import { AuthError } from '@platform/auth';
import { makeEngine } from '@/lib/platform';
import { serverAuth } from '@/lib/server-auth';

export type AskState = { reply: string | null; error: string | null };

// Per-user fixed window (in-memory; sample only) so a live provider key cannot be drained.
const askWindow = new Map<string, { start: number; count: number }>();
function askRateOk(userId: string, now = Date.now()): boolean {
  const w = askWindow.get(userId);
  if (!w || now - w.start >= 3_600_000) { askWindow.set(userId, { start: now, count: 1 }); return true; }
  w.count += 1;
  return w.count <= 20;
}

export async function askAction(_prev: AskState, form: FormData): Promise<AskState> {
  const question = String(form.get('q') ?? '').trim().slice(0, 500);
  if (!question) return { reply: null, error: 'כתבו שאלה קצרה' };
  try {
    const { auth } = await serverAuth();
    const user = await auth.requireUser();
    if (!askRateOk(user.id)) return { reply: null, error: 'יותר מדי שאלות. נסו שוב בעוד שעה.' };
    const res = await makeEngine().ask(
      [{ role: 'system', content: 'ענו בעברית, בקצרה ובלשון רבים.' }, { role: 'user', content: question }],
      { feature: 'sample.ask', userRef: user.id, maxTokens: 120 },
    );
    return { reply: res.text, error: null };
  } catch (e) {
    if (e instanceof AuthError) return { reply: null, error: 'צריך להתחבר כדי לשאול' };
    return { reply: null, error: 'משהו השתבש, נסו שוב' };
  }
}
