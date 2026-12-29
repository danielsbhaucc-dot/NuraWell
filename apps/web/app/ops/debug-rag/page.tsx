'use client';

import { useState } from 'react';
import { BrainCircuit } from 'lucide-react';
import { OpsPageHeader } from '@/components/admin/OpsPageHeader';
import { confirmDialog } from '@/components/shared/dialogs';
import { Banner, Button, Card, CardTitle, Input, inputClass } from '@/components/ui';
import { cn } from '@/lib/cn';

type StatusPayload = {
  ok?: boolean;
  openrouter_key_configured?: boolean;
  upstash_env_configured?: boolean;
  upstash_reachable?: boolean;
  upstash_error?: string;
  system_env_configured?: boolean;
  system_reachable?: boolean;
  system_error?: string;
};
type SelfTestPayload = {
  preview?: { extraction?: { facts?: { text: string }[]; model_error?: string }; query_probe?: { top_hits?: { id: string; text: string | null }[] } };
  ingest_result?: { upserts?: { id: string; action: string; text: string }[]; skipped_reason?: string } | null;
};
type Failure = { title: string; hint?: string };

const ACTION_LABEL: Record<string, string> = { inserted: 'זיכרון חדש', merged: 'אוחד עם זיכרון קיים', exact_refresh: 'כבר היה, רוענן' };
const STEPS = [
  ['חיבורים', 'בודקים שמפתח ה-AI ושני מאגרי הזיכרון עונים.'],
  ['ניסיון בלי שמירה', 'רואים מה ה-AI בחר לזכור מהטקסט, ואילו זיכרונות דומים כבר קיימים. שיחת חולין לא אמורה להניב כלום.'],
  ['ניסיון עם שמירה', 'שומר לזיכרון של החשבון המחובר. אותה עובדה פעמיים צריכה להתאחד, לא להיכפל.'],
  ['בצ׳אט', 'שואלים את אלמוג משהו שקשור לעובדה שנשמרה, ורואים שהתשובה מתחשבת בה.'],
] as const;

/** JSON or a failure with the server's own explanation. A non-JSON error page never reaches the screen. */
async function readJson<T>(res: Response): Promise<T> {
  const j = (await res.json().catch(() => null)) as (T & { error?: string; hint?: string; code?: string }) | null;
  if (res.ok && j) return j;
  throw Object.assign(new Error(j?.error ?? `השרת החזיר שגיאה ${res.status}`), { hint: j?.hint, code: j?.code });
}

function StatusLine({ label, configured, ok, error }: { label: string; configured?: boolean; ok?: boolean; error?: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2">
      <span aria-hidden className={cn('size-2 rounded-full', ok ? 'bg-ok' : 'bg-coral-600')} />
      <span className="text-ink">{label}</span>
      <span className={ok ? 'text-ink-soft' : 'font-semibold text-coral-800'}>{ok ? 'תקין' : configured ? 'לא עונה' : 'לא מוגדר בשרת'}</span>
      {error ? <bdi dir="ltr" className="basis-full break-words ps-4 text-xs text-ink-faint">{error}</bdi> : null}
    </li>
  );
}

