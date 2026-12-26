'use client';

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { Play, CheckCircle2, ArrowLeft } from 'lucide-react';
import { useRouter, usePathname } from 'next/navigation';
import {
  getBunnyHlsSourceFromFields,
  resolveBunnyStreamEmbedId,
} from '../../lib/journey/bunny-pull';
import { HlsVideoGate } from './HlsVideoGate';
import { FullscreenVideoPlayer } from './FullscreenVideoPlayer';
import type { ImmersiveAttentionStop } from '../../lib/journey/immersiveAttentionStops';
import { lessonGenderCopy } from '../../lib/journey/lesson-gender-copy';
import { useScreenWakeLock } from '../../lib/journey/use-screen-wake-lock';

interface VideoSectionProps {
  provider: string | null;
  externalId: string | null;
  externalUrl: string | null;
  title: string;
  immersiveAttentionStops?: ImmersiveAttentionStop[];
  onComplete: () => void;
  isWatched: boolean;
  onResetVideoWatch?: () => void;
  canResetVideoWatch?: boolean;
  videoResetNote?: string;
  /** Bottom edge of step chrome (header + progress) in viewport px — immersive video starts here */
  immersiveViewportTopPx?: number | null;
  /** מדווח כשנגן וידאו פעיל (לצורך הנמכת מוזיקת רקע). */
  onPlaybackChange?: (active: boolean) => void;
  /** מדווח פעם אחת בכל *תחילת* ניגון (כולל replay) — לחישוב עלות Bunny. */
  onViewStart?: () => void;
  gender?: 'male' | 'female' | null;
}

function getEmbedUrl(
  provider: string | null,
  externalId: string | null,
  externalUrl: string | null,
  opts?: { autoplay?: boolean; bunnyCompact?: boolean }
): string | null {
  if (!provider) return null;
  const ap = opts?.autoplay !== false;
  switch (provider) {
    case 'heygen':
      return externalId ? `https://app.heygen.com/share/${externalId}` : null;
    case 'bunny':
      return null;
    case 'youtube':
      return externalId
        ? `https://www.youtube.com/embed/${externalId}?rel=0${ap ? '&autoplay=1' : ''}`
        : null;
    case 'vimeo':
      return externalId
        ? `https://player.vimeo.com/video/${externalId}${ap ? '?autoplay=1' : ''}`
        : null;
    case 'custom':
      return externalUrl ?? null;
    default:
      return null;
  }
}

function bunnyIframeUrl(embedId: string, opts?: { autoplay?: boolean; bunnyCompact?: boolean }): string {
  const ap = opts?.autoplay !== false;
  const compact = opts?.bunnyCompact ? 'true' : 'false';
  return `https://iframe.mediadelivery.net/embed/${embedId}?autoplay=${ap}&muted=${ap}&preload=true&responsive=true&playsinline=true&compactControls=${compact}&rememberPosition=false`;
}

