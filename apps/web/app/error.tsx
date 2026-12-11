'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/ErrorState';

/** Best-effort report of a render error (message + digest + path only; the server scrubs before any sink). */
function reportClientError(error: Error & { digest?: string }) {
  try {
    const body = JSON.stringify({ message: String(error.message ?? '').slice(0, 300), digest: error.digest ?? '', path: window.location.pathname });
    const url = '/api/v1/monitoring/client-error';
    if (!navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) {
      void fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
    }
  } catch {
    /* never let reporting break the error screen */
  }
}

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error('[route-error]', error.digest ?? error.message);
    reportClientError(error);
  }, [error]);
  return <ErrorState onRetry={reset} />;
}
