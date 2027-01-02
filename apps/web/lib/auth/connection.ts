import 'server-only';
import type { AuthConnection } from '@platform/auth';
import { internalConnection, type InternalConnectionTypes } from '@/lib/central/auth-connection';

/**
 * This installation's sign-in connection. Routes use it and do not know which one they got. Fixed when the product is
 * built; not a switch on a running site. Its words for the screens are in connection-text.ts.
 */
export const connection: AuthConnection<InternalConnectionTypes> = internalConnection;
