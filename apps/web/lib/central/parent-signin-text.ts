/** R20 login-page messages (client-safe, no server imports). */
import { publicParentOrigin } from './parent-origin';

export const NO_LICENSE_COPY = 'עדיין אין לך מנוי ל-NuraWell';
export const NO_LICENSE_LINK = 'להצטרפות ל-NuraWell';
/** Public product page on the parent site. The visible label never includes this address. */
export const NO_LICENSE_HREF = `${publicParentOrigin()}/products/nurawell/`;

export const METHOD_UNAVAILABLE_COPY = 'השיטה הזו עדיין לא מחוברת לחשבון המרכזי.';

export const SIGNIN_ERRORS: Record<string, string> = {
  parent_unavailable: 'הכניסה בחשבון המרכזי לא זמינה כרגע. אפשר להתחבר כאן עם אימייל וסיסמה.',
  parent_restart: 'הקישור לכניסה פג. אפשר להתחיל שוב מכאן.',
  parent_no_account: 'לא נמצא חשבון NuraWell עם האימייל הזה. אפשר להירשם כאן, ובפעם הבאה הכניסה תעבוד גם בחשבון המרכזי.',
  parent_linked: 'החשבון כבר מחובר לחשבון מרכזי אחר. אפשר להתחבר כאן עם אימייל וסיסמה.',
  parent_no_license: NO_LICENSE_COPY,
  parent_unverified: 'האימייל בחשבון המרכזי עדיין לא אומת.',
  parent_unsupported: 'השיטה הזו לא נתמכת בחשבון המרכזי.',
  parent_not_migrated: 'השיטה הזו עדיין לא הופעלה בחשבון המרכזי.',
};
