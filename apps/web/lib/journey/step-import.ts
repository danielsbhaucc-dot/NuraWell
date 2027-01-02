/**
 * Bulk import for journey lessons (journey_steps): parse a JSON or Markdown file describing many lessons,
 * validate it, and build a dry-run plan (what will be created / updated, every error) before anything is written.
 *
 * Pure: no DB access. The admin route loads stations + steps, calls buildStepImportPlan, shows the plan,
 * and on confirm writes plan.stations / plan.lessons. Payloads are validated with the SAME zod schemas the
 * StepEditor save path uses (lib/validation/admin-journey-step), so an imported lesson is identical to a
 * hand-made one. New lessons are always drafts (is_published=false); updates never touch is_published.
 *
 * Idempotency: a lesson matches an existing step by `id` when given, otherwise by exact title inside the
 * same station. Re-importing the same file therefore updates the same rows instead of duplicating them.
 */
import { z } from 'zod';
import { journeyStepInsertSchema, journeyStepPatchSchema } from '@/lib/validation/admin-journey-step';
import { parseImmersiveAttentionStops, serializeImmersiveAttentionStops } from './immersiveAttentionStops';

export const STEP_IMPORT_MAX_LESSONS = 200;
export const STEP_IMPORT_MAX_SOURCE_CHARS = 900_000;

export type StepImportFormat = 'json' | 'markdown';

// ── Input schema (human-friendly; converted to the DB payload below) ────────────────────────────────

const TASK_SCHEDULES = ['one_time', 'daily', 'weekly', 'monthly'] as const;

const quizInputSchema = z
  .object({
    question: z.string().trim().min(1).max(4000),
    options: z.array(z.string().trim().min(1).max(2000)).min(2).max(12),
    /** 1-based index of the correct option (as people count). */
    correct: z.number().int().min(1),
    explanation: z.string().max(8000).optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.correct > q.options.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: `התשובה הנכונה (${q.correct}) גדולה ממספר האפשרויות (${q.options.length})`,
      });
    }
  });

const trueFalseInputSchema = z
  .object({
    statement: z.string().trim().min(1).max(4000),
    is_true: z.boolean(),
    explanation: z.string().max(8000).optional(),
  })
  .strict();

const commitmentInputSchema = z
  .object({
    text: z.string().trim().min(1).max(2000),
    emoji: z.string().max(32).optional(),
    description: z.string().max(4000).optional(),
  })
  .strict();

const taskInputSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    description: z.string().max(2000).optional(),
    emoji: z.string().max(32).optional(),
    schedule: z.enum(TASK_SCHEDULES).optional(),
    /** Easiest first. Exactly one is recommended; members start there and move down or up. */
    levels: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(500),
          description: z.string().trim().min(1).max(2000),
          role: z.enum(['minimum', 'recommended', 'step']),
        }).strict()
      )
      .min(2)
      .max(12)
      .refine((l) => l.filter((x) => x.role === 'recommended').length === 1, 'צריך רמה מומלצת אחת')
      .optional(),
  })
  .strict();

const sourceInputSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    authors: z.string().trim().min(1).max(500),
    year: z.string().trim().min(4).max(32),
    journal: z.string().max(500).optional(),
    url: z.string().url().max(2000).refine((u) => u.startsWith('https://'), 'קישור חייב להתחיל ב-https://'),
    finding: z.string().trim().min(1).max(8000),
    limitations: z.string().max(8000).optional(),
    evidence_level: z.enum(['low', 'moderate', 'high']).optional(),
  })
  .strict();

export const stepImportLessonSchema = z
  .object({
    id: z.string().uuid().optional(),
    station: z.union([z.string().trim().min(1).max(500), z.number().int().min(0)]).optional(),
    title: z.string().trim().min(1).max(500),
    description: z.string().max(20000).optional(),
    order: z.number().int().min(1).max(9999).optional(),
    duration_minutes: z.number().int().min(0).max(24 * 60).optional(),
    video_url: z.string().trim().max(4000).optional(),
    video_title: z.string().max(500).optional(),
    text: z.string().max(400_000).optional(),
    summary: z.string().max(50000).optional(),
    quiz: z.array(quizInputSchema).max(80).optional(),
    true_false: z.array(trueFalseInputSchema).max(80).optional(),
    commitment: commitmentInputSchema.optional(),
    tasks: z.array(taskInputSchema).max(40).optional(),
    habit: z.object({ title: z.string().trim().min(1).max(500), description: z.string().max(2000).optional(), emoji: z.string().max(32).optional() }).strict().optional(),
    sources: z.array(sourceInputSchema).max(40).optional(),
  })
  .strict();

export const stepImportStationSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    order: z.number().int().min(0).max(9999).optional(),
    description: z.string().max(5000).optional(),
  })
  .strict();

export type StepImportLesson = z.infer<typeof stepImportLessonSchema>;
export type StepImportStation = z.infer<typeof stepImportStationSchema>;

// ── Plan types ──────────────────────────────────────────────────────────────────────────────────────

export type StepImportIssue = {
  /** 1-based lesson number in the file; null = file-level. */
  lesson: number | null;
  /** Markdown line (1-based) when known. */
  line?: number;
  field?: string;
  message: string;
};

