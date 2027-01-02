import { afterEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai/client', () => ({ openrouter: { chat: { completions: { create } } } }));

import { extractMemoryFactsFromUserMessage } from '@/lib/ai/extract-memory-facts';
import { addsForeignScript, dropForeignItems, userSideOfTranscript } from '@/lib/ai/foreign-script-source';
import { extractMemoryDossierPatch } from '@/lib/ai/memory-dossier/extract-dossier';
import { mergeTwoUserMemoryLines } from '@/lib/ai/merge-memory-lines';
import { extractMemoriesFromTranscript } from '@/lib/ai/user-memories/extract-from-transcript';
import { mapLlmDecisionToReconcileAction } from '@/lib/ai/user-memories/memory-reconcile-decision';

const reply = (json: unknown) => create.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify(json) } }] });
const fact = (text: string) => ({ category: 'habit', level: 2, text });
const CLEAN = 'הולך כל בוקר חצי שעה';
const DIRTY = 'הקושי ظاهر בערב אחרי העבודה';

afterEach(() => create.mockReset());

describe('foreign script in memory text', () => {
  it('drops only the affected fact', async () => {
    reply({ facts: [fact(CLEAN), fact(DIRTY)] });
    expect((await extractMemoryFactsFromUserMessage('אני הולך כל בוקר וקשה לי בערב')).facts.map((f) => f.text)).toEqual([CLEAN]);
  });

  it('keeps it when the user wrote in that script, but not for another script', async () => {
    reply({ facts: [fact(DIRTY)] });
    expect((await extractMemoryFactsFromUserMessage('כתוב לי ظاهر על הפתק')).facts).toHaveLength(1);
    expect(addsForeignScript(DIRTY, 'я гуляю каждое утро')).toBe(true);
  });

  it('does not take the mentor\'s own slip in a transcript as permission', async () => {
    const mentorSlip = 'משתמש: קשה לי בערב אחרי העבודה\n\nאלמוג: זה ظاهر לגמרי';
    expect(userSideOfTranscript(`[2026-12-01] ${mentorSlip}`)).not.toContain('ظاهر');
    reply({ facts: [fact(CLEAN), fact(DIRTY)] });
    expect((await extractMemoriesFromTranscript(mentorSlip)).map((f) => f.text)).toEqual([CLEAN]);
  });

  it('cleans a dossier patch item by item', async () => {
    reply({ inferred_insights: [{ text: CLEAN }, { text: DIRTY }], goals: { primary: 'לישון טוב', numeric_target: 'خمسة' }, vector_facts: [fact(DIRTY)] });
    const patch = await extractMemoryDossierPatch({ userMessage: 'קשה לי בערב אחרי העבודה' });
    expect(patch.inferred_insights?.map((i) => i.text)).toEqual([CLEAN]);
    expect(patch.goals).toEqual({ primary: 'לישון טוב' });
    expect(patch.vector_facts).toEqual([]);
    expect(dropForeignItems({ n: 1, ok: false, none: null }, '')).toEqual({ n: 1, ok: false, none: null });
  });

  it('a bad merge never replaces the saved memory', async () => {
    reply({ merged: DIRTY });
    expect(await mergeTwoUserMemoryLines('קשה בסופי שבוע', 'קשה בערב')).toBe('קשה בסופי שבוע — קשה בערב');
    const target = { id: '1', upstashVectorId: '1', text: 'קשה בסופי שבוע', score: 0.95, category: 'habit', normalizedText: '' };
    const decide = (action: 'merge' | 'supersede') => mapLlmDecisionToReconcileAction({ decision: { action, updated_text: DIRTY, reasoning: '' }, newText: 'קשה בערב', bestCandidate: target });
    expect(decide('merge').type).toBe('insert');
    expect(decide('supersede')).toMatchObject({ type: 'supersede', updatedText: 'קשה בערב' });
  });
});

describe('a model outage is not "nothing to remember"', () => {
  it('reports the failure', async () => {
    create.mockRejectedValueOnce(new Error('503 upstream'));
    expect(await extractMemoryFactsFromUserMessage('אני הולך כל בוקר חצי שעה')).toEqual({ facts: [], raw_model_text: '', model_error: '503 upstream' });
    reply({ facts: [] });
    expect((await extractMemoryFactsFromUserMessage('מה שלומך היום?')).model_error).toBeUndefined();
  });
});
