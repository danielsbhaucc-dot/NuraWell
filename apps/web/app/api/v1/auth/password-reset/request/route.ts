import { json } from '@/lib/auth/http';
import { requestPasswordReset } from '@/lib/auth/password-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(req: Request): Promise<Response> {
  return requestPasswordReset(req);
}

export function GET(): Response {
  return json({ error: 'method_not_allowed' }, 405);
}
