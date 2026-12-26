'use client';

import Link from 'next/link';
import { Archive, ArchiveRestore, Check, ChevronLeft, MessageCircle, ShieldCheck, Zap } from 'lucide-react';
import { ALMOG_AVATAR_ALT } from '@/lib/module-api/a11y/lib-a11y-alt-text';
import { ALMOG_AVATAR_FALLBACK } from '@/lib/module-api/agent/lib-ai-almog-avatar';
import { getMentorAvatarFallback } from '@/lib/module-api/agent/lib-mentors-avatar-url';
import { MENTORS } from '@/lib/module-api/agent/lib-mentors-registry';
import { formatHebrewRelativeTime } from '../../lib/time/hebrew-relative';
import { isNotificationReplyable } from '../../lib/notifications/replyable';
import { dispatchOpenAlmogReply } from '../../lib/notifications/open-almog-reply';
import { ChurnSurveyButtons } from './ChurnSurveyButtons';
import { cn } from '../../lib/cn';
import { Button, buttonClass } from '../ui/Button';
import type { NotificationItem } from './NotificationsProvider';

type NotificationCardProps = {
  notification: NotificationItem;
  nowMs: number;
  viewMode: 'inbox' | 'archive';
  almogAvatar: string;
  dolevAvatar: string;
  onMarkRead: (id: string, wasUnread: boolean) => void;
  onArchive: (id: string, e: React.MouseEvent) => void;
  onUnarchive: (id: string, e: React.MouseEvent) => void;
  onCloseDrawer: () => void;
  /** שם ההרגל (לתג) */
  habitLabel?: string | null;
  /** כשמציגים קבוצת תובנות מרוכזת */
  groupCount?: number;
};

