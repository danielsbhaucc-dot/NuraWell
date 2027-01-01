/** Words and links of the internal connection (client-safe, no server imports). Same values the screens show today. */
import type { AuthConnectionText } from '@platform/auth';
import { PARENT_PURCHASES_HINT, PARENT_PURCHASES_HREF, PARENT_PURCHASES_LABEL } from './parent-links';
import { METHOD_UNAVAILABLE_COPY, NO_LICENSE_COPY, NO_LICENSE_HREF, NO_LICENSE_LINK, SIGNIN_ERRORS } from './parent-signin-text';

export const internalConnectionText: AuthConnectionText = {
  errors: SIGNIN_ERRORS,
  noMembership: { code: 'parent_no_license', text: NO_LICENSE_COPY, linkText: NO_LICENSE_LINK, href: NO_LICENSE_HREF },
  methodUnavailable: METHOD_UNAVAILABLE_COPY,
  externalReset: { text: 'הכניסה לחשבון הזה נעשית עם החשבון המרכזי, ולכן את הסיסמה מאפסים שם.', linkText: 'לאיפוס בחשבון המרכזי' },
  account: { href: PARENT_PURCHASES_HREF, label: PARENT_PURCHASES_LABEL, hint: PARENT_PURCHASES_HINT },
};
