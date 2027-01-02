'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, CheckCircle2 } from 'lucide-react';
import type { CommitmentData } from '../../lib/types/journey';
import { commitmentCopy } from '@/lib/module-api/auth-signup/lib-onboarding-gender-copy';
import { lessonGenderCopy } from '../../lib/journey/lesson-gender-copy';
import { AlmogLessonFeedback } from './AlmogLessonFeedback';

interface CommitmentSectionProps {
  commitment: CommitmentData;
  isAccepted: boolean;
  onAccept: () => void;
  onChoose?: (accepted: boolean) => void;
  stepId?: string;
  userId?: string;
  /** מגדר המשתמש מהפרופיל — לפתיח "אני מתחייב/מתחייבת" מותאם */
  gender?: 'male' | 'female' | null;
}

export function CommitmentSection({
  commitment,
  isAccepted,
  onAccept,
  onChoose,
  stepId,
  gender,
}: CommitmentSectionProps) {
  const [accepted, setAccepted] = useState(isAccepted);
  const copy = commitmentCopy(gender);
  const lessonCopy = lessonGenderCopy(gender);

  useEffect(() => {
    setAccepted(isAccepted);
  }, [isAccepted]);

  const handleAccept = () => {
    setAccepted(true);
    if (onChoose) onChoose(true);
    else onAccept();
  };

  const handleContinueWithoutCommitment = () => {
    setAccepted(false);
    if (onChoose) onChoose(false);
  };

  const handleUndoCommitment = () => {
    setAccepted(false);
  };

  return (
    <div className="space-y-5">
      <div className="text-center">
        <div
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full mb-3"
          style={{ background: 'var(--member-well)', border: '1px solid var(--color-hairline)' }}
        >
          <Heart className="w-4 h-4 text-primary-700" />
          <span className="text-sm font-bold text-primary-800">התחייבות</span>
        </div>
        <h2 className="text-2xl font-black" style={{ color: 'var(--color-ink)', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}>
          {lessonCopy.commitmentLetsTalk}
        </h2>
        <p className="text-base text-ink-soft mt-2 max-w-xs mx-auto font-medium leading-relaxed">
          אני יודע שזה לא תמיד קל, אבל התחייבות קטנה וברורה יכולה לשנות הכל.
        </p>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="rounded-2xl overflow-hidden"
        style={{
          border: accepted ? '2px solid rgba(16,185,129,0.3)' : '1px solid rgba(0,0,0,0.06)',
          boxShadow: accepted ? 'var(--shadow-btn)' : '0 4px 20px rgba(0,0,0,0.06)',
        }}
      >
        <div
          className="px-6 py-5 text-center"
          style={{ background: 'var(--brand-band)' }}
        >
          {commitment.emoji ? <div className="text-5xl mb-3" aria-hidden>{commitment.emoji}</div> : null}
          <p className="text-sm font-bold text-on-dark/85 mb-1">{copy.prefix}:</p>
          <p className="text-lg font-black leading-relaxed text-on-dark">{commitment.text}</p>
        </div>
        <div className="p-6 bg-background-card text-center">
          <p className="text-base text-ink-soft leading-relaxed mb-6">{commitment.description}</p>

          {accepted ? (
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="space-y-3"
            >
              <motion.div
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl"
                style={{ background: 'var(--color-primary-100)' }}
              >
                <CheckCircle2 className="w-5 h-5 text-primary-600" />
                <span className="text-primary-800 font-bold">ההתחייבות נשמרה</span>
              </motion.div>
              <AlmogLessonFeedback
                isCorrect
                tone="quiz"
                interactionType="commitment"
                commitmentText={commitment.text}
                stepId={stepId}
                fallback={
                  <span className="text-sm text-ink-600">
                    התחייבות חזקה, צעד קטן היום מספיק לנעוץ את זה.
                  </span>
                }
              />
            </motion.div>
          ) : (
            <motion.div className="space-y-3">
              <button
                type="button"
                onClick={handleAccept}
                className="w-full py-4 rounded-2xl font-bold text-lg text-on-dark flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-95"
                style={{
                  background: 'var(--brand-fill)',
                  boxShadow: 'var(--shadow-btn)',
                }}
              >
                <Heart className="w-5 h-5" fill="currentColor" />
                <span>{copy.button}</span>
              </button>
              <button
                type="button"
                onClick={handleContinueWithoutCommitment}
                className="w-full min-h-11 py-3 rounded-xl text-sm font-semibold text-ink-soft hover:text-ink transition-colors"
                style={{ background: 'transparent' }}
              >
                להמשיך בלי התחייבות כרגע
              </button>
            </motion.div>
          )}
        </div>
      </motion.div>

      {accepted && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="flex justify-center"
        >
          <button
            type="button"
            onClick={handleUndoCommitment}
            className="min-h-11 text-sm text-ink-soft hover:text-ink transition-colors underline underline-offset-2"
          >
            התחרטתי, ביטול התחייבות
          </button>
        </motion.div>
      )}
    </div>
  );
}
