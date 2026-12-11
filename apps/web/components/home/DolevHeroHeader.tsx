'use client';

import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useAlmogAvatarUrl } from '../../lib/client/useAlmogAvatarUrl';
import { ALMOG_AVATAR_FALLBACK } from '@/lib/module-api/agent/lib-ai-almog-avatar';
import { dispatchOpenAlmogChatWithPrefill, dispatchOpenAlmogChatWithTaskReport } from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import type { TaskReportHint } from '@/lib/module-api/agent/lib-ai-task-report-hint';
import { usePersonalGreeting } from '../../lib/time/usePersonalGreeting';

interface AlmogHeroHeaderProps {
  firstName: string;
  bubbleContent: ReactNode;
  /** כותרת משנה דינמית מתחת ל"✦ אלמוג" */
  mentorTag?: string;
  /** CTA לצ'אט מתוך הבועה */
  chatCta?: { label: string; prefill: string; hint?: TaskReportHint };
  /** פס התקדמות יומי */
  taskProgress?: { done: number; total: number };
  /** סטטוס משימות פתוחות לתצוגה צבעונית מתחת לברכה ("יש לך X משימות לביצוע"). */
  taskBadge?: {
    /** כמה משימות פתוחות שלא בוצעו עדיין היום */
    pending: number;
    /** כמה משימות סומנו כבוצעו היום */
    done: number;
    /** סה"כ משימות שהמשתמש לקח על עצמו */
    accepted: number;
    /** כמה משימות פעילות להיום */
    dueToday?: number;
    /** תצוגה מקדימה של משימה ראשונה פתוחה */
    previewTitle?: string | null;
    /** תווית זמן חכמה — למשל "עכשיו · בוקר" */
    previewHint?: string | null;
    previewEmoji?: string | null;
    /** האם הנתונים עוד בטעינה */
    loading?: boolean;
  };
  /** האם תוכן הבועה עדיין בטעינה */
  contentLoading?: boolean;
  onTaskBadgeClick?: () => void;
}

/** שלד טעינה רך — בלי תחושת בוט */
function BubbleLoadingSkeleton() {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="טוען את המשימות שלך">
      <div
        className="h-3.5 rounded-full animate-pulse"
        style={{ width: '88%', background: 'rgba(246,242,233,0.22)' }}
      />
      <div
        className="h-3.5 rounded-full animate-pulse"
        style={{ width: '62%', background: 'rgba(246,242,233,0.16)', animationDelay: '120ms' }}
      />
    </div>
  );
}

