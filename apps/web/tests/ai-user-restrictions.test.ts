import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => ({ main: vi.fn(), background: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/module-api/agent/lib-ai-client', () => ({
  AI_MODELS: { background_groq_strong: 'openai/gpt-oss-120b' },
  openrouter: { chat: { completions: { create: create.main } } },
  groq: { chat: { completions: { create: create.background } } },
}));

import { formatAgentSnapshot, sanitizeAgentDecision, type AgentSnapshot, type SnapshotTask } from '@/lib/ai/agent/brain-core';
import { generateBlockerPivot } from '@/lib/ai/almog-commitments/intervention-engine';
import { buildHabitCheckpointSystemPrompt } from '@/lib/ai/habit-checkpoint-llm';
import { buildRiskFingerprintFromEvents } from '@/lib/ai/risk-fingerprint-llm';

const FLUID = { noWeight: false, fluidRestriction: true };
const NO_WEIGHT = { noWeight: true, fluidRestriction: false };
const water = { title: 'כוס מים לפני ארוחה', missedRecentDays: 0, canStepUp: true, canStepDown: true, levelChangedHoursAgo: null } as SnapshotTask;
const state = (safety: AgentSnapshot['safety']) => ({ plan: [water], touchesToday: 0, agentActionsToday: 0, safety });
const body = 'איך הלך היום עם ההליכה?';

describe('background agent and health restrictions', () => {
  it('never adds, raises or schedules drinking for a fluid restriction, and says nothing about it', () => {
    for (const action of [
      { type: 'add_task', title: 'שתיית שתי כוסות מים', reason: 'דיברתם על זה' },
      { type: 'change_task_level', task: 'מים', direction: 'harder', reason: 'הולך טוב' },
      { type: 'schedule_reminder', text: 'זמן לשתות', israel_local: '2026-12-30 10:00', reason: 'תזכורת' },
    ]) {
      const d = sanitizeAgentDecision({ actions: [action], message: { body } }, state(FLUID));
      expect(d.actions).toEqual([]);
      expect(d.message).toBeNull();
    }
    expect(sanitizeAgentDecision({ actions: [{ type: 'change_task_level', task: 'מים', direction: 'easier', reason: 'קשה השבוע' }], message: null }, state(FLUID)).actions).toHaveLength(1);
  });
  it('drops weight talk when it is off limits, and calorie targets for everyone', () => {
    expect(sanitizeAgentDecision({ message: { body: 'איך הולך עם המשקל השבוע?' } }, state(NO_WEIGHT)).message).toBeNull();
    expect(sanitizeAgentDecision({ message: { body: 'ננסה 1500 קלוריות היום?' } }, state(undefined)).message).toBeNull();
    expect(sanitizeAgentDecision({ message: { body } }, state(NO_WEIGHT)).message?.body).toBe(body);
  });
  it('shows the model the restriction and hides a weight goal', () => {
    const snapshot = {
      ...state(NO_WEIGHT), firstName: null, gender: 'female', recentConversation: [{ who: 'user', ago: 'שעה', text: 'היי' }], israelNowLocal: '', weekdayHe: '',
      daysSinceActive: 0, lastTouchText: null, mainGoal: 'לרדת 5 קילו', pendingReminders: [], openBlockers: [], recentAgentActions: [],
    } as unknown as AgentSnapshot;
    const text = formatAgentSnapshot(snapshot);
    expect(text).toContain('בטיחות (חובה)');
    expect(text).not.toContain('5 קילו');
    expect(text).toContain('- היא (לפני שעה)');
  });
});

describe('obstacle suggestion and health restrictions', () => {
  beforeEach(() => vi.stubEnv('OPENROUTER_API_KEY', 'test'));
  const ask = (safety?: typeof FLUID) => generateBlockerPivot({ safety, description: 'קשה בערב', category: 'emotional', currentStrategy: null, attemptCount: 0, memory: [] });
  it('replaces a drinking step only for a fluid restriction', async () => {
    const answer = { category: 'emotional', empathy: 'ערב קשה.', proposal: { label: 'רגע קטן', strategy_type: 'micro_habit', micro_step: 'כוס מים עכשיו', relation: 'supports' } };
    create.main.mockReset().mockResolvedValue({ choices: [{ message: { content: JSON.stringify(answer) } }] });
    expect((await ask()).proposal.micro_step).toBe('כוס מים עכשיו');
    const safe = await ask(FLUID);
    expect(safe.usedFallback).toBe(true);
    expect(safe.proposal.micro_step).not.toContain('מים');
    expect(create.main.mock.calls[1]![0].messages[0].content).toContain('הגבלת נוזלים');
  });
});

describe('habit check-in instructions', () => {
  const prompt = (cadenceStage: string, daysSinceLastActive: number) =>
    buildHabitCheckpointSystemPrompt({
      firstName: 'נועה', genderInstruction: 'המשתמשת נקבה', weekdayName: 'יום שני', timeHHMM: '09:00', taskContextBlock: '',
      payload: { slot: 'morning', pendingTasks: [], habits: [], completedTodayTasks: [], completedTodayHabits: [], completionStatus: 'none' },
      behavioralContext: { unansweredTouchesToday: 0, daysSinceLastActive, completionStatus: 'none', currentSlot: 'morning', nudgeLevel: 0, cadenceStage, urgencyLevel: 'gentle', notificationCount: 0 },
    } as never);
  it('examples follow the rule: the body never opens with the name', () => {
    expect(prompt('active', 0)).not.toMatch(/✓ "(?:נועה|\[שם\])/);
  });
  it('asks a question in routine contact, never after a long silence', () => {
    expect(prompt('active', 0)).toContain('סיים תמיד בשאלה אחת פתוחה');
    expect(prompt('ghosted', 20)).not.toContain('סיים תמיד בשאלה');
    expect(prompt('ghosted', 20)).toContain('הודעת נוכחות בלבד');
  });
});

describe('risk window at midnight', () => {
  it('is stored as 00:00, not 24:00', () => {
    const at = (day: string) => ({ createdAt: `2026-12-${day}T22:10:00.000Z`, trigger: 'emotional', source: 'sos' as const });
    expect(buildRiskFingerprintFromEvents([at('07'), at('14'), at('21')]).windows[0]?.start_hhmm).toBe('00:00');
  });
});
