# NuraWell — תזמוני Cron עם Upstash QStash

זה המקור היחיד שמסביר איך ה-cron-jobs של האפליקציה מתוזמנים ומאומתים.
**אנחנו משתמשים אך ורק ב-Upstash QStash Schedules** — לא Vercel Cron, לא cron-job.org.

## תוכן עניינים

1. [רקע: מה זה Upstash QStash Schedules](#1-רקע)
2. [הנתיבים שמתוזמנים](#2-הנתיבים)
3. [אימות (Upstash-Signature)](#3-אימות)
4. [Setup מלא ב-Vercel + Upstash](#4-setup)
5. [איך לבדוק שזה עובד מיידית](#5-בדיקה-מיידית)
6. [תקלות שכיחות (401, 500)](#6-תקלות)

---

## 1) רקע

Upstash QStash הוא queue + scheduler. כשמגדירים שם **Schedule**, QStash שומר cron expression
ו-URL, ובכל הפעלה הוא שולח HTTP request לאותו URL **חתום עם מפתח סודי שלו**.

המפתחות הציבוריים-כביכול (Current + Next signing keys) מוצגים בלוח הבקרה — אבל למעשה הם
**סודיים**: רק מי שמחזיק אותם יכול לאמת את החתימה ולקבל את הבקשה. לכן השרת שלנו שומר אותם
ב-`QSTASH_CURRENT_SIGNING_KEY` ומאמת איתם כל בקשה נכנסת.

זה אומר ש-**אין צורך לקבע סוד כותרת בידיים** ב-Schedule. הכל אוטומטי.

---

## 2) הנתיבים

| נתיב | תדירות | קובץ |
|---|---|---|
| `POST /api/v1/ai/cron/master` | 1× ביום, 09:00 ישראל (היה 05:00 — שעות השקט 22:00–07:00 חסמו בו כל חגיגה/נידג') | `apps/web/app/api/v1/ai/cron/master/route.ts` |
| `POST /api/v1/ai/cron/habit-checkpoints?slot=morning` | יומי 08:00 ישראל | `apps/web/app/api/v1/ai/cron/habit-checkpoints/route.ts` |
| `POST /api/v1/ai/cron/habit-checkpoints?slot=midday`  | יומי 13:00 ישראל | אותו קובץ |
| `POST /api/v1/ai/cron/habit-checkpoints?slot=evening` | יומי 20:00 ישראל | אותו קובץ |
| `POST /api/v1/ai/cron/onboarding-check-ins` | כל 30 דקות (מומלץ) — ראו פיצול `?phase=` למטה | `apps/web/app/api/v1/ai/cron/onboarding-check-ins/route.ts` |
| `POST /api/v1/ai/cron/almog-reminders` | אופציונלי (מאוחד ל-onboarding) | `apps/web/app/api/v1/ai/cron/almog-reminders/route.ts` |
| `POST /api/v1/ai/cron/passive-presence` | יומי 13:00 ישראל | `apps/web/app/api/v1/ai/cron/passive-presence/route.ts` |
| `POST /api/v1/ai/cron/almog-agent` | 10:30, 15:30, 18:30 ישראל | `apps/web/app/api/v1/ai/cron/almog-agent/route.ts` — המוח של הסוכן אלמוג (`lib/ai/agent/brain.ts`) |
| `POST /api/v1/ai/cron/chat-periodic-summaries?tier=daily` | יומי ~23:30 ישראל | `apps/web/app/api/v1/ai/cron/chat-periodic-summaries/route.ts` |
| `POST /api/v1/ai/cron/chat-periodic-summaries?tier=weekly` | שבת ~23:00 ישראל (מוצ"ש) | אותו קובץ |
| `POST /api/v1/ai/cron/chat-periodic-summaries?tier=monthly` | 1 לחודש | אותו קובץ |
| `POST /api/v1/ai/cron/auto-close-chat-sessions` | כל 1–2 שעות (מומלץ) | `apps/web/app/api/v1/ai/cron/auto-close-chat-sessions/route.ts` |

### פיצול `onboarding-check-ins` עם `?phase=` (מומלץ בעומס)

בלי `phase` (או `phase=all`) רצים יחד באותו tick: תזכורות + אורקסטרטור + אתגר + check-ins —
spike על DB/LLM. הקוד תומך בפיצול ל-schedules נפרדים ב-Upstash (אותה לוגיקה, פחות עומס שיא):

| Schedule URL | תוכן | תדירות מומלצת |
|---|---|---|
| `.../onboarding-check-ins?phase=reminders` | sweep assignments + commitment jobs + drain תזכורות | כל 10–15 דק׳ |
| `.../onboarding-check-ins?phase=orchestrator` | `runProgramOrchestrator` | כל 30 דק׳ (מפוזר מדקה אחרת) |
| `.../onboarding-check-ins?phase=challenge` | לוגיקת אתגר 14 יום | כל 30 דק׳ |
| `.../onboarding-check-ins?phase=checkins` | onboarding check-ins / QStash workflows | כל 30 דק׳ |

אם משאירים schedule יחיד — השאירו בלי query (שווה ל-`phase=all`). אין צורך לשנות חתימת QStash.

**מיגרציות קשורות לביצועי רקע** (לוודא שיושמו ב-Supabase לפני/עם הפריסה):

| מיגרציה | תפקיד |
|---|---|
| `000086_pending_almog_commitment_jobs.sql` | תור עמיד לחילוץ התחייבויות (enqueue מחוץ ל-stream) |
| `000087_ai_interactions_user_created_idx.sql` | אינדקס `(user_id, created_at)` + `profiles.program_state_updated_at` לאורקסטרטור |

משתנה אופציונלי ל-prelaunch: `CRON_MAX_PROGRAM_ORCHESTRATIONS` (ברירת מחדל 150) — מוריד כמה פרופילים נסרקים בכל tick של האורקסטרטור. כשאין משתמשים onboarded הקרון מדלג על האורקסטרטור לגמרי.

**אתגר 14 יום** — אין schedules נפרדים (אלא אם מפצלים עם `phase=challenge`):

| לוגיקה | רץ בתוך | מתי |
|---|---|---|
| בוקר + סיום + סריקת הצלחות | `habit-checkpoints?slot=morning` | 08:00 ישראל |
| חלון אכילה + ערב | `onboarding-check-ins` (`phase=all` או `phase=challenge`) | כל ~30 דקות |

### Pre-Lapse Guardian ("רגע לפני") — בלי cron כל 30 דקות

ה-Guardian לא מקבל Schedule עצמאי מסוג `risk-window-guardian`.

במקום זה, ה-Schedule הקיים של `habit-checkpoints?slot=morning` עושה שני דברים נוספים כשהדגלים
פעילים:

1. מחשב `risk_signals` יומי ושומר אותם ב-`user_memory_dossier`.
2. אם יש היום חלון סיכון תקף, מתזמן QStash delayed message עם `Upstash-Not-Before`
   אל `POST /api/v1/ai/guardian/trigger`, בדיוק `GUARDIAN_PROACTIVE_LEAD_MIN` דקות לפני
   תחילת החלון.

ה-endpoint `/api/v1/ai/guardian/trigger` עדיין עובר את כל שערי הבטיחות בזמן אמת:
opt-in, `avoid_push`, life pause, דגל אדום, churned, תדירות, פעילות אחרונה, confidence,
sample size ופיזור תאריכים.

משתני הפעלה:

| משתנה | ברירת מחדל | משמעות |
|---|---:|---|
| (שכבת SOS) | פעיל | יוזם-משתמש, פעיל כברירת מחדל ללא דגל סביבה. נכבה רק ע"י `GUARDIAN_KILL_SWITCH` |
| `GUARDIAN_FINGERPRINT_ENABLED` | `0` | מפעיל חישוב ושמירת `risk_signals` בבוקר |
| `GUARDIAN_PROACTIVE_ENABLED` | `0` | מפעיל תזמון QStash delayed ל-trigger היזום |
| `GUARDIAN_KILL_SWITCH` | `0` | `1` עוצר מגע יזום וגם SOS route מחזיר disabled |
| `GUARDIAN_PROACTIVE_LEAD_MIN` | `30` | כמה דקות לפני החלון לתזמן את ה-trigger |
| `GUARDIAN_MIN_DISTINCT_DATES` | `2` | מינימום תאריכים נבדלים לדפוס תקף (`sample_size>=3` לבד לא מספיק) |
| `CRON_MAX_GUARDIAN_FINGERPRINT_USERS` | `40` | limit יומי לחישוב fingerprints בקרון הבוקר |

בדיקת dry-run:

```bash
curl -i -X POST "https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints?slot=morning&dryRun=1" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  -H "Content-Length: 0"
```

בשדות התגובה חפשו:

```json
{
  "guardian_fingerprints_computed": 12,
  "guardian_schedules_planned": 3,
  "guardian_schedules_triggered": 0
}
```

ב-`dryRun=1` לא מתזמנים QStash בפועל. כדי לתזמן בפועל נדרשים:
`GUARDIAN_FINGERPRINT_ENABLED=1`, `GUARDIAN_PROACTIVE_ENABLED=1`, `QSTASH_TOKEN`, opt-in למשתמש,
ו-`GUARDIAN_KILL_SWITCH` שאינו `1`.

### תזכורות אלמוג — מאוחדות עם `onboarding-check-ins`

אלמוג מקיים את ההבטחות שלו דרך טבלת `scheduled_reminders` (תזכורות/מעקבים/בדיקות-חסם
שאלמוג *התחייב* אליהם בצ'אט, נרשמו ברקע ע"י Llama 4): רוקון התור → `notifications` + Web
Push, וסגירה אוטומטית של תקופות פוקוס שהגיעו ל-`ends_at`.

הלוגיקה משותפת (`lib/ai/almog-commitments/drain-reminders.ts`) ו**מורצת אוטומטית בתוך
`onboarding-check-ins`** — שכבר רץ כל חצי שעה. לכן **אין צורך ב-schedule נוסף ב-Upstash**:
ה-schedule הקיים של `onboarding-check-ins` (`0,30 * * * *`, `Asia/Jerusalem`) כבר שולח גם
את תזכורות אלמוג. הריקון רץ *לפני* החלק שתלוי ב-QStash Workflows, כך שגם אם חלק
ה-onboarding נכשל — התזכורות נשלחות. בתגובת ה-JSON יופיע השדה `almog_reminders` עם הסיכום.

הנתיב הייעודי `POST /api/v1/ai/cron/almog-reminders` נשאר זמין להפעלה ידנית/בדיקות
(`?dryRun=1`) וכגיבוי — אבל אופציונלי לתזמן אותו בנפרד.

ה-Master cron (05:00 ישראל) מנתח אינטראקציות AI מ-24 השעות האחרונות + שולח נידג'ים למשתמשים לא־פעילים,
ומריץ Memory Consolidation (`pending_chat_logs` → `user_insights`) כש-`MEMORY_CONSOLIDATION_IN_MASTER` לא `0`.
ה-habit checkpoints מתזמן Workflows של בדיקת הרגלים לפי החלון (בוקר/צהריים/ערב) **וגם
מזהה משימות שהמשתמש קיבל אבל לא ביצע** — מי שאין לו לא הרגלים תואמי slot ולא משימות
פתוחות, מדולג אוטומטית כדי לא להציף עם תזכורות מיותרות.

### דרישת מוצר (SSOT)

המערכת פועלת לפי 3 כללים פשוטים — בכל חלון (בוקר / צהריים / ערב):

| מצב | התנהגות |
|---|---|
| יש משימה/הרגל פתוח שלא בוצע היום | **3 תזכורות ביום** — תזכורת ב-LLM פתוחה לבחירת טון/נושא |
| המשימה בוצעה חלקית (multi_daily, per_meal) | **3 תזכורות ביום** — pendingSlotLabels בפיילוד; ה-AI מציג רק את הסלוטים שעוד פתוחים |
| הכל בוצע + אין משימות פתוחות | **שקט מוחלט** — אין הודעה כלל ב-3 ה-slots |

### Cadence — טון אישי לפי דורמנסי (לא חוסם תזכורות)

**Cadence stage משפיע רק על הטון של ההודעה ועל מגעי "נוכחות שקטה"** (משתמש דורמנטי
שכל המשימות שלו סגורות). משימה לא בוצעת **תמיד** מקבלת 3 תזכורות, בלי תלות ב-cadence.

| ימי שקט (`daysSinceLastActive`) | שלב | מגעי נוכחות (כשאין משימה פתוחה) | טון ההודעה |
|---|---|---|---|
| 0–2 | `active` | אין (שקט) | בוקר="לא לשכוח לשתות מים", צהריים="איך הולך?", ערב="הכל בסדר?". יום 2 = "היה יום עמוס?" |
| 3–7 | `dormant_early` | בוקר + ערב | חבר שמרגיש שקט: "נעלמת לי, הכל סבבה?" |
| 8 | `withdrawing` | רק בוקר | **אמפתי במיוחד**: "אני מבין שאתה בעומס, תעדכן כשתוכל. אני כאן בשבילך 💙" |
| 9–13 | `extended_absence` | רק צהריים | נוכחות שקטה: "חושב עליך אחי, אני כאן" |
| 14+ | `ghosted` | בוקר, **פעם בשבוע** (cooldown של 7 ימים) | "נעלמת לי לגמרי 🥲 אני כאן כשתחזור" |

`daysSinceLastActive` מחושב מ-MAX של 3 מקורות (פרופיל middleware + הודעות צ'אט אמיתיות
+ ביצוע משימות ב-DB) — לא רק "Service Worker pings" שמרים אותו ברקע.

**בדיקות אישיות מאלמוג (אחרי הרשמה):** דולב אוסף מידע בשאלון; אלמוג מיישם.
קורא `profiles.ai_check_in_times` + `ai_system_prompt` למי שסיים הרשמה — זמנים מותאמים (3–5: לפני חלון קשה, ואם הוגדרה `dinner_time` גם לפני/אחרי ארוחת ערב).
**שילוב מסע:** אם יש הרגלים/משימות פתוחות במסלול — נכללים באותה הודעת אלמוג (לא צריך cron נפרד).
משתמשים עם זמנים אישיים **מדולגים** ב-habit-checkpoints הקבועים כדי למנוע כפילות.
חלון התאמה: ±30 דקות (ניתן לשינוי ב-`?window_minutes=`).

---

## 3) אימות

מימוש: `apps/web/lib/api/authorize-cron.ts`.

שתי שיטות נתמכות:

| # | ש0יטה | ל־ |
|---|---|---|
| 1 | `Upstash-Signature` header (אוטומטי מ-QStash) | תזמונים בפרודקשן |
| 2 | `Authorization: Bearer <CRON_SECRET>` | הפעלה ידנית מ-curl/Postman/GitHub Actions |

כל בקשה ללא אחת מהשתיים → **401 Unauthorized**. ללא משתני סביבה כלל → **500**.

---

## 4) Setup

### א. משתני סביבה ב-Vercel (Production)

`Project → Settings → Environment Variables → Production`:

| משתנה | חובה? | מאיפה לקבל |
|---|---|---|
| `QSTASH_TOKEN` | ✅ | Upstash → QStash → Console → API Key (`qstash_...`) |
| `QSTASH_CURRENT_SIGNING_KEY` | ✅ | Upstash → QStash → Console → **Signing Keys** → Current |
| `QSTASH_NEXT_SIGNING_KEY` | מומלץ | אותו מסך, "Next" — לזמן רוטציית מפתחות |
| `CRON_SECRET` | אופציונלי | מחרוזת אקראית; רק להפעלה ידנית |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Supabase → Settings → API |
| `WORKFLOW_PUBLIC_BASE_URL` | אופציונלי | אם רוצים לאלץ דומיין ספציפי ל-Workflows |
| `CRON_MAX_HABIT_CHECKPOINT_TRIGGERS` | אופציונלי | ברירת מחדל 350, מקסימום 800 |
| `CRON_MAX_ONBOARDING_CHECK_IN_TRIGGERS` | אופציונלי | ברירת מחדל 200, מקסימום 500 |
| `CHURN_REENGAGEMENT_ENABLED` | אופציונלי | `1` כדי להפעיל שכבת מהלכי re-engagement (ברירת מחדל כבוי) |
| `CHURN_REENGAGEMENT_ROLLOUT_PERCENT` | אופציונלי | אחוז משתמשים בגלגול (hash userId). ברירת מחדל 100 |
| `CHURN_PASSIVE_PRESENCE_ENABLED` | אופציונלי | `1` כדי להפעיל את cron ה-passive-presence (ברירת מחדל כבוי) |
| `CHURN_PASSIVE_VALUE_LLM` | אופציונלי | `1` ל-value drops דרך LLM במקום templates (Phase 2) |
| `CRON_MAX_PASSIVE_PRESENCE_SENDS` | אופציונלי | ברירת מחדל 200, מקסימום 500 |

> **חובה Redeploy ל-Production אחרי הוספה / עדכון משתני סביבה**, אחרת השרת לא יראה אותם.

### ב. ה-Schedules מוגדרים בקוד (`scripts/qstash-schedules.mjs`)

**מקור האמת הוא הקוד, לא הקונסול.** כל ה-schedules מוצהרים ברשימה אחת ב-`scripts/qstash-schedules.mjs`
(נתיב, cron בשעון ישראל עם `CRON_TZ=Asia/Jerusalem`, POST, `scheduleId` קבוע), ומסונכרנים לחשבון Upstash עם:

```bash
# dry run (ברירת מחדל): מדפיס את ההבדלים מול החשבון, לא משנה כלום
QSTASH_TOKEN=... APP_URL=https://<domain> node scripts/qstash-sync-schedules.mjs

# החלה: יוצר/מעדכן לפי scheduleId (אידמפוטנטי — הרצה חוזרת לא משכפלת)
QSTASH_TOKEN=... APP_URL=https://<domain> node scripts/qstash-sync-schedules.mjs --apply

# schedules שנוצרו ידנית בקונסול על אותם נתיבים מדווחים כ-"unmanaged" וחוסמים את --apply
# (אחרת כל job היה רץ פעמיים). להחלפה שלהם בשלנו:
QSTASH_TOKEN=... APP_URL=https://<domain> node scripts/qstash-sync-schedules.mjs --apply --delete-unmanaged
```

שינוי שעה = שינוי ברשימה + `--apply`. לא עורכים schedules בקונסול. הסקריפט לא מריץ את ה-jobs עצמם.
הטבלאות למטה מתארות את מה שהרשימה מגדירה (לעיון; אם יש סתירה — הקוד קובע).

> **מעבר מה-schedules הידניים:** הריצה הראשונה של dry run תראה את ה-schedules הקיימים כ-`unmanaged`.
> מריצים `--apply --delete-unmanaged` פעם אחת — הם נמחקים ונוצרים במקומם עם `scheduleId` קבוע.

#### Schedule 1 — Master Daily (09:00 ישראל)

| שדה | ערך |
|---|---|
| Destination URL | `https://nurawell.vercel.app/api/v1/ai/cron/master` |
| Method | `POST` |
| Cron | `CRON_TZ=Asia/Jerusalem 0 9 * * *` |
| Timezone | `Asia/Jerusalem` (09:00) |
| Body | ריק |
| Headers | ריק (QStash מצרף `Upstash-Signature` לבד) |

#### Schedule 2 — Habit Checkpoint: Morning

| שדה | ערך |
|---|---|
| Destination URL | `https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints?slot=morning` |
| Method | `POST` |
| Cron | `0 8 * * *` |
| Timezone | `Asia/Jerusalem` |

#### Schedule 3 — Habit Checkpoint: Midday

| שדה | ערך |
|---|---|
| Destination URL | `https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints?slot=midday` |
| Method | `POST` |
| Cron | `0 13 * * *` |
| Timezone | `Asia/Jerusalem` |

#### Schedule 4 — Habit Checkpoint: Evening

| שדה | ערך |
|---|---|
| Destination URL | `https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints?slot=evening` |
| Method | `POST` |
| Cron | `0 20 * * *` |
| Timezone | `Asia/Jerusalem` |

#### Schedule 5 — Almog personalized check-ins (זמנים מההרשמה)

| שדה | ערך |
|---|---|
| Destination URL | `https://nurawell.vercel.app/api/v1/ai/cron/onboarding-check-ins` |
| Method | `POST` |
| Cron | `0,30 * * * *` |
| Timezone | `Asia/Jerusalem` |

> **למה כל 30 דקות ולא פעם בשעה?** זמני הבדיקה נשמרים בדיוק (למשל 07:45). Cron שעתי ב-:00 עלול לפספס. `0,30 * * * *` = פעמיים בשעה.
> כל זמן אישי שייך ל-tick אחד בדיוק: חלון חצי-פתוח של ±15 דקות סביב ה-tick (`window_minutes` = מרווח ה-tick, ברירת מחדל 30).
> לכל משתמש × יום × זמן יש `workflowRunId` קבוע (`checkin-<user>-<date>-<idx>`), וה-workflow תופס את ה-slot (claim) לפני קריאת ה-LLM.

בדיקה יבשה: `POST .../onboarding-check-ins?dryRun=1` עם `Authorization: Bearer <CRON_SECRET>`.

#### Schedule 6 — Passive Presence (מערכת הנטישה — churned בלבד)

| שדה | ערך |
|---|---|
| Destination URL | `https://nurawell.vercel.app/api/v1/ai/cron/passive-presence` |
| Method | `POST` |
| Cron | `0 13 * * *` |
| Timezone | `Asia/Jerusalem` |

> רץ רק כש-`CHURN_PASSIVE_PRESENCE_ENABLED=1`. שולח לכל היותר touch פסיבי אחד למשתמש
> `engagement_status='churned'`, עם **קו אדום קשיח** של הודעה אחת ל-7 ימים (מאומת מול
> טבלת `notifications`). בחירת הסוג (soft / value / trigger) לפי קצב + טריגרים
> (ראש חודש / יום שני / אחרי חג). בדיקה יבשה: `?dryRun=1` מחזיר `sample_bodies` בלי לשלוח.

### ג. שעות שקט — לילה, שבת, חג, ימי זיכרון

מגעים יזומים של המערכת (master, passive-presence, journey-companion, life-context, task-followup) לא נשלחים:
- בלילה 22:00–07:00 שעון ישראל;
- משישי 12:00 עד מוצאי שבת, בחג מלא ובערב חג, ביוה"כ ובת"ב, ביום השואה וביום הזיכרון
  (`lib/time/hebrew-calendar.ts` `calendarQuietReason`, אותה סמנטיקה כמו `isQuietWindow`).

חריגים מכוונים: תזכורות שהמשתמש עצמו קבע, זמני הבדיקה שהמשתמש בחר, ומגע ה-guardian שלפני מעידה.

### ד. Heartbeat — לדעת כש-job הפסיק לרוץ

כל ריצה מאושרת של job (לא dry run, לא 401) כותבת שורה ל-`cron_runs` (migration 000269):
`job`, `started_at`, `ok`, `status`, `duration_ms`, ומונים מספריים מהתשובה. `checkCronHeartbeats()`
(`apps/web/lib/notifications/cron-heartbeat.ts`) מחזיר כל job שלא רץ יותר מפי 2 מהמרווח שלו
(ה-RPC `cron_jobs_overdue`). מפתח ה-job: `master`, `habit-checkpoints:<slot>`, `onboarding-check-ins`
(`:<phase>` אם מפצלים), `passive-presence`. רשימת המרווחים `CRON_HEARTBEAT_JOBS` חייבת להתאים ל-
`scripts/qstash-schedules.mjs` (נבדק ב-`tests/cron-schedules.test.ts`).

---

## 5) בדיקה מיידית

### דרך א — Upstash Console (ללא curl, ללא סודות ביד)

`QStash → Schedules → ⋯ → Trigger now` (או "Run now") על כל Schedule.

- `200` בתגובה = הכל עובד.
- `401` = ראו [סעיף 6](#6-תקלות).

### דרך ב — dry-run ב-curl (לא יוצר נוטיפיקציות אמיתיות)

`/api/v1/ai/cron/habit-checkpoints` תומך בפרמטר `?dryRun=1` שמחזיר את התכנון בלי לטרגר
Workflows אמיתיים. מצוין כדי לוודא שיש משתמשים זכאים לפני שמשגרים בפועל.

> 🛡️ ה-endpoints של ה-cron מקבלים **POST בלבד**. GET סגור מ-405 (מניעת טריגר לא-מכוון מ-prefetch/CDN/monitoring).

```bash
curl -i -X POST "https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints?slot=morning&dryRun=1" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  -H "Content-Length: 0"
```

תגובה צפויה:

```json
{
  "ok": true,
  "mode": "dry_run",
  "slot": "morning",
  "planned_users": 17,
  "skipped_avoid_push": 2,
  "would_trigger": 15,
  "workflow_url": "https://nurawell.vercel.app/api/workflows/almog-habit-checkpoint",
  "sample_user_ids": ["...", "...", "..."]
}
```

- `would_trigger > 0` → ההגדרה תקינה והשעון יעבוד.
- `would_trigger = 0` → אין משתמשים זכאים כרגע (אין הרגלים מתאימים ל-slot, או כולם
  סומנו `avoid_push=true`).

חזרו על הבדיקה עם `slot=midday` ו-`slot=evening`.

### דרך ג — הפעלה אמיתית מיידית

```bash
curl -i -X POST "https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints?slot=morning" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  -H "Content-Length: 0"
```

> ה-workflow עצמו (`almog-habit-checkpoint`) חוסם כפילויות לאותו slot/יום, אז קריאה חוזרת
> לא תיצור התראות כפולות (`apps/web/lib/workflows/habit-checkpoint-gates.ts`).

### דרך ד.5 — אבחון READ-ONLY של משתמש ספציפי (`/diagnose`)

Endpoint חדש שלא שולח שום דבר — רק מסביר *למה* משתמש יקבל / לא יקבל תזכורת בחלון מסוים.
שימושי כשמשתמש מתלונן "אין לי תזכורות" ורוצים לראות בדיוק מה חוסם אותו.

נתיב: `POST /api/v1/ai/cron/habit-checkpoints/diagnose`

קוד: `apps/web/app/api/v1/ai/cron/habit-checkpoints/diagnose/route.ts`

```bash
curl -X POST "https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints/diagnose" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  -H "Content-Type: application/json" \
  -d '{"userId":"<UUID>","slot":"morning"}'
```

תגובה כוללת:

- `would_send` — האם ה-cron האמיתי יישלח בסיבוב הבא.
- `summary_he` — שורה אנושית בעברית (✅ / ❌ / ⚪).
- `blockers[]` — רשימת חוסמים פעילים (avoid_push, personalized_schedule, ghosted_cooldown, already_sent, touch_fatigue).
- `cadence` — `days_since_last_active` + `stage` + `slot_allowed_for_stage`.
- `data` — ספירות (כל הרגלים, הרגלים תואמי slot, executions היום, מגעים בלי תשובה).
- `plan_decision` — מה התכנון יעשה (notifyMode, habits + pendingTasks בפיילוד).

### דרך ד — בדיקה עצמית של ההתראה (`/test`)

ל-Endpoint נפרד שמריץ **סינכרונית** את אותו תזרים שה-CRON האמיתי מריץ אחרי
ה-Workflow — בלי המתנה ל-QStash, בלי המתנה לחלון הזמן הבא, ועם דריסת ה-gate
שמונע כפילויות. שימושי לבדיקה חוזרת בלי לחכות שעות.

נתיב: `POST /api/v1/ai/cron/habit-checkpoints/test`

קוד: `apps/web/app/api/v1/ai/cron/habit-checkpoints/test/route.ts`

מסכי משתמש: כפתור "שלחו לי התראת בדיקה עכשיו" בעמוד `/settings/almog`.

ברירות מחדל (אופטימליות לבדיקה):

- `bypassGate=true` — דורס את ה-gate "כבר נשלחה התראה ל-slot היום".
- `bypassEligibility=true` — לא מסנן הרגלים לפי `slot`/יום בשבוע, שולח את כל ההרגלים
  שיש למשתמש במסע. אם אין הרגלים בכלל, משתמש בפלייסהולדר `שתיית כוס מים`
  (`allowFallbackHabit=true`).
- `slot` — אם לא צוין, נגזר אוטומטית משעת ירושלים הנוכחית.

**אימות:**

1. משתמש מחובר (cookies) → שולח התראה לעצמו, לא יכול לציין `userId` של אחר.
2. `Authorization: Bearer <CRON_SECRET>` → דורש `userId` מפורש; טוב לקריאה מ-ops/curl.

> ⚠️ ה-`/test` יוצר notification אמיתי בטבלת `notifications` של המשתמש —
> רק שולח עוקף gate. ב-CRON האמיתי הזרימה ממשיכה לרוץ עם gate מלא. אין כאן
> bypass לכל המשתמשים בו-זמנית.

דוגמת curl (משתמש ב-CRON_SECRET, מציין userId):

```bash
curl -i -X POST "https://nurawell.vercel.app/api/v1/ai/cron/habit-checkpoints/test" \
  -H "Authorization: Bearer <CRON_SECRET>" \
  -H "Content-Type: application/json" \
  -d '{"userId":"<UUID>","slot":"morning"}'
```

תגובה צפויה:

```json
{
  "ok": true,
  "mode": "sync_debug",
  "slot": "morning",
  "checkpoint_date": "2026-05-12",
  "weekday_jerusalem": 2,
  "gate_bypassed": true,
  "eligibility_bypassed": true,
  "used_fallback_habit": false,
  "all_habits_count": 4,
  "eligible_habits_count": 4,
  "sent_habits_count": 4,
  "pending_tasks_count": 2,
  "pending_task_titles": ["לשתות 8 כוסות מים", "להחליף שמן זית לחמאה"],
  "notification_body": "היי דן, רוצה לעצור רגע ולבדוק…"
}
```

`pending_tasks_count` מציין כמה משימות שהמשתמש קיבל על עצמו (`status='accepted'`)
עדיין לא דווחו כבוצעו (`execution_done` לא `true`). אם הוא 0 וגם
`eligible_habits_count=0`, וב-CRON האמיתי, המשתמש יידלג. ב-`/test` עם
`allowFallbackHabit=true` (ברירת מחדל) עדיין תישלח התראה לבדיקה.

הודעות שגיאה ייעודיות:

- `blocked_by_gate` (רק עם `bypassGate=false`) → המשתמש סימן `avoid_push` או
  שכבר נשלחה התראה לאותו slot/יום.
- `nothing_to_send` (רק עם `allowFallbackHabit=false`) → אין למשתמש לא הרגלים
  תואמי חלון ולא משימות פתוחות.
- `send_failed` → שגיאה ב-OpenRouter או ב-Supabase insert. הודעה מפורטת ב-details.

---

## 6) תקלות

### 401 Unauthorized

מתקבל כאשר אף אחד מאלה לא תקין:

1. `QSTASH_CURRENT_SIGNING_KEY` ב-Vercel לא תואם למפתח ב-Upstash Console.
   - וודאו ששני המפתחות (Current + Next) הועתקו **מפרויקט ה-QStash הנכון**.
2. נשכח **Redeploy** ל-Production אחרי הוספת המשתנים.
3. ה-Schedule נוצר עם URL שגוי (למשל דומיין סטייג'ינג שאין בו את המשתנים).

תיקון: עוברים על השלבים בסעיף 4 לפי הסדר.

### 500 — `Missing cron auth env`

לא הוגדר אף `QSTASH_CURRENT_SIGNING_KEY` ולא `CRON_SECRET` בסביבה.

### 500 — `חסר QSTASH_TOKEN לטריגר Workflow`

ה-cron עבר אימות, אבל הוא לא יכול לשלוח את ה-Workflow trigger הלאה.
הוסיפו `QSTASH_TOKEN` ב-Vercel + Redeploy.

### Schedule רץ אבל אף נוטיפיקציה לא מגיעה

הסיבה לרוב מצויה באחד מאלה:

- `avoid_push: true` בפרופיל המשתמש → השרת מדלג (משתמש ביקש לא להציק).
- כבר נשלחה התראה לאותו slot היום → gate חוסם כפילות.
- **המשתמש סיים את כל המשימות + ההרגלים של היום** → שקט מוחלט (לפי דרישת מוצר).
- אין למשתמש משימות שסומנו `accepted` ב-`task_statuses[id]` → אין מה להזכיר.
- למשתמש יש זמני check-in אישיים מההרשמה (`profiles.ai_check_in_times` לא ריק)
  **ואין לו משימה פתוחה** → habit-checkpoints מדלג, ההתראות באות מ-`onboarding-check-ins`
  במקום (Schedule 5). אם יש משימת `accepted` פתוחה, habit-checkpoints עדיין שולח 3× ביום.
- 14+ ימי שקט (`cadenceStage='ghosted'`) + נשלחה הודעה ב-7 ימים אחרונים → weekly cooldown.

הריצו `dryRun=1` כדי לראות מי תוכנן ומי דולג, או `/test` כדי לראות עבור משתמש ספציפי
כמה משימות פתוחות וכמה הרגלים תואמים נמצאו.

> ⚠️ **שינוי גרסה (2026-05-28):** `daily_availability='low'` כבר לא חוסם תזכורות בבוקר/צהריים.
> דרישת מוצר: משימה לא בוצעת → 3 תזכורות ביום, גם אם המשתמש סימן שהיום עמוס. הטון
> של ההודעה ערב עדיין מתאים את עצמו (`isCompassionOnly` ב-send-almog-habit-checkpoint).

---

## קישורי קוד

- `apps/web/lib/api/authorize-cron.ts` — אימות חתימה / Bearer.
- `apps/web/app/api/v1/ai/cron/master/route.ts` — cron מאסטר יומי.
- `apps/web/app/api/v1/ai/cron/habit-checkpoints/route.ts` — תזמון 3× ביום.
- `apps/web/app/api/v1/ai/cron/passive-presence/route.ts` — passive presence ל-churned (מערכת הנטישה).
- `apps/web/app/api/v1/ai/cron/habit-checkpoints/test/route.ts` — endpoint דיבוג סינכרוני (`/test`).
- `apps/web/app/api/v1/ai/cron/habit-checkpoints/diagnose/route.ts` — endpoint READ-ONLY (`/diagnose`).
- `apps/web/app/api/workflows/almog-habit-checkpoint/route.ts` — ה-workflow הקצה שמטפל במשתמש בודד.
- `apps/web/lib/workflows/habit-checkpoint-eligibility.ts` — סינון הרגלים לפי slot/יום.
- `apps/web/lib/workflows/habit-checkpoint-gates.ts` — חסימת כפילויות.
- `apps/web/components/settings/AlmogNudgeSettingsClient.tsx` — כפתור בדיקה ב-UI ב-`/settings/almog`.

## משתמש בדיקה להתראות (admins מסוננים)

מאז migration `000088`, חשבונות `role = 'admin'` **לא** נספרים ב-idle guards ו**לא** מקבלים התראות cron
(habit-checkpoints וכו'), כדי שחשבונות צוות לא יגרמו ל-cron "לעבוד" כשאין משתמשים אמיתיים.

כדי לבדוק שההתראות עובדות, סמנו משתמש בדיקה באחת משתי הדרכים:

1. **דגל בפרופיל** (Supabase SQL editor):
   ```sql
   update public.profiles set notify_test_opt_in = true where email = 'you@example.com';
   ```
2. **משתנה סביבה ב-Vercel**: `NOTIFY_TEST_USER_IDS=<uuid1>,<uuid2>` (Production) ואז Redeploy.

בדיקה: `POST /api/v1/ai/cron/habit-checkpoints?slot=morning&dryRun=1` — המשתמש צריך להופיע ב-plan.
משתמשים רגילים (`role = 'user'`) לא מושפעים.

## למה לא תזמון QStash מושהה לכל משתמש (עדיין)

נבדק ונדחה כרגע: ההחלטה אם לשלוח תלויה במצב הסלוט באותו רגע (משימות שבוצעו היום, touch-fatigue,
cooldown להרגלים דומים, focus, ghosted weekly), כך שהודעה מתוזמנת מראש הייתה צריכה לבדוק הכול מחדש בשליחה
ולהתבטל/להידחות בכל פעילות — יותר invocations ולא פחות, וסיכון לשינוי תזמון. במקום זה: guards זולים
(count אחד, יציאה מיידית), שאילתות ממוקדות למשתמשים זכאים, וטעינת prompt רק למי שבאמת due.

## Unified notification system (2026-10)

Every Almog/platform notification now goes through one pipeline:

1. **Decision** — `lib/notifications/notify-recipients.ts › evaluateNotifyGate` (recipient eligibility incl. `notify_test_opt_in`, `notification_prefs`, inactivity fade from `lib/notifications/inactivity-fade.ts`), then `gateAlmogUserFacingTouch` (open-task 3/day / touch fatigue). Content (AI) is generated only after the gate passes.
2. **Log / write** — `lib/notifications/deliver.ts › insertNotification` is the only write into `notifications` (flags DB dedupe 23505).
3. **Push** — `lib/notifications/after-almog-insert.ts` → `deliverWebPushAfterAlmogNotification` (honors `notification_prefs.push`).

Inactivity fade (keyed on `profiles.last_active_at`): day 1 → one nudge; day 2–6 → max once/day; 7+ days → max once/week. Constants: `FADE_DAILY_FROM_DAYS`, `FADE_WEEKLY_FROM_DAYS`, `FADE_WEEKLY_INTERVAL_DAYS`.

Personal times: users with `ai_check_in_times` get task reminders at those times (onboarding-check-ins) instead of fixed 08/13/20 habit checkpoints.

Removed: legacy `/api/workflows/notifications` engine (no schedule pointed at it) and the unused edge `/api/chat` route.
`/api/v1/ai/cron/almog-reminders` is now a no-op — reminders drain only via `onboarding-check-ins`. **If an Upstash QStash schedule targets `almog-reminders`, delete it.**
Per-sender content prompts are unchanged.