export type ExistingStation = { id: string; title: string; sort_order: number };
export type ExistingStep = {
  id: string;
  title: string;
  station_id: string | null;
  step_number: number;
  is_published: boolean;
  text_content?: string | null;
  quiz_questions?: unknown;
  game_items?: unknown;
};

export type PlannedStation = { title: string; sort_order: number; description: string | null };

export type PlannedLesson = {
  /** 1-based position in the file. */
  index: number;
  action: 'create' | 'update';
  /** Existing step id (update) */
  id?: string;
  title: string;
  station: { kind: 'existing'; id: string; title: string } | { kind: 'new'; title: string } | null;
  step_number: number | null;
  /** Update of a published lesson: the change is visible to users right away. */
  was_published: boolean;
  /** Hebrew labels of the parts that will be written. */
  parts: string[];
  /** DB payload without station_id (set at write time, new stations get their id then). */
  payload: Record<string, unknown>;
  /** Normalised lesson content, for the read-only preview. */
  preview: {
    video: { provider: string; id: string | null; url: string | null } | null;
    summary: string | null;
    text: string | null;
    quiz: { question: string; options: string[]; correct_index: number; explanation: string }[];
    true_false: { statement: string; is_true: boolean; explanation: string }[];
    commitment: { text: string; emoji: string; description: string } | null;
    tasks: { title: string; emoji: string; schedule: string }[];
  };
};

export type StepImportPlan = {
  ok: boolean;
  format: StepImportFormat;
  errors: StepImportIssue[];
  warnings: StepImportIssue[];
  stations: PlannedStation[];
  lessons: PlannedLesson[];
  counts: { create: number; update: number; newStations: number };
};

export type ParsedImportFile = {
  stations: unknown[];
  lessons: unknown[];
  /** Markdown: 1-based line where each lesson starts. */
  lessonLines?: number[];
  errors: StepImportIssue[];
};

// ── Field labels / zod → Hebrew ─────────────────────────────────────────────────────────────────────

const FIELD_LABELS: Record<string, string> = {
  id: 'מזהה',
  station: 'תחנה',
  title: 'כותרת',
  description: 'תיאור',
  order: 'סדר',
  duration_minutes: 'משך בדקות',
  video_url: 'קישור וידאו',
  video_title: 'כותרת וידאו',
  text: 'טקסט',
  summary: 'סיכום',
  quiz: 'שאלות',
  true_false: 'נכון או לא נכון',
  commitment: 'התחייבות',
  tasks: 'משימות',
  question: 'שאלה',
  options: 'אפשרויות',
  correct: 'תשובה נכונה',
  explanation: 'הסבר',
  statement: 'משפט',
  is_true: 'נכון/לא נכון',
  emoji: 'אימוג׳י',
  schedule: 'תזמון',
  levels: 'רמות קושי',
  habit: 'הרגל',
  sources: 'מקורות',
  url: 'קישור',
  finding: 'ממצא',
  lessons: 'שיעורים',
  stations: 'תחנות',
  quiz_questions: 'שאלות',
  game_items: 'נכון או לא נכון',
  summary_text: 'סיכום',
  text_content: 'טקסט',
  step_number: 'סדר',
  video_external_id: 'קישור וידאו',
  video_external_url: 'קישור וידאו',
};

function fieldLabel(path: ReadonlyArray<PropertyKey>): string {
  return path
    .map((p) => (typeof p === 'number' ? `#${p + 1}` : FIELD_LABELS[String(p)] ?? String(p)))
    .join(' › ');
}

function zodIssueMessage(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return /received undefined/.test(issue.message) ? 'שדה חובה חסר' : `סוג ערך שגוי (צריך ${issue.expected})`;
    case 'too_small':
      if (issue.path[issue.path.length - 1] === 'correct') return 'לא סומנה תשובה נכונה';
      return issue.origin === 'string' ? 'השדה ריק' : `צריך לפחות ${String(issue.minimum)}`;
    case 'too_big':
      return issue.origin === 'string' ? `ארוך מדי (עד ${String(issue.maximum)} תווים)` : `יותר מדי (עד ${String(issue.maximum)})`;
    case 'unrecognized_keys':
      return `שדה לא מוכר: ${issue.keys.join(', ')}`;
    case 'invalid_value':
      return `ערך לא מוכר (אפשר: ${issue.values.map(String).join(', ')})`;
    case 'invalid_format':
      return issue.format === 'uuid' ? 'מזהה לא תקין (צריך UUID)' : 'פורמט לא תקין';
    case 'invalid_union':
      return 'ערך לא תקין';
    default:
      return issue.message;
  }
}

function zodIssues(error: z.ZodError, lesson: number | null, line?: number): StepImportIssue[] {
  return error.issues.map((issue) => ({
    lesson,
    line,
    field: issue.path.length ? fieldLabel(issue.path) : undefined,
    message: zodIssueMessage(issue),
  }));
}

// ── Parsers ─────────────────────────────────────────────────────────────────────────────────────────

