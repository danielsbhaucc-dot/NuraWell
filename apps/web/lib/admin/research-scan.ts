import { AI_MODELS, groq, openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { withDefaultAiFeature } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { isGroqLaneAvailable } from '@/lib/module-api/agent/lib-ai-groq-compat';
import { aiErrorHebrew, withHebrewRetry } from '@/lib/text/ai-hebrew';
import { fetchPublicHttps, readBodyCapped } from '@/lib/security/ssrf-guard';

export const MAX_SOURCE_CHARS = 45_000;
const MAX_FETCH_CHARS = 80_000;
const MAX_FETCH_BYTES = 1024 * 1024;
/** A slow site must not hold the whole run: 12s covers headers and body. */
const FETCH_TIMEOUT_MS = 12_000;
const LLM_TIMEOUT_MS = 30_000;
const UNREACHABLE = 'לא הצלחתי לקרוא את הקישור (האתר לא ענה בזמן). הדבק Abstract/טקסט ידנית.';

export type ResearchScanResult = {
  ai_summary: string;
  key_findings: string[];
  practical_takeaway: string;
  limitations: string;
  evidence_level: 'low' | 'moderate' | 'high' | 'unknown';
  /** ביבליוגרפיה שחולצה מהמקור (אופציונלי) — שימושי כשהמקור הוא קישור בלבד. */
  title?: string;
  authors?: string;
  year?: string;
  journal?: string;
};

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script[^>]*>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style[^>]*>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&') // last, so "&amp;quot;" becomes the text "&quot;" and is not decoded twice
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchResearchText(
  url: string
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  // SSRF guard: https + public IP only, re-validated on every redirect hop.
  const fetched = await fetchPublicHttps(url, {
    timeoutMs: FETCH_TIMEOUT_MS,
    headers: {
      Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      'User-Agent': 'NuraWellResearchScanner/1.0',
    },
  });
  if (!fetched.ok) {
    return {
      ok: false,
      error: fetched.reason === 'blocked'
        ? 'הקישור לא מאושר לקריאה מהשרת (נדרש https לאתר ציבורי). הדבק Abstract/טקסט ידנית.'
        : UNREACHABLE,
    };
  }
  const res = fetched.response;

  if (!res.ok) {
    return { ok: false, error: `לא הצלחתי לקרוא את הקישור (HTTP ${res.status}). הדבק Abstract/טקסט ידנית.` };
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (/application\/pdf|octet-stream/i.test(contentType) || /\.pdf($|\?)/i.test(fetched.finalUrl)) {
    return { ok: false, error: 'הקישור נראה כמו PDF. בשלב הזה הדבק Abstract או טקסט מרכזי ידנית לסריקה מדויקת וזולה.' };
  }

  let raw: string;
  try {
    raw = (await readBodyCapped(res, MAX_FETCH_BYTES)).slice(0, MAX_FETCH_CHARS);
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
  const text = contentType.includes('html') ? stripHtml(raw) : raw.replace(/\s+/g, ' ').trim();
  if (text.length < 300) {
    return { ok: false, error: 'לא נמצא מספיק טקסט בקישור. הדבק Abstract/טקסט ידנית.' };
  }

  return { ok: true, text };
}

export function pickJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

export function normalizeScanResult(value: unknown): ResearchScanResult {
  const obj = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const keyFindings = Array.isArray(obj.key_findings)
    ? obj.key_findings.map((x) => String(x).trim()).filter(Boolean).slice(0, 7)
    : [];
  const evidence = obj.evidence_level;
  const trimField = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

  return {
    ai_summary: String(obj.ai_summary ?? '').trim(),
    key_findings: keyFindings,
    practical_takeaway: String(obj.practical_takeaway ?? '').trim(),
    limitations: String(obj.limitations ?? '').trim(),
    evidence_level:
      evidence === 'low' || evidence === 'moderate' || evidence === 'high' || evidence === 'unknown'
        ? evidence
        : 'unknown',
    title: trimField(obj.title, 500),
    authors: trimField(obj.authors, 500),
    year: trimField(obj.year, 32),
    journal: trimField(obj.journal, 500),
  };
}

export async function runScannerLLM(params: {
  bibliographicContext: string;
  sourceText: string;
}): Promise<{ result: ResearchScanResult; model: string; provider: 'openrouter' | 'groq' }> {
  const system = `אתה מסכם מחקרים מדעיים עבור מנטור בריאות בשם אלמוג.
המשימה: להוציא מידע חיוני בלבד, בלי להמציא, בלי להפריז, ובלי המלצות רפואיות פרטניות.
זהה גם את פרטי הביבליוגרפיה מתוך הטקסט (כותרת, מחברים, שנה, כתב עת) אם הם מופיעים; אם לא — השאר מחרוזת ריקה. אל תמציא.
החזר JSON תקין בלבד:
{
  "title": "כותרת המחקר (באנגלית כפי שמופיעה) או ''",
  "authors": "שמות החוקרים או ''",
  "year": "שנת הפרסום או ''",
  "journal": "כתב העת או ''",
  "ai_summary": "סיכום בעברית ב-3-5 משפטים",
  "key_findings": ["3-7 ממצאים קצרים בעברית"],
  "practical_takeaway": "איך זה מתחבר לשיעור או להרגל בנורהוול",
  "limitations": "סייגים, מגבלות או 'לא צוין'",
  "evidence_level": "low|moderate|high|unknown"
}`;

  const user = `פרטי המחקר:
${params.bibliographicContext}

טקסט מקור:
${params.sourceText.slice(0, MAX_SOURCE_CHARS)}`;

  const openrouterModel = process.env.RESEARCH_SCAN_MODEL?.trim() || 'openai/gpt-oss-120b';
  const groqModel = process.env.RESEARCH_SCAN_GROQ_MODEL?.trim() || AI_MODELS.background_groq_strong;
  const groqEnabled = isGroqLaneAvailable();

  if (process.env.OPENROUTER_API_KEY?.trim()) {
    try {
      const completion = await withDefaultAiFeature('research_scan', () => openrouter.chat.completions.create({
        model: openrouterModel,
        temperature: 0.15,
        max_tokens: 1000,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }, { timeout: LLM_TIMEOUT_MS, maxRetries: 0 }));
      const content = completion.choices[0]?.message?.content ?? '{}';
      return {
        result: normalizeScanResult(JSON.parse(pickJsonObject(content))),
        model: openrouterModel,
        provider: 'openrouter',
      };
    } catch (err) {
      if (!groqEnabled) throw err;
    }
  }

  if (!groqEnabled) {
    throw new Error('חסר OPENROUTER_API_KEY או GROQ_API_KEY לסריקת מחקרים');
  }

  const completion = await withDefaultAiFeature('research_scan', () => groq.chat.completions.create({
    model: groqModel,
    temperature: 0.1,
    max_tokens: 1000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  }, { timeout: LLM_TIMEOUT_MS, maxRetries: 0 }));
  const content = completion.choices[0]?.message?.content ?? '{}';
  return {
    result: normalizeScanResult(JSON.parse(pickJsonObject(content))),
    model: groqModel,
    provider: 'groq',
  };
}

export type ResearchScanInput = {
  title?: string;
  authors?: string;
  year?: string;
  journal?: string;
  finding?: string;
  url?: string | null;
  sourceText?: string;
};

export type ResearchScanSuccess = {
  ok: true;
  sourceKind: 'manual' | 'url';
  sourceText: string;
  model: string;
  provider: 'openrouter' | 'groq';
} & ResearchScanResult;

export type ResearchScanFailure = { ok: false; error: string; status: number };

function buildBibliographicContext(input: ResearchScanInput): string {
  return [
    input.title ? `Title: ${input.title}` : null,
    input.authors ? `Authors: ${input.authors}` : null,
    input.year ? `Year: ${input.year}` : null,
    input.journal ? `Journal: ${input.journal}` : null,
    input.finding ? `Existing finding: ${input.finding}` : null,
    input.url ? `URL: ${input.url}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * סורק מחקר יחיד: מחליט בין טקסט שהודבק ידנית לבין קריאה מקישור,
 * מחלץ טקסט, ומפעיל את ה-LLM לסיכום מלא לזיכרון. משותף בין מסלול
 * הסריקה הידנית לבין המילוי האוטומטי של צעד שלם.
 */
export async function scanResearchSource(
  input: ResearchScanInput
): Promise<ResearchScanSuccess | ResearchScanFailure> {
  const manualText = input.sourceText?.replace(/\s+/g, ' ').trim();
  let sourceText = manualText && manualText.length >= 80 ? manualText : '';
  let sourceKind: 'manual' | 'url' = sourceText ? 'manual' : 'url';

  if (!sourceText && input.url) {
    const fetched = await fetchResearchText(input.url);
    if (!fetched.ok) {
      return { ok: false, error: fetched.error, status: 422 };
    }
    sourceText = fetched.text;
    sourceKind = 'url';
  }

  if (!sourceText) {
    return { ok: false, error: 'צריך קישור נגיש או טקסט מקור לסריקה', status: 400 };
  }

  try {
    const startedAt = Date.now();
    // title / authors / journal stay in the source language; only the text we wrote is checked
    const { result, model, provider } = await withHebrewRetry(
      (hint) => runScannerLLM({ bibliographicContext: buildBibliographicContext(input) + hint, sourceText }),
      ({ result: r }) => [r.ai_summary, r.key_findings, r.practical_takeaway, r.limitations],
      () => Date.now() - startedAt < 15_000
    );

    if (!result.ai_summary || result.key_findings.length === 0) {
      return {
        ok: false,
        error: 'הסריקה לא החזירה מספיק מידע. נסה להדביק Abstract ברור יותר.',
        status: 502,
      };
    }

    return {
      ok: true,
      sourceKind,
      sourceText: sourceText.slice(0, MAX_SOURCE_CHARS),
      model,
      provider,
      ...result,
    };
  } catch (e) {
    console.error('[research-scan] failed', e);
    return { ok: false, error: aiErrorHebrew(e, 'הסריקה נכשלה. אפשר לנסות שוב.'), status: 500 };
  }
}
