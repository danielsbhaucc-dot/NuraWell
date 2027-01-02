/**
 * The words and links of this installation's sign-in connection. Screens read them from here and never from a
 * connection directly, so they do not know which one they got. Fixed when the product is built; not a switch on a
 * running site. Client-safe.
 */
import type { AuthConnectionText } from '@platform/auth';
import { internalConnectionText } from '@/lib/central/auth-connection-text';

export const connectionText: AuthConnectionText = internalConnectionText;
