# NuraWell — סביבת Staging

המטרה: לבדוק כל שינוי (צ'אט, אלמוג היוזם, מיגרציות) על נתוני בדיקה לפני שהוא מגיע למשתמשים אמיתיים.

## איך זה בנוי

| רכיב | Production | Staging |
|---|---|---|
| קוד | ענף `main` → `nurawell.vercel.app` / `nurawell.ai` | ענף `staging` → Vercel Preview עם דומיין קבוע (למשל `staging.nurawell.ai`) |
| מסד נתונים | פרויקט Supabase `csxsxvzowlswahmfcsjk` (**השם שלו בלוח "AI Health EU (staging)" מטעה — זה הפרודקשן**; כדאי לשנות את שמו ל-`nurawell-prod`) | פרויקט Supabase חדש וחינמי `nurawell-staging` (EU) |
| תזמונים | `node scripts/qstash-sync-schedules.mjs --apply` עם `APP_URL` של הפרודקשן | אותו סקריפט עם `APP_URL` של ה-staging וטוקן QStash של ה-staging (או בלי תזמונים בכלל, והפעלה ידנית) |
| מיילים ו-push | לכולם | **חסום** חוץ מנמענים ב-`STAGING_OUTBOUND_ALLOWLIST` |

## ההגנה המובנית

`apps/web/lib/env/deploy-env.ts`: בכל deploy של Vercel שאינו production (כל PR וגם ה-staging),
שליחת מייל (`lib/email/resend.ts`) ו-push נחסמת, אלא אם הנמען (מייל או user id) רשום ב-
`STAGING_OUTBOUND_ALLOWLIST`. כך גם אם preview יחובר בטעות למסד הפרודקשן, הוא לא ישלח הודעה לאף משתמש אמיתי.

## הקמה (פעם אחת, ~20 דקות)

1. **Supabase** — צרו פרויקט חדש `nurawell-staging` באזור `eu-central-1` (Free).
   החילו את כל המיגרציות:
   ```powershell
   npx supabase link --project-ref <staging-ref>
   ```
   ```powershell
   npx supabase db push
   ```
2. **Vercel** → Project → Settings → Environment Variables → **Preview** (לא Production):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — של פרויקט ה-staging.
   - `APP_ENV=staging`, `NEXT_PUBLIC_APP_URL=https://staging.nurawell.ai`.
   - `STAGING_OUTBOUND_ALLOWLIST=<המייל שלכם>,<user id של משתמש הבדיקה>`.
   - מפתחות VAPID נפרדים (`npx web-push generate-vapid-keys`), `CRON_SECRET` אחר, ומפתח OpenRouter עם תקרת הוצאה נמוכה.
   - Upstash Vector: אינדקס נפרד (Free) — כדי שזיכרונות בדיקה לא יתערבבו בזיכרונות משתמשים.
3. **Vercel** → Settings → Domains → הוסיפו `staging.nurawell.ai` ושייכו אותו ל-Git Branch `staging`.
4. צרו את הענף:
   ```powershell
   git push origin origin/main:refs/heads/staging
   ```

## עבודה שוטפת

1. פותחים PR → Vercel בונה Preview (חסום ממיילים/push) → בודקים.
2. ממזגים ל-`staging` → בודקים על `staging.nurawell.ai` עם משתמש בדיקה: 3 הודעות צ'אט ברצף (RULES.md),
   הפעלה ידנית של ג'וב יוזם (`curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://staging.nurawell.ai/api/v1/ai/cron/master`).
3. מיגרציה חדשה → `npx supabase db push` על staging קודם, ורק אחר כך על הפרודקשן.
4. ממזגים ל-`main` → deploy לפרודקשן.
