# מצב אבטחת חשבונות

## GitHub (נבדק אוטומטית)
- ✅ Branch protection על main: PR חובה, בדיקות חובה (test, gitleaks, CodeQL JS/TS, build), חל גם על אדמין, חסימת force-push ומחיקה.
- ✅ משתתף יחיד (danielsbhaucc-dot, admin). ✅ 0 deploy keys. ✅ webhook יחיד (Snyk).
- ✅ הרשאת GITHUB_TOKEN ברירת מחדל: read; Actions לא יכולים לאשר PR.
- ⚠️ הריפו **ציבורי** — החלטה פתוחה (עלויות ב-PAID_OPTIONS).
- ⏳ ידני: לוודא 2FA עם passkey/מפתח חומרה; לעבור על Settings → Applications ו-Personal access tokens ולמחוק ישנים.

## Vercel / Supabase / Google (ידני — אין גישה אוטומטית)
| חשבון | לבדוק |
|---|---|
| Vercel | 2FA; Tokens ישנים; Deployment Protection על Preview; Git fork protection |
| Supabase | 2FA; אין חברי צוות מיותרים; **Auth → leaked password protection ON**; Access tokens |
| Google (Workspace/Cloud) | 2FA עם passkey; Advanced Protection; מי בעל IAM על פרויקט ה-KMS; Budget alert |
| Cloudflare (R2) | 2FA; API tokens מוגבלים לבאקט |
| מייל ראשי | 2FA, מייל שחזור, זה המפתח לכל השאר |

## נבדק אוטומטית בסקירה השבועית (6.12.2026)
- GitHub: סריקת סודות + חסימת דחיפה פעילות, ‏0 התראות סודות; ‏Dependabot: שתי התראות בינוניות פתוחות (minimatch, כלי פיתוח); עדכוני אבטחה של Dependabot פעילים. ‏CodeQL: התראה קריטית אחת ו-10 גבוהות פתוחות, כולן מלפני 10.11 (רובן בקבצי בדיקה; הקריטית – SSRF ב-proxy של תמונות – מוגנת ב-allowlist, הפניות ידניות וזמן קצוב). אי אפשר לאמת 2FA דרך הטוקן הקיים (חסרה הרשאת user).
- Vercel: הגנת פריסה (SSO) על כל הפריסות חוץ מדומיינים מותאמים; הגנת סיסמה כבויה. ‏86 משתני סביבה: ‏54 "רגיש" (כתיבה בלבד), ‏23 "מוצפן" (אפשר לקרוא בדשבורד), ‏9 גלויים (דגלים וכתובות בלבד). ‏⚠️ SUPABASE_SERVICE_ROLE_KEY ‏(ייצור ותצוגה מקדימה) ו-CENTRAL_METRICS_FEED_SECRET הם מסוג "מוצפן" – צריך להעביר ל"רגיש". ‏⚠️ גם בסביבת התצוגה המקדימה מוגדר מפתח service role (לא פוענח כדי לבדוק לאיזה פרויקט הוא שייך; אם הוא של הייצור – כל ענף בתצוגה מקדימה רץ עם גישה מלאה למסד הייצור).
- Supabase: ‏169/169 טבלאות עם RLS, ‏storage ‏8/8, אין ERROR ביועץ; הגנת סיסמאות דלופות כבויה (החלטה פתוחה).
- Google Cloud ‏(nurawell-kms-2610): בעלים אנושי יחיד; מפתח ה-KEK מתחלף כל 90 יום (הבא: 23.1.2027); משימת הרוטציה היומית רצה בהצלחה 10/10 ימים.
