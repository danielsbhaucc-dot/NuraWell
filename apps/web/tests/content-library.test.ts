import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditByRules, checkDraft, pageText, readDraft, type EvidenceCard, type LessonDraft, type StoredCard } from '@platform/content-engine';
import { findNutritionSafetyViolation as safety } from '@/lib/ai/safety/nutrition-safety';
import { CONTENT_NOTICE, creditsFor, toGuideRows, toStepImport, type GuideDraft } from '@/lib/journey/engine-content';
import { buildStepImportPlan } from '@/lib/journey/step-import';

const read = <T,>(f: string) => JSON.parse(readFileSync(join(__dirname, '../../../content', f), 'utf8')) as T;
const asCard = (c: StoredCard) => c as unknown as EvidenceCard; // checkDraft uses claims only
const station = { id: '7cf38efe-66a4-5619-baca-39f182180959', title: 'חלבון בארוחת הבוקר', sort_order: 2 };

describe('protein lesson', () => {
  const card = read<StoredCard>('protein-breakfast/card.json');
  const lesson = read<LessonDraft>('protein-breakfast/lesson.json');
  it('passes every free check', () => {
    expect(readDraft(JSON.stringify(lesson))).not.toBeNull();
    expect(checkDraft(lesson, asCard(card), { safety })).toEqual([]);
  });
  it('imports as a complete draft with sources and three levels', () => {
    const plan = buildStepImportPlan({ source: JSON.stringify({ lessons: [toStepImport(lesson, card, { station: station.title })] }), existingStations: [station], existingSteps: [] });
    expect(plan.errors).toEqual([]);
    const p = plan.lessons[0]!.payload as { is_published: boolean; researches: { url: string }[]; tasks: { leveling: { levels: unknown[]; start_level_id: string } }[]; habits: unknown[]; summary_text: string };
    expect(p.is_published).toBe(false);
    expect(p.researches.length).toBeGreaterThanOrEqual(4);
    expect(p.tasks[0]!.leveling).toMatchObject({ start_level_id: 'level-1', recommended_level_id: 'level-1' });
    expect(p.tasks[0]!.leveling.levels).toHaveLength(3);
    expect(p.habits).toHaveLength(1);
    expect(p.summary_text).toContain(CONTENT_NOTICE);
  });
  it('credits only sources the lesson uses', () => {
    const urls = creditsFor(lesson, card).map((c) => c.url);
    expect(urls).not.toContain('https://pubmed.ncbi.nlm.nih.gov/23446906/'); // evening study: on the card, not in the text
  });
  it('a source without credit details cannot be published', () => {
    const bare = { ...card, sources: card.sources.map((s) => ({ id: s.id, design: s.design, url: s.url })) };
    expect(() => creditsFor(lesson, bare)).toThrow('חסרים פרטי מקור');
  });
});

describe('calm meal guide', () => {
  const card = read<StoredCard>('calm-meal/card.json');
  const guide = read<GuideDraft>('calm-meal/guide.json');
  it('every chapter passes the free checks', () => {
    for (const c of guide.chapters) expect(checkDraft(c, asCard(card), { safety, kind: 'chapter' })).toEqual([]);
  });
  it('becomes an unpublished guide with a source in every chapter', () => {
    const rows = toGuideRows(guide, card);
    expect(rows.course.is_published).toBe(false);
    expect(rows.lessons).toHaveLength(4);
    for (const l of rows.lessons) {
      expect(l.external_links.length).toBeGreaterThan(0);
      expect(l.text_content).toContain(CONTENT_NOTICE);
      expect(auditByRules({ id: 'x', text: pageText(l.text_content) }, safety)).toEqual([]);
    }
  });
});

describe('importer', () => {
  const plan = (lesson: Record<string, unknown>) => buildStepImportPlan({ source: JSON.stringify({ lessons: [{ title: 'א', station: station.title, ...lesson }] }), existingStations: [station], existingSteps: [] });
  it('refuses two recommended levels and a source that is not https', () => {
    const l = (role: string) => ({ label: 'א', description: 'ב', role });
    expect(plan({ tasks: [{ title: 'ת', levels: [l('recommended'), l('recommended')] }] }).ok).toBe(false);
    expect(plan({ sources: [{ title: 'a', authors: 'b', year: '2020', url: 'javascript:alert(1)', finding: 'x' }] }).ok).toBe(false);
  });
  it('a file without the new parts writes none of them', () => {
    expect(plan({ tasks: [{ title: 'ת' }] }).lessons[0]!.payload).not.toHaveProperty('researches');
    expect(plan({ tasks: [{ title: 'ת' }] }).lessons[0]!.payload).not.toHaveProperty('habits');
  });
});