/** כותרת בית עם אלמוג — שיקוף ברכה אישית + סטטוס משימות היום. */
export function AlmogHeroHeader({
  firstName,
  bubbleContent,
  mentorTag,
  chatCta,
  taskProgress,
  taskBadge,
  contentLoading = false,
  onTaskBadgeClick,
}: AlmogHeroHeaderProps) {
  const { avatarUrl } = useAlmogAvatarUrl();
  const greeting = usePersonalGreeting();

  /** ברירת מחדל אם לא מועבר מבחוץ — לא מציגים שורת משימות */
  const showTaskBadge = !!taskBadge && !taskBadge.loading;

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="mb-3 rounded-2xl px-4 py-3"
        style={{
          background:
            'var(--color-panel-dark)' /* solid: separated from the green header */,
          border: '1px solid rgba(246,242,233,0.35)',
          boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.3), 0 2px 12px rgba(0,0,0,0.06)',
          isolation: 'isolate',
        }}
      >
        <div
          style={{
            fontSize: '20px',
            color: '#f6f2e9',
            fontWeight: 900,
            fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
            lineHeight: 1.15,
          }}
        >
          {greeting.timeGreeting} {firstName} <span aria-hidden>👋</span>
        </div>
        {greeting.occasionGreeting ? (
          <div
            style={{
              marginTop: '4px',
              fontSize: '13px',
              color:
                greeting.tone === 'festive'
                  ? '#FFD97D'
                  : greeting.tone === 'solemn'
                    ? 'rgba(246,242,233,0.78)'
                    : 'rgba(246,242,233,0.92)',
              fontWeight: greeting.tone === 'solemn' ? 600 : 700,
              fontStyle: greeting.tone === 'solemn' ? 'italic' : 'normal',
              letterSpacing: '0.2px',
              fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span aria-hidden style={{ fontSize: '13px' }}>
              {greeting.tone === 'festive'
                ? '✦'
                : greeting.tone === 'solemn'
                  ? '🕯️'
                  : '✿'}
            </span>
            <span>{greeting.occasionGreeting}</span>
          </div>
        ) : null}
        {showTaskBadge ? (
          <TaskBadgeRow {...taskBadge!} onClick={onTaskBadgeClick} />
        ) : null}
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.1 }}
        className="pb-1"
      >
        <div className="flex items-start gap-2.5" dir="rtl">
          <button
            type="button"
            className="relative z-10 shrink-0"
            style={{ marginTop: '2px' }}
            onClick={() => window.dispatchEvent(new Event('open-almog-chat'))}
            aria-label="פתח צ׳אט עם אלמוג"
          >
            <motion.div
              className="absolute rounded-full"
              style={{
                inset: '-6px',
                background: 'conic-gradient(from 0deg, #14b8a6, #10b981, #f59e0b, #10b981, #14b8a6)',
                filter: 'blur(12px)',
                opacity: 0.5,
                zIndex: -1,
              }}
            />
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'conic-gradient(from 0deg, #14b8a6 0%, #10b981 30%, #f59e0b 55%, #10b981 75%, #14b8a6 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 14px rgba(16,185,129,0.22)',
              }}
            >
              <div
                style={{
                  width: '58px',
                  height: '58px',
                  borderRadius: '50%',
                  background: 'rgba(246,242,233,0.95)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '2px',
                  overflow: 'hidden',
                }}
              >
                <img
                  src={avatarUrl}
                  alt="אלמוג"
                  style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                  }}
                />
              </div>
            </div>
            {!contentLoading ? (
              <div
                style={{
                  position: 'absolute',
                  bottom: '0',
                  right: '2px',
                  background: '#14b8a6',
                  border: '2px solid rgba(246,242,233,0.95)',
                  borderRadius: '20px',
                  padding: '3px 7px',
                  display: 'flex',
                  gap: '2px',
                  alignItems: 'center',
                  boxShadow: '0 2px 8px rgba(20,184,166,0.4)',
                }}
              >
                <span style={{ width: '3px', height: '3px', background: 'rgba(246,242,233,0.95)', borderRadius: '50%', display: 'inline-block' }} />
                <span style={{ width: '3px', height: '3px', background: 'rgba(246,242,233,0.95)', borderRadius: '50%', display: 'inline-block' }} />
                <span style={{ width: '3px', height: '3px', background: 'rgba(246,242,233,0.95)', borderRadius: '50%', display: 'inline-block' }} />
              </div>
            ) : null}
          </button>

          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.35, ease: [0.34, 1.56, 0.64, 1] as const }}
            className="min-w-0 flex-1"
            style={{
              padding: '11px 14px',
              background:
                'var(--color-panel-dark)' /* solid: separated from the green header */,
              border: '1px solid rgba(246,242,233,0.3)',
              borderRadius: '6px 18px 18px 18px',
              boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.28), 0 4px 20px rgba(0,0,0,0.1)',
              isolation: 'isolate',
            }}
          >
            <div
              style={{
                fontSize: '10px',
                color: '#d3cec6',
                fontWeight: 700,
                letterSpacing: '0.5px',
                marginBottom: '4px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>✦ אלמוג · המנטור שלך</span>
              {mentorTag && !contentLoading ? (
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    color: 'rgba(246,242,233,0.88)',
                    background: 'rgba(246,242,233,0.14)',
                    border: '1px solid rgba(246,242,233,0.22)',
                    borderRadius: '999px',
                    padding: '2px 7px',
                  }}
                >
                  {mentorTag}
                </span>
              ) : null}
            </div>
            <div
              style={{
                fontSize: '14px',
                color: 'rgba(246,242,233,0.92)',
                lineHeight: 1.55,
                fontWeight: 400,
                fontFamily: "var(--font-heebo),sans-serif",
              }}
            >
              {contentLoading ? <BubbleLoadingSkeleton /> : bubbleContent}
            </div>
          </motion.div>
        </div>

        {taskProgress && taskProgress.total > 0 ? (
          <div className="mt-2.5">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '9px',
                fontWeight: 700,
                color: 'rgba(246,242,233,0.72)',
                marginBottom: '4px',
              }}
            >
              <span>
                {taskProgress.done}/{taskProgress.total}
              </span>
              <span>היום</span>
            </div>
            <div
              style={{
                height: '5px',
                borderRadius: '999px',
                background: 'rgba(246,242,233,0.16)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${Math.min(100, Math.round((taskProgress.done / taskProgress.total) * 100))}%`,
                  borderRadius: '999px',
                  background: 'linear-gradient(90deg, #FFD97D, #FBBF24)',
                  boxShadow: '0 0 8px rgba(251,191,36,0.45)',
                  transition: 'width 0.4s ease',
                }}
              />
            </div>
          </div>
        ) : null}
        {chatCta && !contentLoading ? (
          <button
            type="button"
            onClick={() => {
              if (chatCta.hint) {
                dispatchOpenAlmogChatWithTaskReport(chatCta.prefill, chatCta.hint);
              } else {
                dispatchOpenAlmogChatWithPrefill(chatCta.prefill);
              }
            }}
            style={{
              marginTop: taskProgress && taskProgress.total > 0 ? '10px' : '12px',
              marginBottom: '6px',
              width: '100%',
              border: '1px solid rgba(255,217,125,0.45)',
              background: 'rgba(255,217,125,0.16)',
              borderRadius: '12px',
              padding: '7px 10px',
              fontSize: '11px',
              fontWeight: 800,
              color: '#FFD97D',
              fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
              cursor: 'pointer',
            }}
          >
            {chatCta.label}
          </button>
        ) : null}
      </motion.div>
    </>
  );
}

