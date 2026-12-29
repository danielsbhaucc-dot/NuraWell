'use client';

import { useEffect } from 'react';
import { ErrorPage } from '@/components/ui/ErrorPage';

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error('[route-error]', error.digest ?? error.message);
  }, [error]);
  return <ErrorPage onRetry={reset} homeHref="/home" insideMemberShell />;
}
