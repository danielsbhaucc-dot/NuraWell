import type { CSSProperties } from 'react';

/** משטחי "רגע, קשה לי": אותם צבעים של הבית, זכוכית על רקע בגוון (home-sheet), בלי שמנת. */

export const SOS_LABEL = 'text-sm font-bold text-ink';

/** כותרת הדיאלוג: פטרול לטורקיז, הצד הכהה מאחורי הטקסט */
export const SOS_HEADER_BG: CSSProperties = { background: 'linear-gradient(215deg, #0b4a5c 0%, #0a6a70 55%, #0b8070 100%)' };

/** בועת אלמוג */
export const SOS_ALMOG_BUBBLE =
  'rounded-[22px] rounded-ss-md px-4 py-3.5 font-display text-base font-bold leading-relaxed text-on-dark shadow-[inset_0_1px_0_rgba(246,242,233,0.3),0_12px_24px_-12px_rgba(4,80,70,0.6)]';
export const SOS_ALMOG_BUBBLE_BG: CSSProperties = { background: 'linear-gradient(215deg, #065f46 0%, #04785a 55%, #0b7d76 100%)' };

export const SOS_TASK_ACTIVE = 'outline-2 outline-primary-700';

export type SosQuickTriggerId = 'emotional' | 'motivational' | 'physiological';

/** שלושת כרטיסי הטריגר הצבעוניים (לבן-פנינה קריא על כולם) */
export const SOS_TRIGGER_BG: Record<SosQuickTriggerId, CSSProperties> = {
  emotional: { background: 'linear-gradient(215deg, #0369a1 0%, #2563eb 100%)', boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.35), 0 10px 22px -10px rgba(3,105,161,0.7)' },
  motivational: { background: 'linear-gradient(215deg, #a84508 0%, #b5560a 100%)', boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.35), 0 10px 22px -10px rgba(180,83,9,0.7)' },
  physiological: { background: 'linear-gradient(215deg, #be123c 0%, #dd1f4c 100%)', boxShadow: 'inset 0 1px 0 rgba(246,242,233,0.35), 0 10px 22px -10px rgba(190,18,60,0.7)' },
};
