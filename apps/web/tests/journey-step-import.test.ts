import { describe, expect, it } from 'vitest';
import {
  STEP_IMPORT_JSON_TEMPLATE,
  STEP_IMPORT_MARKDOWN_TEMPLATE,
  buildStepImportPlan,
  detectImportFormat,
  parseVideoUrl,
  type ExistingStation,
  type ExistingStep,
} from '../lib/journey/step-import';
import { journeyStepInsertSchema } from '../lib/validation/admin-journey-step';
import { parseImmersiveAttentionStops, serializeImmersiveAttentionStops } from '../lib/journey/immersiveAttentionStops';

const ST_ID = '11111111-1111-4111-8111-111111111111';
const STEP_ID = '22222222-2222-4222-8222-222222222222';
const TTS = { content_hash: 'h', object_key: 'k', url: 'https://cdn.example/a.mp3', voice_id: 'v', model_id: 'm', status: 'ready' as const };
const stations: ExistingStation[] = [{ id: ST_ID, title: 'יסודות קלים', sort_order: 2 }];

function plan(source: string, existingSteps: ExistingStep[] = [], existingStations = stations) {
  return buildStepImportPlan({ source, existingStations, existingSteps });
}

describe('journey step import — valid files', () => {
  it('parses the Markdown template into one draft lesson identical in shape to an editor save', () => {
    const p = plan(STEP_IMPORT_MARKDOWN_TEMPLATE);
    expect(p.errors).toEqual([]);
    expect(p.ok).toBe(true);
    expect(p.format).toBe('markdown');
    expect(p.counts).toEqual({ create: 1, update: 0, newStations: 0 });
    const l = p.lessons[0];
    expect(l.action).toBe('create');
    expect(l.station).toEqual({ kind: 'existing', id: ST_ID, title: 'יסודות קלים' });
    expect(l.payload.is_published).toBe(false);
    expect(l.payload.step_number).toBe(12);
    expect(l.payload.video_provider).toBe('youtube');
    expect(l.payload.video_external_id).toBe('dQw4w9WgXcQ');
    const quiz = l.payload.quiz_questions as { correct_index: number; options: string[] }[];
    expect(quiz).toHaveLength(2);
    expect(quiz[0].correct_index).toBe(1);
    expect(quiz[0].options).toHaveLength(3);
    const game = l.payload.game_items as { is_true: boolean }[];
    expect(game.map((g) => g.is_true)).toEqual([true, false]);
    expect(l.payload.commitment).toMatchObject({ emoji: '💧', text: 'אשתה כוס מים לפני כל ארוחה השבוע' });
    expect((l.payload.tasks as { schedule: string }[]).map((t) => t.schedule)).toEqual(['daily', 'one_time']);
    // The exact schema used by StepEditor's POST accepts it.
    expect(journeyStepInsertSchema.safeParse({ ...l.payload, station_id: ST_ID }).success).toBe(true);
  });

  it('parses the JSON template the same way', () => {
    const p = plan(STEP_IMPORT_JSON_TEMPLATE);
    expect(p.errors).toEqual([]);
    expect(p.format).toBe('json');
    expect(p.lessons[0].payload.quiz_questions).toHaveLength(1);
    expect((p.lessons[0].payload.quiz_questions as { correct_index: number }[])[0].correct_index).toBe(1);
  });

  it('accepts a bare JSON array and appends lessons after the last step number', () => {
    const p = plan(JSON.stringify([{ title: 'א' }, { title: 'ב' }]), [
      { id: STEP_ID, title: 'קיים', station_id: null, step_number: 40, is_published: true },
    ]);
    expect(p.ok).toBe(true);
    expect(p.lessons.map((l) => l.step_number)).toEqual([41, 42]);
    expect(p.lessons.every((l) => l.station === null)).toBe(true);
  });

  it('creates an unknown station (with a warning) and uses declared order/description', () => {
    const p = plan(
      JSON.stringify({ stations: [{ title: 'תחנה חדשה', order: 9, description: 'ת' }], lessons: [{ station: 'תחנה חדשה', title: 'א' }, { station: 'תחנה חדשה', title: 'ב' }] }),
    );
    expect(p.ok).toBe(true);
    expect(p.stations).toEqual([{ title: 'תחנה חדשה', sort_order: 9, description: 'ת' }]);
    expect(p.warnings.filter((w) => w.message.includes('תיווצר תחנה חדשה'))).toHaveLength(1);
  });

  it('detects the format and parses video URLs', () => {
    expect(detectImportFormat('  [ ]')).toBe('json');
    expect(detectImportFormat('## שיעור: א')).toBe('markdown');
    expect(parseVideoUrl('https://youtu.be/abcdefghijk')).toEqual({ provider: 'youtube', id: 'abcdefghijk', url: null });
    expect(parseVideoUrl('https://vimeo.com/123456789')).toEqual({ provider: 'vimeo', id: '123456789', url: null });
    expect(parseVideoUrl('https://video.nurawell.ai/0b6c1f5e-1111-4111-8111-111111111111/playlist.m3u8')?.provider).toBe('bunny');
    expect(parseVideoUrl('https://example.com/v.mp4')?.provider).toBe('custom');
    expect(parseVideoUrl('http://example.com/v.mp4')).toBeNull();
    expect(parseVideoUrl('not a url')).toBeNull();
  });
});