export function VideoSection({
  provider,
  externalId,
  externalUrl,
  title,
  immersiveAttentionStops,
  onComplete,
  isWatched,
  onResetVideoWatch,
  canResetVideoWatch = false,
  videoResetNote,
  immersiveViewportTopPx,
  onPlaybackChange,
  onViewStart,
  gender = null,
}: VideoSectionProps) {
  const copy = lessonGenderCopy(gender);
  const router = useRouter();
  const pathname = usePathname();
  const [inlineLoaded, setInlineLoaded] = useState(false);

  const providerKey = (provider ?? '').trim().toLowerCase();
  const isBunnyProvider = providerKey === 'bunny';

  const bunnyHlsCandidate = isBunnyProvider ? getBunnyHlsSourceFromFields(externalId, externalUrl) : null;
  const bunnyEmbedId = isBunnyProvider ? resolveBunnyStreamEmbedId(externalId, externalUrl) : null;
  const bunnyHlsSrc = bunnyHlsCandidate;

  /** כשה-HLS נכשל (CORS/403), עוברים אוטומטית ל-embed iframe */
  const [hlsFailed, setHlsFailed] = useState(false);

  const isBunnyHls = isBunnyProvider && !!bunnyHlsSrc && !hlsFailed;
  const isBunnyIframe = isBunnyProvider && !isBunnyHls && !!bunnyEmbedId;

  // Fullscreen immersive mode lifecycle
  const [immersiveOpen, setImmersiveOpen] = useState(false);
  const [immersiveReady, setImmersiveReady] = useState(false);
  const [immersiveFinished, setImmersiveFinished] = useState(false);
  const [inlinePlaying, setInlinePlaying] = useState(false);
  /** מגדילים בכל הפעלה מחדש — remount נקי לנגן (מסך מלא / HLS / iframe) */
  const [playerEpoch, setPlayerEpoch] = useState(0);

  const baseEmbed = getEmbedUrl(providerKey || null, externalId, externalUrl, { autoplay: false, bunnyCompact: false });
  const isPlaceholder =
    externalId === 'PLACEHOLDER_HEYGEN_VIDEO_ID' ||
    (isBunnyProvider ? !bunnyHlsSrc && !bunnyEmbedId : !baseEmbed);
  const inlineIframeSrc = isBunnyIframe && bunnyEmbedId
    ? bunnyIframeUrl(bunnyEmbedId, { autoplay: inlinePlaying, bunnyCompact: false })
    : null;

  const [debugVideoOverlay, setDebugVideoOverlay] = useState(false);
  const [immersiveLogicBranch, setImmersiveLogicBranch] = useState<string>('');

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    setDebugVideoOverlay(new URLSearchParams(window.location.search).get('debugVideo') === '1');
  }, [pathname]);

  useEffect(() => {
    const row = {
      providerRaw: provider ?? 'NULL',
      providerKey: providerKey || 'NULL',
      externalId: externalId || 'NULL',
      externalUrl: externalUrl || 'NULL',
      bunnyEmbedId: bunnyEmbedId || 'NULL',
      bunnyHlsSrc: bunnyHlsSrc || 'NULL',
      isPlaceholder,
      immersiveReady,
      immersiveOpen,
      immersiveFinished,
    };
    if (typeof window !== 'undefined') {
      (window as Window & { __nurawellVideoSectionDebug?: typeof row }).__nurawellVideoSectionDebug = row;
    }
    if (process.env.NODE_ENV !== 'production') {
      console.warn('[NuraWell][VideoSection]', row);
    }
  }, [
    provider,
    providerKey,
    externalId,
    externalUrl,
    bunnyEmbedId,
    bunnyHlsSrc,
    isPlaceholder,
    immersiveReady,
    immersiveOpen,
    immersiveFinished,
  ]);

  useEffect(() => {
    setImmersiveReady(true);
  }, []);

  useEffect(() => {
    let branch:
      | 'open_immersive'
      | 'not_bunny_or_placeholder'
      | 'bunny_no_embed'
      | 'bunny_placeholder'
      | 'skip_already_watched' = 'not_bunny_or_placeholder';
    // First viewing only: skip immersive if this step's video was already marked watched (replay resets it)
    if (isWatched && isBunnyProvider && bunnyEmbedId && !isPlaceholder) {
      branch = 'skip_already_watched';
      setImmersiveOpen(false);
      setImmersiveFinished(true);
      setInlinePlaying(false);
    } else if (!isPlaceholder && isBunnyProvider && bunnyEmbedId) {
      branch = 'open_immersive';
      setImmersiveOpen(true);
      setImmersiveFinished(false);
    } else {
      setImmersiveOpen(false);
      if (isBunnyProvider && isPlaceholder) {
        branch = 'bunny_placeholder';
      } else if (isBunnyProvider && !isPlaceholder && !bunnyEmbedId) {
        branch = 'bunny_no_embed';
        setImmersiveFinished(true);
      }
    }
    setImmersiveLogicBranch(branch);
  }, [isPlaceholder, isBunnyProvider, bunnyEmbedId, pathname, providerKey, bunnyHlsSrc, isWatched]);

  const handleImmersiveEnded = useCallback(() => {
    setImmersiveOpen(false);
    setImmersiveFinished(true);
    setInlinePlaying(false);
    // Close the video stage and advance into quiz / game / tasks
    onComplete();
  }, [onComplete]);

  const handleImmersiveFallback = useCallback(() => {
    setImmersiveOpen(false);
    setImmersiveFinished(true);
    // HLS נכשל גם במסך מלא — עוברים ל-iframe embed במקום לנסות HLS שוב
    setHlsFailed(true);
    setInlinePlaying(true);
  }, []);

  const handleImmersiveExit = useCallback(() => {
    setImmersiveOpen(false);
    router.push('/journey');
  }, [router]);

  /** צפייה חוזרת — Bunny עם embed: מסך מלא (כמו בפעם הראשונה); אחרת inline */
  const handleStartPlayback = useCallback(() => {
    setPlayerEpoch((n) => n + 1);
    setHlsFailed(false);
    setInlineLoaded(false);
    if (isBunnyProvider && bunnyEmbedId && !isPlaceholder) {
      setInlinePlaying(false);
      setImmersiveFinished(false);
      setImmersiveOpen(true);
      return;
    }
    setInlinePlaying(true);
  }, [isBunnyProvider, bunnyEmbedId, isPlaceholder]);

  const showBunnyReplayGate = (isBunnyIframe || isBunnyHls) && !inlinePlaying && !immersiveOpen;
  const showNonBunnyIframe = !isPlaceholder && !isBunnyHls && !isBunnyIframe && !!baseEmbed;
  const showInlineIframe = !isPlaceholder && isBunnyIframe && inlinePlaying && !!inlineIframeSrc;
  const showBunnyHls = !isPlaceholder && isBunnyHls && inlinePlaying;
  /** חוסם inline רק כשמסך מלא פעיל — לא כשהנגן נכשל או לפני mount */
  const shouldBlockInlineUntilImmersiveEnds = immersiveOpen;

  const willRenderFullscreen = immersiveReady && immersiveOpen && !!bunnyEmbedId;

  // נגן וידאו פעיל = מסך מלא פתוח / ניגון inline / iframe חיצוני / HLS פעיל
  const videoEngaged =
    immersiveOpen || inlinePlaying || showNonBunnyIframe || showBunnyHls;

  useScreenWakeLock(videoEngaged);

  useEffect(() => {
    onPlaybackChange?.(videoEngaged);
  }, [videoEngaged, onPlaybackChange]);

  // 🎬 רישום אירוע צפייה — פעם אחת בכל מעבר false→true של ניגון פעיל.
  // כך כל הפעלה (כולל replay) נספרת כצפייה אחת לחישוב עלות Bunny.
  const prevEngagedRef = useRef(false);
  useEffect(() => {
    if (videoEngaged && !prevEngagedRef.current) {
      onViewStart?.();
    }
    prevEngagedRef.current = videoEngaged;
  }, [videoEngaged, onViewStart]);

  useEffect(() => {
    return () => {
      onPlaybackChange?.(false);
    };
  }, [onPlaybackChange]);

  return (
    <div className="space-y-5">
      {immersiveReady && immersiveOpen && bunnyEmbedId && (
        <FullscreenVideoPlayer
          key={`immersive-${playerEpoch}`}
          bunnyEmbedId={bunnyEmbedId}
          pullZoneHlsSrc={bunnyHlsSrc}
          title={title}
          attentionStops={immersiveAttentionStops}
          viewportInsetTopPx={immersiveViewportTopPx ?? undefined}
          onEnded={handleImmersiveEnded}
          onExit={handleImmersiveExit}
          onFallback={handleImmersiveFallback}
          onTimeUpdate={() => {
            // FUTURE CHECKPOINTS: use seconds/duration from Bunny timeupdate
          }}
        />
      )}

      {shouldBlockInlineUntilImmersiveEnds ? null : (
        <>
      <div className="text-center">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full mb-3"
          style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)' }}>
          <Play className="w-4 h-4 text-primary-600" />
          <span className="text-sm font-bold text-primary-800">{copy.letsStartTogether}</span>
        </div>
        <h2 className="text-2xl font-black" style={{ color: 'var(--color-ink)', fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}>
          {title}
        </h2>
        <p className="text-sm text-ink-soft font-semibold mt-2 max-w-sm mx-auto leading-relaxed">
          {copy.videoIntro}
        </p>
      </div>

      <div
        className="relative rounded-2xl overflow-hidden aspect-9/16 md:aspect-video"
        style={{ background: '#0a1f1a' }}
      >
        {isPlaceholder ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #064e3b, #047857, #10b981)' }}>
            <div className="w-20 h-20 rounded-full flex items-center justify-center mb-4"
              style={{ background: 'rgba(246,242,233,0.15)', border: '2px solid rgba(246,242,233,0.3)' }}>
              <Play className="w-10 h-10 text-on-dark me-1" fill="#f6f2e9" />
            </div>
            <p className="text-on-dark/90 text-lg font-bold mb-1">{title}</p>
            <p className="text-on-dark/60 text-sm">הסרטון יהיה זמין בקרוב 🎬</p>
          </div>
        ) : showBunnyReplayGate ? (
          <button
            type="button"
            onClick={handleStartPlayback}
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 z-10 group"
            style={{ background: 'linear-gradient(145deg, #064e3b, #0f172a)' }}
          >
            <div className="w-20 h-20 rounded-full flex items-center justify-center transition-transform group-active:scale-95"
              style={{ background: 'rgba(16,185,129,0.35)', border: '2px solid rgba(52,211,153,0.5)' }}>
              <Play className="w-10 h-10 text-on-dark me-1" fill="#f6f2e9" />
            </div>
            <span className="text-on-dark font-bold text-sm">צפה שוב</span>
          </button>
        ) : null}

        {showNonBunnyIframe && (
          <>
            {!inlineLoaded && (
              <div className="absolute inset-0 flex items-center justify-center z-10"
                style={{ background: 'rgba(0,0,0,0.7)' }}>
                <div className="w-16 h-16 rounded-full flex items-center justify-center animate-pulse"
                  style={{ background: 'rgba(16,185,129,0.3)', border: '2px solid rgba(16,185,129,0.5)' }}>
                  <Play className="w-7 h-7 text-primary-400 me-0.5" fill="currentColor" />
                </div>
              </div>
            )}
            <iframe
              key={baseEmbed!}
              src={baseEmbed!}
              title={title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              className="absolute inset-0 w-full h-full border-0"
              onLoad={() => setInlineLoaded(true)}
            />
          </>
        )}

        {showInlineIframe && (
          <>
            {!inlineLoaded && (
              <div className="absolute inset-0 flex items-center justify-center z-10"
                style={{ background: 'rgba(0,0,0,0.7)' }}>
                <div className="w-16 h-16 rounded-full flex items-center justify-center animate-pulse"
                  style={{ background: 'rgba(16,185,129,0.3)', border: '2px solid rgba(16,185,129,0.5)' }}>
                  <Play className="w-7 h-7 text-primary-400 me-0.5" fill="currentColor" />
                </div>
              </div>
            )}
            <iframe
              key={`inline-${inlineIframeSrc}-${playerEpoch}`}
              src={inlineIframeSrc!}
              title={title}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              className="absolute inset-0 w-full h-full border-0"
              onLoad={() => setInlineLoaded(true)}
            />
          </>
        )}

        {showBunnyHls && (
          <>
            {!inlineLoaded && (
              <div className="absolute inset-0 flex items-center justify-center z-10"
                style={{ background: 'rgba(0,0,0,0.7)' }}>
                <div className="w-16 h-16 rounded-full flex items-center justify-center animate-pulse"
                  style={{ background: 'rgba(16,185,129,0.3)', border: '2px solid rgba(16,185,129,0.5)' }}>
                  <Play className="w-7 h-7 text-primary-400 me-0.5" fill="currentColor" />
                </div>
              </div>
            )}
            <HlsVideoGate
              key={`hls-inline-${playerEpoch}`}
              src={bunnyHlsSrc!}
              autoPlay={true}
              controls={true}
              className="absolute inset-0 w-full h-full object-contain bg-forest-950"
              onLoaded={() => setInlineLoaded(true)}
              onError={() => {
                if (bunnyEmbedId) {
                  // HLS נכשל (CORS/403) — עוברים ל-iframe embed במקום לנסות שוב
                  setHlsFailed(true);
                  setInlinePlaying(true);
                }
              }}
              onEnded={() => {
                setInlinePlaying(false);
              }}
            />
          </>
        )}

      </div>

      <div className="text-center transition-opacity duration-300 ease-out">
        {isWatched ? (
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-primary-800 font-bold"
              style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.25)' }}>
              <CheckCircle2 className="w-5 h-5" />
              <span>צפית בסרטון ✓</span>
            </div>
            {onResetVideoWatch && (
              <div>
                <button
                  type="button"
                  onClick={onResetVideoWatch}
                  disabled={!canResetVideoWatch}
                  className="px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-55 disabled:cursor-not-allowed"
                  style={{ background: 'rgba(0,0,0,0.05)', border: '1px solid rgba(0,0,0,0.1)', color: '#4b5563' }}
                >
                  בטל סימון צפייה
                </button>
                {!canResetVideoWatch && (
                  <p className="text-xs text-ink-500 mt-1.5">
                    {videoResetNote || 'איפוס צפייה זמין רק באיפוס מלא של כל השיעור.'}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : null}
        <button onClick={onComplete}
          className="mt-3 w-full py-4 rounded-2xl font-bold text-lg text-on-dark flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-95"
          style={{ background: 'linear-gradient(135deg, #047857, #10b981)', boxShadow: '0 6px 20px rgba(16,185,129,0.3)' }}>
          <span>{isWatched ? copy.watchedToQuestions : copy.watchedContinue}</span>
          <ArrowLeft className="w-5 h-5" />
        </button>
      </div>
        </>
      )}

      {debugVideoOverlay && (
        <div
          className="fixed inset-e-0 inset-s-0 z-99999 px-2 py-2 text-xs leading-tight font-mono text-on-dark text-end break-all pointer-events-none"
          style={{
            top: 'calc(4.25rem + env(safe-area-inset-top, 0px))',
            background: 'rgba(0,0,0,0.92)',
            borderBottom: '1px solid rgba(16,185,129,0.35)',
            maxHeight: '42vh',
            overflow: 'auto',
          }}
        >
          <div className="font-bold text-primary-300 mb-1">debugVideo=1 · VideoSection (no console needed)</div>
          <div>path: {pathname}</div>
          <div>host: {typeof window !== 'undefined' ? window.location.host : '—'}</div>
          <div>search: {typeof window !== 'undefined' ? window.location.search || '(empty)' : '—'}</div>
          <div>immersive branch: {immersiveLogicBranch || '—'}</div>
          <div>willFullscreen: {String(willRenderFullscreen)}</div>
          <div>provider raw: {String(provider)}</div>
          <div>provider key: {providerKey || '—'}</div>
          <div>embed: {bunnyEmbedId || '—'}</div>
          <div>hls: {bunnyHlsSrc ? `${bunnyHlsSrc.slice(0, 64)}…` : '—'}</div>
          <div>hlsFailed: {String(hlsFailed)}</div>
          <div>
            immersive: ready={String(immersiveReady)} open={String(immersiveOpen)} done={String(immersiveFinished)}
          </div>
          <div>placeholder: {String(isPlaceholder)}</div>
        </div>
      )}
    </div>
  );
}
