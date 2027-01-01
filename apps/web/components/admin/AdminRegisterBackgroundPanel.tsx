'use client';

import { BackgroundPanel } from '@/components/admin/BackgroundStage';
import { useLoginBackground } from '@/lib/client/useLoginBackground';
import { applyRegisterBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';

const PICTURE = 'absolute inset-0 h-full w-full object-cover';

/** The sign-up page in small, under the same dark layer it lays over the picture. */
function RegisterMini({ url }: { url: string | null }) {
  return (
    <div role="img" aria-label="כך נראה דף ההרשמה עכשיו" className="ops-stage-frame site-mini register-mini aspect-video">
      {url ? <img src={url} alt="" className={PICTURE} /> : null}
      <div aria-hidden className="register-mini-shade" />
      <div aria-hidden className="register-mini-card"><p>ברוכים הבאים ל־NuraWell</p><i /><i /><b>בואו נתחיל</b></div>
    </div>
  );
}

export function AdminRegisterBackgroundPanel() {
  // without a picture of its own, the sign-up page shows the one of the login page
  const { url: loginUrl } = useLoginBackground();
  return (
    <BackgroundPanel
      api="/api/v1/admin/register-background" apply={applyRegisterBackgroundFromAsset} title="רקע דף ההרשמה"
      original={loginUrl ? 'התמונה של דף הכניסה' : 'הרקע הירוק הרגיל'} originalDone="חזרנו למקור."
      preview={(url) => <RegisterMini url={url ?? loginUrl} />}
      thumb={(url) => <div className="register-mini absolute inset-0">{url ?? loginUrl ? <img src={url ?? loginUrl ?? ''} alt="" className={PICTURE} /> : null}</div>}
    />
  );
}
