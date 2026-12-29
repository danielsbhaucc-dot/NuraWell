/** Turns approved content-engine drafts into the shapes this product stores. Pure: nothing is written here. */
import type { LessonDraft, StoredCard, Strength } from '@platform/content-engine';
import type { StepImportLesson } from './step-import';

/** Pages we accept as an official source. Studies always come from PubMed. */
export const OFFICIAL_HOSTS = ['health.gov.il', 'gov.il', 'who.int', 'nhs.uk', 'cdc.gov', 'niddk.nih.gov'] as const;

/** Shown with every generated lesson and guide chapter. */
export const CONTENT_NOTICE = 'התוכן הוא מידע כללי על הרגלים ונכתב בעזרת בינה מלאכותית, על סמך המקורות שמופיעים כאן. הוא לא ייעוץ רפואי או תזונתי.';

const LEVEL: Record<Strength, 'low' | 'moderate' | 'high'> = { weak: 'low', moderate: 'moderate', strong: 'high' };
const RANK: Strength[] = ['weak', 'moderate', 'strong'];
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function usedClaims(d: LessonDraft): Set<string> {
  return new Set([...d.body, ...d.summary, ...d.script, ...d.quiz, ...d.trueFalse].flatMap((x) => x.claims));
}

/** One credit per source that the text really rests on, in our own words. */
export function creditsFor(d: LessonDraft, card: StoredCard) {
  const used = usedClaims(d);
  return card.sources.flatMap((s) => {
    const claims = card.claims.filter((c) => used.has(c.id) && c.evidence.some((e) => e.sourceId === s.id));
    if (!claims.length) return [];
    if (!s.title || !s.by || !s.year) throw new Error(`חסרים פרטי מקור: ${s.id}`);
    const weakest = claims.map((c) => c.strength).reduce((a, b) => (RANK.indexOf(b) < RANK.indexOf(a) ? b : a));
    const limitations = claims.map((c) => c.caveat).filter(Boolean).join('. ');
    return [{
      title: s.title, authors: s.by, year: s.year, url: s.url, finding: claims.map((c) => c.text).join('. '), evidence_level: LEVEL[weakest],
      ...(s.journal ? { journal: s.journal } : {}), ...(limitations ? { limitations } : {}),
    }];
  });
}

export function toStepImport(d: LessonDraft, card: StoredCard, at: { id?: string; station: string }): StepImportLesson {
  return {
    ...(at.id ? { id: at.id } : {}),
    station: at.station,
    title: d.title,
    description: d.description,
    duration_minutes: d.minutes,
    text: [...d.body.map((b) => b.text), CONTENT_NOTICE].join('\n\n'),
    summary: [...d.summary.map((s) => `- ${s.text}`), '', CONTENT_NOTICE].join('\n'),
    quiz: d.quiz.map(({ question, options, correct, explanation }) => ({ question, options, correct: correct + 1, explanation })),
    true_false: d.trueFalse.map((t) => ({ statement: t.statement, is_true: t.isTrue, explanation: t.explanation })),
    commitment: d.commitment,
    tasks: d.tasks,
    habit: d.habit,
    sources: creditsFor(d, card),
  };
}

export type GuideDraft = { title: string; description: string; chapters: LessonDraft[] };

/** Rows for `courses` and `lessons`. Always an unpublished draft. */
export function toGuideRows(g: GuideDraft, card: StoredCard) {
  return {
    course: { title: g.title, description: g.description, is_published: false },
    lessons: g.chapters.map((d, i) => ({
      title: d.title,
      description: d.description,
      lesson_type: 'text' as const,
      sort_order: i,
      duration_minutes: d.minutes,
      is_published: true, // visible only once the guide itself is published
      text_content: [
        ...d.body.map((b) => `<p>${escapeHtml(b.text)}</p>`),
        '<h2>בקצרה</h2>', `<ul>${d.summary.map((s) => `<li>${escapeHtml(s.text)}</li>`).join('')}</ul>`,
        `<p>${escapeHtml(CONTENT_NOTICE)}</p>`,
      ].join(''),
      tasks: d.tasks.map((t, n) => ({
        id: `t${i + 1}-${n + 1}`, title: t.title, is_required: true,
        description: t.levels[0] ? `${t.description} קשה? ${t.levels[0].description}` : t.description,
      })),
      habits: [{ id: `h${i + 1}`, title: d.habit.title, emoji: d.habit.emoji, frequency: 'daily' }],
      external_links: creditsFor(d, card).map((c, n) => ({ id: `s${i + 1}-${n + 1}`, url: c.url, label: `מקור: ${c.authors}, ${c.year}` })),
    })),
  };
}
