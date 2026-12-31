'use client';

import { BackgroundPanel } from '@/components/admin/BackgroundStage';
import { LoginSprig } from '@/lib/module-api/auth-signup/components-onboarding-LoginScene';
import { applyLoginBackgroundFromAsset } from '@/lib/module-api/site-content/lib-media-manager-apply-asset';

/** What fills the hero of the login page: the picture, or the drawing when there is none. */
function Scene({ url }: { url: string | null }) {
  return url ? <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" /> : <LoginSprig className="login-mini-sprig" />;
}

/** The login page itself, small: the picture is judged behind the greeting and next to the form, as visitors see it. */
function LoginMini({ url }: { url: string | null }) {
  return (
    <div role="img" aria-label={url ? 'כך נראה דף הכניסה עכשיו, עם התמונה שנבחרה' : 'כך נראה דף הכניסה עכשיו, עם הציור המקורי'} className="ops-stage-frame login-mini aspect-video">
      <div className={url ? 'login-mini-hero login-mini-shade' : 'login-mini-hero'}><Scene url={url} /></div>
      <div aria-hidden className="login-mini-hello"><span /><p>טוב שחזרת</p></div>
      <div aria-hidden className="login-mini-sheet"><p>כניסה לחשבון</p><i /><i /><b>כניסה</b></div>
    </div>
  );
}

export function AdminLoginBackgroundPanel() {
  return (
    <BackgroundPanel
      api="/api/v1/admin/login-background" apply={applyLoginBackgroundFromAsset} title="רקע דף הכניסה"
      original="הציור המקורי" originalDone="חזרנו לציור המקורי."
      preview={(url) => <LoginMini url={url} />}
      thumb={(url) => <div className="login-mini absolute inset-0"><Scene url={url} /></div>}
    />
  );
}
