'use client';

import { motion } from 'framer-motion';
import { MapPin, ArrowLeft, CheckCircle2, Sparkles } from 'lucide-react';
import type { JourneyStationGroup } from '../../lib/journey/group-journey-by-station';
import { stationCoverAlt } from '@/lib/module-api/a11y/lib-a11y-alt-text';
import { cn } from '../../lib/cn';
import { useStepCredit } from './practicing-context';

type JourneyStationCardProps = {
  group: JourneyStationGroup;
  index: number;
  onSelect: () => void;
};

/**
 * תחנה בתצוגת הגלריה (Stage 1) — כרטיס גדול עם תמונה, כותרת,
 * סטטוס התקדמות וכפתור "כניסה לתחנה". מוכן ל-layoutId לאנימציית
 * shared-element בין הגלריה לתצוגת הפירוט.
 */
export function JourneyStationCard({ group, index, onSelect }: JourneyStationCardProps) {
  const credit = useStepCredit();
  const done = group.steps.filter((s) => s.progress?.is_completed).length;
  const total = group.steps.length;
  // same rule as the overall ring: practiced-but-not-completed steps count half
  const pct = total ? Math.round((group.steps.reduce((n, s) => n + credit(s), 0) / total) * 100) : 0;
  const isEmpty = total === 0;
  const isCompleted = total > 0 && done === total;
  const hasCover = Boolean(group.coverImageUrl);

  const layoutId = `station-cover-${group.key}`;

  return (
    <motion.button
      type="button"
      onClick={onSelect}
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.985 }}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: index * 0.08, ease: [0.22, 1, 0.36, 1] as const }}
      className={cn(
        'group relative block w-full overflow-hidden rounded-[28px] text-start',
        'transition-shadow duration-300',
        'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#f6f2e9]'
      )}
      style={{
        boxShadow:
          '0 10px 28px rgba(6, 78, 59, 0.14), 0 2px 8px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(246,242,233,0.6)',
      }}
      aria-label={`כניסה לתחנה ${index + 1}: ${group.title}`}
    >
      <motion.div
        layoutId={layoutId}
        className="relative w-full overflow-hidden rounded-[28px]"
        style={{ aspectRatio: '16 / 11', minHeight: 220 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] as const }}
      >
        {hasCover ? (
          <img
            src={group.coverImageUrl!}
            alt={stationCoverAlt(group.title, index)}
            aria-hidden
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.06]"
            loading="lazy"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(135deg, #047857 0%, #0f766e 45%, #14b8a6 100%)',
            }}
          />
        )}

        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(6,78,59,0.10) 0%, rgba(6,78,59,0.35) 45%, rgba(6,15,23,0.82) 100%)',
          }}
        />

        <div
          className="absolute -top-12 -inset-e-12 h-40 w-40 rounded-full opacity-60"
          style={{
            background:
              'radial-gradient(circle, rgba(207,208,214,0.55) 0%, transparent 70%)',
            filter: 'blur(22px)',
          }}
        />

        <div className="absolute top-3 inset-s-3 z-10 flex items-center gap-2">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-2xl text-base font-black text-on-dark shadow-lg"
            style={{
              background: 'linear-gradient(135deg, #047857, #10b981)',
              boxShadow: '0 6px 16px rgba(4,120,87,0.45), inset 0 1px 0 rgba(246,242,233,0.35)',
            }}
          >
            {index + 1}
          </div>
          {isCompleted ? (
            <div
              className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black text-on-dark"
              style={{
                background: 'linear-gradient(135deg, rgba(16,185,129,0.95), rgba(52,211,153,0.95))',
                boxShadow: '0 4px 12px rgba(16,185,129,0.45)',
              }}
            >
              <CheckCircle2 className="h-3 w-3" /> הושלם
            </div>
          ) : null}
        </div>

        <div className="absolute top-3 inset-e-3 z-10">
          <div
            className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold text-on-dark backdrop-blur-md"
            style={{
              background: 'rgba(246,242,233,0.18)',
              border: '1px solid rgba(246,242,233,0.28)',
            }}
          >
            <MapPin className="h-3 w-3" aria-hidden />
            תחנה
          </div>
        </div>

        <div className="absolute bottom-0 inset-e-0 inset-s-0 z-10 p-4 sm:p-5">
          <h3
            className="mb-1.5 line-clamp-2 text-start text-xl font-black leading-tight text-on-dark drop-shadow-md sm:text-2xl"
            style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
          >
            {group.title}
          </h3>
          {group.description ? (
            <p className="mb-3 line-clamp-2 text-start text-[13px] leading-relaxed text-on-dark/85">
              {group.description}
            </p>
          ) : null}

          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div
                className="h-2 overflow-hidden rounded-full"
                style={{ background: 'rgba(246,242,233,0.22)' }}
              >
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${isEmpty ? 0 : pct}%` }}
                  transition={{ duration: 0.9, delay: 0.25 + index * 0.06, ease: [0.22, 1, 0.36, 1] as const }}
                  className="h-full rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, #d3cec6, #34d399 60%, #fbbf24)',
                    boxShadow: '0 0 10px rgba(207,208,214,0.6)',
                  }}
                />
              </div>
              <p className="mt-1.5 text-start text-xs font-bold text-on-dark/90">
                {isEmpty ? 'בקרוב' : `${done}/${total} צעדים · ${pct}%`}
              </p>
            </div>

            <div
              className="glass-pill-dark relative flex items-center gap-1.5 overflow-hidden rounded-2xl px-3.5 py-2 text-xs font-black text-on-dark transition-transform group-hover:scale-105"
              style={{
                textShadow: '0 1px 4px rgba(2,44,34,0.55)',
                fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif",
              }}
            >
              {/* ✦ specular highlight — קו אור עליון */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-2 top-px h-px"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, rgba(246,242,233,0.75), transparent)',
                }}
              />
              {isCompleted ? (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-accent-200" />
                  הצג שוב
                </>
              ) : (
                <>
                  כניסה
                  <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-300 group-hover:-translate-x-0.5" />
                </>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </motion.button>
  );
}
