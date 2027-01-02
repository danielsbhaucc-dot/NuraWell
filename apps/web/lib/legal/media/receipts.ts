import 'server-only';
import { linkReceipt } from './links';
/**
 * Receipt intake: raw RFC 822 message (from the receipts@ email worker or a manual upload) →
 * vendor DKIM/SPF check, rules-based parse, original .eml + attachments as content-addressed blobs,
 * a signed + chained + timestamped 'receipt' evidence record, and an index row with the paid period.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isV2 } from '@/lib/security/field-crypto';
import { sha256Hex } from '../evidence-crypto';
import { appendMediaEvidence } from './record';
import { loadMediaBlob, storeMediaBlob } from './store';
import { normalizeReceiptCost } from '@/lib/admin/cost-normalize';
import {
  FUZZY_THRESHOLD, matchesAnyWord, receiptSearchText, RECEIPT_SEARCH_SOURCES, TOKEN_HEX, queryGrams, pgTrigrams, charGrams,
  VENDORS, detectVendor, parseInvoiceRef, parseVat, forwarderAuthenticated, trustedArcSealers, type ForwarderAuth, extractGmailConfirmation, isGmailForwardingConfirmation, parseAmount, parsePeriod, parsePlan,
} from './receipts-core';

export function allowedForwarders(): string[] {
  return (process.env.RECEIPTS_ALLOWED_FORWARDERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

type Auth = { dkim: Array<{ domain: string; result: string; aligned: boolean }>; spf: string | null; dmarc: string | null; arc: ForwarderAuth['arc'] };
async function authenticateRaw(raw: Buffer, envelopeFrom: string | null, ip: string | null): Promise<Auth> {
  try {
    const { authenticate } = await import('mailauth');
    const r = await authenticate(raw, { sender: envelopeFrom ?? undefined, ip: ip ?? undefined, trustReceived: false, disableArc: false });
    const dkim = (r.dkim?.results ?? []).map((x: { signingDomain?: string; status?: { result?: string; aligned?: string | boolean } }) => ({ domain: String(x.signingDomain ?? ''), result: String(x.status?.result ?? 'none'), aligned: !!x.status?.aligned }));
    const st = (v: unknown) => (v && typeof v === 'object' ? ((v as { status?: { result?: string } }).status?.result ?? null) : null);
    // SPF needs the connecting IP; without it the local verdict is meaningless (ARC carries the MX's verdict instead).
    return { dkim, spf: ip ? st(r.spf) : null, dmarc: st(r.dmarc), arc: arcSummary(raw, r.arc) };
  } catch {
    return { dkim: [], spf: null, dmarc: null, arc: null };
  }
}

/** Newest verified ARC hop: sealing domain + the SPF verdict and smtp.mailfrom it recorded (read from its own AAR header). */
function arcSummary(raw: Buffer, arc: unknown): ForwarderAuth['arc'] {
  const a = arc as { status?: { result?: string }; i?: number | false; signature?: { signingDomain?: string } } | false | undefined;
  if (!a || a.status?.result !== 'pass' || !a.i) return null;
  const head = raw.subarray(0, Math.min(raw.length, 256 * 1024)).toString('latin1').split(/\r?\n\r?\n/)[0] ?? '';
  const unfolded = head.replace(/\r?\n[ \t]+/g, ' ');
  const re = new RegExp('^arc-authentication-results:\\s*i=' + String(Number(a.i)) + '\\s*;(.*)$', 'im');
  const aar = re.exec(unfolded)?.[1] ?? '';
  const spf = /\bspf=([a-z]+)/i.exec(aar)?.[1]?.toLowerCase() ?? null;
  const mailfrom = /\bsmtp\.mailfrom="?([^\s;"]+)/i.exec(aar)?.[1] ?? null;
  return { pass: true, sealer: String(a.signature?.signingDomain ?? ''), spf, mailfrom };
}

export type IngestReceiptInput = { raw: Buffer; source: 'email' | 'upload'; envelopeFrom?: string | null; ip?: string | null; actorId?: string | null; extraFiles?: Array<{ name: string; mime: string; bytes: Buffer }> };