describe('journey step import — every error type', () => {
  it('invalid JSON', () => {
    const p = plan('{ "lessons": [ }');
    expect(p.ok).toBe(false);
    expect(p.errors[0].message).toContain('JSON לא תקין');
  });

  it('missing lessons list and unknown top-level key', () => {
    const p = plan(JSON.stringify({ lesons: [] }));
    expect(p.errors.map((e) => e.message).join(' ')).toContain('lesons');
    expect(p.errors.some((e) => e.message.includes('lessons'))).toBe(true);
  });

  it('missing title, unknown field, wrong type', () => {
    const p = plan(JSON.stringify([{ station: 'יסודות קלים' }, { title: 'א', colour: 'red' }, { title: 'ב', order: 'שלוש' }]));
    expect(p.ok).toBe(false);
    expect(p.errors.find((e) => e.lesson === 1)?.message).toBe('שדה חובה חסר');
    expect(p.errors.find((e) => e.lesson === 2)?.message).toContain('colour');
    expect(p.errors.find((e) => e.lesson === 3)?.field).toBe('סדר');
  });

  it('quiz: correct answer out of range, and no correct answer marked (Markdown)', () => {
    const j = plan(JSON.stringify([{ title: 'א', quiz: [{ question: 'ש?', options: ['1', '2'], correct: 3 }] }]));
    expect(j.errors[0].message).toContain('גדולה ממספר האפשרויות');
    const m = plan('## שיעור: א\n### שאלות\n1. ש?\n- [ ] 1\n- [ ] 2\n');
    expect(m.errors.map((e) => e.message)).toContain('לא סומנה תשובה נכונה');
  });

  it('Markdown: text outside a lesson, unknown section, unknown meta line, two correct answers — with line numbers', () => {
    const src = ['שלום', '## שיעור: א', 'צבע: אדום', '### הערות', '### שאלות', '1. ש?', '- [x] 1', '- [x] 2'].join('\n');
    const p = plan(src);
    const byLine = new Map(p.errors.map((e) => [e.line, e.message]));
    expect(byLine.get(1)).toContain('מחוץ לשיעור');
    expect(byLine.get(3)).toContain('שורה לא מוכרת');
    expect(byLine.get(4)).toContain('חלק לא מוכר');
    expect(byLine.get(8)).toContain('יותר מתשובה נכונה אחת');
    expect(p.errors.find((e) => e.line === 3)?.lesson).toBe(1);
  });

  it('empty Markdown file', () => {
    expect(plan('').errors[0].message).toContain('לא נמצאו שיעורים');
  });

  it('unknown station number, unknown id, duplicate lesson in the file, bad video URL', () => {
    const p = plan(
      JSON.stringify([
        { title: 'א', station: 7 },
        { title: 'ב', id: '33333333-3333-4333-8333-333333333333' },
        { title: 'ג', station: 'יסודות קלים' },
        { title: 'ג', station: 'יסודות קלים' },
        { title: 'ד', video_url: 'youtube.com/watch?v=1' },
      ]),
    );
    const msgs = Object.fromEntries(p.errors.map((e) => [e.lesson, e.message]));
    expect(msgs[1]).toContain('אין תחנה במספר 7');
    expect(msgs[2]).toContain('לא נמצא שיעור עם המזהה');
    expect(msgs[4]).toContain('כבר מופיע בקובץ');
    expect(msgs[5]).toContain('קישור וידאו לא תקין');
    expect(p.ok).toBe(false);
  });

  it('ambiguous title match asks for an id', () => {
    const dup = (id: string): ExistingStep => ({ id, title: 'א', station_id: ST_ID, step_number: 1, is_published: false });
    const p = plan(JSON.stringify([{ title: 'א', station: 'יסודות קלים' }]), [dup(STEP_ID), dup('44444444-4444-4444-8444-444444444444')]);
    expect(p.errors[0].message).toContain('הוסיפו "מזהה"');
  });

  it('too many lessons', () => {
    const p = plan(JSON.stringify(Array.from({ length: 201 }, (_, i) => ({ title: `ש${i}` }))));
    expect(p.ok).toBe(false);
    expect(p.errors[0].message).toContain('יותר מדי שיעורים');
  });
});

