/** Client-safe links to the parent account (no server imports). Purchases, components, businesses and licenses live there. */
import { publicParentOrigin } from './parent-origin';

export const PARENT_PURCHASES_HREF = `${publicParentOrigin()}/account/area/`;
export const PARENT_PURCHASES_LABEL = 'הרכישות שלי';
export const PARENT_PURCHASES_HINT = 'מוצרים, רכיבים, עסקים ורישיונות בחשבון המרכזי';
