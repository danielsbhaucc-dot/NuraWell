'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Banner, Button, Input } from '@/components/ui';
import { TESTER_BODY_MAX, TESTER_MEMORY_MAX, TESTER_REPORT_KINDS, TESTER_REPORT_LABELS, type TesterReportKind } from '@/lib/ai-testers/validation';

const areaClass =
  'w-full rounded-2xl bg-surface-sunken/80 p-4 text-base text-ink ring-1 ring-hairline placeholder:text-ink-faint focus:outline-hidden focus:ring-2 focus:ring-primary-500/60';

type Status = { tone: 'success' | 'danger'; text: string } | null;

async function send(url: string, method: 'POST' | 'PUT', body: unknown): Promise<string | null> {
  try {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) return null;
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return j.error === 'tester_inactive' ? 'הגישה מושהית.' : r.status === 429 ? 'יותר מדי פעולות. נסה שוב בעוד דקה.' : 'השמירה נכשלה. נסה שוב.';
  } catch {
    return 'אין חיבור. נסה שוב.';
  }
}

export function TesterMemoryForm({ initial, updatedAt, disabled }: { initial: string; updatedAt: string | null; disabled: boolean }) {
  const [memory, setMemory] = useState(initial);
  const [status, setStatus] = useState<Status>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const err = await send('/api/v1/tester/memory', 'PUT', { memory });
      setStatus(err ? { tone: 'danger', text: err } : { tone: 'success', text: 'הזיכרון נשמר. הוא יחכה לך בביקור הבא.' });
    });
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-soft">
        כתוב כאן כל מה שתצטרך לזכור בביקור הבא. מה שכתוב כאן מחליף את הגרסה הקודמת.
        {updatedAt ? ` עודכן לאחרונה: ${new Date(updatedAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}.` : ''}
      </p>
      <label className="sr-only" htmlFor="tester-memory">הזיכרון שלך</label>
      <textarea
        id="tester-memory"
        name="memory"
        rows={8}
        maxLength={TESTER_MEMORY_MAX}
        value={memory}
        onChange={(e) => setMemory(e.target.value)}
        disabled={disabled}
        placeholder="יום 3. השלמתי את תחנה 1 במסע. אלמוג הציע משימת שתייה. פתוח: כפתור השמירה בפרופיל לא הגיב."
        className={areaClass}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-ink-faint">{memory.length}/{TESTER_MEMORY_MAX}</span>
        <Button type="button" onClick={save} loading={pending} disabled={disabled}>שמור זיכרון</Button>
      </div>
      {status ? <Banner tone={status.tone} title={status.text} /> : null}
    </div>
  );
}

export function TesterReportForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<TesterReportKind>('bug');
  const [pagePath, setPagePath] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<Status>(null);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      if (!body.trim()) {
        setStatus({ tone: 'danger', text: 'כתוב את תוכן הדיווח.' });
        return;
      }
      const err = await send('/api/v1/tester/report', 'POST', { kind, body, page_path: pagePath });
      if (err) {
        setStatus({ tone: 'danger', text: err });
        return;
      }
      setBody('');
      setPagePath('');
      setStatus({ tone: 'success', text: 'הדיווח נשלח לצוות. תודה!' });
      router.refresh();
    });
  return (
    <div className="space-y-3">
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="text-sm font-semibold text-ink">סוג הדיווח</legend>
        <div className="flex flex-wrap gap-2">
          {TESTER_REPORT_KINDS.map((k) => (
            <label key={k} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl bg-surface-sunken/70 px-3 text-sm ring-1 ring-hairline has-checked:ring-2 has-checked:ring-primary-600">
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              {TESTER_REPORT_LABELS[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-1">
        <label className="text-sm font-semibold text-ink" htmlFor="tester-page">באיזה עמוד (לא חובה)</label>
        <Input id="tester-page" name="page_path" dir="ltr" value={pagePath} onChange={(e) => setPagePath(e.target.value)} placeholder="/journey" maxLength={300} disabled={disabled} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-semibold text-ink" htmlFor="tester-body">תוכן הדיווח</label>
        <textarea
          id="tester-body"
          name="body"
          rows={6}
          maxLength={TESTER_BODY_MAX}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={disabled}
          placeholder="מה עשיתי · מה ציפיתי · מה קרה בפועל"
          className={areaClass}
        />
      </div>
      <Button type="button" onClick={submit} loading={pending} disabled={disabled}>שלח דיווח</Button>
      {status ? <Banner tone={status.tone} title={status.text} /> : null}
    </div>
  );
}
