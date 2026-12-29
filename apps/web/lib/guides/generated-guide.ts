/** Turns the guide generator's raw model output into lessons the guide API accepts (POST /admin/guides/[id]/lessons). */

export const GUIDE_LESSON_TYPES = ['video', 'audio', 'text', 'pdf', 'presentation', 'mixed'] as const;
export type GuideLessonType = (typeof GUIDE_LESSON_TYPES)[number];

export type GeneratedLesson = {
  title: string;
  description: string;
  lesson_type: GuideLessonType;
  text_content: string;
  duration_minutes: number;
  tasks: Array<{ id: string; title: string; description?: string; is_required: boolean }>;
  habits: Array<{ id: string; title: string; emoji?: string; frequency: 'daily' | 'weekly' }>;
  sort_order: number;
};

export type GeneratedStation = {
  title: string;
  description: string;
  /** תמונת רקע - AI בוחר מילות חיפוש */
  coverImage: { searchQuery: string; provider?: 'pixabay' | 'pexels' };
  lessons: GeneratedLesson[];
  sort_order: number;
};

export type GeneratedGuide = {
  title: string;
  description: string;
  clarification_questions: string[];
  stations: GeneratedStation[];
};

type Raw = Record<string, unknown>;
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const objects = (v: unknown): Raw[] =>
  Array.isArray(v) ? v.filter((x): x is Raw => Boolean(x) && typeof x === 'object' && !Array.isArray(x)) : [];
const order = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback);

let idCounter = 0;
function genId(): string {
  idCounter += 1;
  return `gl-${Date.now().toString(36)}-${idCounter}`;
}

function normalizeLesson(l: Raw, index: number): GeneratedLesson {
  const title = text(l.title, 200) || `פרק ${index + 1}`;
  const description = text(l.description, 3000);
  const minutes = Math.round(Number(l.duration_minutes));
  return {
    title,
    description,
    lesson_type: GUIDE_LESSON_TYPES.find((t) => t === l.lesson_type) ?? 'text',
    text_content: text(l.text_content, 100_000) || `<p>${description || title}</p>`,
    duration_minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : 15,
    tasks: objects(l.tasks).map((t) => ({
      id: text(t.id, 100) || genId(),
      title: text(t.title, 300) || 'משימה',
      ...(text(t.description, 1000) ? { description: text(t.description, 1000) } : {}),
      is_required: typeof t.is_required === 'boolean' ? t.is_required : true,
    })),
    habits: objects(l.habits).map((h) => ({
      id: text(h.id, 100) || genId(),
      title: text(h.title, 300) || 'הרגל',
      emoji: text(h.emoji, 16) || '🌱',
      frequency: h.frequency === 'weekly' ? 'weekly' : 'daily',
    })),
    sort_order: order(l.sort_order, index),
  };
}

export function normalizeGuide(value: unknown): GeneratedGuide {
  const raw = (value && typeof value === 'object' ? value : {}) as Raw;
  return {
    title: text(raw.title, 200) || 'מדריך חדש',
    description: text(raw.description, 5000),
    clarification_questions: (Array.isArray(raw.clarification_questions) ? raw.clarification_questions : [])
      .map((q) => text(q, 500))
      .filter(Boolean)
      .slice(0, 4),
    stations: objects(raw.stations).map((s, si) => {
      const cover = (s.coverImage && typeof s.coverImage === 'object' ? s.coverImage : {}) as Raw;
      return {
        title: text(s.title, 200) || `תחנה ${si + 1}`,
        description: text(s.description, 3000),
        coverImage: {
          searchQuery: text(cover.searchQuery, 200) || 'בריאות כושר',
          provider: cover.provider === 'pixabay' || cover.provider === 'pexels' ? cover.provider : undefined,
        },
        lessons: objects(s.lessons).map(normalizeLesson),
        sort_order: order(s.sort_order, si),
      };
    }),
  };
}

/** A guide holds one list of lessons; the model writes stations. Keeps reading order and numbers 0..n across stations. */
export function flattenStations(stations: GeneratedStation[]): GeneratedLesson[] {
  const byOrder = <T extends { sort_order: number }>(items: T[]) => [...items].sort((a, b) => a.sort_order - b.sort_order);
  return byOrder(stations)
    .flatMap((s) => byOrder(s.lessons))
    .map((lesson, i) => ({ ...lesson, sort_order: i }));
}
