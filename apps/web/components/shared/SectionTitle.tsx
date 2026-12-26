/** כותרת אזור אחידה למסכי החבר/ה: אותו מראה כמו המפריד בעמוד הבית, עם כותרת אמיתית לקוראי מסך. */
export function SectionTitle({
  title,
  subtitle,
  id,
  action,
}: {
  title: string;
  subtitle?: string;
  id?: string;
  /** קישור או כפתור קטן שמוצג מתחת לכותרת */
  action?: React.ReactNode;
}) {
  return (
    <div dir="rtl" className="area-title mb-4 pt-4">
      <div className="flex items-center gap-3">
        <span aria-hidden className="section-line h-0.5 flex-1" />
        <div className="min-w-0 max-w-[75%] px-1 text-center">
          <h2 id={id} className="font-display text-xl font-black leading-snug text-primary-950">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-0.5 text-sm font-semibold leading-snug text-ink-soft">{subtitle}</p>
          ) : null}
        </div>
        <span aria-hidden className="section-line h-0.5 flex-1 -scale-x-100" />
      </div>
      {action ? <div className="mt-3 flex justify-center">{action}</div> : null}
    </div>
  );
}

/** מפריד עלה בין שני אזורים שאין ביניהם כותרת, כמו בעמוד הבית. */
export function LeafDivider() {
  // העטיפה שומרת על מרווח שווה מעל ומתחת גם בתוך space-y
  return (
    <div aria-hidden>
      <div className="home-divider" />
    </div>
  );
}

/** קו עדין בין שני כרטיסים באותו אזור. */
export function CardSeam() {
  return <div aria-hidden className="member-seam" />;
}
