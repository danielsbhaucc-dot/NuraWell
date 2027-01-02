import { describe, expect, it } from 'vitest';
import { openChapters, splitGuideEnrollments, type GuideAccessType } from '../lib/guides/access';

const day = 86_400_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
type Course = { id: string; is_published: boolean; unlock_at: string | null };
const course = (over: Partial<Course> = {}): Course => ({ id: 'c', is_published: true, unlock_at: null, ...over });
const row = (over: { is_active?: boolean; access_type?: GuideAccessType; trial_ends_at?: string | null; course?: Course | Course[] | null } = {}) => ({
  is_active: true, access_type: 'full' as GuideAccessType, trial_ends_at: null as string | null, course: course() as Course | Course[] | null, ...over,
});
const count = (r: ReturnType<typeof row>) => {
  const s = splitGuideEnrollments([r]);
  return [s.open.length, s.ended.length];
};

describe('which guides a member has', () => {
  it('a trial that ended is not open, even though is_active is still true', () => {
    expect(count(row({ access_type: 'trial', trial_ends_at: at(-day) }))).toEqual([0, 1]);
  });
  it('full access and a running trial are open', () => {
    expect(count(row())).toEqual([1, 0]);
    expect(count(row({ access_type: 'trial', trial_ends_at: at(day) }))).toEqual([1, 0]);
  });
  it('closed, unpublished, not yet unlocked or missing guides are neither', () => {
    expect(count(row({ is_active: false }))).toEqual([0, 0]);
    expect(count(row({ course: course({ is_published: false }) }))).toEqual([0, 0]);
    expect(count(row({ course: course({ unlock_at: at(day) }) }))).toEqual([0, 0]);
    expect(count(row({ course: null }))).toEqual([0, 0]);
  });
  it('a chapter still in work is not counted', () => {
    expect(openChapters([{ id: 'a', is_published: true }, { id: 'b', is_published: false }, { id: 'c', is_published: null }]).map((l) => l.id)).toEqual(['a', 'c']);
    expect(openChapters(null)).toEqual([]);
  });
  it('accepts the joined course as an array, and no rows', () => {
    expect(count(row({ course: [course()] }))).toEqual([1, 0]);
    expect(splitGuideEnrollments(null)).toEqual({ open: [], ended: [] });
  });
});