describe('journey step import — idempotent re-import', () => {
  it('re-importing the same lesson updates it (matched by title + station) instead of duplicating', () => {
    const first = plan(STEP_IMPORT_MARKDOWN_TEMPLATE);
    const created = first.lessons[0];
    const stops = serializeImmersiveAttentionStops(
      [{ id: 's1', time_seconds: 30, question: 'עצירה?', feedback: 'כן', auto_resume_seconds: 10 }],
      'טקסט ישן',
    );
    const existing: ExistingStep = {
      id: STEP_ID,
      title: created.title,
      station_id: ST_ID,
      step_number: 12,
      is_published: true,
      text_content: stops,
      quiz_questions: [{ ...(created.payload.quiz_questions as object[])[0], id: 'kept-id', tts: TTS }],
    };
    const again = plan(STEP_IMPORT_MARKDOWN_TEMPLATE, [existing]);
    expect(again.errors).toEqual([]);
    expect(again.counts).toEqual({ create: 0, update: 1, newStations: 0 });
    const l = again.lessons[0];
    expect(l.action).toBe('update');
    expect(l.id).toBe(STEP_ID);
    // never changes the publish state of an existing lesson
    expect('is_published' in l.payload).toBe(false);
    expect(again.warnings.some((w) => w.message.includes('כבר מפורסם'))).toBe(true);
    // unchanged question keeps its id + cached audio
    const q0 = (l.payload.quiz_questions as { id: string; tts?: unknown }[])[0];
    expect(q0.id).toBe('kept-id');
    expect(q0.tts).toEqual(TTS);
    // in-video attention stops set in the editor survive a text update
    expect(parseImmersiveAttentionStops(l.payload.text_content as string)).toHaveLength(1);
  });

  it('a file that omits a part does not wipe that part on update', () => {
    const existing: ExistingStep = { id: STEP_ID, title: 'א', station_id: null, step_number: 3, is_published: false };
    const p = plan(JSON.stringify([{ title: 'א', summary: 'חדש' }]), [existing]);
    expect(p.lessons[0].action).toBe('update');
    expect(Object.keys(p.lessons[0].payload).sort()).toEqual(['summary_text', 'title']);
  });

  it('matches by explicit id even when the title changed', () => {
    const existing: ExistingStep = { id: STEP_ID, title: 'ישן', station_id: null, step_number: 3, is_published: false };
    const p = plan(JSON.stringify([{ id: STEP_ID, title: 'חדש' }]), [existing]);
    expect(p.lessons[0]).toMatchObject({ action: 'update', id: STEP_ID, step_number: 3 });
  });
});