export function parseJsonImport(source: string): ParsedImportFile {
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^﻿/, ''));
  } catch (e) {
    return {
      stations: [],
      lessons: [],
      errors: [{ lesson: null, message: `קובץ JSON לא תקין: ${e instanceof Error ? e.message : 'שגיאת תחביר'}` }],
    };
  }
  if (Array.isArray(raw)) return { stations: [], lessons: raw, errors: [] };
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const extra = Object.keys(obj).filter((k) => k !== 'lessons' && k !== 'stations' && k !== '$schema' && k !== 'version');
    const errors: StepImportIssue[] = extra.length
      ? [{ lesson: null, message: `שדה לא מוכר בראש הקובץ: ${extra.join(', ')}` }]
      : [];
    if (!Array.isArray(obj.lessons)) {
      errors.push({ lesson: null, field: 'שיעורים', message: 'חסרה רשימת "lessons"' });
      return { stations: [], lessons: [], errors };
    }
    if (obj.stations !== undefined && !Array.isArray(obj.stations)) {
      errors.push({ lesson: null, field: 'תחנות', message: '"stations" חייב להיות רשימה' });
    }
    return { stations: Array.isArray(obj.stations) ? obj.stations : [], lessons: obj.lessons, errors };
  }
  return { stations: [], lessons: [], errors: [{ lesson: null, message: 'הקובץ צריך להכיל רשימת שיעורים' }] };
}

const MD_META_KEYS: Record<string, keyof StepImportLesson> = {
  'מזהה': 'id',
  id: 'id',
  'סדר': 'order',
  order: 'order',
  'משך': 'duration_minutes',
  duration: 'duration_minutes',
  'וידאו': 'video_url',
  video: 'video_url',
  'כותרת וידאו': 'video_title',
  video_title: 'video_title',
  'תיאור': 'description',
  description: 'description',
  'תחנה': 'station',
  station: 'station',
};

type MdSection = 'text' | 'summary' | 'quiz' | 'true_false' | 'commitment' | 'tasks';

const MD_SECTIONS: Record<string, MdSection> = {
  'טקסט': 'text',
  'תוכן': 'text',
  text: 'text',
  'סיכום': 'summary',
  summary: 'summary',
  'שאלות': 'quiz',
  'חידון': 'quiz',
  quiz: 'quiz',
  'נכון או לא נכון': 'true_false',
  'נכון או לא': 'true_false',
  'משחק': 'true_false',
  true_false: 'true_false',
  'התחייבות': 'commitment',
  commitment: 'commitment',
  'משימות': 'tasks',
  tasks: 'tasks',
};

const MD_SCHEDULES: Record<string, (typeof TASK_SCHEDULES)[number]> = {
  'חד פעמית': 'one_time',
  'חד-פעמית': 'one_time',
  'יומית': 'daily',
  'שבועית': 'weekly',
  'חודשית': 'monthly',
  one_time: 'one_time',
  daily: 'daily',
  weekly: 'weekly',
  monthly: 'monthly',
};

