'use client';

import { useState, useTransition } from 'react';
import { Banner, Button } from '@/components/ui';
import type { OpsDecision } from '@/lib/ceo/ops-decide';

type Decide = (id: string, approve: boolean) => Promise<OpsDecision>;
type Choice = { id: string; approve: boolean };
type Shown = OpsDecision & { key: string; id: string };
const TITLE: Record<OpsDecision['tone'], string> = { success: 'עודכן', info: 'ממתין ל-Face ID', danger: 'שימו לב' };

function useDecide(decide: Decide) {
  const [running, setRunning] = useState<Choice | null>(null);
  const [shown, setShown] = useState<Shown[]>([]);
  const [pending, start] = useTransition();
  const run = (c: Choice) => {
    setRunning(c); // outside the transition, so the spinner shows right away
    start(async () => {
      let r: OpsDecision;
      try {
        r = await decide(c.id, c.approve);
      } catch {
        r = { tone: 'danger', text: 'לא התקבלה תשובה. רעננו ובדקו אם הפעולה בוצעה.' };
      }
      // Results add up and stay until closed: one may hold a link that is shown only here.
      setShown((s) => [{ ...r, key: `${c.id}-${Date.now()}`, id: c.id }, ...s.filter((x) => x.id !== c.id)]);
    });
  };
  return { run, running: pending ? running : null, pending, shown, close: (key: string) => setShown((s) => s.filter((x) => x.key !== key)) };
}

function Buttons({ id, running, pending, run, approveLabel, rejectLabel }: { id: string; running: Choice | null; pending: boolean; run: (c: Choice) => void; approveLabel: string; rejectLabel: string }) {
  const mine = running?.id === id ? running : null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="md" disabled={pending} loading={mine?.approve === true} onClick={() => run({ id, approve: true })}>
        {approveLabel}
      </Button>
      <Button size="md" variant="grey" disabled={pending} loading={mine?.approve === false} onClick={() => run({ id, approve: false })}>
        {rejectLabel}
      </Button>
    </div>
  );
}

function Result({ r, onClose }: { r: Shown; onClose: () => void }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const link = /https?:\/\/\S+/.exec(r.text)?.[0];
  return (
    <Banner tone={r.tone} title={TITLE[r.tone]}>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.text}</p>
      {link ? <p className="mt-1 font-bold">הקישור מוצג פעם אחת. העתיקו אותו לפני שסוגרים.</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {link ? (
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
            {copied ? 'הקישור הועתק' : 'העתקת הקישור'}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onClose}>
          סגירה
        </Button>
        {copied === false ? <span role="alert">ההעתקה נכשלה. סמנו את הקישור והעתיקו ידנית.</span> : null}
      </div>
    </Banner>
  );
}

/** /ops/ceo: the waiting actions. A handled row leaves the list, so its result is shown above the rows. */
export function PendingApprovals({ items, decide }: { items: { id: string; summary: string; tool: string; when: string }[]; decide: Decide }) {
  const d = useDecide(decide);
  return (
    <>
      {d.shown.length ? (
        <div className="flex flex-col gap-2 px-4 py-3">
          {d.shown.map((r) => <Result key={r.key} r={r} onClose={() => d.close(r.key)} />)}
        </div>
      ) : null}
      {items.map((a) => (
        <div key={a.id} className="flex flex-col gap-2 px-4 py-3">
          <p className="line-clamp-3 break-words text-[15px] font-semibold text-ink">{a.summary}</p>
          <p className="text-xs text-ink-faint">{a.when} · <span dir="ltr" className="font-mono">{a.tool}</span></p>
          <Buttons id={a.id} running={d.running} pending={d.pending} run={d.run} approveLabel="אישור" rejectLabel="ביטול" />
        </div>
      ))}
    </>
  );
}

/** One row that stays on the page after the decision: buttons while open, the result under them. */
export function RowDecision({ id, open, decide, approveLabel, rejectLabel }: { id: string; open: boolean; decide: Decide; approveLabel: string; rejectLabel: string }) {
  const d = useDecide(decide);
  return (
    <>
      {open ? <Buttons id={id} running={d.running} pending={d.pending} run={d.run} approveLabel={approveLabel} rejectLabel={rejectLabel} /> : null}
      {d.shown.map((r) => <Result key={r.key} r={r} onClose={() => d.close(r.key)} />)}
    </>
  );
}
