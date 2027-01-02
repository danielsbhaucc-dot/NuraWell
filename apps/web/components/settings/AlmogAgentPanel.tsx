'use client';

import { useEffect, useState } from 'react';
import { CalendarClock, HeartHandshake, ListPlus, MessageCircle, Target, TrendingDown, Undo2 } from 'lucide-react';
import { Button } from '../ui';
import { CardsSkeleton } from '@/components/shared/MemberSkeleton';
import { Pager } from '@/components/shared/Pager';
import { cn } from '../../lib/cn';

type AgentAction = {
  id: string;
  kind: 'add_task' | 'schedule_reminder' | 'schedule_followup' | 'change_task_level' | 'set_goal' | 'send_message';
  origin: 'chat' | 'agent_cycle' | 'auto_proposal' | 'orchestrator';
  status: 'done' | 'undone' | 'failed';
  summary: string;
  reason: string | null;
  canUndo: boolean;
  createdAt: string;
};

const KIND_META: Record<AgentAction['kind'], { label: string; Icon: typeof ListPlus; accent: string }> = {
  add_task: { label: 'בתוכנית', Icon: ListPlus, accent: 'border-s-primary-700' },
  schedule_reminder: { label: 'תזכורת', Icon: CalendarClock, accent: 'border-s-accent-700' },
  schedule_followup: { label: 'אבדוק איתך', Icon: CalendarClock, accent: 'border-s-accent-700' },
  change_task_level: { label: 'התאמה', Icon: TrendingDown, accent: 'border-s-energy-700' },
  set_goal: { label: 'מטרה', Icon: Target, accent: 'border-s-primary-900' },
  send_message: { label: 'הודעה', Icon: MessageCircle, accent: 'border-s-ink-500' },
};

const PER_PAGE = 4;

/** where it came from, the way a person would say it */
const ORIGIN_LABEL: Record<AgentAction['origin'], string> = {
  chat: 'ממה שדיברנו',
  agent_cycle: 'חשבתי עליך',
  auto_proposal: 'חשבתי עליך',
  orchestrator: 'חשבתי עליך',
};

function whenLabel(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
  const time = d.toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
}

export function AlmogAgentPanel() {
  const [actions, setActions] = useState<AgentAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/ai/agent', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('load_failed');
        const data = (await res.json()) as { actions: AgentAction[] };
        if (alive) setActions(data.actions);
      })
      .catch(() => {
        if (alive) setError('לא הצלחתי לטעון את זה עכשיו, אפשר לרענן את הדף.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function undo(id: string) {
    setUndoing(id);
    setError(null);
    try {
      const res = await fetch('/api/v1/ai/agent/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok && res.status !== 409) throw new Error('undo_failed');
      setActions((list) => list.map((a) => (a.id === id ? { ...a, status: 'undone', canUndo: false } : a)));
    } catch {
      setError('לא הצלחתי להחזיר את זה, אפשר לנסות שוב בעוד רגע.');
    } finally {
      setUndoing(null);
    }
  }

  return (
    <section
      id="agent-actions"
      aria-labelledby="almog-agent-title"
      className="crystal-surface overflow-hidden rounded-[22px]"
    >
      {/* header band */}
      <div className="flex items-center gap-3 member-hero px-4 py-3.5 text-on-dark">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary-900/50 ring-1 ring-on-dark/25">
          <HeartHandshake className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="almog-agent-title" className="font-display text-base font-black leading-tight">
            מה עשיתי בשבילך
          </h2>
          <p className="mt-0.5 text-sm text-on-dark">משהו לא מתאים? אפשר להחזיר אותו בלחיצה</p>
        </div>
      </div>

      <div className="p-4">
        {loading ? (
          <CardsSkeleton count={2} label="טוען מה עשיתי" />
        ) : actions.length === 0 ? (
          <p className="py-6 text-center text-sm leading-relaxed text-ink-soft">
            עוד לא סידרתי לך כלום. כשאכניס משהו לתוכנית, אקבע תזכורת או אשנה משימה, זה יופיע כאן.
          </p>
        ) : (
          <>
          <ol className="divide-y-2 divide-primary-950/10">
            {actions.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((a) => {
              const meta = KIND_META[a.kind];
              const undone = a.status === 'undone';
              return (
                <li key={a.id} className={cn('border-s-4 py-3 ps-3', meta.accent, undone && 'opacity-70')}>
                  <p className="flex items-center gap-1.5 text-xs font-bold text-ink-soft">
                    <meta.Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span>{meta.label}</span>
                    <span aria-hidden>·</span>
                    <span>{ORIGIN_LABEL[a.origin]}</span>
                    <span aria-hidden>·</span>
                    <span className="whitespace-nowrap">{whenLabel(a.createdAt)}</span>
                  </p>
                  <p className={cn('mt-1 text-sm font-semibold leading-relaxed text-ink', undone && 'line-through')}>{a.summary}</p>
                  {a.reason || a.canUndo || undone ? (
                    <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
                      {a.reason ? (
                        <details className="min-w-0 flex-1 text-xs text-ink-soft">
                          <summary className="inline-flex min-h-11 cursor-pointer items-center font-bold text-primary-800">למה עשיתי את זה?</summary>
                          <p className="leading-relaxed">{a.reason}</p>
                        </details>
                      ) : (
                        <span className="flex-1" />
                      )}
                      {undone ? <span className="inline-flex min-h-11 items-center text-xs font-bold text-ink-soft">החזרתי</span> : null}
                      {a.canUndo ? (
                        <Button
                          type="button"
                          variant="grey"
                          size="sm"
                          loading={undoing === a.id}
                          onClick={() => void undo(a.id)}
                          className="min-h-11 shrink-0"
                          aria-label={`להחזיר: ${a.summary}`}
                        >
                          <Undo2 className="h-4 w-4" aria-hidden />
                          להחזיר
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <Pager page={page} total={Math.ceil(actions.length / PER_PAGE)} onPageChange={setPage} label="עמודי הפעולות" />
          </>
        )}
        {error ? (
          <p className="mt-3 text-sm font-semibold text-coral-700" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