export default function RagDebugPage() {
  const [message, setMessage] = useState('קשה לי בסופי שבוע לאכול נכון. ביום שני בבוקר אני מתכנן הליכה חצי שעה.');
  const [secret, setSecret] = useState('');
  const [needsSecret, setNeedsSecret] = useState(false);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [result, setResult] = useState<SelfTestPayload | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [loading, setLoading] = useState<'idle' | 'status' | 'preview' | 'write'>('idle');
  const busy = loading !== 'idle';

  const run = async (kind: 'status' | 'preview' | 'write', job: () => Promise<void>) => {
    setError(null);
    setLoading(kind);
    try {
      await job();
    } catch (e) {
      const f = e as Error & { hint?: string; code?: string };
      if (f.code === 'secret_required') setNeedsSecret(true);
      setError(f instanceof TypeError ? { title: 'אין תקשורת עם השרת', hint: 'אפשר לנסות שוב.' } : { title: f.message, hint: f.hint });
    } finally {
      setLoading('idle');
    }
  };

  const checkConnection = () => run('status', async () => {
    setStatus(null);
    setStatus(await readJson<StatusPayload>(await fetch('/api/v1/ai/rag-debug/status', { credentials: 'include', cache: 'no-store' })));
  });

  const selfTest = (write: boolean) => run(write ? 'write' : 'preview', async () => {
    setResult(null);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (secret.trim()) headers['x-rag-self-test-secret'] = secret.trim();
    setResult(await readJson<SelfTestPayload>(await fetch('/api/v1/ai/rag-self-test', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ message, write }),
    })));
  });

  const modelError = result?.preview?.extraction?.model_error ?? (result?.ingest_result?.skipped_reason === 'model_error' ? 'model_error' : undefined);
  const facts = result?.preview?.extraction?.facts ?? [];
  const hits = result?.preview?.query_probe?.top_hits ?? [];
  const saved = result?.ingest_result?.upserts ?? [];

  return (
    <div className="space-y-5 text-start [&>*:not(header)]:max-w-3xl">
      <OpsPageHeader icon={BrainCircuit} title="בדיקת הזיכרון של אלמוג" description="כותבים משפט כמו שמשתמש היה כותב, ורואים מה אלמוג יזכור ממנו." />

      <Card>
        <details>
          <summary className="cursor-pointer py-2.5 text-[15px] font-bold text-ink">איך בודקים שהכול עובד</summary>
          <ol className="mt-2 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink-soft">
            {STEPS.map(([title, text]) => <li key={title}><strong className="text-ink">{title}: </strong>{text}</li>)}
          </ol>
        </details>
      </Card>

      <Card className="space-y-4">
        <label className="block text-sm font-bold text-ink">
          משפט לבדיקה
          <textarea className={cn(inputClass, 'mt-1.5 py-3 font-normal')} rows={4} value={message} maxLength={4000} onChange={(e) => setMessage(e.target.value)} disabled={busy} />
        </label>
        {needsSecret ? (
          <label className="block text-sm font-bold text-ink">
            קוד בדיקה
            <Input type="password" dir="ltr" className="mt-1.5 font-normal" value={secret} onChange={(e) => setSecret(e.target.value)} disabled={busy} autoComplete="off" />
          </label>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button loading={loading === 'preview'} disabled={busy || !message.trim()} onClick={() => void selfTest(false)}>לנסות בלי לשמור</Button>
          <Button
            variant="secondary"
            loading={loading === 'write'}
            disabled={busy || !message.trim()}
            onClick={async () => {
              if (await confirmDialog({ title: 'לשמור לזיכרון?', message: 'מה שיימצא יישמר בזיכרון של החשבון המחובר, ואלמוג ישתמש בו בשיחות.', tone: 'warning', confirmLabel: 'שמירה', cancelLabel: 'ביטול' })) void selfTest(true);
            }}
          >
            לנסות ולשמור
          </Button>
          <Button variant="ghost" loading={loading === 'status'} disabled={busy} onClick={() => void checkConnection()}>בדיקת חיבורים</Button>
        </div>
      </Card>

      {error ? <Banner tone="danger" title={error.title}>{error.hint}</Banner> : null}

      {status ? (
        <Card>
          <CardTitle>{status.ok ? 'הכול מחובר' : 'יש חיבור שלא עובד'}</CardTitle>
          <ul className="mt-3 space-y-2 text-sm">
            <StatusLine label="מפתח ה-AI" configured={status.openrouter_key_configured} ok={status.openrouter_key_configured} />
            <StatusLine label="זיכרון המשתמשים" configured={status.upstash_env_configured} ok={status.upstash_reachable} error={status.upstash_error} />
            <StatusLine label="הידע של אלמוג" configured={status.system_env_configured} ok={status.system_reachable} error={status.system_error} />
          </ul>
        </Card>
      ) : null}

      {result ? (
        <Card className="space-y-4 text-sm">
          {modelError ? (
            <Banner tone="danger" title="ה-AI לא ענה, אז לא נבדק כלום">זו תקלה בשירות, לא משפט ריק מתוכן. <bdi dir="ltr">{modelError}</bdi></Banner>
          ) : (
            <section>
              <CardTitle>{facts.length ? 'מה אלמוג יזכור' : 'אין כאן מה לזכור'}</CardTitle>
              {facts.length ? (
                <ul className="mt-2 list-disc space-y-1 ps-5 text-ink">{facts.map((f) => <li key={f.text}>{f.text}</li>)}</ul>
              ) : (
                <p className="mt-1 text-ink-soft">ה-AI קרא את המשפט ולא מצא בו הרגל, קושי או תובנה שכדאי לשמור.</p>
              )}
            </section>
          )}
          {saved.length ? (
            <section>
              <p className="font-bold text-ink">מה נשמר</p>
              <ul className="mt-1 space-y-1 text-ink-soft">{saved.map((u) => <li key={u.id}><strong className="text-ink">{ACTION_LABEL[u.action] ?? u.action}: </strong>{u.text}</li>)}</ul>
            </section>
          ) : null}
          {hits.length ? (
            <section>
              <p className="font-bold text-ink">זיכרונות קרובים שכבר קיימים</p>
              <ul className="mt-1 list-disc space-y-1 ps-5 text-ink-soft">{hits.map((h) => <li key={h.id}>{h.text ?? 'בלי טקסט'}</li>)}</ul>
            </section>
          ) : null}
          <details>
            <summary className="cursor-pointer py-2.5 text-ink-soft">התשובה המלאה למפתחים</summary>
            <pre dir="ltr" className="max-h-80 overflow-auto rounded-xl bg-forest-950 p-3 text-start text-xs text-on-dark">{JSON.stringify(result, null, 2)}</pre>
          </details>
        </Card>
      ) : null}
    </div>
  );
}
