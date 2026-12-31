'use client';

import { SimpleBackgroundPanel } from '@/components/admin/BackgroundStage';
import { applyChatBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';

export function AdminChatBackgroundPanel() {
  return (
    <SimpleBackgroundPanel
      api="/api/v1/admin/chat-background" apply={applyChatBackgroundFromAsset} title="רקע הצ׳אט עם אלמוג" pickTitle="רקע צ׳אט אלמוג"
      description="התמונה שבראש רשימת השיחות." empty="אין תמונה. ראש רשימת השיחות מציג את הרקע הרגיל."
    />
  );
}