export function NotificationCard({
  notification: n,
  nowMs,
  viewMode,
  almogAvatar,
  dolevAvatar,
  onMarkRead,
  onArchive,
  onUnarchive,
  onCloseDrawer,
  habitLabel: habitLabelProp,
  groupCount,
}: NotificationCardProps) {
  const habitLabel = habitLabelProp ?? n.habitTitles?.[0] ?? null;
  const isPlatform = n.channel === 'platform';
  const isAi = n.type === 'ai_message' && !isPlatform;
  const isDolev = !isPlatform && n.mentorId === 'dolev';
  const isCheckpoint = n.source === 'almog_habit_checkpoint';
  const isChallenge = n.source === 'challenge';
  const canReply = isNotificationReplyable(n);
  const relative = formatHebrewRelativeTime(n.created_at, nowMs);
  const aiAvatar = isDolev ? dolevAvatar : almogAvatar;
  const aiAvatarFallback = isDolev ? getMentorAvatarFallback(MENTORS.dolev) : ALMOG_AVATAR_FALLBACK;

  const handleReply = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onCloseDrawer();
    dispatchOpenAlmogReply({
      notificationId: n.id,
      mentorMessage: n.body,
      title: n.title,
      source: n.source,
      createdAt: n.created_at,
      onMarkRead: () => {
        void onMarkRead(n.id, !n.is_read);
      },
    });
  };

  const handleCardClick = () => {
    if (!n.is_read) {
      void onMarkRead(n.id, true);
    }
  };

  const handleMarkReadClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!n.is_read) {
      void onMarkRead(n.id, true);
    }
  };

  const canMarkRead = viewMode === 'inbox' && !n.is_read;
  const tag = isPlatform
    ? 'מערכת'
    : isChallenge
      ? 'אתגר 14 יום'
      : isCheckpoint
        ? [habitLabel ? `מעקב הרגל: ${habitLabel}` : 'מעקב הרגל', groupCount && groupCount > 1 ? `${groupCount} הודעות` : null].filter(Boolean).join(', ')
        : null;
  const archiveLabel = viewMode === 'inbox' ? 'להעביר לארכיון' : 'להחזיר לתיבה';

  return (
    // לחיצה על הכרטיס מסמנת כנקרא; במקלדת עושים זאת בכפתור הסימון
    <article
      className="member-card relative overflow-hidden rounded-[22px] p-4 text-start"
      onClick={handleCardClick}
      lang="he"
    >
      {!n.is_read && (
        <span
          className={cn(
            'absolute inset-y-0 inset-s-0 w-1.5',
            isPlatform ? 'bg-iris-600' : isChallenge ? 'bg-primary-600' : 'bg-accent-500'
          )}
          aria-hidden
        />
      )}
      <div className="flex items-start gap-3">
        {isAi ? (
          <img
            src={aiAvatar}
            alt={isDolev ? 'דולב' : ALMOG_AVATAR_ALT}
            className="size-11 shrink-0 rounded-full object-cover ring-2 ring-primary-600/30"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = aiAvatarFallback;
            }}
          />
        ) : (
          <span aria-hidden className="member-well flex size-11 shrink-0 items-center justify-center rounded-full text-lg text-primary-800">
            {n.icon_emoji ?? (isPlatform ? <ShieldCheck className="size-5" /> : <Zap className="size-5" />)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h4 className={cn('font-display text-base leading-snug text-primary-950 wrap-anywhere', n.is_read ? 'font-bold' : 'font-black')}>
            {n.is_read ? null : <span className="sr-only">חדש: </span>}
            {n.title}
          </h4>
          <p className="mt-0.5 text-xs font-semibold text-ink-soft">
            <time dateTime={n.created_at}>{relative}</time>
            {tag ? `, ${tag}` : ''}
          </p>
        </div>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-ink wrap-anywhere">{n.body}</p>

      {n.survey && <ChurnSurveyButtons notificationId={n.id} survey={n.survey} />}

      <div className="mt-3 flex items-end justify-between gap-1 border-t border-primary-950/10 pt-3">
        <div className="flex min-w-0 flex-wrap gap-1">
          {canReply && (
            <Button type="button" onClick={handleReply} className="gap-1.5! px-3! text-sm!">
              <MessageCircle className="size-4" aria-hidden />
              לענות לאלמוג
            </Button>
          )}
          {n.action_url && (
            <Link
              href={n.action_url}
              onClick={(e) => {
                e.stopPropagation();
                void onMarkRead(n.id, !n.is_read);
                onCloseDrawer();
              }}
              className={buttonClass('soft', 'md', 'gap-1! px-3! text-sm!')}
            >
              {notificationActionLabel(n.action_url)}
              <ChevronLeft className="size-4" aria-hidden />
            </Link>
          )}
        </div>
        <div className="flex shrink-0">
          {canMarkRead && (
            <Button type="button" variant="ghost" title="לסמן כנקרא" aria-label="לסמן כנקרא" onClick={handleMarkReadClick} className="size-11 px-0!">
              <Check className="size-5" aria-hidden />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            title={archiveLabel}
            aria-label={archiveLabel}
            onClick={(e) => (viewMode === 'inbox' ? void onArchive(n.id, e) : void onUnarchive(n.id, e))}
            className="size-11 px-0!"
          >
            {viewMode === 'inbox' ? <Archive className="size-5" aria-hidden /> : <ArchiveRestore className="size-5" aria-hidden />}
          </Button>
        </div>
      </div>
    </article>
  );
}

/** תווית כפתור לפי יעד הקישור — כדי שיהיה ברור לאן הלחיצה מובילה. */
function notificationActionLabel(url: string): string {
  if (url.includes('challenge')) return 'לאתגר';
  if (url.includes('chatSession') || url.includes('chat=')) return 'לשיחה';
  if (url.includes('task=')) return 'למשימה';
  if (url.startsWith('/plans')) return 'לתוכנית שלי';
  if (url.startsWith('/journey')) return 'למסע';
  if (url.startsWith('/lessons')) return 'לשיעור';
  if (url.startsWith('/progress')) return 'להתקדמות';
  if (url.startsWith('/summaries')) return 'לסיכום';
  if (url.startsWith('/settings')) return 'להגדרות';
  if (url.startsWith('/guides')) return 'למדריך';
  return 'לצפייה';
}
