/** מפריד בין אזורים בעמוד הבית — כותרת + תת-כותרת */
export function HomeSectionDivider({
  title,
  subtitle,
}: {
  title?: string;
  subtitle?: string;
}) {
  if (!title) {
    return (
      <div
        className="flex items-center gap-3 py-0.5"
        role="presentation"
        aria-hidden
      >
        <div
          className="h-px flex-1"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(6,78,59,0.14) 40%, rgba(6,78,59,0.08))',
          }}
        />
        <div
          className="h-px flex-1"
          style={{
            background:
              'linear-gradient(270deg, transparent, rgba(6,78,59,0.14) 40%, rgba(6,78,59,0.08))',
          }}
        />
      </div>
    );
  }

  return (
    <div dir="rtl" className="py-1.5" role="separator" aria-label={title}>
      <div className="flex items-center gap-3">
        <div
          className="h-px flex-1"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(6,78,59,0.16) 50%, rgba(6,78,59,0.1))',
          }}
        />
        <div className="shrink-0 px-1 text-center">
          <p
            className="text-xs font-black tracking-wide text-primary-900/80"
            style={{ fontFamily: "var(--font-rubik),var(--font-heebo),sans-serif" }}
          >
            {title}
          </p>
          {subtitle ? (
            <p className="mt-0.5 text-xs font-semibold leading-relaxed text-primary-800/50">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div
          className="h-px flex-1"
          style={{
            background:
              'linear-gradient(270deg, transparent, rgba(6,78,59,0.16) 50%, rgba(6,78,59,0.1))',
          }}
        />
      </div>
    </div>
  );
}
