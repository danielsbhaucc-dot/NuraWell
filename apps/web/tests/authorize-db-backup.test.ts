import { describe, it, expect, beforeEach } from 'vitest';
import { authorizeDbBackupRequest } from '@/lib/api/authorize-db-backup';
const S = 'x'.repeat(48);
const req = (h?: string) => new Request('https://a.test/api/v1/ops/db-backup', { method: 'POST', headers: h ? { authorization: h } : {} });
describe('authorizeDbBackupRequest', () => {
  beforeEach(() => { process.env.DB_BACKUP_SECRET = S; process.env.CRON_SECRET = 'c'.repeat(48); });
  it('accepts the dedicated secret', async () => expect(await authorizeDbBackupRequest(req(`Bearer ${S}`))).toBeNull());
  it('rejects a wrong secret', async () => expect((await authorizeDbBackupRequest(req('Bearer wrong')))?.status).toBe(401));
  it('does not fall back to CRON_SECRET', async () => expect((await authorizeDbBackupRequest(req(`Bearer ${'c'.repeat(48)}`)))?.status).toBe(401));
  it('rejects when DB_BACKUP_SECRET is unset', async () => { delete process.env.DB_BACKUP_SECRET; expect((await authorizeDbBackupRequest(req(`Bearer ${S}`)))?.status).toBe(401); });
  it('ignores a too-short dedicated secret', async () => { process.env.DB_BACKUP_SECRET = 'short'; expect((await authorizeDbBackupRequest(req('Bearer short')))?.status).toBe(401); });
});
