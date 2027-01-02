export const ils = (agorot: number) =>
  `${(agorot / 100).toLocaleString('he-IL', { minimumFractionDigits: agorot % 100 ? 2 : 0, maximumFractionDigits: 2 })} ₪`;
export const shell = 'min-h-[100dvh] bg-gradient-to-b from-forest-950 via-forest-900 to-forest-950 text-on-dark px-4 py-8 sm:py-12';
export const card = 'rounded-3xl border border-on-dark/10 bg-on-dark/6 backdrop-blur-xl p-5 shadow-lift';
export const STATUS_HE: Record<string, string> = { trialing: 'בתקופת ניסיון', active: 'פעיל', past_due: 'ממתין לתשלום', canceled: 'בוטל, פעיל עד סוף התקופה', ended: 'הסתיים' };
