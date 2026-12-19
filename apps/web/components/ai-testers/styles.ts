/**
 * Materials for the AI tester screens. NO white or near-white surface anywhere (Daniel's rule): every surface is a
 * warm grey or cream (never pure white), layered in clearly different steps, and every block is split by a visible divider.
 */
/** Warm grey canvas behind the glass. Daniel rejected teal/blue surfaces: grey and cream only, green is for brand accents. */
export const tBackdrop = 'relative isolate overflow-hidden bg-linear-to-br from-ink-300/70 via-cream-400 to-ink-200';
export const tBlobA = 'pointer-events-none absolute -top-24 -start-24 -z-10 size-96 rounded-full bg-glow/10 blur-3xl';
export const tBlobB = 'pointer-events-none absolute -bottom-32 -end-24 -z-10 size-[28rem] rounded-full bg-accent-200/20 blur-3xl';

/** Glass, as GlassCard: frosted, hairline ring, inner highlight, soft forest shadow. */
const GLASS_SHADOW = 'shadow-[inset_0_1px_0_rgba(246,242,233,0.55),0_1px_2px_rgba(4,20,14,0.06),0_10px_30px_-10px_rgba(4,20,14,0.22)]';
export const tSection = `rounded-[28px] bg-ink-300/55 p-4 ring-1 ring-ink-400/60 backdrop-blur-xl backdrop-saturate-150 sm:p-6 ${GLASS_SHADOW}`;
export const tTile = `rounded-[18px] bg-cream-300 p-3 ring-1 ring-ink-400/50 backdrop-blur-xl ${GLASS_SHADOW}`;
export const tField =
  'w-full min-h-11 rounded-xl bg-forest-950/6 px-3 py-2.5 text-sm text-ink ring-1 ring-ink-400/60 placeholder:text-ink-soft focus:outline-hidden focus:ring-2 focus:ring-primary-600/50 disabled:opacity-60';
export const tDivider = 'border-t-2 border-ink-300';
/** Separator between stacked blocks: a gradient rule that fades at both ends. */
export const tRule = 'h-0.5 rounded-full bg-linear-to-l from-transparent via-ink-400/70 to-transparent';
export const tH2 = 'text-lg font-extrabold text-primary-900';
export const tH3 = 'text-sm font-extrabold text-ink';
export const tMeta = 'text-xs text-ink-faint';
export const tEyebrow = 'text-xs font-bold text-primary-700';
/** Stat tile: a darker grey step than the card, so numbers stand out. */
export const tStat = `relative overflow-hidden rounded-[18px] bg-ink-200 px-3.5 py-3 ring-1 ring-ink-400/50 backdrop-blur-xl before:absolute before:inset-x-3 before:top-0 before:h-[3px] before:rounded-b-full before:bg-linear-to-l before:from-glow before:to-glow-teal ${GLASS_SHADOW}`;
export const tCard = `rounded-3xl bg-cream-300 p-4 ring-1 ring-ink-400/60 backdrop-blur-xl sm:p-5 ${GLASS_SHADOW}`;
/** Dark hero band (forest), for the one place each screen should pop. */
export const tHero =
  'relative overflow-hidden rounded-[28px] bg-linear-to-br from-forest-800 to-forest-700 p-4 text-on-dark ring-1 ring-glow/20 shadow-[inset_0_1px_0_rgba(238,244,234,0.12),0_18px_48px_-12px_rgba(4,20,14,0.5)] before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-linear-to-l before:from-glow before:to-glow-teal sm:p-6';
export const tBubbleStaff = 'rounded-2xl border-s-4 border-primary-600 bg-cream-300 p-3 ring-1 ring-ink-400/50';
export const tBubbleAgent = 'rounded-2xl bg-cream-300 p-3 ring-1 ring-ink-300';
/**
 * Surface ladder (never the same shade nested in itself): canvas cream-400 > section ink-300/55 (frame) > card, tile,
 * bubble cream-300 > stat or well ink-200 / ink-300. Each child is a different step from its parent.
 */
export const tWell = 'rounded-2xl bg-ink-300/50 ring-1 ring-ink-400/50';
/** Tab track: the active tab is a primary Button, the rest ghost. */
export const tTabs = 'flex flex-nowrap gap-1 overflow-x-auto rounded-2xl bg-ink-300/60 p-1 ring-1 ring-ink-400/60 backdrop-blur-md';

/** Colored header band of a card (title strip, then a divider, then the body). Daniel's preferred card head. */
export const tBand = 'border-b border-glow/30 bg-linear-to-l from-primary-800 to-primary-600 text-on-dark';
export const tBandIcon = 'grid size-8 shrink-0 place-items-center rounded-xl bg-on-dark/15 text-on-dark ring-1 ring-on-dark/20';

export type TesterTone = 'active' | 'paused' | 'ended';
/** Colored start strip and avatar per status, so the state reads before any text. */
export const tToneStrip: Record<TesterTone, string> = {
  active: 'border-s-4 border-primary-600',
  paused: 'border-s-4 border-accent-500',
  ended: 'border-s-4 border-ink-300',
};
export const tToneAvatar: Record<TesterTone, string> = {
  active: 'bg-primary-700 text-on-dark',
  paused: 'bg-accent-500 text-forest-950',
  ended: 'bg-ink-300 text-ink',
};
/** Status-tinted header band for an agent card. */
export const tToneBand: Record<TesterTone, string> = {
  active: 'bg-linear-to-l from-primary-500/30 to-primary-500/10 border-b border-primary-500/25',
  paused: 'bg-linear-to-l from-accent-500/30 to-accent-500/10 border-b border-accent-500/30',
  ended: 'bg-linear-to-l from-ink-300/40 to-ink-300/15 border-b border-hairline',
};
export const tToneBar: Record<'ok' | 'warn' | 'over', string> = {
  ok: 'bg-primary-600',
  warn: 'bg-accent-500',
  over: 'bg-energy-600',
};