const LEADING_EMOJI = /^(\p{Extended_Pictographic}(?:[️‍]|\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u;

function stripPrefix(text: string, prefixes: string[]): string {
  const t = text.trim();
  for (const p of prefixes) {
    const m = t.match(new RegExp(`^${p}\\s*[:：-]\\s*`, 'i'));
    if (m) return t.slice(m[0].length).trim();
  }
  return t;
}

/**
 * Markdown format (see docs/content-guide-he.md):
 *   # תחנה: <title>           — station for the lessons below
 *   ## שיעור: <title>         — a lesson; then `key: value` lines (סדר / משך / וידאו / כותרת וידאו / תיאור / מזהה)
 *   ### טקסט | סיכום | שאלות | נכון או לא נכון | התחייבות | משימות
 * Quiz: `1. question`, options `- [ ] wrong` / `- [x] right`, explanation `> ...`.
 * True/false: `- [נכון] statement` / `- [לא נכון] statement`, explanation `> ...`.
 * Commitment: first line (optional leading emoji) is the text, the rest is the description.
 * Tasks: `- <emoji> title | יומית`.
 */
export function parseMarkdownImport(source: string): ParsedImportFile {
  const lines = source.replace(/^﻿/, '').split(/\r?\n/);
  const lessons: Record<string, unknown>[] = [];
  const lessonLines: number[] = [];
  const errors: StepImportIssue[] = [];
  let station: string | undefined;
  let cur: Record<string, unknown> | null = null;
  let section: MdSection | null = null;
  let buf: string[] = [];
  let quiz: { question: string; options: string[]; correct: number; explanation?: string }[] = [];
  let tf: { statement: string; is_true: boolean; explanation?: string }[] = [];
  let tasks: { title: string; emoji?: string; schedule?: string }[] = [];

  const err = (lineNo: number, message: string) =>
    errors.push({ lesson: cur ? lessons.length + 1 : null, line: lineNo, message });

  const flushSection = () => {
    if (!cur || !section) return;
    const text = buf.join('\n').trim();
    if (section === 'text' && text) cur.text = text;
    if (section === 'summary' && text) cur.summary = text;
    if (section === 'commitment' && text) {
      const [first, ...rest] = text.split('\n');
      const m = first.match(LEADING_EMOJI);
      cur.commitment = {
        text: m ? first.slice(m[0].length).trim() : first.trim(),
        ...(m ? { emoji: m[1] } : {}),
        ...(rest.join('\n').trim() ? { description: rest.join('\n').trim() } : {}),
      };
    }
    if (section === 'quiz') {
      cur.quiz = quiz;
    }
    if (section === 'true_false') cur.true_false = tf;
    if (section === 'tasks') cur.tasks = tasks;
    section = null;
    buf = [];
    quiz = [];
    tf = [];
    tasks = [];
  };

  const flushLesson = () => {
    flushSection();
    if (cur) lessons.push(cur);
    cur = null;
  };

  lines.forEach((rawLine, i) => {
    const lineNo = i + 1;
    const line = rawLine.trimEnd();
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const text = h[2].trim();
      if (level === 1) {
        flushLesson();
        station = stripPrefix(text, ['תחנה', 'station']) || undefined;
        return;
      }
      if (level === 2) {
        flushLesson();
        cur = { title: stripPrefix(text, ['שיעור', 'צעד', 'lesson', 'step']) };
        if (station) cur.station = station;
        lessonLines.push(lineNo);
        return;
      }
      if (!cur) {
        err(lineNo, 'כותרת ### מופיעה לפני שיעור (##)');
        return;
      }
      flushSection();
      const key = text.replace(/[:：]\s*$/, '').trim().toLowerCase();
      const sec = MD_SECTIONS[key] ?? MD_SECTIONS[text.replace(/[:：]\s*$/, '').trim()];
      if (!sec) {
        err(lineNo, `חלק לא מוכר: "${text}" (אפשר: טקסט, סיכום, שאלות, נכון או לא נכון, התחייבות, משימות)`);
        return;
      }
      section = sec;
      return;
    }

    if (!cur) {
      if (line.trim() && !line.trim().startsWith('<!--')) err(lineNo, 'טקסט מחוץ לשיעור — כל שיעור מתחיל ב-## כותרת');
      return;
    }

    if (!section) {
      if (!line.trim()) return;
      const m = line.match(/^\s*([^:：]{1,30})\s*[:：]\s*(.*)$/);
      const field = m ? MD_META_KEYS[m[1].trim()] ?? MD_META_KEYS[m[1].trim().toLowerCase()] : undefined;
      if (!m || !field) {
        err(lineNo, `שורה לא מוכרת בפרטי השיעור: "${line.trim().slice(0, 60)}" (אפשר: סדר, משך, וידאו, כותרת וידאו, תיאור, מזהה, תחנה)`);
        return;
      }
      const value = m[2].trim();
      if (field === 'order' || field === 'duration_minutes') {
        const n = Number(value);
        if (!Number.isInteger(n)) {
          err(lineNo, `"${m[1].trim()}" צריך להיות מספר שלם`);
          return;
        }
        cur[field] = n;
      } else {
        cur[field] = value;
      }
      return;
    }

    if (section === 'quiz') {
      const t = line.trim();
      if (!t) return;
      const q = t.match(/^(?:\d+[.)]|\?)\s+(.*)$/);
      const opt = t.match(/^[-*]\s*\[( |x|X|✓|v|V)?\]\s*(.*)$/);
      const expl = t.match(/^>\s*(?:הסבר\s*[:：]\s*)?(.*)$/);
      if (q && !opt) {
        quiz.push({ question: q[1].trim(), options: [], correct: 0 });
        return;
      }
      const last = quiz[quiz.length - 1];
      if (opt) {
        if (!last) return err(lineNo, 'אפשרות תשובה לפני שאלה (שאלה מתחילה ב-"1. ")');
        last.options.push(opt[2].trim());
        if (opt[1] && opt[1] !== ' ') {
          if (last.correct) err(lineNo, `בשאלה "${last.question.slice(0, 40)}" סומנה יותר מתשובה נכונה אחת`);
          else last.correct = last.options.length;
        }
        return;
      }
      if (expl) {
        if (!last) return err(lineNo, 'הסבר לפני שאלה');
        last.explanation = [last.explanation, expl[1].trim()].filter(Boolean).join('\n');
        return;
      }
      err(lineNo, 'שורה לא מוכרת בשאלות (שאלה: "1. ...", אפשרות: "- [ ] ...", נכונה: "- [x] ...", הסבר: "> ...")');
      return;
    }

    if (section === 'true_false') {
      const t = line.trim();
      if (!t) return;
      const item = t.match(/^[-*]\s*\[(נכון|לא נכון|true|false|v|x)\]\s*(.*)$/i);
      const expl = t.match(/^>\s*(?:הסבר\s*[:：]\s*)?(.*)$/);
      if (item) {
        const v = item[1].toLowerCase();
        tf.push({ statement: item[2].trim(), is_true: v === 'נכון' || v === 'true' || v === 'v' });
        return;
      }
      const last = tf[tf.length - 1];
      if (expl && last) {
        last.explanation = [last.explanation, expl[1].trim()].filter(Boolean).join('\n');
        return;
      }
      err(lineNo, 'שורה לא מוכרת בנכון או לא נכון (משפט: "- [נכון] ..." או "- [לא נכון] ...", הסבר: "> ...")');
      return;
    }

    if (section === 'tasks') {
      const t = line.trim();
      if (!t) return;
      const m = t.match(/^[-*]\s+(.*)$/);
      if (!m) return err(lineNo, 'משימה מתחילה ב-"- "');
      const [titlePart, schedPart] = m[1].split('|').map((s) => s.trim());
      const em = titlePart.match(LEADING_EMOJI);
      const task: { title: string; emoji?: string; schedule?: string } = {
        title: em ? titlePart.slice(em[0].length).trim() : titlePart,
        ...(em ? { emoji: em[1] } : {}),
      };
      if (schedPart) {
        const s = MD_SCHEDULES[schedPart] ?? MD_SCHEDULES[schedPart.toLowerCase()];
        if (!s) err(lineNo, `תזמון לא מוכר: "${schedPart}" (אפשר: חד פעמית, יומית, שבועית, חודשית)`);
        else task.schedule = s;
      }
      tasks.push(task);
      return;
    }

    buf.push(rawLine);
  });
  flushLesson();

  if (!lessons.length && !errors.length) {
    errors.push({ lesson: null, message: 'לא נמצאו שיעורים. כל שיעור מתחיל בשורה "## שיעור: כותרת"' });
  }
  return { stations: [], lessons, lessonLines, errors };
}