/** @deprecated השתמש ב-AlmogHeroHeader */
export const DolevHeroHeader = AlmogHeroHeader;

/**
 * שורת "יש לך X משימות לביצוע" מעוצבת — מופיעה רק כשיש משימות פתוחות בפועל.
 * מצב 1 — כל המשימות בוצעו: ירוק חזק "סגרת הכל היום ✦"
 * מצב 2 — יש משימות פתוחות: כתום-זהב "יש לך X משימות לביצוע היום"
 * מצב 3 — אין משימות מקובלות: ענן רך "המסע מחכה לך"
 */
function TaskBadgeRow({
  pending,
  done,
  accepted,
  dueToday = 0,
  previewTitle,
  previewHint,
  previewEmoji,
  onClick,
}: {
  pending: number;
  done: number;
  accepted: number;
  dueToday?: number;
  previewTitle?: string | null;
  previewHint?: string | null;
  previewEmoji?: string | null;
  onClick?: () => void;
}) {
  const Wrapper = onClick ? 'button' : 'div';
  const wrapperProps = onClick
    ? {
        type: 'button' as const,
        onClick,
        className: 'w-full text-start',
        'aria-label': 'פתח רשימת משימות היום',
      }
    : {};

  if (accepted === 0) {
    return (
      <Wrapper
        {...wrapperProps}
        style={{
          marginTop: '8px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '7px 10px',
          borderRadius: '12px',
          background: 'var(--color-forest-700)',
          border: '1px solid rgba(207,208,214,0.4)',
          fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
        }}
      >
        <span style={{ fontSize: '14px' }} aria-hidden>
          ✿
        </span>
        <span
          style={{
            fontSize: '12px',
            fontWeight: 700,
            color: '#f6f2e9',
            letterSpacing: '0.2px',
            flex: 1,
          }}
        >
          המסע שלך מחכה, במרחק לחיצה
        </span>
        {onClick ? (
          <span style={{ fontSize: '10px', color: 'rgba(246,242,233,0.7)', fontWeight: 700 }}>
            פתיחה ›
          </span>
        ) : null}
      </Wrapper>
    );
  }
  if (pending === 0) {
    return (
      <Wrapper
        {...wrapperProps}
        style={{
          marginTop: '8px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '7px 10px',
          borderRadius: '12px',
          background:
            'linear-gradient(135deg, rgba(16,185,129,0.85), rgba(52,211,153,0.7))',
          border: '1px solid rgba(246,242,233,0.4)',
          boxShadow: '0 2px 10px rgba(4,120,87,0.25)',
          fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
        }}
      >
        <span style={{ fontSize: '14px' }} aria-hidden>
          ✦
        </span>
        <span
          style={{
            fontSize: '12px',
            fontWeight: 800,
            color: '#f6f2e9',
            letterSpacing: '0.2px',
            flex: 1,
          }}
        >
          סגרת היום הכל, {done} מתוך {dueToday || accepted}
        </span>
        {onClick ? (
          <span style={{ fontSize: '10px', color: 'rgba(246,242,233,0.85)', fontWeight: 700 }}>
            פירוט ›
          </span>
        ) : null}
      </Wrapper>
    );
  }
  return (
    <Wrapper
      {...wrapperProps}
      style={{
        marginTop: '8px',
        display: 'flex',
        alignItems: 'stretch',
        gap: '8px',
        padding: '8px 10px',
        borderRadius: '12px',
        background:
          'linear-gradient(135deg, rgba(245,158,11,0.42), rgba(251,191,36,0.32))',
        border: '1px solid rgba(253,224,71,0.55)',
        boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.18)',
        fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
      }}
    >
      <span style={{ fontSize: '14px', alignSelf: 'center' }} aria-hidden>
        ⚡
      </span>
      <span
        style={{
          fontSize: '12px',
          fontWeight: 800,
          color: '#f6f2e9',
          letterSpacing: '0.2px',
          flex: 1,
          lineHeight: 1.35,
          minWidth: 0,
        }}
      >
        {done > 0 && dueToday > 0 ? (
          <>
            {done}/{dueToday} בוצעו · עוד{' '}
            <span style={{ color: '#f6f2e9', fontWeight: 900, fontSize: '14px' }}>{pending}</span>
          </>
        ) : (
          <>
            יש לך{' '}
            <span style={{ color: '#f6f2e9', fontWeight: 900, fontSize: '14px' }}>{pending}</span>{' '}
            {pending === 1 ? 'משימה' : 'משימות'} לביצוע היום
          </>
        )}
        {previewTitle ? (
          <span
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '6px',
              marginTop: '6px',
              padding: '6px 8px',
              borderRadius: '10px',
              background: 'rgba(246,242,233,0.14)',
              border: '1px solid rgba(246,242,233,0.22)',
            }}
          >
            {previewEmoji ? (
              <span style={{ fontSize: '14px', flexShrink: 0 }} aria-hidden>
                {previewEmoji}
              </span>
            ) : null}
            <span style={{ minWidth: 0, flex: 1 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#f6f2e9',
                  lineHeight: 1.35,
                  wordBreak: 'break-word',
                }}
              >
                {previewTitle}
              </span>
              {previewHint ? (
                <span
                  style={{
                    display: 'inline-block',
                    marginTop: '2px',
                    fontSize: '9px',
                    fontWeight: 700,
                    color: 'rgba(246,242,233,0.82)',
                    background: 'rgba(0,0,0,0.12)',
                    borderRadius: '999px',
                    padding: '1px 7px',
                  }}
                >
                  {previewHint}
                </span>
              ) : null}
            </span>
          </span>
        ) : null}
      </span>
      {onClick ? (
        <span
          style={{
            alignSelf: 'center',
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '28px',
            height: '28px',
            borderRadius: '999px',
            background: 'rgba(246,242,233,0.2)',
            border: '1px solid rgba(246,242,233,0.35)',
            boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.25)',
            fontSize: '14px',
            color: '#f6f2e9',
            fontWeight: 900,
          }}
          aria-hidden
        >
          ‹
        </span>
      ) : null}
    </Wrapper>
  );
}
