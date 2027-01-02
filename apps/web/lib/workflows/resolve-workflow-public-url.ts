/**
 * כתובת הבסיס ל-trigger של Workflow (חייבת להיות נגישה מ-Upstash/QStash).
 */
export function workflowPublicBaseUrl(): string {
  const explicit = process.env.WORKFLOW_PUBLIC_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const app = process.env.NEXT_PUBLIC_APP_URL?.trim();
  /**
   * Production: the stable public domain. VERCEL_URL is the per-deployment host — it sits behind
   * Deployment Protection (401 to QStash) and pins day-long sleeping workflows to old code.
   */
  if (app && process.env.VERCEL_ENV === 'production') return app.replace(/\/$/, '');

  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;

  if (app) return app.replace(/\/$/, '');

  return 'http://localhost:3000';
}
