import { json } from '@/lib/auth/http';
import { confirmPasswordReset } from '@/lib/auth/password-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(req: Request): Promise<Response> {
  return confirmPasswordReset(req);
}

export function GET(): Response {
  return json({ error: 'method_not_allowed' }, 405);
}
