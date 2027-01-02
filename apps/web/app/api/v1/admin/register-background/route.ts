import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { changeBackground, readBackground, removeBackground } from '@/lib/module-api/site-content/lib-storage-site-background-admin';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  return auth.ok ? readBackground(auth, 'register') : auth.response;
}

export async function POST(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  return auth.ok ? changeBackground(request, auth, 'register') : auth.response;
}

export async function DELETE(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  return auth.ok ? removeBackground(auth, 'register') : auth.response;
}
