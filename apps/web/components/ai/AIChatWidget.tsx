'use client';
import { EditedBadge } from './EditedBadge';
import { useHideOnScrollDown } from '@/lib/hooks/use-hide-on-scroll-down';
import { RetypingTitle } from './RetypingTitle';
import { CrisisResourcesCard } from '@/components/safety/CrisisResourcesCard';
import { detectCrisisSignals } from '@/lib/safety/crisis-detector';
import { ConsentChatButton } from '@/lib/module-api/legal/components-legal-ConsentChatButton';
import { REDACTED_CONTENT, isRedactedContent } from '@/lib/module-api/privacy-retention/lib-privacy-health-chat-redaction';
import { DeletedMessageBubble } from './DeletedMessageBubble';
import { ReplyQuoteBubble } from './ReplyQuoteBubble';
import { resolveReplyQuote } from '../../lib/client/reply-quote-resolve';
import { QuoteSwipe, ComposerQuotePreview } from './QuoteSwipe';
import { hasPendingBubble, resolveReplyQuoteTurnIndex, splitAssistantBubbles } from '../../lib/ai/reply-quote';

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { BellRing, Clock, MessageCircle, Send, Loader2, X, RotateCcw, PlusCircle, LogOut, ChevronRight, ChevronDown, ChevronUp, Lock } from 'lucide-react';
import { Drawer } from 'vaul';
import { useChat } from '@ai-sdk/react';
import { useAppOverlayRoot } from '../../lib/dom/use-app-overlay-root';
import { MemorySearchIndicator } from './MemorySearchIndicator';
import { messagesHavePendingRecallTool } from '../../lib/ai/memory-recall/detect-pending-recall';
import {
  extractDisplayTextFromChatMessage,
  extractEmojiReactionFixFromChatMessage,
  extractEmojiReactionFromChatMessage,
  extractReplyQuoteIndexFromChatMessage,
  extractRawTextFromChatMessage,
  displayTextFromRawSegment,
  extractChatUiFromChatMessage,
  normalizeDisplayText,
  type ChatDisplayMessage,
  setChatDisplayFirstName,
} from '../../lib/client/chat-message-display';
import { NuraWellChatTransport } from '../../lib/client/nurawell-chat-transport';
import { headerDecodeEmojiReaction } from '../../lib/ai/emoji-reaction/marker';
import type { MentorEmojiReaction } from '../../lib/ai/emoji-reaction/types';
import { ALMOG_AVATAR_FALLBACK } from '../../lib/ai/almog-avatar';
import { MentorEmojiReactionBadge } from './MentorEmojiReactionBadge';
import { useAlmogAvatarUrl } from '../../lib/client/useAlmogAvatarUrl';
import { prefetchChatBackground, useChatBackground } from '../../lib/client/useChatBackground';
import { usePersonalGreeting } from '../../lib/time/usePersonalGreeting';
import {
  consumePendingOpenAlmogChat,
  OPEN_ALMOG_CHAT_EVENT,
  PROFILE_ONBOARDING_CHAT_VISIBILITY_EVENT,
  type OpenAlmogChatDetail,
} from '@/lib/module-api/notifications/lib-notifications-open-almog-chat';
import { taskReportHintToPayload, type TaskReportHint } from '../../lib/ai/task-report-hint';
import { guideContextHintToPayload, type GuideContextHint } from '../../lib/ai/guide-context-hint';
import { ChatSessionInbox } from './ChatSessionInbox';
import { closeReasonLabel } from '../../lib/ai/chat-sessions/close-reason';
import { AiChatPrivacyNotice } from './AiChatPrivacyNotice';
import { AlmogChatUiBlock } from './AlmogChatUiBlock';
import { SecureVaultBox } from './SecureVaultBox';
import { detectVaultCandidate } from '@/lib/secure-vault/detect';
import { VAULT_KIND_LABEL, type VaultKind } from '@/lib/secure-vault/crypto-labels';
import {
  autoCloseStaleChatSessionsApi,
  closeChatSessionApi,
  createNewChatSession,
  fetchChatSession,
  fetchChatSessionMessages,
  fetchChatSessionsList,
  reopenChatSessionApi,
  type ChatSessionClientState,
  type ChatSessionListItemClient,
} from '../../lib/client/chat-session-api';
import { transcriptTurnsToUiMessages } from '../../lib/client/chat-session-messages';
import {
  AWAITING_ASSISTANT_POLL_MS,
  AWAITING_ASSISTANT_GIVE_UP_MS,
  AWAITING_ASSISTANT_RESUME_MS,
  clearPendingChatReply,
  isAwaitingAssistantResponse,
  readPendingChatReply,
  writePendingChatReply,
} from '../../lib/client/chat-awaiting-assistant';
import {
  clearChatInputDraft,
  migrateChatInputDraft,
  readChatInputDraft,
  writeChatInputDraft,
} from '../../lib/client/chat-input-draft';
import {
  buildTickChoreographyTimeline,
  resolveUserMessageTickStage,
  type MessageTickStage,
} from '../../lib/client/message-tick-choreography';
import { BillingLimitNotice, isPlanLimitError } from '@/lib/module-api/billing/components-billing-BillingLimitNotice';

const SESSION_STORAGE_KEY = 'nurawell_almog_chat_session';

function markChatSendStarted(sessionId: string | null) {
  if (!sessionId) return;
  writePendingChatReply(sessionId);
}

const MICRO_WIN_QUICK_STARTERS = [
  {
    label: 'בוא נתחיל מחדש — כוס מים 💧',
    text: 'בוא נתחיל מחדש — רק כוס מים אחת. אני איתך.',
    markWaterHabit: true,
  },
  {
    label: 'קצת קשה לי היום',
    text: 'קצת קשה לי היום, בלי ביקורת — מה הכי קטן שאפשר לעשות עכשיו?',
    markWaterHabit: false,
  },
] as const;

async function postMicroWinHabit(): Promise<{ ok: boolean; habitTitle?: string }> {
  try {
    const res = await fetch('/api/v1/ai/micro-win', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as { ok?: boolean; habit_title?: string };
    return { ok: res.ok && data.ok === true, habitTitle: data.habit_title };
  } catch {
    return { ok: false };
  }
}

function getMessageText(msg: ChatDisplayMessage): string {
  return normalizeDisplayText(extractDisplayTextFromChatMessage(msg));
}

function getMessageCreatedAt(msg: unknown): Date {
  const raw = (msg as { createdAt?: unknown }).createdAt;
  if (raw instanceof Date) return raw;
  if (typeof raw === 'string') {
    const parsed = new Date(raw);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  return new Date();
}

type MessageBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: Array<{ kind: 'bullet' | 'numbered'; text: string; number?: string }> };

function parseMessageBlocks(text: string): MessageBlock[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: MessageBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const line = raw.trim();

    if (!line) {
      i += 1;
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    const numberedMatch = line.match(/^(\d+)[\.\)]\s+(.+)$/);

    if (bulletMatch || numberedMatch) {
      const listItems: Array<{ kind: 'bullet' | 'numbered'; text: string; number?: string }> = [];

      while (i < lines.length) {
        const itemRaw = (lines[i] ?? '').trim();
        const bulletItem = itemRaw.match(/^[-*•]\s+(.+)$/);
        const numberedItem = itemRaw.match(/^(\d+)[\.\)]\s+(.+)$/);
        if (!bulletItem && !numberedItem) break;

        if (numberedItem) {
          listItems.push({ kind: 'numbered', text: numberedItem[2].trim(), number: numberedItem[1] });
        } else if (bulletItem) {
          listItems.push({ kind: 'bullet', text: bulletItem[1].trim() });
        }
        i += 1;
      }

      if (listItems.length) {
        blocks.push({ type: 'list', items: listItems });
        continue;
      }
    }

    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const paragraphRaw = lines[i] ?? '';
      const paragraphLine = paragraphRaw.trim();
      if (!paragraphLine) {
        i += 1;
        break;
      }
      if (/^[-*•]\s+(.+)$/.test(paragraphLine) || /^(\d+)[\.\)]\s+(.+)$/.test(paragraphLine)) {
        break;
      }
      paragraphLines.push(paragraphRaw);
      i += 1;
    }

    if (paragraphLines.length) {
      blocks.push({ type: 'paragraph', text: paragraphLines.join('\n').trim() });
    } else {
      i += 1;
    }
  }

  return blocks;
}

/**
 * הדגשות בתוך טקסט. אלמוג (וגם הפרומפט עצמו) מסמן הדגשה בכוכבית *בודדת*,
 * לא רק בכפולה — אז מטפלים בשלושת הצורות: `**חזק**`, `__חזק__`, ו-`*הדגשה*`.
 * העיצוב: "זכוכית" עדינה ומשולבת — שכבת לבן שקופה קלה עם blur ומסגרת רכה,
 * כך שזה בולט בעדינות בלי לנגוד את צבע הבועה (במיוחד הבועה הירוקה של אלמוג).
 * הכוכבית/הקו-תחתון עצמם אף פעם לא מוצגים למשתמש.
 */
function renderInlineStyledText(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g);
  return tokens
    .filter(Boolean)
    .map((token, index) => {
      const isStrong =
        (token.startsWith('**') && token.endsWith('**') && token.length > 4) ||
        (token.startsWith('__') && token.endsWith('__') && token.length > 4);
      const isEmphasis =
        !isStrong && token.startsWith('*') && token.endsWith('*') && token.length > 2;

      if (isStrong || isEmphasis) {
        const clean = token.replace(/^(\*\*|__|\*)/, '').replace(/(\*\*|__|\*)$/, '').trim();
        if (!clean) return <Fragment key={`txt-${index}`}>{token}</Fragment>;
        if (isStrong) {
          return (
            <span
              key={`hl-${index}`}
              className="mx-px rounded-[4px] px-[3px] font-extrabold"
              style={{
                color: '#f6f2e9',
                background:
                  'linear-gradient(180deg, rgba(207,208,214,0.42) 0%, rgba(245,158,11,0.55) 100%)',
                boxShadow: 'inset 0 -0.12em 0 rgba(180,83,9,0.45)',
              }}
            >
              {clean}
            </span>
          );
        }
        return (
          <span
            key={`hl-${index}`}
            className="font-semibold"
            style={{
              color: '#f6f2e9',
              borderBottom: '2px solid rgba(251,191,36,0.85)',
              paddingBottom: '0.5px',
            }}
          >
            {clean}
          </span>
        );
      }
      return <Fragment key={`txt-${index}`}>{token}</Fragment>;
    });
}

