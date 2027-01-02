import 'server-only';
import { createClient } from '@/lib/supabase/server';

export type PubCount = { published: number; draft: number };

export type ContentCounts = {
  stations: number | null;
  steps: PubCount | null;
  guides: PubCount | null;
  guideLessons: PubCount | null;
  challengeTasks: { active: number; inactive: number } | null;
  knowledge: number | null;
  media: number | null;
  playlists: PubCount | null;
};

/** Counts for the console content hub. Every number is best-effort: a missing table shows "—", never an error page. */
export async function loadContentCounts(): Promise<ContentCounts> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = (await createClient()) as any;

  const count = async (table: string, filter?: [string, boolean]): Promise<number | null> => {
    try {
      let q = sb.from(table).select('id', { count: 'exact', head: true });
      if (filter) q = q.eq(filter[0], filter[1]);
      const { count: n, error } = await q;
      return error ? null : (n ?? 0);
    } catch {
      return null;
    }
  };
  const pub = async (table: string, column = 'is_published'): Promise<PubCount | null> => {
    // draft = total − published, so rows with a NULL flag count as drafts (that is how the app treats them).
    const [p, total] = await Promise.all([count(table, [column, true]), count(table)]);
    return p === null || total === null ? null : { published: p, draft: Math.max(0, total - p) };
  };

  const [stations, steps, guides, guideLessons, tasks, knowledge, media, playlists] = await Promise.all([
    count('journey_stations'),
    pub('journey_steps'),
    pub('courses'),
    pub('lessons'),
    pub('challenge_task_definitions', 'is_active'),
    count('almog_knowledge'),
    count('media_assets'),
    pub('audio_playlists'),
  ]);

  return {
    stations,
    steps,
    guides,
    guideLessons,
    challengeTasks: tasks ? { active: tasks.published, inactive: tasks.draft } : null,
    knowledge,
    media,
    playlists,
  };
}
