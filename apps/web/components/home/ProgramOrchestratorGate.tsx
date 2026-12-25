'use client';

/**
 * 🎛️ ProgramOrchestratorGate — ה-"Dumb UI" של ה-Program Orchestrator.
 *
 * הרכיב לא מקבל שום החלטה מוצרית: הוא שולף את ההצעה היזומה מהשרת
 * (GET /api/v1/ai/program/proposal) ומצייר *בדיוק* את מה שה-AI הכתיב:
 *
 *   - level_up (requires_buyin)  → נועל את מסך הבית ב-overlay "Level Up"
 *                                  ומבקש buy-in (קבלה/דחייה).
 *   - daily_kickoff / pivot      → כרטיס עדין שאפשר לבטל (לא נועל).
 *
 * כל תגובה נשלחת חזרה ב-POST עם proposal_id + decision, והשרת מכריע.
 */

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Rocket, X } from 'lucide-react';
import { Button, Pressable } from '@/components/ui';
import { AnimatedDialog } from '../shared/AnimatedDialog';
import { runWhenIdle } from '../../lib/client/run-when-idle';

type ProposalKind = 'level_up' | 'daily_kickoff' | 'pivot';

type ProgramProposal = {
  id: string;
  kind: ProposalKind;
  state: 'ready_to_advance' | 'maintaining' | 'struggling';
  headline: string;
  body: string;
  next_step: { title: string; detail?: string | null } | null;
  cta_accept_label: string;
  cta_decline_label: string;
  requires_buyin: boolean;
};

type ProposalResponse = {
  program_state: string | null;
  proposal: ProgramProposal | null;
};

const KIND_ACCENT: Record<ProposalKind, string> = { level_up: 'var(--hs-amber)', daily_kickoff: 'var(--hs-sky)', pivot: 'var(--hs-iris)' };

export function ProgramOrchestratorGate({ onAccepted }: { onAccepted?: () => void } = {}) {
  const [proposal, setProposal] = useState<ProgramProposal | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const cancelIdle = runWhenIdle(() => {
      void (async () => {
        try {
          const res = await fetch('/api/v1/ai/program/proposal', { cache: 'no-store' });
          if (!res.ok) return;
          const json = (await res.json()) as ProposalResponse;
          if (!cancelled && json.proposal) setProposal(json.proposal);
        } catch {
          /* שקט — זו שכבת עידוד, לא חוסמת */
        }
      })();
    }, 2800);
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, []);

  // נעילת גלילה כשה-Level Up פתוח (חוסם את מסך הבית).
  const isLocked = !!proposal && proposal.requires_buyin && !dismissed;
  useEffect(() => {
    if (!isLocked) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isLocked]);

  const respond = useCallback(
    async (decision: 'accept' | 'decline') => {
      if (!proposal || submitting) return;
      setSubmitting(true);
      setFailed(false);
      let ok = false;
      try {
        const res = await fetch('/api/v1/ai/program/proposal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ proposal_id: proposal.id, decision }),
        });
        ok = res.ok;
      } catch {
        ok = false;
      }
      setSubmitting(false);
      // סגירה (X) תמיד סוגרת מקומית; קבלה שנכשלה נשארת עם הודעה ואפשרות לנסות שוב
      if (ok || decision === 'decline') {
        setDismissed(true);
        setProposal(null);
        if (ok && decision === 'accept') onAccepted?.();
      } else {
        setFailed(true);
      }
    },
    [proposal, submitting, onAccepted]
  );

  if (!proposal || dismissed) return null;

  const accent = { color: KIND_ACCENT[proposal.kind] };
  const failedLine = failed ? <p role="alert" className="mt-3 text-sm font-semibold text-(--hs-coral)">זה לא נשמר. אפשר לנסות שוב.</p> : null;

  // level up: asks for a real yes / no before the page continues
  if (proposal.requires_buyin) {
    return (
      <AnimatedDialog open onClose={() => respond('decline')} dismissOnBackdrop={false} zIndex={300} aria-label={proposal.headline} backdropClassName="absolute inset-0 bg-forest-950/60" panelClassName="nura-glass nura-glass-panel max-w-md overflow-hidden rounded-[28px] p-6 text-start">
        <Rocket className="size-9" strokeWidth={1.8} style={accent} aria-hidden />
        <p className="mt-3 text-sm font-bold" style={accent}>עולים שלב</p>
        <h2 className="mt-1 font-display text-2xl font-black leading-tight">{proposal.headline}</h2>
        <p className="mt-3 text-base leading-relaxed text-ink-soft">{proposal.body}</p>
        {proposal.next_step ? (
          <div className="mt-4 border-s-4 border-(--hs-amber) ps-3">
            <p className="text-base font-extrabold">{proposal.next_step.title}</p>
            {proposal.next_step.detail ? <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{proposal.next_step.detail}</p> : null}
          </div>
        ) : null}
        <div className="mt-6 flex flex-col gap-2">
          <Button variant="amber" size="lg" loading={submitting} onClick={() => respond('accept')}>{proposal.cta_accept_label}</Button>
          <Button variant="ghost" disabled={submitting} onClick={() => respond('decline')}>{proposal.cta_decline_label}</Button>
        </div>
        {failedLine}
      </AnimatedDialog>
    );
  }

  return (
    <motion.section dir="rtl" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} aria-label={proposal.headline} className="hs-card p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold leading-snug" style={accent}>{proposal.headline}</h2>
        <Pressable aria-label="סגירה" onClick={() => respond('decline')} disabled={submitting} className="-me-2 -mt-2 grid size-11 shrink-0 place-items-center text-ink-faint"><X className="size-5" aria-hidden /></Pressable>
      </div>
      <p className="mt-1 text-base leading-relaxed text-ink-soft">{proposal.body}</p>
      <Button variant="secondary" className="mt-4" loading={submitting} onClick={() => respond('accept')}>{proposal.cta_accept_label}</Button>
      {failedLine}
    </motion.section>
  );
}
