import type { NextRequest } from 'next/server';
import { connection } from '@/lib/module-api/auth-signup/lib-auth-connection';

/** Change password. The sign-in connection checks the current one and sets the new one. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// skipcq: JS-0067 -- Next.js route handler export
export async function POST(request: NextRequest) {
  return connection.changePassword(request);
}
