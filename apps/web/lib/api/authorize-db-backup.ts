import { NextResponse } from 'next/server';
import { timingSafeEqualStr } from './timing-safe-equal';

/**
 * Nightly DB backup workflow: dedicated Bearer DB_BACKUP_SECRET only (>= 32 chars, timing-safe).
 * No CRON_SECRET fallback: a leaked cron secret must not be able to write into the backup prefix.
 */
export async function authorizeDbBackupRequest(request: Request): Promise<Response | null> {
  const dedicated = process.env.DB_BACKUP_SECRET?.trim();
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '');
  if (dedicated && dedicated.length >= 32 && m && timingSafeEqualStr(m[1]!.trim(), dedicated)) return null;
  return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
}