export async function ingestReceipt(admin: SupabaseClient, input: IngestReceiptInput) {
  const PostalMime = (await import('postal-mime')).default;
  const mail = await PostalMime.parse(input.raw);
  const from = mail.from?.address ?? '';
  const subject = (mail.subject ?? '').slice(0, 300);
  const text = (mail.text ?? (mail.html ?? '').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').slice(0, 50000);
  const headers: Record<string, string> = {};
  // First occurrence wins (postal-mime ≥3 semantics): forwarding hops are prepended, so a sender-supplied duplicate further down can't override them.
  for (const h of mail.headers ?? []) { const k = h.key.toLowerCase(); if (!(k in headers)) headers[k] = String(h.value).slice(0, 500); }

  const emlSha = sha256Hex(input.raw);
  const { data: dup } = await admin.from('media_receipts').select('id').eq('eml_sha', emlSha).maybeSingle();
  if (dup) return { ok: true as const, id: (dup as { id: string }).id, duplicate: true };

  // Authenticate first: the SMTP envelope and every header are sender-controlled until SPF/DKIM/ARC say otherwise.
  const auth = await authenticateRaw(input.raw, input.envelopeFrom ?? null, input.ip ?? null);
  const fwdOk = input.source === 'upload' ? true : forwarderAuthenticated(input.envelopeFrom ?? '', allowedForwarders(), auth, trustedArcSealers());
  // A Gmail forwarding confirmation only counts when Google really signed it.
  const isConfirm = isGmailForwardingConfirmation(from, subject)
    && auth.dkim.some((d) => d.result === 'pass' && /^(?:.+\.)?google\.com$/i.test(d.domain));
  if (input.source === 'email' && !fwdOk && !isConfirm) return { ok: false as const, error: 'forwarder_not_allowed' };
  const fromDomain = from.split('@')[1]?.toLowerCase() ?? '';
  const vendorDkim = auth.dkim.some((d) => d.result === 'pass' && (fromDomain === d.domain || fromDomain.endsWith(`.${d.domain}`)));

  const eml = await storeMediaBlob(admin, input.raw, 'message/rfc822');
  if (!eml) return { ok: false as const, error: 'store_failed' };
  const atts: Array<{ sha256: string; name: string; mime: string; bytes: number }> = [];
  for (const a of mail.attachments ?? []) {
    const bytes = Buffer.from(a.content as ArrayBuffer);
    if (bytes.length > 8_000_000) continue;
    const b = await storeMediaBlob(admin, bytes, a.mimeType || 'application/octet-stream');
    if (b) atts.push({ sha256: b.sha256, name: (a.filename ?? 'attachment').slice(0, 200), mime: a.mimeType, bytes: bytes.length });
  }
  for (const f of input.extraFiles ?? []) {
    const b = await storeMediaBlob(admin, f.bytes, f.mime);
    if (b) atts.push({ sha256: b.sha256, name: f.name.slice(0, 200), mime: f.mime, bytes: f.bytes.length });
  }

  let vendor: string = isConfirm ? 'unknown' : detectVendor(from, subject, text);
  let { amount, currency } = parseAmount(text);
  if (amount === null && mail.html) ({ amount, currency } = parseAmount(mail.html));
  let plan = parsePlan(vendor as never, `${subject}\n${text}`);
  let annualHint = false;
  let aiUsed = false;
  if (!isConfirm && (vendor === 'unknown' || amount === null)) {
    const ai = await aiParseFallback(admin, maskReceiptText(subject, text));
    if (ai) {
      aiUsed = true;
      if (vendor === 'unknown' && ai.vendor && ai.vendor in VENDORS) vendor = ai.vendor;
      if (amount === null && typeof ai.amount === 'number') { amount = ai.amount; currency = ai.currency ?? currency; }
      plan = plan ?? ai.plan ?? null;
      annualHint = !!ai.annual;
    }
  }
  const date = mail.date ? new Date(mail.date) : null;
  const receiptDate = date && !isNaN(+date) ? date.toISOString().slice(0, 10) : null;
  const period = parsePeriod(annualHint ? `${text}\nannual` : text, receiptDate);
  const trust = isConfirm ? 'review' : vendorDkim && fwdOk ? 'verified' : 'review';
  // Same invoice re-sent / re-forwarded (new .eml bytes) → the vendor's own invoice number dedupes it.
  const dedupeKey = isConfirm ? null : parseInvoiceRef(vendor, subject, text);
  if (dedupeKey) {
    const { data: same } = await admin.from('media_receipts').select('id').eq('dedupe_key', dedupeKey).maybeSingle();
    if (same) return { ok: true as const, id: (same as { id: string }).id, duplicate: true };
  }
  const vatAmount = isConfirm ? null : parseVat(text);
  const row = {
    source: isConfirm ? 'gmail_confirmation' : input.source, vendor, plan, amount, currency, receipt_date: receiptDate,
    period_start: period.start, period_end: period.end, subject, original_from: from.slice(0, 200), forwarder_ok: fwdOk,
    dkim: { results: auth.dkim, dmarc: auth.dmarc, vendor_dkim_pass: vendorDkim }, spf: auth.spf, trust, eml_sha: eml.sha256, attachments: atts, dedupe_key: dedupeKey,
    ...(isConfirm ? (() => { const g = extractGmailConfirmation({ subject, text: mail.text ?? '', html: mail.html ?? '', raw: input.raw.toString('latin1') }); return { confirmation_code: g.code, confirmation_link: g.link }; })() : { confirmation_code: null, confirmation_link: null }),
  };
  const parsedBy = aiUsed ? 'rules+ai' : 'rules';
  const { data: ins, error } = await admin.from('media_receipts').insert(row).select('id').single();
  if (error?.code === '23505') { const { data: d2 } = await admin.from('media_receipts').select('id').eq('eml_sha', eml.sha256).maybeSingle(); if (d2) return { ok: true as const, id: (d2 as { id: string }).id, duplicate: true }; if (dedupeKey) { const { data: d3 } = await admin.from('media_receipts').select('id').eq('dedupe_key', dedupeKey).maybeSingle(); if (d3) return { ok: true as const, id: (d3 as { id: string }).id, duplicate: true }; } }
  if (error) return { ok: false as const, error: error.message };
  const id = (ins as { id: string }).id;
  const rec = await appendMediaEvidence(admin, `receipt:${id}`, 'receipt', { ...row, message_id: headers['message-id'] ?? null, parsed_by: parsedBy, received_at: new Date().toISOString(), envelope_from_hash: input.envelopeFrom ? sha256Hex(input.envelopeFrom.toLowerCase()) : null, actor_id: input.actorId ?? null });
  if (rec.ok) await admin.from('media_receipts').update({ record_hash: rec.recordHash }).eq('id', id);
  if (!isConfirm) await normalizeReceiptCost(admin, { id, vendor, amount, currency, receipt_date: receiptDate, vat: vatAmount }).catch(() => null);
  const link = await linkReceipt(admin, id).catch(() => ({ linked: 0, unmatched: true }));
  if (!isConfirm && fwdOk && input.source === 'email') await resolveGmailConfirmations(admin).catch(() => 0);
  return { ok: true as const, id, vendor, trust, duplicate: false, ...link };
}

export async function updateReceipt(admin: SupabaseClient, id: string, patch: { vendor?: string; plan?: string | null; period_start?: string | null; period_end?: string | null; trust?: 'verified' | 'review' | 'rejected' }, actorId: string) {
  const rec = await appendMediaEvidence(admin, `receipt:${id}`, 'receipt_update', { patch, actor_id: actorId });
  if (!rec.ok) return { ok: false as const, error: rec.error };
  const { error } = await admin.from('media_receipts').update({ ...patch, record_hash: rec.recordHash, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return { ok: false as const, error: error.message };
  // a partial update clears search_bidx (write path); rebuild it from the decrypted row
  if (['vendor', 'plan'].some((k) => k in patch)) await refreshReceiptSearch(admin, id).catch(() => false);
  await linkReceipt(admin, id).catch(() => null);
  return { ok: true as const };
}

/** Masks anything identifying before the (rare) AI fallback: emails, long digit runs, card tails, addresses lines. */
export function maskReceiptText(subject: string, text: string): string {
  const keep = text.split('\n').filter((l) => /total|amount|plan|subscription|period|renew|premium|pro|plus|grok|suno|gemini|google one|chatgpt|elevenlabs|סה"כ|מנוי|תקופה|\d+[.,]\d{2}/i.test(l)).slice(0, 25).join('\n');
  return `${subject}\n${keep}`.replace(/[\w.+-]+@[\w.-]+\.\w+/g, '[email]').replace(/\b\d{6,}\b/g, '[n]').replace(/(?:ending in|\*{2,}|x{4})\s*\d{2,4}/gi, '[card]').slice(0, 1500);
}

export const RECEIPTS_AI_FEATURE = 'receipts_parse_ai';
/** Only when rules failed. Own usage component, daily cap (default $0.05). Fail-silent. */
export async function aiParseFallback(admin: SupabaseClient, masked: string): Promise<{ vendor?: string; plan?: string; amount?: number; currency?: string; annual?: boolean } | null> {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key || process.env.RECEIPTS_AI === 'off') return null;
  const cap = Number(process.env.RECEIPTS_AI_DAILY_CAP_USD ?? 0.05);
  const { data } = await admin.from('ai_usage_events').select('cost_usd').eq('feature', RECEIPTS_AI_FEATURE).gte('created_at', new Date(Date.now() - 86400_000).toISOString()).limit(5000);
  if ((data ?? []).reduce((s, r) => s + Number((r as { cost_usd?: number }).cost_usd ?? 0), 0) >= cap) return null;
  const { meteredFetch } = await import('@/lib/module-api/agent/lib-ai-usage-meter');
  try {
    const res = await meteredFetch(fetch, { userId: null, feature: RECEIPTS_AI_FEATURE })('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(15_000), headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.MEDIA_PROVENANCE_AI_MODEL?.trim() || 'google/gemini-2.5-flash-lite', temperature: 0, max_tokens: 120, response_format: { type: 'json_object' }, usage: { include: true },
        messages: [{ role: 'system', content: 'Extract from this subscription receipt excerpt. JSON only: {"vendor": one of suno|xai|x_premium|google|openai|elevenlabs|apple|openrouter|deepseek|anthropic|vercel|supabase|google_cloud|upstash|cloudflare|resend|bunny|domain|unknown, "plan": string|null, "amount": number|null, "currency": "USD"|"ILS"|"EUR"|"GBP"|null, "annual": boolean}' }, { role: 'user', content: masked }] }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return JSON.parse(j.choices?.[0]?.message?.content ?? 'null');
  } catch { return null; }
}

/** Manual fallback: a PDF/image receipt (or a forwarded .eml) uploaded in Ops. */
export async function uploadReceiptFile(admin: SupabaseClient, f: { name: string; mime: string; bytes: Buffer }, meta: { vendor: string; plan: string | null; receipt_date: string | null; period_start: string | null; period_end: string | null; amount: number | null; currency: string | null }, actorId: string) {
  if (/rfc822/.test(f.mime) || /\.eml$/i.test(f.name)) return ingestReceipt(admin, { raw: f.bytes, source: 'upload', actorId });
  const b = await storeMediaBlob(admin, f.bytes, f.mime);
  if (!b) return { ok: false as const, error: 'store_failed' };
  const row = { source: 'upload', ...meta, subject: f.name.slice(0, 300), forwarder_ok: true, trust: 'review', eml_sha: null, attachments: [{ sha256: b.sha256, name: f.name.slice(0, 200), mime: f.mime, bytes: f.bytes.length }] };
  const { data: ins, error } = await admin.from('media_receipts').insert(row).select('id').single();
  if (error) return { ok: false as const, error: error.message };
  const id = (ins as { id: string }).id;
  const rec = await appendMediaEvidence(admin, `receipt:${id}`, 'receipt', { ...row, actor_id: actorId, received_at: new Date().toISOString() });
  if (rec.ok) await admin.from('media_receipts').update({ record_hash: rec.recordHash }).eq('id', id);
  const link = await linkReceipt(admin, id).catch(() => ({ linked: 0, unmatched: true }));
  return { ok: true as const, id, duplicate: false, ...link };
}

/** Re-parse stored Gmail forwarding-confirmation mails whose code/link were missed (parser fixes apply retroactively). */
export async function reparseGmailConfirmations(admin: SupabaseClient): Promise<number> {
  const { data } = await admin.from('media_receipts').select('id, eml_sha').eq('source', 'gmail_confirmation').is('confirmed_at', null).or('confirmation_code.is.null,confirmation_link.is.null').limit(10);
  let n = 0;
  for (const r of (data ?? []) as Array<{ id: string; eml_sha: string | null }>) {
    if (!r.eml_sha) continue;
    const b = await loadMediaBlob(admin, r.eml_sha).catch(() => null);
    if (!b) continue;
    const PostalMime = (await import('postal-mime')).default;
    const mail = await PostalMime.parse(b.bytes);
    const g = extractGmailConfirmation({ subject: mail.subject ?? '', text: mail.text ?? '', html: mail.html ?? '', raw: b.bytes.toString('latin1') });
    if (!g.code && !g.link) continue;
    await admin.from('media_receipts').update({ confirmation_code: g.code, confirmation_link: g.link, updated_at: new Date().toISOString() }).eq('id', r.id);
    n++;
  }
  return n;
}

/**
 * A Gmail forwarding-confirmation notice is resolved once forwarding demonstrably works:
 * any later mail that arrived by email from an allowed forwarder. Idempotent; logged in the evidence chain.
 */
export async function resolveGmailConfirmations(admin: SupabaseClient): Promise<number> {
  const { data: open } = await admin.from('media_receipts').select('id, created_at').eq('source', 'gmail_confirmation').is('confirmed_at', null).limit(20);
  let n = 0;
  for (const c of (open ?? []) as Array<{ id: string; created_at: string }>) {
    const { data: next } = await admin.from('media_receipts').select('id, created_at').eq('source', 'email').eq('forwarder_ok', true).gt('created_at', c.created_at).order('created_at', { ascending: true }).limit(1);
    const proof = (next ?? [])[0] as { id: string; created_at: string } | undefined;
    if (!proof) continue;
    if ((await markGmailConfirmationResolved(admin, c.id, { by: 'forwarded_mail', proof_receipt_id: proof.id, at: proof.created_at })).ok) n++;
  }
  return n;
}

export async function markGmailConfirmationResolved(admin: SupabaseClient, id: string, how: { by: 'forwarded_mail' | 'admin'; proof_receipt_id?: string; at?: string; actor_id?: string }) {
  const rec = await appendMediaEvidence(admin, `receipt:${id}`, 'receipt_update', { patch: { confirmed: true }, ...how });
  if (!rec.ok) return { ok: false as const, error: rec.error };
  const at = how.at ?? new Date().toISOString();
  const { error } = await admin.from('media_receipts').update({ confirmed_at: at, trust: 'verified', record_hash: rec.recordHash, updated_at: new Date().toISOString() }).eq('id', id).eq('source', 'gmail_confirmation').is('confirmed_at', null);
  return error ? { ok: false as const, error: error.message } : { ok: true as const };
}

// ---- receipt search on search_bidx (see receipts-core) ----
async function tok(kind: 'g' | 't', v: string): Promise<string> {
  const { blindIndexFor } = await import('@/lib/security/field-crypto');
  return blindIndexFor('media_receipts', `search.${kind}`, v).slice(0, TOKEN_HEX);
}

export async function receiptSearchTokens(text: string): Promise<string[]> {
  const g = new Set(text.split(' ').filter(Boolean).flatMap(charGrams));
  const t = pgTrigrams(text);
  const out = await Promise.all([...[...g].map((x) => tok('g', x)), ...t.map((x) => tok('t', x))]);
  return [...new Set(out)].sort();
}

/**
 * Write path (prepareWriteRow): a full row (all five sources, subject still plaintext) gets its tokens; a partial
 * update of a source column clears the index (row stays findable through the NULL branch) and the writer refreshes it.
 */
export async function receiptSearchPatch(row: Row): Promise<Row> {
  const touched = RECEIPT_SEARCH_SOURCES.filter((c) => c in row);
  if (!touched.length) return {};
  const full = touched.length === RECEIPT_SEARCH_SOURCES.length && !isV2(row.subject);
  return { search_bidx: full ? await receiptSearchTokens(receiptSearchText(row)) : null };
}

const pgArr = (xs: string[]) => `{${xs.join(',')}}`;

/** PostgREST or-filter selecting candidates for any of `words` (substring) — plus not-yet-indexed rows. */
export async function substringFilter(words: string[]): Promise<string | null> {
  const parts: string[] = [];
  for (const w of words.filter(Boolean)) {
    // a phrase with spaces: each space-free part lies inside one chunk, so all their grams must be present
    const grams = [...new Set(w.split(' ').filter(Boolean).flatMap(queryGrams))];
    if (grams.length) parts.push(`search_bidx.cs.${pgArr(await Promise.all(grams.map((x) => tok('g', x))))}`);
  }
  return parts.length ? [...parts, 'search_bidx.is.null'].join(',') : null;
}
export async function fuzzyFilter(q: string): Promise<string | null> {
  const t = pgTrigrams(q);
  if (!t.length) return null;
  return `search_bidx.ov.${pgArr(await Promise.all(t.map((x) => tok('t', x))))},search_bidx.is.null`;
}

/** The old predicate: any word is a substring of the text (ILIKE '%w%'; words are already lower-case). */
type Row = Record<string, unknown>;
/** Recompute one receipt's index from its decrypted values (after a partial update). */
export async function refreshReceiptSearch(db: SupabaseClient, id: string): Promise<boolean> {
  const { data } = await db.from('media_receipts').select('id, vendor, plan, subject, currency, amount').eq('id', id).maybeSingle();
  if (!data) return false;
  const { error } = await db.from('media_receipts').update({ search_bidx: await receiptSearchTokens(receiptSearchText(data as Row)) }).eq('id', id);
  return !error;
}

/** Fill rows whose index is NULL (backfill / repair). Counts only. */
export async function backfillReceiptSearch(db: SupabaseClient, limit = 500): Promise<{ filled: number; failed: number; remaining: number }> {
  const { data } = await db.from('media_receipts').select('id').is('search_bidx', null).limit(limit);
  let filled = 0;
  let failed = 0;
  for (const r of (data ?? []) as Array<{ id: string }>) (await refreshReceiptSearch(db, r.id)) ? filled++ : failed++;
  const { count } = await db.from('media_receipts').select('id', { count: 'exact', head: true }).is('search_bidx', null);
  return { filled, failed, remaining: count ?? -1 };
}

type Searchable = { id: string } & Row;
const SEL = 'id, vendor, plan, subject, currency, amount';

/** ILIKE-equivalent receipt search (legal hub + CEO tool). Returns ids in id order, at most `limit`. */
export async function searchReceiptIds(db: SupabaseClient, words: string[], limit = 40): Promise<string[]> {
  const f = await substringFilter(words);
  if (!f) return [];
  const { data } = await db.from('media_receipts').select(SEL).or(f).order('id').limit(2000);
  return ((data ?? []) as Searchable[]).filter((r) => matchesAnyWord(receiptSearchText(r), words)).slice(0, limit).map((r) => r.id);
}

/** Old legal_hub_fuzzy receipt branch: word_similarity(q, text) with `q <% text or text ilike %q%`, score desc. */
export async function fuzzyReceipts(db: SupabaseClient, q: string, limit = 40): Promise<Array<{ id: string; score: number }>> {
  if (q.length < 3) return [];
  const f = await fuzzyFilter(q);
  const { data } = f ? await db.from('media_receipts').select(SEL).or(f).order('id').limit(2000) : { data: [] };
  const rows = (data ?? []) as Searchable[];
  if (!rows.length) return [];
  const texts = rows.map((r) => receiptSearchText(r));
  const { data: sims, error } = await db.rpc('legal_word_similarity', { p_q: q, p_texts: texts });
  if (error || !Array.isArray(sims)) return [];
  const low = q.toLowerCase();
  return rows
    .map((r, i) => ({ id: r.id, score: Number((sims as number[])[i] ?? 0), hit: texts[i]!.includes(low) }))
    .filter((x) => x.score >= FUZZY_THRESHOLD || x.hit)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.min(limit, 100)))
    .map(({ id, score }) => ({ id, score }));
}

type Fz = Array<{ kind: string; id: string; score: number }>;
/** Legal hub fuzzy: assets from the SQL trigram branch, receipts from the blind index + word_similarity. */
export function legalFuzzy(db: SupabaseClient, q: string): Promise<Fz> {
  if (q.length < 3) return Promise.resolve([]);
  return Promise.all([
    db.rpc('legal_hub_fuzzy', { p_q: q, p_limit: 40 }).then((x) => ((x.data ?? []) as Fz).filter((f) => f.kind === 'asset'), () => [] as Fz),
    fuzzyReceipts(db, q, 40).then((r) => r.map((x) => ({ kind: 'receipt', ...x })), () => [] as Fz),
  ]).then(([a, b]) => [...a, ...b]);
}
