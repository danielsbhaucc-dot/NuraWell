/**
 * קובץ שיחה חכם — תחליף לשליחת כל ההודעות לכותב.
 */

export function conversationFileSystemInstructions(): string {
  return (
    'אתה מתחזק קובץ זיכרון קצר ומדויק לשיחת מנטור בעברית. החזר טקסט בלבד, בלי JSON ובלי כותרת מטא.\n' +
    'מבנה חובה:\n' +
    'נפתח: תאריך ושעה (ישראל) + האם זו פתיחה או המשך\n' +
    'הקשר: ...\n' +
    'בקשות חוזרות: נושא (×N); ...\n' +
    'עובדות: ...\n' +
    'התחייבויות: ...\n' +
    'טון: ...\n' +
    'פתוח: ...\n' +
    'חשוב לסשן: ...\n' +
    'כללים: עדכן מוני חזרות (אם ביקש Y פעם 4 — כתוב ×4). אל תמחק ספירות. שמור הבטחות פתוחות וסטטוס. ציין תאריכים/שעות לנקודות מפתח. קצר ומדויק.'
  );
}

export function formatConversationFilePromptBlock(summary: unknown): string | null {
  if (typeof summary !== 'string') return null;
  const clean = summary.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const clipped = clean.length > 2800 ? `${clean.slice(0, 2800)}…` : clean;
  return `[קובץ שיחה נוכחית — זיכרון מסודר של השיחה הזו]\n${clipped}\nאם ההודעה האחרונה סותרת את הקובץ, ההודעה האחרונה קובעת. התייחס לבקשות חוזרות כמו לדפוס שזיהית בעצמך. הקובץ הוא רקע שקט — לא תירוץ להתוודות על מריבה ישנה או על טון שלא מופיע בהודעות של השיחה הזו. אם אין הודעה קודמת של אלמוג בהיסטוריה — זו פתיחה.`;
}

export function buildConversationFileUserPrompt(params: {
  previousFile?: string;
  userMessage: string;
  assistantMessage: string;
}): string {
  return `קובץ קודם:\n${params.previousFile?.trim() || '(אין)'}\n\nהודעת משתמש:\n${params.userMessage.slice(0, 2000)}\n\nתשובת אלמוג:\n${params.assistantMessage.slice(0, 2200)}\n\nעדכן את קובץ השיחה.`;
}

function clipLine(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function formatIsraelStamp(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  try {
    return new Intl.DateTimeFormat('he-IL', {
      timeZone: 'Asia/Jerusalem',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

/** קובץ חי דטרמיניסטי כשה-LLM נכשל — כדי שלאדמין תמיד יהיה תוכן. */
const FILE_MAX = 3200;
const FILE_CUT = '…[קוצר]…';

/** Full file: the opening block (who, context, facts) and the newest turns stay; the oldest turns in between go. */
function keepHeadAndNewest(prev: string, turn: string): string {
  const full = `${prev}\n\n${turn}`;
  if (full.length <= FILE_MAX) return full;
  const blocks = prev.split('\n\n').filter((b) => b.trim() && b.trim() !== FILE_CUT);
  const head = (blocks.shift() ?? '').slice(0, 1200);
  const tail: string[] = [turn];
  let left = FILE_MAX - head.length - turn.length - FILE_CUT.length - 6;
  for (const b of blocks.reverse()) {
    if (b.length + 2 > left) break;
    tail.unshift(b);
    left -= b.length + 2;
  }
  return [head, FILE_CUT, ...tail].join('\n\n').slice(0, FILE_MAX);
}

export function fallbackLiveConversationFile(params: {
  previousFile?: string | null;
  userMessage: string;
  assistantMessage: string;
  turnAt?: string;
}): string {
  const when = formatIsraelStamp(params.turnAt);
  const user = clipLine(params.userMessage, 400);
  const assistant = clipLine(params.assistantMessage, 400);
  const prev = params.previousFile?.trim();
  if (prev) {
    return keepHeadAndNewest(prev, `[${when}] משתמש: ${user}\nאלמוג: ${assistant}`);
  }
  return [
    `נפתח: ${when} — פתיחה`,
    `הקשר: ${user || '—'}`,
    'בקשות חוזרות: —',
    'עובדות: —',
    'התחייבויות: —',
    'טון: —',
    'פתוח: —',
    `חשוב לסשן: ${assistant || '—'}`,
  ].join('\n');
}
