import { OpsGroup } from '@/components/admin/ios/OpsGroup';

export type Sample = { chat: { text: string; at: string }[]; notifications: { title: string; body: string; at: string }[] };

const hour = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });

export const ListFailed = () => <p role="alert" className="px-4 py-3.5 text-[15px] text-energy-700">הרשימה לא נטענה. רעננו את הדף.</p>;
export const ListEmpty = ({ children }: { children: string }) => <p className="px-4 py-3.5 text-[15px] text-ink-faint">{children}</p>;

/** What Almog wrote in the last day: chat answers and notifications. */
export function QualitySample({ sample }: { sample: Sample | null }) {
  return (
    <>
      <OpsGroup title="הצ'אט של אלמוג">
        {!sample ? <ListFailed /> : null}
        {sample && !sample.chat.length ? <ListEmpty>אין תשובות ביממה האחרונה</ListEmpty> : null}
        {sample?.chat.map((c) => (
          <div key={`${c.at}${c.text.slice(0, 24)}`} className="px-4 py-3.5">
            <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">{c.text}</p>
            <p className="mt-1 text-[13px] text-ink-faint">{hour.format(new Date(c.at))}</p>
          </div>
        ))}
      </OpsGroup>

      <OpsGroup title="ההתראות של אלמוג">
        {!sample ? <ListFailed /> : null}
        {sample && !sample.notifications.length ? <ListEmpty>אין התראות ביממה האחרונה</ListEmpty> : null}
        {sample?.notifications.map((n) => (
          <div key={`${n.at}${n.title}`} className="px-4 py-3.5">
            <p className="break-words text-[15px] font-semibold text-ink">{n.title}</p>
            <p className="mt-0.5 break-words text-sm leading-relaxed text-ink-soft">{n.body}</p>
            <p className="mt-1 text-[13px] text-ink-faint">{hour.format(new Date(n.at))}</p>
          </div>
        ))}
      </OpsGroup>
    </>
  );
}
