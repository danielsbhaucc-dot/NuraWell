/**
 * Which deployment is this, and may it reach real people?
 *
 * Vercel preview deployments (every PR, and the `staging` branch) must never e-mail or push-notify
 * real users — even if someone points a preview at the production database by mistake. Outbound
 * side effects are therefore allowed only in production, in local dev, or — in preview/staging —
 * to recipients the owner listed explicitly (STAGING_OUTBOUND_ALLOWLIST: comma-separated e-mails
 * or user ids).
 */

export type DeployEnv = 'production' | 'staging' | 'preview' | 'development';

export function deployEnv(env: NodeJS.ProcessEnv = process.env): DeployEnv {
  const vercel = env.VERCEL_ENV?.trim();
  if (vercel === 'production') return 'production';
  if (vercel === 'preview') return env.APP_ENV?.trim() === 'staging' ? 'staging' : 'preview';
  return 'development';
}

function allowlist(env: NodeJS.ProcessEnv): Set<string> {
  return new Set(
    (env.STAGING_OUTBOUND_ALLOWLIST ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Mail domain of AI tester accounts (Ops → סוכני AI). `.invalid` is reserved (RFC 2606) and never resolves;
 * AI_TESTER_EMAIL_DOMAIN may point it elsewhere. Nothing is ever sent to it, in any deployment.
 */
export function aiTesterEmailDomain(env: NodeJS.ProcessEnv = process.env): string {
  return (env.AI_TESTER_EMAIL_DOMAIN?.trim().toLowerCase() || 'ai-testers.nurawell.invalid').replace(/^@/, '');
}

/** True when an e-mail / push to `recipient` (e-mail address or user id) may leave this deployment. */
export function outboundAllowed(recipient: string | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (recipient && recipient.trim().toLowerCase().endsWith(`@${aiTesterEmailDomain(env)}`)) return false;
  const where = deployEnv(env);
  if (where === 'production' || where === 'development') return true;
  if (!recipient) return false;
  return allowlist(env).has(recipient.trim().toLowerCase());
}