/** Markdown when the text starts with a heading; JSON when it starts with { or [. */
export function detectImportFormat(source: string): StepImportFormat {
  const t = source.replace(/^﻿/, '').trimStart();
  return t.startsWith('{') || t.startsWith('[') ? 'json' : 'markdown';
}

// ── Video URL → provider fields (same shape StepEditor saves) ──────────────────────────────────────

export type ParsedVideo = { provider: 'youtube' | 'vimeo' | 'bunny' | 'custom'; id: string | null; url: string | null };

export function parseVideoUrl(raw: string): ParsedVideo | null {
  const value = raw.trim();
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? { provider: 'youtube', id, url: null } : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v') ?? u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ?? '';
    return /^[A-Za-z0-9_-]{6,20}$/.test(v) ? { provider: 'youtube', id: v, url: null } : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = u.pathname.match(/(\d{5,})/)?.[1];
    return id ? { provider: 'vimeo', id, url: null } : null;
  }
  if (host === 'video.nurawell.ai' || host.endsWith('.b-cdn.net') || host === 'mediadelivery.net' || host.endsWith('.mediadelivery.net')) {
    const id = u.pathname.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? null;
    return { provider: 'bunny', id, url: value };
  }
  return { provider: 'custom', id: null, url: value };
}

// ── Plan ────────────────────────────────────────────────────────────────────────────────────────────

const PLACEHOLDER_STATION_ID = '00000000-0000-4000-8000-000000000000';

