export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

import { runNotificationJob } from '@/lib/module-api/notifications/lib-notifications-scheduler';

/** Thin trigger — the Almog agent cycle runs in the unified notification scheduler. */
export async function GET(request: Request) {
  return runNotificationJob('almog-agent', 'GET', request);
}

export async function POST(request: Request) {
  return runNotificationJob('almog-agent', 'POST', request);
}
