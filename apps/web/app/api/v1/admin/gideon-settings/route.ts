import { NextResponse } from 'next/server';
import { readJsonBody } from '@/lib/api/json-request';
import { requireOpsApiAdmin } from '@/lib/api/require-ops-api-admin';
import { GideonSettingsInput, readGideonSettings, writeGideonSettings } from '@/lib/module-api/gideon/lib-ceo-settings';
import { audit } from '@/lib/module-api/gideon/lib-ceo-actions';
import { issuesHe } from '@/lib/module-api/gideon/lib-ceo-zod-he';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FIELD_HE = {
  cost_ratio_threshold: 'פי כמה מהרגיל', cost_min_delta_usd: 'תוספת מינימלית לרכיב', cost_per_user_min_delta_usd: 'תוספת מינימלית למשתמש פעיל', cost_max_single_user_share: 'חלק מקסימלי של משתמש יחיד',
  digest_hour: 'שעת העדכון', recipients: 'נמענים', telegram_bot_token: 'טוקן הבוט', telegram_webhook_secret: 'סוד ה-webhook',
};

/** Admin-only. GET never returns secrets — only masked hints. PUT: secrets are write-only. */
export async function GET(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json({ settings: await readGideonSettings(createAdminClient(), { strict: true }) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[gideon-settings] load', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'ההגדרות לא נטענו. נסו שוב.' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function PUT(request: Request) {
  const auth = await requireOpsApiAdmin(request);
  if (!auth.ok) return auth.response;
  const raw = await readJsonBody(request);
  if (!raw.ok) return raw.response;
  const parsed = GideonSettingsInput.safeParse(raw.value);
  if (!parsed.success) {
    return NextResponse.json({ error: issuesHe(parsed.error, FIELD_HE) }, { status: 400 });
  }
  const db = createAdminClient();
  const w = await writeGideonSettings(db, parsed.data, auth.user.id);
  if (!w.ok) {
    console.error('[gideon-settings] save', w.error);
    return NextResponse.json({ error: 'השמירה נכשלה. ההגדרות לא השתנו.' }, { status: 500 });
  }
  // audit without secret values
  await audit(db, `admin:${auth.user.id}`, 'gideon_settings', {
    token_changed: parsed.data.telegram_bot_token !== undefined,
    webhook_secret_changed: parsed.data.telegram_webhook_secret !== undefined,
    recipients: parsed.data.recipients.length,
  }).catch(() => {});
  // saved; if only the re-read fails, the screen keeps what it already shows
  const settings = await readGideonSettings(db, { strict: true }).catch(() => null);
  return NextResponse.json({ ok: true, settings }, { headers: { 'Cache-Control': 'no-store' } });
}