export function normTitle(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

type TtsCarrier = { id?: string; question?: string; statement?: string; tts?: unknown };

/** Keep id + cached audio of questions whose text did not change (TTS is keyed by content). */
function reuseByText(existing: unknown, key: 'question' | 'statement'): Map<string, TtsCarrier> {
  const out = new Map<string, TtsCarrier>();
  if (!Array.isArray(existing)) return out;
  for (const row of existing as TtsCarrier[]) {
    const text = row?.[key];
    if (typeof text === 'string' && text.trim()) out.set(text.trim(), row);
  }
  return out;
}

export function parseStepImport(source: string, format?: StepImportFormat): ParsedImportFile & { format: StepImportFormat } {
  const fmt = format ?? detectImportFormat(source);
  if (source.length > STEP_IMPORT_MAX_SOURCE_CHARS) {
    return {
      format: fmt,
      stations: [],
      lessons: [],
      errors: [{ lesson: null, message: `הקובץ גדול מדי (עד ${STEP_IMPORT_MAX_SOURCE_CHARS.toLocaleString('he-IL')} תווים). פצלו לכמה קבצים.` }],
    };
  }
  return { format: fmt, ...(fmt === 'json' ? parseJsonImport(source) : parseMarkdownImport(source)) };
}

export function buildStepImportPlan(params: {
  source: string;
  format?: StepImportFormat;
  existingStations: ExistingStation[];
  existingSteps: ExistingStep[];
}): StepImportPlan {
  const parsed = parseStepImport(params.source, params.format);
  const errors: StepImportIssue[] = [...parsed.errors];
  const warnings: StepImportIssue[] = [];
  const plannedStations: PlannedStation[] = [];
  const lessons: PlannedLesson[] = [];

  if (parsed.lessons.length > STEP_IMPORT_MAX_LESSONS) {
    errors.push({ lesson: null, message: `יותר מדי שיעורים בקובץ אחד (${parsed.lessons.length}; עד ${STEP_IMPORT_MAX_LESSONS})` });
  }

  const stationByTitle = new Map(params.existingStations.map((s) => [normTitle(s.title), s]));
  const stationByOrder = new Map<number, ExistingStation[]>();
  for (const s of params.existingStations) stationByOrder.set(s.sort_order, [...(stationByOrder.get(s.sort_order) ?? []), s]);
  const stepById = new Map(params.existingSteps.map((s) => [s.id, s]));
  let nextStationOrder = Math.max(0, ...params.existingStations.map((s) => s.sort_order)) + 1;
  let nextStepNumber = Math.max(0, ...params.existingSteps.map((s) => s.step_number)) + 1;

  // Stations declared at the top (JSON): only used for new stations' order/description.
  const declared = new Map<string, StepImportStation>();
  parsed.stations.forEach((raw, i) => {
    const r = stepImportStationSchema.safeParse(raw);
    if (!r.success) {
      errors.push(...zodIssues(r.error, null).map((e) => ({ ...e, field: `תחנות › #${i + 1}${e.field ? ` › ${e.field}` : ''}` })));
      return;
    }
    declared.set(normTitle(r.data.title), r.data);
  });

  const ensureNewStation = (title: string): PlannedStation => {
    const key = normTitle(title);
    const found = plannedStations.find((s) => normTitle(s.title) === key);
    if (found) return found;
    const d = declared.get(key);
    const st: PlannedStation = {
      title: title.trim(),
      sort_order: d?.order ?? nextStationOrder++,
      description: d?.description?.trim() || null,
    };
    plannedStations.push(st);
    return st;
  };

  const seenKeys = new Map<string, number>();
  const seenIds = new Map<string, number>();

  parsed.lessons.forEach((raw, i) => {
    const n = i + 1;
    const line = parsed.lessonLines?.[i];
    const r = stepImportLessonSchema.safeParse(raw);
    if (!r.success) {
      errors.push(...zodIssues(r.error, n, line));
      return;
    }
    const L = r.data;
    const lessonErr = (message: string, field?: string) => errors.push({ lesson: n, line, field, message });

    // Station
    let station: PlannedLesson['station'] = null;
    if (typeof L.station === 'number') {
      const matches = stationByOrder.get(L.station) ?? [];
      if (matches.length !== 1) {
        lessonErr(matches.length ? `יש כמה תחנות במספר ${L.station} — כתבו את שם התחנה` : `אין תחנה במספר ${L.station}`, 'תחנה');
        return;
      }
      station = { kind: 'existing', id: matches[0].id, title: matches[0].title };
    } else if (typeof L.station === 'string') {
      const ex = stationByTitle.get(normTitle(L.station));
      if (ex) station = { kind: 'existing', id: ex.id, title: ex.title };
      else {
        const st = ensureNewStation(L.station);
        station = { kind: 'new', title: st.title };
      }
    }

    // Match an existing step (idempotent re-import)
    let match: ExistingStep | undefined;
    if (L.id) {
      match = stepById.get(L.id);
      if (!match) {
        lessonErr('לא נמצא שיעור עם המזהה הזה. מחקו את השורה "מזהה" כדי ליצור שיעור חדש.', 'מזהה');
        return;
      }
      if (seenIds.has(L.id)) {
        lessonErr(`אותו מזהה מופיע גם בשיעור ${seenIds.get(L.id)}`, 'מזהה');
        return;
      }
      seenIds.set(L.id, n);
    } else {
      const stationId = station?.kind === 'existing' ? station.id : null;
      const candidates =
        station?.kind === 'new'
          ? []
          : params.existingSteps.filter((s) => (s.station_id ?? null) === stationId && normTitle(s.title) === normTitle(L.title));
      if (candidates.length > 1) {
        lessonErr(`יש ${candidates.length} שיעורים קיימים בשם הזה באותה תחנה — הוסיפו "מזהה" כדי לבחור אחד`, 'כותרת');
        return;
      }
      match = candidates[0];
    }
    const key = `${station ? normTitle(station.title) : '-'}|${normTitle(L.title)}`;
    if (seenKeys.has(key) && !L.id) {
      lessonErr(`שיעור בשם הזה באותה תחנה כבר מופיע בקובץ (שיעור ${seenKeys.get(key)})`, 'כותרת');
      return;
    }
    seenKeys.set(key, n);

    // Video
    let video: ParsedVideo | null = null;
    if (L.video_url) {
      video = parseVideoUrl(L.video_url);
      if (!video) {
        lessonErr('קישור וידאו לא תקין (צריך כתובת מלאה שמתחילה ב-https://)', 'קישור וידאו');
        return;
      }
    }

    // Build the DB payload (only the parts present in the file → updates never wipe other fields)
    const payload: Record<string, unknown> = { title: L.title };
    const parts: string[] = [];
    if (L.description !== undefined) {
      payload.description = L.description.trim() || null;
      parts.push('תיאור');
    }
    let stepNumber: number | null = match ? match.step_number : null;
    if (L.order !== undefined) {
      payload.step_number = L.order;
      stepNumber = L.order;
    } else if (!match) {
      payload.step_number = nextStepNumber;
      stepNumber = nextStepNumber;
    }
    if (stepNumber !== null && !match) nextStepNumber = Math.max(nextStepNumber, stepNumber + 1);
    if (L.duration_minutes !== undefined) payload.duration_minutes = L.duration_minutes;
    if (video) {
      payload.video_provider = video.provider;
      payload.video_external_id = video.id;
      payload.video_external_url = video.url;
      parts.push('וידאו');
    }
    if (L.video_title !== undefined) payload.video_title = L.video_title.trim() || null;
    if (L.summary !== undefined) {
      payload.summary_text = L.summary.trim() || null;
      parts.push('סיכום');
    }
    if (L.text !== undefined) {
      // Keep the in-video attention stops that were set in the editor; replace only the free text.
      const stops = parseImmersiveAttentionStops(match?.text_content ?? null);
      payload.text_content = serializeImmersiveAttentionStops(stops, L.text.trim());
      parts.push('טקסט');
    }
    const quizReuse = reuseByText(match?.quiz_questions, 'question');
    const quiz = (L.quiz ?? []).map((q) => {
      const prev = quizReuse.get(q.question.trim());
      return {
        id: prev?.id ?? genId('q'),
        question: q.question.trim(),
        options: q.options.map((o) => o.trim()),
        correct_index: q.correct - 1,
        explanation: q.explanation?.trim() ?? '',
        ...(prev?.tts ? { tts: prev.tts } : {}),
      };
    });
    if (L.quiz !== undefined) {
      payload.quiz_questions = quiz;
      parts.push(`${quiz.length} שאלות`);
    }
    const gameReuse = reuseByText(match?.game_items, 'statement');
    const game = (L.true_false ?? []).map((g) => {
      const prev = gameReuse.get(g.statement.trim());
      return {
        id: prev?.id ?? genId('g'),
        statement: g.statement.trim(),
        is_true: g.is_true,
        explanation: g.explanation?.trim() ?? '',
        ...(prev?.tts ? { tts: prev.tts } : {}),
      };
    });
    if (L.true_false !== undefined) {
      payload.game_items = game;
      parts.push(`${game.length} משפטי נכון/לא נכון`);
    }
    const commitment = L.commitment
      ? { text: L.commitment.text.trim(), emoji: L.commitment.emoji?.trim() || '🎯', description: L.commitment.description?.trim() ?? '' }
      : null;
    if (L.commitment !== undefined) {
      payload.commitment = commitment;
      parts.push('התחייבות');
    }
    const tasks = (L.tasks ?? []).map((t) => ({
      id: genId('t'),
      title: t.title.trim(),
      description: t.description?.trim() || null,
      emoji: t.emoji?.trim() || '✅',
      schedule: t.schedule ?? 'one_time',
      times_per_day: 1,
      weekly_day: 0,
      ...(t.levels
        ? {
            leveling: {
              levels: t.levels.map((l, order) => ({
                id: `level-${order}`,
                label: l.label,
                description: l.description,
                order,
                is_recommended: l.role === 'recommended',
                is_minimum_viable: l.role === 'minimum',
              })),
              start_level_id: `level-${t.levels.findIndex((l) => l.role === 'recommended')}`,
              recommended_level_id: `level-${t.levels.findIndex((l) => l.role === 'recommended')}`,
              level_up_after_success_days: 7,
              allow_user_downgrade: true,
              allow_user_upgrade: true,
            },
          }
        : {}),
    }));
    if (L.tasks !== undefined) {
      payload.tasks = tasks;
      parts.push(`${tasks.length} משימות`);
    }
    if (L.habit) {
      payload.habits = [{ id: genId('h'), title: L.habit.title, description: L.habit.description?.trim() || null, emoji: L.habit.emoji?.trim() || '🌱', frequency: 'daily' }];
      parts.push('הרגל');
    }
    if (L.sources !== undefined) {
      payload.researches = L.sources.map((s) => ({ id: genId('r'), title: s.title, authors: s.authors, year: s.year, journal: s.journal ?? '', finding: s.finding, url: s.url, ...(s.limitations ? { limitations: s.limitations } : {}), ...(s.evidence_level ? { evidence_level: s.evidence_level } : {}) }));
      parts.push(`${L.sources.length} מקורות`);
    }
    if (!match) payload.is_published = false;

    // Same schema as the editor's save → identical rows.
    const withStation = station ? { ...payload, station_id: station.kind === 'existing' ? station.id : PLACEHOLDER_STATION_ID } : payload;
    const check = match
      ? journeyStepPatchSchema.safeParse({ ...withStation, id: match.id })
      : journeyStepInsertSchema.safeParse(withStation);
    if (!check.success) {
      errors.push(...zodIssues(check.error, n, line));
      return;
    }

    if (quiz.some((q) => !q.explanation)) {
      warnings.push({ lesson: n, line, field: 'שאלות', message: 'יש שאלות בלי הסבר — ההסבר מוצג אחרי התשובה' });
    }
    if (match?.is_published) {
      warnings.push({ lesson: n, line, message: 'השיעור כבר מפורסם — השינוי יופיע למשתמשים מיד' });
    }
    if (station?.kind === 'new') {
      warnings.push({ lesson: n, line, field: 'תחנה', message: `תיווצר תחנה חדשה: "${station.title}" (אם זו שגיאת כתיב — תקנו את השם)` });
    }

    lessons.push({
      index: n,
      action: match ? 'update' : 'create',
      id: match?.id,
      title: L.title,
      station,
      step_number: stepNumber,
      was_published: Boolean(match?.is_published),
      parts,
      payload,
      preview: {
        video,
        summary: L.summary?.trim() || null,
        text: L.text?.trim() || null,
        quiz: quiz.map(({ question, options, correct_index, explanation }) => ({ question, options, correct_index, explanation })),
        true_false: game.map(({ statement, is_true, explanation }) => ({ statement, is_true, explanation })),
        commitment,
        tasks: tasks.map((t) => ({ title: t.title, emoji: t.emoji, schedule: t.schedule })),
      },
    });
  });

  // Duplicate new-station warnings collapse to one per station.
  const seenWarn = new Set<string>();
  const dedupedWarnings = warnings.filter((w) => {
    if (!w.message.startsWith('תיווצר תחנה חדשה')) return true;
    if (seenWarn.has(w.message)) return false;
    seenWarn.add(w.message);
    return true;
  });

  return {
    ok: errors.length === 0 && lessons.length > 0,
    format: parsed.format,
    errors,
    warnings: dedupedWarnings,
    stations: plannedStations,
    lessons,
    counts: {
      create: lessons.filter((l) => l.action === 'create').length,
      update: lessons.filter((l) => l.action === 'update').length,
      newStations: plannedStations.length,
    },
  };
}

// ── Templates (download + "copy example" in the console, and the docs) ───────────────────────────

export const STEP_IMPORT_MARKDOWN_TEMPLATE = `# תחנה: יסודות קלים

## שיעור: למה מים לפני הארוחה עוזרים
סדר: 12
משך: 7
וידאו: https://www.youtube.com/watch?v=dQw4w9WgXcQ
כותרת וידאו: כוס מים אחת, הבדל גדול
תיאור: שיעור קצר על שתייה לפני ארוחה

### טקסט
כוס מים לפני הארוחה עוזרת להרגיש שובע מוקדם יותר.
אפשר לכתוב כאן כמה פסקאות.

### סיכום
- כוס מים לפני כל ארוחה
- לא צריך יותר מזה כדי להתחיל

### שאלות
1. מתי הכי כדאי לשתות כוס מים?
- [ ] אחרי הארוחה
- [x] כחצי שעה לפני הארוחה
- [ ] רק בבוקר
> מים לפני הארוחה עוזרים להגיע אליה פחות רעבים.

2. כמה מים צריך כדי להתחיל?
- [x] כוס אחת
- [ ] שלושה ליטרים
> מתחילים בקטן, ומוסיפים כשזה נהיה הרגל.

### נכון או לא נכון
- [נכון] שתייה לפני ארוחה יכולה להפחית את כמות האוכל
> ההשפעה מתונה, אבל עקבית.
- [לא נכון] מים שורפים קלוריות של ארוחה שלמה
> אין דבר כזה — מים עוזרים לשובע, לא "שורפים".

### התחייבות
💧 אשתה כוס מים לפני כל ארוחה השבוע
אפשר להשאיר בקבוק על השולחן כתזכורת.

### משימות
- 💧 כוס מים לפני ארוחת צהריים | יומית
- 🛒 לקנות בקבוק מים קבוע | חד פעמית
`;

export const STEP_IMPORT_JSON_TEMPLATE = JSON.stringify(
  {
    stations: [{ title: 'יסודות קלים', order: 2, description: 'תיאור קצר של התחנה (רק לתחנה חדשה)' }],
    lessons: [
      {
        station: 'יסודות קלים',
        title: 'למה מים לפני הארוחה עוזרים',
        order: 12,
        duration_minutes: 7,
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        video_title: 'כוס מים אחת, הבדל גדול',
        description: 'שיעור קצר על שתייה לפני ארוחה',
        text: 'כוס מים לפני הארוחה עוזרת להרגיש שובע מוקדם יותר.',
        summary: '- כוס מים לפני כל ארוחה\n- לא צריך יותר מזה כדי להתחיל',
        quiz: [
          {
            question: 'מתי הכי כדאי לשתות כוס מים?',
            options: ['אחרי הארוחה', 'כחצי שעה לפני הארוחה', 'רק בבוקר'],
            correct: 2,
            explanation: 'מים לפני הארוחה עוזרים להגיע אליה פחות רעבים.',
          },
        ],
        true_false: [
          { statement: 'שתייה לפני ארוחה יכולה להפחית את כמות האוכל', is_true: true, explanation: 'ההשפעה מתונה, אבל עקבית.' },
          { statement: 'מים שורפים קלוריות של ארוחה שלמה', is_true: false, explanation: 'מים עוזרים לשובע, לא "שורפים".' },
        ],
        commitment: { text: 'אשתה כוס מים לפני כל ארוחה השבוע', emoji: '💧', description: 'אפשר להשאיר בקבוק על השולחן כתזכורת.' },
        tasks: [{ title: 'כוס מים לפני ארוחת צהריים', emoji: '💧', schedule: 'daily' }],
      },
    ],
  },
  null,
  2,
);