function renderAlmogMessage(text: string): ReactNode {
  const blocks = parseMessageBlocks(text);
  return (
    <div className="space-y-2.5">
      {blocks.map((block, blockIndex) => {
        if (block.type === 'paragraph') {
          return (
            <p key={`p-${blockIndex}`} className="whitespace-pre-wrap leading-7">
              {renderInlineStyledText(block.text)}
            </p>
          );
        }

        return (
          <ul key={`l-${blockIndex}`} className="m-0 list-none space-y-1.5 p-0">
            {block.items.map((item, itemIndex) => (
              <li
                key={`li-${blockIndex}-${itemIndex}`}
                className="flex items-start gap-2.5"
              >
                {item.kind === 'numbered' ? (
                  <span
                    className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums"
                    style={{
                      background: 'rgba(253,230,138,0.22)',
                      color: '#f6f2e9',
                      border: '1px solid rgba(251,191,36,0.45)',
                    }}
                  >
                    {item.number}
                  </span>
                ) : (
                  <span
                    className="mt-[0.7em] inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      background: '#fbbf24',
                      boxShadow: '0 0 0 3px rgba(251,191,36,0.18)',
                    }}
                    aria-hidden
                  />
                )}
                <span className="min-w-0 flex-1 leading-7">{renderInlineStyledText(item.text)}</span>
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}

function formatHebrewTime(dateLike: Date | string | undefined): string {
  const date = dateLike ? new Date(dateLike) : new Date();
  return new Intl.DateTimeFormat('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function AlmogChatTypingDots() {
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-2 w-2 rounded-full bg-background-card shadow-[0_0_10px_rgba(246,242,233,0.45)]"
          animate={{ y: [0, -5, 0], opacity: [0.35, 1, 0.35] }}
          transition={{ duration: 0.75, repeat: Infinity, ease: 'easeInOut' as const, delay: i * 0.14 }}
        />
      ))}
    </span>
  );
}

function TypingDotsLabel({ prefix }: { prefix: string }) {
  return (
    <span className="inline-flex items-baseline">
      {prefix}
      <span className="almog-typing-dots ms-0.5 inline-flex w-[1.1em] justify-start tracking-tight" aria-hidden>
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </span>
  );
}

function PresenceDot({ tone }: { tone: 'live' | 'typing' | 'off' }) {
  const color =
    tone === 'typing' ? 'bg-secondary-300' : tone === 'off' ? 'bg-background-card/45' : 'bg-primary-300';
  const glow =
    tone === 'typing'
      ? 'bg-secondary-300/70'
      : tone === 'off'
        ? 'bg-background-card/20'
        : 'bg-primary-300/70';
  return (
    <span className="relative mt-px flex h-2 w-2 shrink-0">
      {tone !== 'off' ? (
        <span className={`absolute inset-0 rounded-full ${glow} ${tone === 'typing' ? 'animate-ping' : 'animate-pulse'}`} />
      ) : null}
      <span
        className={`relative h-2 w-2 rounded-full ${color}`}
        style={{ boxShadow: tone === 'live' ? '0 0 8px rgba(110,231,183,0.95)' : undefined }}
      />
    </span>
  );
}

function presenceRowClass(extra: string): string {
  return `mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-medium leading-none tracking-[0.01em] ${extra}`;
}

function ThreadPresenceText({
  showLoading,
  online,
  isSessionClosed,
}: {
  showLoading: boolean;
  online: boolean;
  isSessionClosed: boolean;
}) {
  const typeface = { fontFamily: "var(--font-rubik), var(--font-heebo), sans-serif" } as const;
  if (showLoading) {
    return (
      <span className={presenceRowClass('text-secondary-50')} style={typeface}>
        <PresenceDot tone="typing" />
        <TypingDotsLabel prefix="מקליד" />
      </span>
    );
  }
  if (!online) {
    return (
      <span className={presenceRowClass('text-on-dark/70')} style={typeface}>
        <PresenceDot tone="off" />
        בלי חיבור
      </span>
    );
  }
  if (isSessionClosed) {
    return (
      <span className={presenceRowClass('text-on-dark/75')} style={typeface}>
        <PresenceDot tone="off" />
        שיחה נסגרה
      </span>
    );
  }
  return (
    <span className={presenceRowClass('text-primary-50')} style={typeface}>
      <PresenceDot tone="live" />
      זמין
    </span>
  );
}

function MessageTicks({ state }: { state: MessageTickStage }) {
  if (state === 'pending') {
    return (
      <span
        className="inline-flex h-[11px] w-[18px] items-center justify-end text-ink-400"
        title="ממתינה"
        aria-label="ממתינה"
      >
        <Clock className="h-[11px] w-[11px]" strokeWidth={2.2} aria-hidden />
      </span>
    );
  }

  const color = state === 'read' ? '#53bdeb' : '#e2e8f0';
  const label = state === 'read' ? 'נקראה' : state === 'delivered' ? 'התקבלה' : 'נשלחה';
  return (
    <span className="inline-flex h-[11px] w-[18px] items-center justify-end" title={label} aria-label={label}>
      <svg width="18" height="11" viewBox="0 0 18 11" fill="none" aria-hidden>
        {state === 'sent' ? (
          <path
            d="M2 6.1 4.35 8.6 10.2 1.6"
            stroke={color}
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <>
            <path
              d="M1.15 6.05 3.4 8.55 8.7 1.7"
              stroke={color}
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M6.4 6.05 8.7 8.55 16.35 1.45"
              stroke={color}
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
    </span>
  );
}

/** ציטוט ווטסאפ בתוך בועת הודעה */
function WhatsAppQuote({ author, text }: { author: string; text: string }) {
  return (
    <div
      className="mb-2 rounded-xl bg-forest-950/20 px-2.5 py-2 text-[13px] leading-snug backdrop-blur-sm"
      style={{ borderInlineStart: '3px solid rgba(52,211,153,0.85)' }}
    >
      <p className="text-xs font-bold text-primary-200">{author}</p>
      <p className="line-clamp-4 whitespace-pre-wrap text-ink-200/95">{text}</p>
    </div>
  );
}

function ChatSessionClosingOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div
      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 rounded-t-[28px] bg-ink-950/55 px-6 backdrop-blur-md"
      role="status"
      aria-live="polite"
      aria-label="סוגר שיחה ושומר זיכרון"
    >
      <div
        className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary-400/30 bg-primary-500/15 shadow-[0_8px_32px_rgba(16,185,129,0.2)]"
        style={{ boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.12)' }}
      >
        <Loader2 className="h-7 w-7 animate-spin text-primary-200" />
      </div>
      <div className="max-w-[260px] text-center">
        <p className="text-sm font-bold text-on-dark" style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}>
          סוגרים את השיחה
        </p>
        <p className="mt-1 text-xs leading-relaxed text-primary-100/80">
          אלמוג מסכם, שומר זיכרונות חשובים ומעדכן את מה שיודע עליך — רגע קטן.
        </p>
      </div>
    </div>
  );
}

function ThreadHeaderIconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary-100/10 bg-background-card/6 text-on-dark backdrop-blur-md transition hover:bg-background-card/12 active:scale-95 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export interface AIChatWidgetProps {
  userId: string;
  firstName?: string;
  /** נפתח מיד אחרי mount (טעינה עצלה מ-AIOverlaysClient). */
  autoOpen?: boolean;
}

export function AIChatWidget({ userId, firstName, autoOpen = false }: AIChatWidgetProps) {
  const fabHidden = useHideOnScrollDown();
  setChatDisplayFirstName(firstName);
  const overlayRoot = useAppOverlayRoot();
  const greeting = usePersonalGreeting();
  const displayName = firstName?.trim() || '';
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(autoOpen);
  const lastWarmRef = useRef(0);
  useEffect(() => {
    // Warm the chat lambda + relay/OpenRouter connections so the first message isn't a cold start.
    if (!open || Date.now() - lastWarmRef.current < 4 * 60_000) return;
    lastWarmRef.current = Date.now();
    void fetch('/api/v1/ai/chat', { method: 'GET', credentials: 'same-origin' }).catch(() => {});
  }, [open]);
  const { avatarUrl: avatarSrc } = useAlmogAvatarUrl({ enabled: open });
  const { url: bgUrl, hasPhoto } = useChatBackground(open);
  useEffect(() => {
    prefetchChatBackground();
  }, []);
  const [sheetHeight, setSheetHeight] = useState('min(96dvh, 960px)');
  const [profileOnboardingOpen, setProfileOnboardingOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [input, setInput] = useState('');
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [tickStage, setTickStage] = useState<MessageTickStage>('read');
  const [typingRevealReady, setTypingRevealReady] = useState(true);
  const [tickSendGen, setTickSendGen] = useState(0);
  const tickTimersRef = useRef<number[]>([]);
  const [notifyWhenReady, setNotifyWhenReady] = useState(false);
  const [answerReadyToast, setAnswerReadyToast] = useState(false);
  const [hasBackgroundAnswer, setHasBackgroundAnswer] = useState(false);
  const [notificationContext, setNotificationContext] = useState<OpenAlmogChatDetail | null>(null);
  const [quoteFlashKey, setQuoteFlashKey] = useState<string | null>(null);
  /** User-side quote of an Almog bubble (sent as reply_to_message_id / reply_to_assistant_back). */
  const [userQuote, setUserQuote] = useState<{ key: string; text: string; dbId?: string; back?: number } | null>(null);
  const userQuoteRef = useRef<typeof userQuote>(null);
  userQuoteRef.current = userQuote;
  /** Quotes on just-sent user messages (by message index) until history reload provides replyToId. */
  const [sentUserQuotes, setSentUserQuotes] = useState<Record<number, { key: string; text: string }>>({});
  const jumpToQuoted = useCallback((key: string) => {
    const el = typeof document !== 'undefined' ? document.getElementById(`nw-msg-${key}`) : null;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    setQuoteFlashKey(key);
    window.setTimeout(() => setQuoteFlashKey((k) => (k === key ? null : k)), 1600);
  }, []);
  const [quotedReply, setQuotedReply] = useState<{ mentorMessage: string; userReply: string } | null>(
    null
  );
  const sessionIdRef = useRef<string | null>(null);
  const [chatSession, setChatSession] = useState<ChatSessionClientState | null>(null);
  const [sessionActionLoading, setSessionActionLoading] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [panelView, setPanelView] = useState<'inbox' | 'thread'>('inbox');
  const [sessionList, setSessionList] = useState<ChatSessionListItemClient[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [awaitingAssistantRecovery, setAwaitingAssistantRecovery] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const resumeAssistantAttemptedRef = useRef(false);
  const notificationIdRef = useRef<string | null>(null);
  const taskReportHintRef = useRef<TaskReportHint | null>(null);
  const guideContextHintRef = useRef<GuideContextHint | null>(null);
  const pendingInitialReplyRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const wasLoadingRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    try {
      const s = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (s) sessionIdRef.current = s;
      setInput(readChatInputDraft(sessionIdRef.current));
    } catch {
      /* */
    }
  }, []);

  const applyOpenDetail = useCallback((detail?: OpenAlmogChatDetail | null) => {
    setOpen(true);
    if (detail?.notificationId && detail.mentorMessage) {
      setPanelView('thread');
      setNotificationContext(detail);
      notificationIdRef.current = detail.notificationId;
      taskReportHintRef.current = null;
      guideContextHintRef.current = null;
      if (detail.initialReply?.trim()) {
        pendingInitialReplyRef.current = detail.initialReply.trim();
        setQuotedReply({
          mentorMessage: detail.mentorMessage,
          userReply: detail.initialReply.trim(),
        });
      } else {
        pendingInitialReplyRef.current = null;
        setQuotedReply(null);
      }
    } else {
      setNotificationContext(null);
      setQuotedReply(null);
      notificationIdRef.current = null;
      pendingInitialReplyRef.current = null;
      taskReportHintRef.current = detail?.taskReportHint ?? null;
      guideContextHintRef.current = detail?.guideContextHint ?? null;
      const prefill = detail?.prefillText?.trim();
      if (prefill) {
        setPanelView('thread');
        setInput(prefill);
        writeChatInputDraft(sessionIdRef.current, prefill);
      }
    }
  }, []);

  useEffect(() => {
    const pending = consumePendingOpenAlmogChat();
    if (pending !== undefined) {
      applyOpenDetail(pending);
    } else if (autoOpen) {
      setOpen(true);
    }
  }, [autoOpen, applyOpenDetail]);

  const refreshSessionList = async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setSessionsLoading(true);
    try {
      const sessions = await fetchChatSessionsList();
      setSessionList(sessions);
    } catch {
      /* keep the last known list visible */
    } finally {
      if (!opts?.silent) setSessionsLoading(false);
    }
    void autoCloseStaleChatSessionsApi()
      .then((result) => {
        if (result.closedSessionIds.length === 0) return;
        // the thread on screen was just auto-closed → show it as closed (quietly, no notification)
        const current = sessionIdRef.current;
        if (current && result.closedSessionIds.includes(current)) void refreshChatSession(current);
        return fetchChatSessionsList().then(setSessionList);
      })
      .catch(() => {
        /* non-blocking */
      });
  };

  const refreshChatSession = async (sessionId: string | null) => {
    if (!sessionId) {
      setChatSession(null);
      return;
    }
    try {
      const row = await fetchChatSession(sessionId);
      setChatSession(row ?? { id: sessionId, status: 'open', summary: null });
    } catch {
      setChatSession({ id: sessionId, status: 'open', summary: null });
    }
  };

  const applySessionId = (sessionId: string) => {
    sessionIdRef.current = sessionId;
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    } catch {
      /* */
    }
  };

  useEffect(() => {
    if (!open) return;
    void refreshSessionList();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const tick = () => {
      // cost: no background polling from hidden tabs (each tick = 1–2 function invocations).
      if (document.visibilityState !== 'visible') return;
      void refreshSessionList({ silent: true });
      if (panelView === 'thread' && sessionIdRef.current) {
        void refreshChatSession(sessionIdRef.current);
      }
    };
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [open, panelView]);

  const isSessionClosed = chatSession?.status === 'closed';

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const onOpenChat = (e: Event) => {
      applyOpenDetail((e as CustomEvent<OpenAlmogChatDetail>).detail);
    };
    window.addEventListener(OPEN_ALMOG_CHAT_EVENT, onOpenChat);
    return () => window.removeEventListener(OPEN_ALMOG_CHAT_EVENT, onOpenChat);
  }, [applyOpenDetail]);

  useEffect(() => {
    const onVisibility = (e: Event) => {
      const detail = (e as CustomEvent<{ open: boolean }>).detail;
      setProfileOnboardingOpen(Boolean(detail?.open));
    };
    window.addEventListener(PROFILE_ONBOARDING_CHAT_VISIBILITY_EVENT, onVisibility);
    return () =>
      window.removeEventListener(PROFILE_ONBOARDING_CHAT_VISIBILITY_EVENT, onVisibility);
  }, []);

  const buildOutgoingChatBody = useCallback(() => {
    const hint = taskReportHintRef.current;
    const guideHint = guideContextHintRef.current;
    return {
      user_id: userId,
      session_id: sessionIdRef.current ?? undefined,
      notification_id: notificationIdRef.current ?? undefined,
      ...(hint ? { task_report_hint: taskReportHintToPayload(hint) } : {}),
      ...(guideHint ? { guide_context_hint: guideContextHintToPayload(guideHint) } : {}),
      ...(userQuoteRef.current?.dbId
        ? { reply_to_message_id: userQuoteRef.current.dbId }
        : userQuoteRef.current?.back
          ? { reply_to_assistant_back: userQuoteRef.current.back }
          : {}),
    };
  }, [userId]);

  const clearHintsAfterSend = () => {
    taskReportHintRef.current = null;
    guideContextHintRef.current = null;
    const q = userQuoteRef.current;
    if (q) {
      const idx = messagesLenRef.current;
      setSentUserQuotes((m) => ({ ...m, [idx]: { key: q.key, text: q.text } }));
      userQuoteRef.current = null;
      setUserQuote(null);
    }
  };

  const [memoryRecallWriterActive, setMemoryRecallWriterActive] = useState(false);
  /** תגובות אימוג'י לפי מזהה הודעת משתמש (לייב + היסטוריה). */
  /** null = אלמוג הסיר את התגובה (גובר על metadata מההיסטוריה). */
  const [emojiReactionsByUserMsgId, setEmojiReactionsByUserMsgId] = useState<
    Record<string, MentorEmojiReaction | null>
  >({});
  const appliedReactionFixRef = useRef<Set<string>>(new Set());
  /** structured server action: show the inline consent button under Almog's explanation */
  const [pendingConsentAction, setPendingConsentAction] = useState<'grant' | 'withdraw' | null>(null);
  const attachReactionRef = useRef<(reaction: MentorEmojiReaction) => void>(() => {});
  const pendingReactionRef = useRef<MentorEmojiReaction | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const setMessagesRef = useRef<(fn: (prev: any[]) => any[]) => void>(() => {});
  const fetchWithSession = useMemo(() => {
    return async (url: RequestInfo | URL, init?: RequestInit) => {
      const res = await fetch(url, init);
      const sid = res.headers.get('x-session-id');
      const dbg = res.headers.get('x-debug-id');
      const writer = res.headers.get('x-ai-writer');
      const model = res.headers.get('x-ai-model');
      const headerReaction = headerDecodeEmojiReaction(res.headers.get('x-almog-reaction'));
      if (headerReaction) {
        pendingReactionRef.current = headerReaction;
        queueMicrotask(() => attachReactionRef.current(headerReaction));
      }
      const consentAction = res.headers.get('x-almog-consent-action');
      if (consentAction === 'grant' || consentAction === 'withdraw') {
        queueMicrotask(() => setPendingConsentAction(consentAction));
      }
      if (res.headers.get('x-almog-redacted') === '1') {
        // health text without consent: drop it from local state too (never resent)
        queueMicrotask(() =>
          setMessagesRef.current((prev) => {
            const idx = [...prev].map((m) => m.role).lastIndexOf('user');
            if (idx < 0) return prev;
            const next = [...prev];
            next[idx] = { ...next[idx], parts: [{ type: 'text', text: REDACTED_CONTENT }] } as never;
            return next;
          })
        );
      }
      if (writer === 'memory-recall-tools') {
        queueMicrotask(() => setMemoryRecallWriterActive(true));
      }
      if (sid) {
        const previousSessionId = sessionIdRef.current;
        if (previousSessionId !== sid) {
          migrateChatInputDraft(previousSessionId, sid);
        }
        sessionIdRef.current = sid;
        try {
          sessionStorage.setItem(SESSION_STORAGE_KEY, sid);
        } catch {
          /* */
        }
        void refreshChatSession(sid);
      }
      if (!res.ok && dbg) {
        console.error('[ai/chat client] request failed', {
          status: res.status,
          debug_id: dbg,
          debug_stage: res.headers.get('x-debug-stage'),
        });
      } else if (writer && writer !== 'primary') {
        console.info('[ai/chat client] non-primary writer used', {
          writer,
          model,
          debug_id: dbg,
        });
      }
      return res;
    };
  }, []);

  const chatTransport = useMemo(
    () =>
      new NuraWellChatTransport({
        api: '/api/v1/ai/chat',
        fetch: fetchWithSession,
        body: () => buildOutgoingChatBody(),
      }),
    [fetchWithSession, buildOutgoingChatBody]
  );

  const messagesLenRef = useRef(0);
  const { messages, setMessages, sendMessage, status, stop, error } = useChat({
    transport: chatTransport,
  });
  setMessagesRef.current = setMessages as never;

  // הכותרת נוצרת ברקע אחרי התור (after) — מושכים שוב את השיחה כדי שהכותרת תתחלף חי.
  const prevStatusRef = useRef(status);
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if (status !== 'ready' || (prev !== 'streaming' && prev !== 'submitted')) return;
    const sid = sessionIdRef.current;
    if (!sid) return;
    const timers = [5_000, 12_000].map((ms) =>
      window.setTimeout(() => {
        if (sessionIdRef.current === sid) void refreshChatSession(sid);
        if (ms > 5_000) void refreshSessionList({ silent: true });
      }, ms),
    );
    // Post-send quality check may lightly fix the last Almog reply within ~60s — pick it up and mark "נערכה".
    let qcDone = false;
    const qcTimers = [7_000, 18_000, 40_000].map((ms) =>
      window.setTimeout(() => {
        if (qcDone || sessionIdRef.current !== sid) return;
        void fetch(`/api/v1/ai/chat-sessions/${encodeURIComponent(sid)}/latest-edit`, { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .then((j: { edited?: boolean; content?: string } | null) => {
            if (!j?.edited || typeof j.content !== 'string' || !j.content.trim() || sessionIdRef.current !== sid) return;
            qcDone = true;
            const fixed = j.content;
            setMessagesRef.current((prevMsgs) => {
              const idx = prevMsgs.map((m) => m.role).lastIndexOf('assistant');
              if (idx < 0) return prevMsgs;
              const next = [...prevMsgs];
              const cur = next[idx];
              next[idx] = { ...cur, parts: [{ type: 'text', text: fixed }], metadata: { ...(cur?.metadata ?? {}), edited: true } };
              return next;
            });
          })
          .catch(() => {});
      }, ms),
    );
    return () => [...timers, ...qcTimers].forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  attachReactionRef.current = (reaction: MentorEmojiReaction) => {
    pendingReactionRef.current = reaction;
    setMessages((prev) => {
      const next = [...prev];
      let targetId: string | undefined;
      let changed = false;
      for (let i = next.length - 1; i >= 0; i -= 1) {
        if (next[i]?.role !== 'user') continue;
        targetId = next[i]!.id;
        const existingMeta =
          next[i] && typeof next[i] === 'object' && 'metadata' in next[i]!
            ? ((next[i] as { metadata?: { emojiReaction?: MentorEmojiReaction } }).metadata ?? {})
            : {};
        if (existingMeta.emojiReaction?.emoji === reaction.emoji) {
          pendingReactionRef.current = null;
          return prev;
        }
        next[i] = {
          ...next[i]!,
          metadata: { ...existingMeta, emojiReaction: reaction },
        } as (typeof next)[number];
        changed = true;
        break;
      }
      if (changed && targetId) {
        const id = targetId;
        pendingReactionRef.current = null;
        queueMicrotask(() => {
          setEmojiReactionsByUserMsgId((map) =>
            map[id]?.emoji === reaction.emoji ? map : { ...map, [id]: reaction }
          );
        });
      }
      return changed ? next : prev;
    });
  };

  /** אם ה-header הגיע לפני שהודעת המשתמש נכנסה ל-state — מנסים שוב. */
  useEffect(() => {
    const pending = pendingReactionRef.current;
    if (!pending) return;
    const hasUser = messages.some((m) => m.role === 'user');
    if (!hasUser) return;
    attachReactionRef.current(pending);
  }, [messages]);

  /** גיבוי: חילוץ marker מתשובת העוזר אם ה-header לא הספיק. */
  useEffect(() => {
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!lastAssistant) return;
    const fromStream = extractEmojiReactionFromChatMessage(lastAssistant as ChatDisplayMessage);
    if (!fromStream) return;

    const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
    const lastUser = lastUserIdx >= 0 ? messages[lastUserIdx] : undefined;
    // Only a reply that comes *after* the newest user message may react to it. Otherwise the previous
    // turn's marker got re-attached to the just-sent message ("previous emoji on send").
    if (messages.lastIndexOf(lastAssistant) < lastUserIdx) return;
    if (!lastUser?.id) {
      attachReactionRef.current(fromStream);
      return;
    }
    if (emojiReactionsByUserMsgId[lastUser.id]?.emoji === fromStream.emoji) return;
    const meta = (lastUser as { metadata?: { emojiReaction?: MentorEmojiReaction } }).metadata;
    if (meta?.emojiReaction?.emoji === fromStream.emoji) return;
    attachReactionRef.current(fromStream);
  }, [messages, emojiReactionsByUserMsgId]);

  /** אלמוג מתקן/מסיר תגובה קודמת שלו (⟦NW_RX_FIX⟧ בתשובה האחרונה). */
  useEffect(() => {
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!lastAssistant?.id || appliedReactionFixRef.current.has(lastAssistant.id)) return;
    const fix = extractEmojiReactionFixFromChatMessage(lastAssistant as ChatDisplayMessage);
    if (!fix) return;
    const assistantIdx = messages.lastIndexOf(lastAssistant);
    const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
    // היעד: הודעת משתמש עם תגובה, לפני ההודעה הנוכחית שהתשובה הזו עונה עליה
    let targetId: string | undefined;
    for (let i = Math.min(assistantIdx, lastUserIdx) - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m?.role !== 'user' || !m.id) continue;
      const meta = (m as { metadata?: { emojiReaction?: MentorEmojiReaction } }).metadata;
      const current = m.id in emojiReactionsByUserMsgId ? emojiReactionsByUserMsgId[m.id] : meta?.emojiReaction;
      if (current?.emoji) {
        targetId = m.id;
        break;
      }
    }
    appliedReactionFixRef.current.add(lastAssistant.id);
    if (!targetId) return;
    const id = targetId;
    setEmojiReactionsByUserMsgId((map) => ({ ...map, [id]: fix.action === 'remove' ? null : fix.reaction }));
  }, [messages, emojiReactionsByUserMsgId]);

  /** סנכרון תגובות מהיסטוריה (metadata על הודעות משתמש). */
  useEffect(() => {
    const fromHistory: Record<string, MentorEmojiReaction> = {};
    for (const msg of messages) {
      if (msg.role !== 'user' || !msg.id) continue;
      const meta = (msg as { metadata?: { emojiReaction?: MentorEmojiReaction } }).metadata;
      if (meta?.emojiReaction?.emoji) {
        fromHistory[msg.id] = meta.emojiReaction;
      }
    }
    if (!Object.keys(fromHistory).length) return;
    setEmojiReactionsByUserMsgId((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [id, reaction] of Object.entries(fromHistory)) {
        if (!(id in next)) {
          next[id] = reaction;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [messages]);

  messagesLenRef.current = messages.length;
  const isLoading = status === 'submitted' || status === 'streaming';
  const showLoading = isLoading || awaitingAssistantRecovery;
  /** מקליד רק אחרי שווי כחול כבר הוצג (או recovery באמצע טיסה). */
  const showTypingUi = showLoading && typingRevealReady;
  const isThinking =
    (status === 'submitted' || (awaitingAssistantRecovery && !isLoading)) && typingRevealReady;
  const messageInFlight = showLoading;

  const beginOutgoingTickChoreography = useCallback(() => {
    setTickSendGen((g) => g + 1);
  }, []);

  useEffect(() => {
    const clearTickTimers = () => {
      for (const id of tickTimersRef.current) window.clearTimeout(id);
      tickTimersRef.current = [];
    };

    if (!showLoading) {
      clearTickTimers();
      setTickStage('read');
      setTypingRevealReady(true);
      return () => clearTickTimers();
    }

    if (!online) {
      clearTickTimers();
      setTickStage('pending');
      setTypingRevealReady(false);
      return () => clearTickTimers();
    }

    // חזרה לשיחה באמצע המתנה (בלי שליחה חדשה מהווידג'ט) — כבר נקרא + מקליד.
    if (tickSendGen === 0) {
      clearTickTimers();
      setTickStage('read');
      setTypingRevealReady(true);
      return () => clearTickTimers();
    }

    clearTickTimers();
    const timeline = buildTickChoreographyTimeline();
    setTickStage('pending');
    setTypingRevealReady(false);

    for (const step of timeline) {
      if (step.atMs === 0) continue;
      const id = window.setTimeout(() => {
        setTickStage(step.stage);
        if (step.revealTyping) setTypingRevealReady(true);
      }, step.atMs);
      tickTimersRef.current.push(id);
    }

    return () => clearTickTimers();
  }, [showLoading, tickSendGen, online]);

  // סטרימינג התחיל לפני סוף הכוריאוגרפיה — אלמוג כבר קרא וכותב.
  useEffect(() => {
    if (!showLoading || status !== 'streaming') return;
    for (const id of tickTimersRef.current) window.clearTimeout(id);
    tickTimersRef.current = [];
    setTickStage('read');
    setTypingRevealReady(true);
  }, [status, showLoading]);

  useEffect(() => {
    if (!open) return;
    const pending = readPendingChatReply();
    if (!pending?.sessionId) return;
    if (panelView === 'thread' && sessionIdRef.current === pending.sessionId) return;

    applySessionId(pending.sessionId);
    setPanelView('thread');
    setLoadingThread(true);
    void fetchChatSessionMessages(pending.sessionId)
      .then(({ session, messages: turns, awaiting_assistant }) => {
        setChatSession(session);
        setEmojiReactionsByUserMsgId({});
        setMessages(transcriptTurnsToUiMessages(turns));
        if (awaiting_assistant ?? isAwaitingAssistantResponse(turns)) {
          setAwaitingAssistantRecovery(true);
        }
        setInput(readChatInputDraft(pending.sessionId));
      })
      .catch(() => {
        /* */
      })
      .finally(() => {
        setLoadingThread(false);
      });
  }, [open, panelView, setMessages]);

  const openSessionThread = async (session: ChatSessionListItemClient) => {
    if (session.session_kind === 'profile_update') return;
    setLoadingThread(true);
    setPanelView('thread');
    setSummaryExpanded(false);
    resumeAssistantAttemptedRef.current = false;
    try {
      applySessionId(session.id);
      const { session: row, messages: turns, awaiting_assistant } =
        await fetchChatSessionMessages(session.id);
      setChatSession(row);
      setEmojiReactionsByUserMsgId({});
      setMessages(transcriptTurnsToUiMessages(turns));
      setAwaitingAssistantRecovery(
        awaiting_assistant ?? isAwaitingAssistantResponse(turns)
      );
      setInput(readChatInputDraft(session.id));
    } catch {
      setChatSession({
        id: session.id,
        status: session.status,
        summary: session.summary,
      });
      setAwaitingAssistantRecovery(false);
    } finally {
      setLoadingThread(false);
    }
  };

  const goToInbox = () => {
    if (!notifyWhenReady) stop();
    setPanelView('inbox');
    void refreshSessionList();
  };

  const startNewChatSession = async (prefill?: string) => {
    setSessionActionLoading(true);
    try {
      const created = await createNewChatSession();
      applySessionId(created.id);
      setChatSession(created);
      setMessages([]);
      setEmojiReactionsByUserMsgId({});
      setTickSendGen(0);
      setTickStage('read');
      setTypingRevealReady(true);
      clearChatInputDraft(created.id);
      setInput(prefill ?? '');
      if (prefill?.trim()) {
        writeChatInputDraft(created.id, prefill);
      }
      setQuotedReply(null);
      setNotificationContext(null);
      notificationIdRef.current = null;
      setPanelView('thread');
      void refreshSessionList();
    } finally {
      setSessionActionLoading(false);
    }
  };

  const handleEndChatSession = async () => {
    const sid = sessionIdRef.current;
    if (!sid || sessionActionLoading || isClosing) return;
    setIsClosing(true);
    setSessionActionLoading(true);
    try {
      const result = await closeChatSessionApi(sid);
      setChatSession(result.session);
      void refreshSessionList();
    } finally {
      setIsClosing(false);
      setSessionActionLoading(false);
    }
  };

  const handleReopenChatSession = async () => {
    const sid = sessionIdRef.current;
    if (!sid || sessionActionLoading) return;
    setSessionActionLoading(true);
    try {
      const reopened = await reopenChatSessionApi(sid);
      setChatSession(reopened);
    } finally {
      setSessionActionLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const el = bottomRef.current;
    if (!el) return;
    const behavior = status === 'streaming' ? 'auto' : 'smooth';
    el.scrollIntoView({ behavior, block: 'end' });
  }, [messages.length, status, open]);

  useEffect(() => {
    const text = pendingInitialReplyRef.current;
    if (!open || !text || status === 'submitted' || status === 'streaming') return;
    pendingInitialReplyRef.current = null;
    const replyNotificationId = notificationIdRef.current;
    markChatSendStarted(sessionIdRef.current);
    beginOutgoingTickChoreography();
    sendMessage(
      { text },
      {
        body: buildOutgoingChatBody(),
      }
    );
    clearHintsAfterSend();
    setNotificationContext(null);
    notificationIdRef.current = null;
  }, [open, sendMessage, status, userId, buildOutgoingChatBody, beginOutgoingTickChoreography]);

  /** deterministic safety net: any user message with a crisis signal → fixed resources card (not model-dependent) */
  const crisisInConversation = useMemo(
    () => messages.some((m) => m.role === 'user' && detectCrisisSignals(getMessageText(m as ChatDisplayMessage)).redFlag),
    [messages]
  );

  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultPreset, setVaultPreset] = useState<{ kind?: VaultKind; value?: string; n: number }>({ n: 0 });
  const vaultAutoKeyRef = useRef<string | null>(null);
  const openVault = useCallback((kind?: VaultKind, value?: string) => {
    setVaultPreset((p) => ({ kind, value, n: p.n + 1 }));
    setVaultOpen(true);
  }, []);

  /** cards/chips belong only to the LAST message, and only while it is Almog's */
  const latestChatUi = useMemo(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return null;
    const ui = extractChatUiFromChatMessage(last as ChatDisplayMessage);
    return ui ? { ui, key: last.id ?? String(messages.length) } : null;
  }, [messages]);

  useEffect(() => {
    const k = latestChatUi?.ui.vault;
    if (!k || isLoading || vaultAutoKeyRef.current === latestChatUi.key) return;
    vaultAutoKeyRef.current = latestChatUi.key;
    openVault(k);
  }, [latestChatUi, isLoading, openVault]);
  const vaultCandidate = useMemo(() => detectVaultCandidate(input), [input]);

  /** a vault-worthy detail the user already SENT: offer to move it to the vault and delete it everywhere */
  const [vaultDismissed, setVaultDismissed] = useState<string[]>([]);
  const [sentVaultBusy, setSentVaultBusy] = useState(false);
  const [sentVaultError, setSentVaultError] = useState<string | null>(null);
  const sentVaultCandidate = useMemo(() => {
    for (let idx = messages.length - 1; idx >= 0 && idx >= messages.length - 40; idx -= 1) {
      const msg = messages[idx];
      if (msg?.role !== 'user') continue;
      const hit = detectVaultCandidate(getMessageText(msg as ChatDisplayMessage));
      if (hit && !vaultDismissed.includes(hit.value)) return hit;
    }
    return null;
  }, [messages, vaultDismissed]);
  const moveSentToVault = useCallback(async () => {
    const candidate = sentVaultCandidate;
    if (!candidate || sentVaultBusy) return;
    setSentVaultBusy(true);
    setSentVaultError(null);
    try {
      const res = await fetch('/api/v1/secure-vault/redact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: candidate.kind, value: candidate.value }),
      });
      const data = (await res.json().catch(() => ({}))) as { mark?: string; error?: string };
      if (!res.ok || !data.mark) {
        setSentVaultError(res.status === 503 ? 'הכספת לא זמינה כרגע. נסה שוב מאוחר יותר.' : 'לא הצלחנו להעביר. נסה שוב.');
        return;
      }
      const mark = data.mark;
      // same replacement on screen as in the database
      setMessages((prev) =>
        prev.map((m) => {
          const parts = (m as { parts?: Array<{ type: string; text?: string }> }).parts;
          if (!parts?.some((pt) => pt.type === 'text' && pt.text?.includes(candidate.value))) return m;
          return { ...m, parts: parts.map((pt) => (pt.type === 'text' && pt.text ? { ...pt, text: pt.text.split(candidate.value).join(mark) } : pt)) } as typeof m;
        })
      );
      setVaultDismissed((d) => [...d, candidate.value]);
    } catch {
      setSentVaultError('לא הצלחנו להעביר. נסה שוב.');
    } finally {
      setSentVaultBusy(false);
    }
  }, [sentVaultCandidate, sentVaultBusy, setMessages]);

  const sendQuickReply = useCallback(
    (text: string) => {
      if (!text.trim() || isSessionClosed) return;
      markChatSendStarted(sessionIdRef.current);
      beginOutgoingTickChoreography();
      sendMessage({ text }, { body: buildOutgoingChatBody() });
      clearHintsAfterSend();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sendMessage, buildOutgoingChatBody, beginOutgoingTickChoreography, isSessionClosed]
  );

  const pendingRecallTool = useMemo(
    () => messagesHavePendingRecallTool(messages),
    [messages]
  );
  const streamingAssistantText = useMemo(() => {
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!lastAssistant) return '';
    return extractDisplayTextFromChatMessage(lastAssistant as ChatDisplayMessage);
  }, [messages]);
  const showMemorySearch =
    isLoading &&
    streamingAssistantText.length === 0 &&
    (pendingRecallTool || (memoryRecallWriterActive && isThinking));
  useEffect(() => {
    if (!isLoading) setMemoryRecallWriterActive(false);
  }, [isLoading]);

  useEffect(() => {
    if (!awaitingAssistantRecovery) return;
    if (isLoading) {
      setAwaitingAssistantRecovery(false);
    }
  }, [awaitingAssistantRecovery, isLoading]);

  useEffect(() => {
    if (!isLoading && !awaitingAssistantRecovery) {
      clearPendingChatReply();
      resumeAssistantAttemptedRef.current = false;
    }
  }, [isLoading, awaitingAssistantRecovery]);

  useEffect(() => {
    if (!awaitingAssistantRecovery || isLoading || panelView !== 'thread') return;
    const sid = sessionIdRef.current;
    if (!sid) return;

    let cancelled = false;
    const pending = readPendingChatReply();
    const startedAt = pending?.startedAt
      ? new Date(pending.startedAt).getTime()
      : Date.now();

    const poll = async () => {
      if (cancelled) return;
      // cost: never poll from a hidden tab, and give up after AWAITING_ASSISTANT_GIVE_UP_MS
      // (a stuck/abandoned session otherwise polled the API every 2.5s forever).
      if (Date.now() - startedAt > AWAITING_ASSISTANT_GIVE_UP_MS) {
        setAwaitingAssistantRecovery(false);
        clearPendingChatReply();
        return;
      }
      if (document.visibilityState !== 'visible') return;
      try {
        const { session, messages: turns, awaiting_assistant } =
          await fetchChatSessionMessages(sid);
        if (cancelled) return;
        setChatSession(session);
        if (!(awaiting_assistant ?? isAwaitingAssistantResponse(turns))) {
          setEmojiReactionsByUserMsgId({});
          setMessages(transcriptTurnsToUiMessages(turns));
          setAwaitingAssistantRecovery(false);
          clearPendingChatReply();
          return;
        }
        const elapsed = Date.now() - startedAt;
        if (
          elapsed >= AWAITING_ASSISTANT_RESUME_MS &&
          !resumeAssistantAttemptedRef.current
        ) {
          resumeAssistantAttemptedRef.current = true;
          const lastUser = [...turns].reverse().find((t) => t.role === 'user');
          if (lastUser?.content.trim()) {
            sendMessage(
              { text: lastUser.content },
              {
                body: {
                  user_id: userId,
                  session_id: sid,
                  resume_assistant: true,
                },
              }
            );
          }
        }
      } catch {
        /* */
      }
    };

    void poll();
    const id = window.setInterval(() => void poll(), AWAITING_ASSISTANT_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [awaitingAssistantRecovery, isLoading, panelView, sendMessage, setMessages, userId]);
  const isLongWait = isThinking && waitSeconds >= 15;
  useEffect(() => {
    if (!showLoading) {
      setWaitSeconds(0);
      return;
    }
    setWaitSeconds(0);
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setWaitSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [showLoading]);

  useEffect(() => {
    if (wasLoadingRef.current && !showLoading) {
      if (notifyWhenReady) {
        setHasBackgroundAnswer(true);
        setAnswerReadyToast(true);
        window.setTimeout(() => setAnswerReadyToast(false), 3200);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification('אלמוג סיים לענות', {
              body: 'התשובה שלך מוכנה בצ׳אט.',
              tag: 'almog-chat-ready',
            });
          } catch {
            /* התראה מקומית בלבד — לא שוברים את הצ׳אט אם הדפדפן חסם */
          }
        }
      }
      setNotifyWhenReady(false);
    }
    wasLoadingRef.current = showLoading;
  }, [showLoading, notifyWhenReady]);

  const continueInBackground = async () => {
    setNotifyWhenReady(true);
    setHasBackgroundAnswer(false);
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        /* הרשאה אופציונלית בלבד */
      }
    }
    setOpen(false);
  };

  if (!mounted) return null;

  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setHasBackgroundAnswer(false);
          setAnswerReadyToast(false);
          const px = Math.min(Math.round(window.innerHeight * 0.96), 960);
          setSheetHeight(`${px}px`);
        }
        if (!next) {
          setPanelView('inbox');
          setNotificationContext(null);
          notificationIdRef.current = null;
        }
      }}
      direction="bottom"
      shouldScaleBackground={false}
      repositionInputs={false}
    >
      {!profileOnboardingOpen ? (
        <Drawer.Trigger asChild>
          <motion.button
            type="button"
            aria-label="שיחה עם אלמוג"
            className="fixed z-190 flex h-13 w-13 items-center justify-center rounded-full text-on-dark shadow-lg md:h-14 md:w-14"
            style={{
              bottom: 'calc(7.25rem + env(safe-area-inset-bottom, 0px))',
              right: 'calc(1rem + env(safe-area-inset-right, 0px))',
              pointerEvents: fabHidden ? 'none' : undefined,
              background: 'linear-gradient(145deg, #047857, #10b981)',
              boxShadow: '0 10px 28px rgba(16,185,129,0.35)',
            }}
            animate={{ y: fabHidden ? 120 : 0, opacity: fabHidden ? 0 : 1 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            whileTap={{ scale: 0.94 }}
          >
            <MessageCircle className="h-7 w-7 md:h-8 md:w-8" strokeWidth={2} />
            {hasBackgroundAnswer ? (
              <span
                className="absolute -top-1 -inset-e-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-on-dark/70 bg-accent-300 px-1 text-xs font-black text-primary-950 shadow-lg"
                aria-label="תשובה חדשה מאלמוג"
              >
                1
              </span>
            ) : null}
          </motion.button>
        </Drawer.Trigger>
      ) : null}

      <Drawer.Portal container={overlayRoot ?? undefined}>
        <Drawer.Overlay data-nura-overlay="1" className="fixed inset-0 z-200 bg-ink-900/55" />
        <Drawer.Content
          dir="rtl"
          data-nura-overlay="1"
          className="almog-chat-surface fixed inset-x-0 bottom-0 z-210 mx-auto flex w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] outline-hidden"
          style={{
            height: sheetHeight,
            minHeight: sheetHeight,
            maxHeight: sheetHeight,
            border: '1px solid rgba(52,211,153,0.12)',
            background: 'linear-gradient(180deg, rgba(15,23,42,0.96), rgba(2,6,23,0.96))',
            boxShadow: '0 -24px 60px rgba(2,6,23,0.45)',
          }}
        >
          <Drawer.Title className="sr-only">שיחה עם אלמוג</Drawer.Title>
          <Drawer.Description className="sr-only">צ׳אט אישי עם המנטור אלמוג</Drawer.Description>

          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[28px] bg-transparent backdrop-blur-2xl">
            <ChatSessionClosingOverlay visible={isClosing} />
            <div
              className={`shrink-0 rounded-t-[28px] text-on-dark ${
                panelView === 'inbox'
                  ? 'relative overflow-hidden'
                  : 'relative overflow-hidden'
              }`}
            >
              {panelView === 'inbox' && (
                <>
                  {hasPhoto && bgUrl ? (
                    <img src={bgUrl} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" />
                  ) : null}
                  <div
                    className="absolute inset-0"
                    style={{
                      background: hasPhoto && bgUrl
                        ? 'linear-gradient(180deg, rgba(2,6,23,0.42) 0%, rgba(2,6,23,0.78) 55%, rgba(2,6,23,0.92) 100%)'
                        : 'linear-gradient(155deg, #034d3a 0%, #059669 35%, #0d9488 65%, #10b981 85%, #34d399 100%)',
                    }}
                    aria-hidden
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-0 h-2/3"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(246,242,233,0.22) 0%, rgba(246,242,233,0) 100%)',
                    }}
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute -inset-s-16 -top-16 h-56 w-56 rounded-full"
                    style={{ background: 'radial-gradient(circle, rgba(246,242,233,0.28), transparent 68%)' }}
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-8"
                    style={{
                      background: 'linear-gradient(180deg, transparent, #0f172a)',
                    }}
                  />
                </>
              )}
              {panelView === 'inbox' ? (
                <div className="relative pt-2 pb-1 flex justify-center">
                  <div className="w-10 h-1 rounded-full bg-background-card/40" />
                </div>
              ) : null}
              {panelView === 'inbox' ? (
                <div className="relative min-h-46 px-4 pb-6 pt-3 sm:min-h-50">
                  <button
                    type="button"
                    aria-label="סגור"
                    onClick={() => setOpen(false)}
                    className="absolute inset-e-3 top-2 z-10 rounded-lg p-2 hover:bg-background-card/10"
                  >
                    <X className="h-5 w-5" />
                  </button>
                  <div className="flex flex-col items-center text-center">
                    <div
                      className="rounded-full p-1.5"
                      style={{
                        background: 'linear-gradient(140deg, rgba(248,251,246,0.55), rgba(246,242,233,0.12))',
                        boxShadow: '0 10px 32px rgba(0,0,0,0.24)',
                      }}
                    >
                      <img
                        src={avatarSrc}
                        alt="אלמוג"
                        className="h-22 w-22 rounded-full object-cover ring-2 ring-on-dark/55 sm:h-24 sm:w-24"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                        }}
                      />
                    </div>
                    <p className="mt-4 text-lg font-bold text-primary-50/95">
                      {displayName ? (
                        <>
                          שלום {displayName} <span aria-hidden>👋</span>
                        </>
                      ) : (
                        <>
                          שלום <span aria-hidden>👋</span>
                        </>
                      )}
                    </p>
                    <h2 className="mt-1.5 text-[2rem] font-black leading-[1.05] tracking-tight text-on-dark drop-shadow-md sm:text-[2.125rem]">
                      שיחות עם אלמוג
                    </h2>
                    <p className="mt-2 text-[13px] text-primary-50/80">
                      {greeting.occasionGreeting ?? 'המנטור האישי שלך'}
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  className="relative flex items-center gap-2.5 px-3 pb-3.5 pt-2"
                  style={{
                    background: 'linear-gradient(160deg, #064e3b 0%, #047857 45%, #10b981 100%)',
                    boxShadow: '0 4px 20px rgba(6,78,59,0.28)',
                  }}
                >
                  <ThreadHeaderIconButton label="חזרה לרשימת שיחות" onClick={goToInbox}>
                    <ChevronRight className="h-5 w-5" />
                  </ThreadHeaderIconButton>

                  {/* RTL: אווטאר ראשון = ימין; שם + תגית צמודים משמאלו */}
                  <div className="flex shrink-0 items-center gap-2.5">
                    <div
                      className="shrink-0 rounded-full p-0.5"
                      style={{
                        background: 'linear-gradient(140deg, rgba(246,242,233,0.5), rgba(246,242,233,0.12))',
                        boxShadow: '0 4px 14px rgba(0,0,0,0.2)',
                      }}
                    >
                      <img
                        src={avatarSrc}
                        alt="אלמוג"
                        className="h-10 w-10 rounded-full object-cover ring-2 ring-on-dark/40"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                        }}
                      />
                    </div>
                    <div className="flex min-w-0 flex-col items-start">
                      <p className="text-[16px] font-black leading-none text-on-dark">אלמוג</p>
                      {chatSession?.title?.trim() ? (
                        <p className="mt-0.5 max-w-44 truncate text-xs font-medium text-primary-100/80">
                          <RetypingTitle text={chatSession.title.trim()} />
                        </p>
                      ) : (
                        <ThreadPresenceText
                          showLoading={showTypingUi}
                          online={online}
                          isSessionClosed={isSessionClosed}
                        />
                      )}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1" aria-hidden />

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!isSessionClosed && messages.length > 0 ? (
                      <ThreadHeaderIconButton
                        label="סיום שיחה"
                        disabled={sessionActionLoading || showLoading || isClosing}
                        onClick={() => void handleEndChatSession()}
                      >
                        {isClosing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <LogOut className="h-4 w-4" />
                        )}
                      </ThreadHeaderIconButton>
                    ) : null}
                    <ThreadHeaderIconButton
                      label="סגור"
                      onClick={() => {
                        if (!notifyWhenReady) stop();
                        setOpen(false);
                      }}
                    >
                      <X className="h-4 w-4" strokeWidth={2.5} />
                    </ThreadHeaderIconButton>
                  </div>
                </div>
              )}
            </div>

            {panelView === 'inbox' ? (
              <div className="min-h-0 flex-1 overflow-hidden">
              <ChatSessionInbox
                sessions={sessionList}
                loading={sessionsLoading}
                activeSessionId={sessionIdRef.current}
                onSelectSession={(s) => void openSessionThread(s)}
                onStartNewChat={() => void startNewChatSession()}
                onStartNewChatWithPrefill={(text) => void startNewChatSession(text)}
                startingNew={sessionActionLoading}
                firstName={displayName}
              />
              </div>
            ) : (
            <>
            <div
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-label="שיחה עם אלמוג"
              aria-busy={status === 'streaming'}
              className="relative min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 text-start"
              style={{
                WebkitOverflowScrolling: 'touch',
                background:
                  'linear-gradient(180deg, #0f172a 0%, #111827 45%, #0c1222 100%)',
              }}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 opacity-[0.04]"
                style={{
                  backgroundImage:
                    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Ccircle cx='2' cy='2' r='1' fill='%23fff'/%3E%3C/svg%3E\")",
                }}
              />
              <div className="relative space-y-3">
              {loadingThread && (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-primary-300/80" />
                </div>
              )}
              {!loadingThread && notificationContext && !quotedReply && (
                <div className="flex justify-end items-end gap-2">
                  <div
                    className="max-w-[88%] rounded-[20px] rounded-bl-md px-4 py-3 text-[15px] leading-relaxed text-on-dark shadow-lg"
                    style={{
                      background: 'linear-gradient(145deg, #059669 0%, #10b981 100%)',
                      border: '1px solid rgba(167,243,208,0.16)',
                      boxShadow: '0 8px 24px rgba(16,185,129,0.28)',
                    }}
                  >
                    <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-primary-100/90">
                      מאלמוג · התראה
                    </p>
                    <p className="whitespace-pre-wrap">{notificationContext.mentorMessage}</p>
                  </div>
                  <img
                    src={avatarSrc}
                    alt=""
                    aria-hidden
                    className="h-7 w-7 shrink-0 rounded-full object-cover ring-2 ring-primary-400/40"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                    }}
                  />
                </div>
              )}
              {messages.length === 0 && !notificationContext && !loadingThread && (
                <div className="flex flex-col items-center px-4 py-8 text-center">
                  <img
                    src={avatarSrc}
                    alt=""
                    aria-hidden
                    className="h-16 w-16 rounded-full object-cover ring-2 ring-primary-400/35"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                    }}
                  />
                  <p className="mt-4 text-[15px] font-bold text-ink-200">אני כאן איתך</p>
                  <p className="mt-1.5 max-w-[16rem] text-[13px] leading-relaxed text-ink-400">
                    כתוב מה עובר עליך — ונבנה יחד צעד קטן, בקצב שלך.
                  </p>
                </div>
              )}
              {messages.length === 0 && notificationContext && (
                <p className="text-center text-xs text-ink-400">כתוב את תשובתך למטה — אלמוג ימשיך משם</p>
              )}

              {error && isPlanLimitError(error) && <BillingLimitNotice error={error} />}
              {error && !isPlanLimitError(error) && (
                <div
                  className="relative overflow-hidden rounded-[22px] px-3.5 py-3 text-right"
                  role="alert"
                  style={{
                    background:
                      'linear-gradient(165deg, rgba(254,226,226,0.22) 0%, rgba(127,29,29,0.42) 48%, rgba(69,10,10,0.38) 100%)',
                    border: '1px solid rgba(207,208,214,0.45)',
                    boxShadow:
                      'inset 0 1px 0 rgba(232,232,237,0.35), 0 14px 36px rgba(127,29,29,0.28)',
                    backdropFilter: 'blur(22px)',
                    WebkitBackdropFilter: 'blur(22px)',
                  }}
                >
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-0 h-1/2"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(254,226,226,0.28) 0%, rgba(254,226,226,0) 100%)',
                    }}
                  />
                  <p className="relative text-[13px] font-semibold leading-relaxed text-coral-50">
                    {error.message?.includes('session_closed')
                      ? 'השיחה נסגרה. אפשר לפתוח מחדש או להתחיל שיחה חדשה.'
                      : error.message && /[\u0590-\u05FF]/.test(error.message)
                        ? error.message
                        : 'לא הצלחנו לשלוח את ההודעה. אפשר לנסות שוב בעוד רגע.'}
                  </p>
                </div>
              )}
              {answerReadyToast && (
                <p className="text-center text-xs font-semibold text-primary-300/90">התשובה מוכנה</p>
              )}

              {messages.map((msg, i) => {
                const isUser = msg.role === 'user';
                const displayMsg = msg as ChatDisplayMessage;
                const text = getMessageText(displayMsg);
                if (!text && !isUser) return null;
                const showQuote =
                  isUser &&
                  i === 0 &&
                  quotedReply != null &&
                  text.trim() === quotedReply.userReply.trim();
                const metaReaction = (
                  msg as { metadata?: { emojiReaction?: MentorEmojiReaction } }
                ).metadata?.emojiReaction;
                const userReaction =
                  isUser && msg.id
                    ? msg.id in emojiReactionsByUserMsgId
                      ? emojiReactionsByUserMsgId[msg.id] ?? null
                      : metaReaction ?? null
                    : null;
                const msgKey = msg.id ?? `${i}-${text.slice(0, 16)}`;
                const replyQuote = isUser
                  ? null
                  : resolveReplyQuote(messages as Parameters<typeof resolveReplyQuote>[0], i, extractReplyQuoteIndexFromChatMessage(displayMsg));
                const quoteTarget = replyQuote?.targetIndex != null ? messages[replyQuote.targetIndex] : null;
                const quoteTargetText = quoteTarget ? getMessageText(quoteTarget as ChatDisplayMessage) : null;
                const quoteDeleted = Boolean(replyQuote?.deleted || (quoteTargetText != null && isRedactedContent(quoteTargetText)));
                const quoteTargetKey = quoteTarget ? quoteTarget.id ?? `${replyQuote!.targetIndex}-${(quoteTargetText ?? '').slice(0, 16)}` : null;
                const keyOf = (k: number) => {
                  const m = messages[k]!;
                  return m.id ?? `${k}-${getMessageText(m as ChatDisplayMessage).slice(0, 16)}`;
                };
                // Multi-bubble (live stream: split marker; history: already separate rows).
                const rawAssistant = isUser ? '' : extractRawTextFromChatMessage(displayMsg);
                const liveBubbles = isUser ? [] : splitAssistantBubbles(rawAssistant, messages.slice(0, i) as Parameters<typeof splitAssistantBubbles>[1]);
                const isStreamingThis = !isUser && i === messages.length - 1 && status === 'streaming';
                const pendingNextBubble = isStreamingThis && liveBubbles.length > 0 && hasPendingBubble(rawAssistant);
                const multi = liveBubbles.length > 1 || pendingNextBubble;
                const assistantDbId = (msg as { metadata?: { dbId?: string } }).metadata?.dbId;
                /** back index = position from the end among stored assistant rows (bubbles count as rows) */
                const assistantBackOf = (bubbleIdx: number, bubbleCount: number) => {
                  let back = bubbleCount - bubbleIdx;
                  for (let k = i + 1; k < messages.length; k += 1) {
                    if (messages[k]!.role !== 'assistant') continue;
                    back += Math.max(1, splitAssistantBubbles(extractRawTextFromChatMessage(messages[k] as ChatDisplayMessage)).length);
                  }
                  return back;
                };
                const quoteThis = (bubbleIdx: number, bubbleCount: number, bubbleText: string) =>
                  setUserQuote({
                    key: msgKey,
                    text: bubbleText.replace(/\s+/g, ' ').trim().slice(0, 140),
                    ...(assistantDbId && bubbleCount === 1 ? { dbId: assistantDbId } : { back: assistantBackOf(bubbleIdx, bubbleCount) }),
                  });
                // User-side quote shown on the user's bubble.
                const userReplyToId = isUser ? (msg as { metadata?: { replyToId?: string } }).metadata?.replyToId : undefined;
                const userQuoteIdx = userReplyToId
                  ? messages.findIndex((x, k) => k < i && x.role === 'assistant' && (x as { metadata?: { dbId?: string } }).metadata?.dbId === userReplyToId)
                  : -1;
                const userSideQuote = isUser
                  ? sentUserQuotes[i] ??
                    (userReplyToId
                      ? userQuoteIdx === -1
                        ? { key: '', text: '' }
                        : { key: keyOf(userQuoteIdx), text: getMessageText(messages[userQuoteIdx] as ChatDisplayMessage) }
                      : null)
                  : null;
                return (
                  <div
                    key={msgKey}
                    id={`nw-msg-${msgKey}`}
                    className={`flex rounded-[22px] transition-[background-color,box-shadow] duration-700 motion-reduce:transition-none ${quoteFlashKey === msgKey ? 'bg-accent-300/15 shadow-[0_0_0_6px_rgba(252,211,77,0.15)]' : ''} ${isUser ? 'justify-start nw-chat-send' : 'justify-end items-end gap-2 nw-chat-receive'}`}
                  >
                    {isUser && isRedactedContent(text) ? (
                      <DeletedMessageBubble text={text} time={formatHebrewTime(getMessageCreatedAt(msg))} />
                    ) : isUser ? (
                      <div
                        className={`relative max-w-[82%] ${userReaction ? 'mb-3' : ''}`}
                      >
                        <div
                          className="rounded-[20px] rounded-ss-md px-3.5 py-2.5 text-[14px] leading-relaxed text-ink-100"
                          style={{
                            background:
                              'linear-gradient(145deg, rgba(51,65,85,0.92), rgba(30,41,59,0.88))',
                            border: '1px solid rgba(148,163,184,0.10)',
                            boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
                          }}
                        >
                          {showQuote && quotedReply && (
                            <WhatsAppQuote author="אלמוג" text={quotedReply.mentorMessage} />
                          )}
                          {userSideQuote ? (
                            <ReplyQuoteBubble
                              author="אלמוג"
                              testId="user-reply-quote"
                              text={userSideQuote.text || null}
                              deleted={!userSideQuote.text}
                              onJump={userSideQuote.key ? () => jumpToQuoted(userSideQuote.key) : undefined}
                            />
                          ) : null}
                          <p className="whitespace-pre-wrap">{text}</p>
                          <div className="mt-1.5 flex items-center justify-end gap-1 text-xs text-ink-400">
                            <span>{formatHebrewTime(getMessageCreatedAt(msg))}</span>
                            <MessageTicks
                              state={resolveUserMessageTickStage({
                                index: i,
                                messages,
                                inFlight: messageInFlight,
                                choreographyStage: tickStage,
                                offline: !online,
                              })}
                            />
                          </div>
                        </div>
                        {userReaction ? (
                          <div className="pointer-events-auto absolute -bottom-2.5 inset-s-2 z-10">
                            <MentorEmojiReactionBadge reaction={userReaction} />
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <>
                        {multi ? (
                          <div className="flex max-w-[82%] flex-col items-end gap-1.5" data-testid="almog-bubble-group">
                            {liveBubbles.map((b, bi) => {
                              const bText = displayTextFromRawSegment(b.raw);
                              if (!bText) return null;
                              const tIdx = b.quoteN != null ? resolveReplyQuoteTurnIndex(messages.slice(0, i) as Parameters<typeof resolveReplyQuoteTurnIndex>[0], b.quoteN) : null;
                              const tText = tIdx != null ? getMessageText(messages[tIdx] as ChatDisplayMessage) : null;
                              const tDeleted = tText != null && isRedactedContent(tText);
                              const isLastBubble = bi === liveBubbles.length - 1 && !pendingNextBubble;
                              return (
                                <motion.div
                                  key={bi}
                                  initial={bi > 0 ? { opacity: 0, y: 6 } : false}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{ duration: 0.22, ease: 'easeOut' as const }}
                                  className="w-full"
                                >
                                  <QuoteSwipe disabled={isStreamingThis} onQuote={() => quoteThis(bi, liveBubbles.length, bText)}>
                                    <div
                                      className={`rounded-[20px] ${isLastBubble ? 'rounded-ee-md' : ''} px-3.5 py-2.5 text-[14px] leading-relaxed text-on-dark`}
                                      style={{
                                        background: 'linear-gradient(145deg, #047857 0%, #059669 55%, #10b981 100%)',
                                        border: '1px solid rgba(167,243,208,0.16)',
                                        boxShadow: '0 8px 22px rgba(16,185,129,0.28)',
                                      }}
                                    >
                                      {tIdx != null ? (
                                        <ReplyQuoteBubble
                                          text={tDeleted ? null : tText}
                                          deleted={tDeleted}
                                          onJump={() => jumpToQuoted(keyOf(tIdx))}
                                        />
                                      ) : null}
                                      {renderAlmogMessage(bText)}
                                      {isLastBubble ? (
                                        <div className="mt-1.5 flex items-center text-xs text-primary-50/75">
                                          {formatHebrewTime(getMessageCreatedAt(msg))}
                                        </div>
                                      ) : null}
                                    </div>
                                  </QuoteSwipe>
                                </motion.div>
                              );
                            })}
                            {pendingNextBubble ? (
                              <div
                                data-testid="almog-next-bubble-typing"
                                className="rounded-[20px] rounded-ee-md px-3 py-2"
                                style={{ background: 'linear-gradient(145deg, rgba(4,120,87,0.75), rgba(16,185,129,0.6))', border: '1px solid rgba(167,243,208,0.16)' }}
                              >
                                <AlmogChatTypingDots />
                              </div>
                            ) : null}
                          </div>
                        ) : (
                        <QuoteSwipe disabled={isStreamingThis} onQuote={() => quoteThis(0, 1, text)}>
                        <div
                          className="rounded-[20px] rounded-ee-md px-3.5 py-2.5 text-[14px] leading-relaxed text-on-dark"
                          style={{
                            background: 'linear-gradient(145deg, #047857 0%, #059669 55%, #10b981 100%)',
                            border: '1px solid rgba(167,243,208,0.16)',
                            boxShadow: '0 8px 22px rgba(16,185,129,0.28)',
                          }}
                        >
                          {replyQuote ? (
                            <ReplyQuoteBubble
                              text={quoteDeleted ? null : quoteTargetText}
                              deleted={quoteDeleted}
                              onJump={quoteTargetKey ? () => jumpToQuoted(quoteTargetKey) : undefined}
                            />
                          ) : null}
                          {renderAlmogMessage(text)}
                          <div className="mt-1.5 flex items-center text-xs text-primary-50/75">
                            {(msg as { metadata?: { edited?: boolean } }).metadata?.edited ? <EditedBadge /> : null}
                            {formatHebrewTime(getMessageCreatedAt(msg))}
                          </div>
                        </div>
                        </QuoteSwipe>
                        )}
                        <img
                          src={avatarSrc}
                          alt=""
                          aria-hidden
                          className="mb-0.5 h-7 w-7 shrink-0 rounded-full object-cover ring-2 ring-primary-500/35"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                          }}
                        />
                      </>
                    )}
                  </div>
                );
              })}
              {latestChatUi && !crisisInConversation && !isLoading && !isSessionClosed && !isClosing ? (
                <AlmogChatUiBlock
                  key={latestChatUi.key}
                  ui={latestChatUi.ui}
                  getSessionId={() => sessionIdRef.current}
                  onSend={sendQuickReply}
                />
              ) : null}
              {pendingConsentAction && !isLoading ? (
                <ConsentChatButton action={pendingConsentAction} onOpen={() => setPendingConsentAction(null)} />
              ) : null}
              {crisisInConversation ? <CrisisResourcesCard /> : null}

              <MemorySearchIndicator visible={showMemorySearch} />

              {showTypingUi && !showMemorySearch && (
                <div className="flex justify-end items-end gap-2">
                  <div
                    className="max-w-[80%] rounded-[20px] rounded-ee-md px-3.5 py-2.5 text-[14px] text-on-dark"
                    style={{
                      background: 'linear-gradient(145deg, rgba(51,65,85,0.85), rgba(30,41,59,0.8))',
                      border: '1px solid rgba(148,163,184,0.10)',
                    }}
                  >
                    <div className="inline-flex items-center gap-2">
                      <AlmogChatTypingDots />
                    </div>
                    {isLongWait ? (
                      <div className="mt-2 border-t border-ink-400/10 pt-2 text-xs leading-relaxed text-ink-300">
                        <p>לפעמים תשובה טובה לוקחת עוד קצת.</p>
                        {!notifyWhenReady ? (
                          <button
                            type="button"
                            onClick={continueInBackground}
                            className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary-200 hover:text-primary-100"
                          >
                            <BellRing className="h-3 w-3" />
                            עדכן אותי כשמוכן
                          </button>
                        ) : (
                          <p className="mt-1.5 inline-flex items-center gap-1 text-primary-200">
                            <BellRing className="h-3 w-3" />
                            אעדכן כשמוכן
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>
                  <img
                    src={avatarSrc}
                    alt=""
                    aria-hidden
                    className="mb-0.5 h-7 w-7 shrink-0 rounded-full object-cover ring-2 ring-primary-500/35"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = ALMOG_AVATAR_FALLBACK;
                    }}
                  />
                </div>
              )}

              <div ref={bottomRef} />
              </div>
            </div>

            <div
              className="shrink-0 border-t border-primary-400/10 bg-[#0c1222]/95 px-3 pt-2 backdrop-blur-md"
              style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}
            >
              {isSessionClosed && (
                <div className="mb-2 space-y-2">
                  <p className="flex items-center justify-center gap-1.5 text-center text-xs font-medium text-ink-400">
                    <Lock className="h-3 w-3" aria-hidden />
                    {closeReasonLabel(chatSession?.close_reason)}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSummaryExpanded((value) => !value)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-primary-400/25 bg-primary-500/10 px-3 py-2 text-[12px] font-semibold text-primary-50/95 backdrop-blur-md transition hover:bg-primary-500/15"
                    style={{ boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.08)' }}
                    aria-expanded={summaryExpanded}
                  >
                    <span>סיכום השיחה</span>
                    {summaryExpanded ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-primary-200/80" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-primary-200/80" />
                    )}
                  </button>
                  {summaryExpanded && (
                    <div
                      className="rounded-xl border border-primary-400/20 px-3 py-2.5 text-[13px] leading-relaxed text-primary-50/95 backdrop-blur-md"
                      style={{ boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.06)' }}
                    >
                      <p className="whitespace-pre-wrap">{chatSession?.summary ?? 'אין סיכום זמין.'}</p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={sessionActionLoading}
                      onClick={() => void handleReopenChatSession()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary-300/15 bg-background-card/10 px-3 py-2 text-xs font-bold text-on-dark backdrop-blur-md transition hover:bg-background-card/15 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      פתיחה מחדש
                    </button>
                    <button
                      type="button"
                      disabled={sessionActionLoading}
                      onClick={() => void startNewChatSession()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary-400/35 bg-primary-500/20 px-3 py-2 text-xs font-bold text-primary-50 backdrop-blur-md transition hover:bg-primary-500/30 disabled:opacity-50"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      שיחה חדשה
                    </button>
                  </div>
                </div>
              )}
              {messages.length === 0 && !notificationContext && !isSessionClosed && (
                <div className="mb-2.5 flex flex-wrap justify-end gap-2">
                  {MICRO_WIN_QUICK_STARTERS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={showLoading || isSessionClosed || isClosing}
                      onClick={async () => {
                        if (chip.markWaterHabit) {
                          await postMicroWinHabit();
                        }
                        markChatSendStarted(sessionIdRef.current);
                        beginOutgoingTickChoreography();
                        sendMessage(
                          { text: chip.text },
                          {
                            body: {
                              user_id: userId,
                              session_id: sessionIdRef.current ?? undefined,
                            },
                          }
                        );
                      }}
                      className="rounded-full border border-primary-400/25 bg-primary-500/10 px-3 py-1.5 text-xs font-semibold text-primary-100 transition active:scale-[0.97] disabled:opacity-50"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
              {!isSessionClosed && !isClosing ? (
                <AiChatPrivacyNotice variant="dark" className="mb-2 px-0.5" />
              ) : null}
              {vaultCandidate && !vaultOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    const next = input.split(vaultCandidate.value).join('').replace(/\s{2,}/g, ' ').trim();
                    setInput(next);
                    writeChatInputDraft(sessionIdRef.current, next);
                    openVault(vaultCandidate.kind, vaultCandidate.value);
                  }}
                  className="mb-2 flex w-full items-center gap-2 rounded-2xl border border-primary-300/40 bg-primary-900/40 px-3 py-2 text-start text-[12.5px] font-semibold text-primary-100"
                >
                  <Lock className="h-4 w-4 shrink-0" />
                  נראה שזה {VAULT_KIND_LABEL[vaultCandidate.kind]}. כדאי לשמור בכספת המאובטחת במקום לשלוח בצ׳אט — לחץ להעברה
                </button>
              ) : null}
              {sentVaultCandidate && !vaultCandidate && !vaultOpen ? (
                <div className="mb-2 rounded-2xl border border-primary-300/40 bg-primary-900/40 px-3 py-2 text-[12.5px] text-primary-100">
                  <div className="flex items-start gap-2 font-semibold">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>שלחת בצ׳אט {VAULT_KIND_LABEL[sentVaultCandidate.kind]}. אפשר להעביר אותו לכספת המאובטחת ולמחוק אותו מכל השיחות והזיכרון.</span>
                  </div>
                  {sentVaultError ? <p className="mt-1 text-[12px] text-primary-50" role="alert">{sentVaultError}</p> : null}
                  <div className="mt-1.5 flex gap-2">
                    <button
                      type="button"
                      disabled={sentVaultBusy}
                      onClick={() => {
                        moveSentToVault().catch(() => undefined);
                      }}
                      className="min-h-[44px] rounded-xl bg-primary-500 px-3 font-semibold text-primary-950 disabled:opacity-60"
                    >
                      {sentVaultBusy ? 'מעביר…' : 'להעביר לכספת ולמחוק'}
                    </button>
                    <button
                      type="button"
                      disabled={sentVaultBusy}
                      onClick={() => setVaultDismissed((d) => [...d, sentVaultCandidate.value])}
                      className="min-h-[44px] rounded-xl px-3 text-primary-100 underline-offset-2 hover:underline"
                    >
                      לא עכשיו
                    </button>
                  </div>
                </div>
              ) : null}
              {vaultOpen && !isSessionClosed && !isClosing ? (
                <SecureVaultBox
                  key={vaultPreset.n}
                  initialKind={vaultPreset.kind}
                  initialValue={vaultPreset.value}
                  onClose={() => setVaultOpen(false)}
                  onSaved={(notice) => {
                    sendQuickReply(notice);
                    setTimeout(() => setVaultOpen(false), 2200);
                  }}
                />
              ) : null}
              {userQuote ? (
                <ComposerQuotePreview text={userQuote.text} onCancel={() => setUserQuote(null)} />
              ) : null}
              <form
                className="flex items-end gap-2 rounded-2xl border border-primary-400/15 bg-background-card/6 p-2 shadow-[inset_0_1px_0_rgba(246,242,233,0.06)]"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = input.trim();
                    if (!text || showLoading || isSessionClosed || isClosing) return;
                    const replyNotificationId = notificationIdRef.current;
                    markChatSendStarted(sessionIdRef.current);
                    beginOutgoingTickChoreography();
                    sendMessage(
                      { text },
                      {
                        body: buildOutgoingChatBody(),
                      }
                    );
                    clearHintsAfterSend();
                    setInput('');
                    clearChatInputDraft(sessionIdRef.current);
                    if (replyNotificationId) {
                      setNotificationContext(null);
                      notificationIdRef.current = null;
                    }
                  }}
                >
                  <button
                    type="button"
                    onClick={() => (vaultOpen ? setVaultOpen(false) : openVault())}
                    disabled={isSessionClosed || isClosing}
                    aria-label="כספת מאובטחת לפרט רגיש"
                    aria-expanded={vaultOpen}
                    title="כספת מאובטחת"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-primary-200 transition hover:bg-primary-400/10 active:scale-95 disabled:opacity-40"
                  >
                    <Lock className="h-4 w-4" />
                  </button>
                  <textarea
                    dir="rtl"
                    rows={1}
                    aria-label="הודעה לאלמוג"
                    maxLength={4000}
                    enterKeyHint="send"
                    value={input}
                    onChange={(e) => {
                      const next = e.target.value;
                      setInput(next);
                      writeChatInputDraft(sessionIdRef.current, next);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
                      }
                    }}
                    disabled={showLoading || isSessionClosed || isClosing}
                    placeholder={
                      isSessionClosed
                        ? 'השיחה נסגרה — פתח מחדש או התחל שיחה חדשה'
                        : notificationContext
                          ? 'ענה לאלמוג על מה ששאל...'
                          : 'כתוב לי מה עובר עליך...'
                    }
                    className="max-h-24 min-h-[44px] flex-1 resize-none rounded-xl border-0 bg-transparent px-3 py-2 text-[16px] leading-snug text-start text-on-dark outline-hidden focus-visible:ring-2 focus-visible:ring-accent-300 placeholder:text-on-dark/60 disabled:opacity-60"
                  />
                  {isLoading && (
                    <>
                      {isLongWait ? (
                        <button
                          type="button"
                          onClick={continueInBackground}
                          className="min-h-11 shrink-0 rounded-xl px-3 py-2 text-xs font-bold text-accent-100 hover:bg-accent-300/10"
                        >
                          רקע
                        </button>
                      ) : null}
                      <button type="button" onClick={stop} className="min-h-11 shrink-0 rounded-xl px-3 py-2 text-xs font-bold text-on-dark hover:bg-background-card/10">
                        עצור
                      </button>
                    </>
                  )}
                  <button
                    type="submit"
                    disabled={showLoading || isSessionClosed || isClosing}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-on-dark shadow-lg transition active:scale-95 disabled:opacity-40"
                    style={{
                      background: 'linear-gradient(145deg, #047857, #10b981)',
                      boxShadow: '0 6px 18px rgba(16,185,129,0.35)',
                    }}
                    aria-label="שלח"
                  >
                    {showLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </form>
            </div>
            </>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
