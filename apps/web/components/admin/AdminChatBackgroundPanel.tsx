'use client';

import { BackgroundPanel } from '@/components/admin/BackgroundStage';
import { applyChatBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';

const PICTURE = 'absolute inset-0 h-full w-full object-cover';

/** The top of the chat list in small, under the same dark layer it lays over the picture. */
function ChatMini({ url }: { url: string | null }) {
  return (
    <div role="img" aria-label="כך נראה ראש רשימת השיחות עכשיו" className="ops-stage-frame site-mini chat-mini aspect-video">
      {url ? <><img src={url} alt="" className={PICTURE} /><div aria-hidden className="chat-mini-shade" /></> : null}
      <div aria-hidden className="chat-mini-hello"><span>א</span><p>שלום</p></div>
    </div>
  );
}

export function AdminChatBackgroundPanel() {
  return (
    <BackgroundPanel
      api="/api/v1/admin/chat-background" apply={applyChatBackgroundFromAsset} title="רקע הצ׳אט עם אלמוג"
      original="הרקע הירוק הרגיל" originalDone="חזרנו לרקע הירוק."
      preview={(url) => <ChatMini url={url} />}
      thumb={(url) => <div className="chat-mini absolute inset-0">{url ? <img src={url} alt="" className={PICTURE} /> : null}</div>}
    />
  );
}
