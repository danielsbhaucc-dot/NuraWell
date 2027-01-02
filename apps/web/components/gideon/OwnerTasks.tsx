'use client';

import { useState, useTransition } from 'react';
import { Banner, Button } from '@/components/ui';

export type OwnerTaskRow = { id: string; title: string; detail?: string | null; priority?: string | null; due: string | null; late: boolean };
export type TaskMove = 'done' | 'day' | 'week';
type Result = { ok: boolean; text: string };

const MOVES: [TaskMove, string][] = [['done', 'בוצע'], ['day', 'מחר'], ['week', 'בעוד שבוע']];

/** The owner's open tasks: one tap marks a task done or puts it off, and a failure is said out loud. */
export function OwnerTasks({ tasks, act }: { tasks: OwnerTaskRow[]; act: (id: string, move: TaskMove) => Promise<Result> }) {
  const [running, setRunning] = useState<string | null>(null);
  const [note, setNote] = useState<Result | null>(null);
  const [pending, start] = useTransition();

  const run = (id: string, move: TaskMove) => {
    setRunning(`${move}-${id}`);
    setNote(null);
    start(async () => {
      try {
        setNote(await act(id, move));
      } catch {
        setNote({ ok: false, text: 'לא התקבלה תשובה. רעננו ובדקו אם המשימה עודכנה.' });
      }
    });
  };

  return (
    <>
      {note ? <div className="p-3"><Banner tone={note.ok ? 'success' : 'danger'} title={note.text} /></div> : null}
      {tasks.map((t) => (
        <div key={t.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="break-words text-[15px] font-semibold text-ink">{t.title}</p>
            {t.detail ? <p className="mt-0.5 break-words text-sm leading-relaxed text-ink-soft">{t.detail}</p> : null}
            {t.priority === 'high' || t.due ? (
              <p className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-ink-faint">
                {t.priority === 'high' ? <span className="font-bold text-energy-700">דחוף</span> : null}
                {t.due ? <span className={t.late ? 'font-bold text-energy-700' : undefined}>{t.late ? `באיחור, היה עד ${t.due}` : `עד ${t.due}`}</span> : null}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-2">
            {MOVES.map(([move, label]) => (
              <Button key={move} size="sm" className="min-h-11" variant={move === 'done' ? 'primary' : 'grey'} disabled={pending} loading={pending && running === `${move}-${t.id}`} aria-label={`${label}: ${t.title}`} onClick={() => run(t.id, move)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
