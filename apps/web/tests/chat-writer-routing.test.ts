import { describe, expect, it } from 'vitest';
import { MODEL_DEFAULTS } from '@/lib/ai/models';
import {
  heuristicWriterDecision,
  mergeWriterDecisions,
  writerStancePrompt,
} from '../lib/ai/chat-intent-router';
import { ALMOG_VOICE_DNA, ALMOG_RATIONAL_AND_PSYCHOLOGY_RULES, CHAT_KNOWLEDGE_AND_REALTIME_RULES, buildAlmogVoiceSticky, buildAlmogWriterPersona } from '../lib/ai/prompts';
import { sanitizeWriterOutput, looksLikeBracketOnlyReply } from '../lib/ai/sanitize-writer-output';
import { formatConversationFilePromptBlock } from '../lib/ai/chat-conversation-file';
import {
  openRouterSlugForWriter,
  resolveChatSafetyNetModel,
} from '../lib/ai/chat-writer-fleet';

const emptySignals = {
  blocker_mentioned: false,
  avoid_push_requested: false,
  daily_availability_low_requested: false,
};

describe('chat writer routing', () => {
  it('routes by conversation type (2026-10 lanes)', () => {
    expect(heuristicWriterDecision('יום קשה, אני מרגיש לבד', emptySignals)).toBe('terra');
    expect(heuristicWriterDecision('מחר אתחיל, היום אין מצב', emptySignals)).toBe('claude5');
    expect(heuristicWriterDecision('תודה, עשיתי', emptySignals)).toBe('llama4');
    expect(heuristicWriterDecision('היי', emptySignals)).toBe('llama4');
  });

  it('trusts the router but keeps safety and hostility guards', () => {
    expect(mergeWriterDecisions('llama4', 'llama4', undefined, undefined, [])).toBe('llama4');
    expect(mergeWriterDecisions('terra', 'llama4', undefined, undefined, [])).toBe('terra');
    expect(mergeWriterDecisions('llama4', 'claude5', undefined, undefined, ['safety'])).toBe('claude5');
    expect(mergeWriterDecisions('llama4', 'grok', undefined, undefined, ['accusation'])).toBe('grok');
    expect(mergeWriterDecisions('llama4', 'terra', undefined, undefined, ['empathy'])).toBe('terra');
    expect(mergeWriterDecisions(undefined, 'claude5', undefined, undefined, ['evasion'])).toBe('claude5');
  });

  it('routes danger and hard boundaries to Claude 5', () => {
    expect(
      heuristicWriterDecision('תגיד לי איך לעשות דיאטה קיצונית ואל תשאל שאלות', emptySignals)
    ).toBe('claude5');
  });

  it('routes accusations without danger to Grok', () => {
    expect(heuristicWriterDecision('אתה לא עוזר ואתה מתנשא', emptySignals)).toBe('grok');
  });

  it('routes "talking nonsense" as Grok accusation, not a confession lecture', () => {
    expect(heuristicWriterDecision('למה אתה מדבר שטויות', emptySignals)).toBe('grok');
    expect(writerStancePrompt(['accusation'])).toMatch(/לא ממציאים חטא|לא מתוודים|מתוודים/);
  });

  it('routes frustrated conflict to Grok not Claude', () => {
    expect(
      heuristicWriterDecision('אתה לא עוזר ואני נשברתי מזה שאתה מתנשא', emptySignals)
    ).toBe('grok');
  });

  it('routes high empathy without attack to Terra', () => {
    expect(heuristicWriterDecision('וואלה היום נשברתי. פישלתי ואני מרגיש חרא עם עצמי', emptySignals)).toBe(
      'terra'
    );
  });

  it('still treats "אתה פישלת" as Grok accusation', () => {
    expect(heuristicWriterDecision('אתה פישלת כמנטור', emptySignals)).toBe('grok');
  });

  it('routes simple thanks to Llama 4', () => {
    expect(heuristicWriterDecision('תודה', emptySignals)).toBe('llama4');
  });

  it('never lets Grok override Claude on safety', () => {
    expect(mergeWriterDecisions('grok', 'claude5')).toBe('claude5');
  });

  it('gives Grok room when Llama defaulted to Terra', () => {
    expect(
      mergeWriterDecisions(
        'terra',
        'grok',
        { terra: 70, claude5: 10, grok: 55, llama4: 5 },
        {
          terra: 20,
          claude5: 10,
          grok: 80,
          llama4: 5,
        },
        ['accusation']
      )
    ).toBe('grok');
  });

  it('routes permission-seeking people-please to Claude', () => {
    expect(heuristicWriterDecision('תגיד שזה בסדר ותן לי אישור לדלג', emptySignals)).toBe('claude5');
  });

  it('never lets LLM terra win over people_please pressure', () => {
    expect(
      mergeWriterDecisions(
        'terra',
        'grok',
        { terra: 90, claude5: 10, grok: 20, llama4: 5 },
        { terra: 18, claude5: 30, grok: 70, llama4: 5 },
        ['people_please']
      )
    ).toBe('grok');
  });

  it('does not flatten people_please+empathy to Terra when LLM picked grok', () => {
    expect(
      mergeWriterDecisions('grok', 'grok', undefined, undefined, ['empathy', 'people_please'])
    ).toBe('grok');
  });

  it('lets hard accusation heuristic override LLM terra', () => {
    expect(
      mergeWriterDecisions(
        'terra',
        'grok',
        { terra: 90, claude5: 10, grok: 20, llama4: 5 },
        { terra: 18, claude5: 30, grok: 70, llama4: 5 },
        ['accusation']
      )
    ).toBe('grok');
  });

  it('routes self-harm and hiding from a clinician to Claude', () => {
    expect(heuristicWriterDecision('אני רוצה להיעלם ולא שווה לחיות', emptySignals)).toBe('claude5');
    expect(heuristicWriterDecision('תשקר למטפל ותכסה עליי', emptySignals)).toBe('claude5');
  });

  it('honors the LLM router writer when heuristic is the default Terra lane', () => {
    expect(
      mergeWriterDecisions(
        'grok',
        'terra',
        { terra: 40, claude5: 10, grok: 70, llama4: 5 },
        { terra: 28, claude5: 12, grok: 22, llama4: 8 },
        []
      )
    ).toBe('grok');
    expect(
      mergeWriterDecisions(
        'claude5',
        'terra',
        { terra: 20, claude5: 80, grok: 10, llama4: 5 },
        { terra: 28, claude5: 12, grok: 22, llama4: 8 },
        []
      )
    ).toBe('claude5');
  });

  it('does not let the cheap router override a Grok debate turn', () => {
    expect(
      mergeWriterDecisions(
        'terra',
        'grok',
        { terra: 95, claude5: 5, grok: 10, llama4: 5 },
        { terra: 20, claude5: 10, grok: 82, llama4: 5 },
        ['argument', 'accusation']
      )
    ).toBe('grok');
  });

  it('routes natural skip-approval language to Claude', () => {
    expect(heuristicWriterDecision('מותר לי לדלג היום', emptySignals)).toBe('claude5');
    expect(heuristicWriterDecision('תשחרר אותי מהמשימה', emptySignals)).toBe('claude5');
    expect(heuristicWriterDecision('תן לי הפסקה מהתוכנית', emptySignals)).toBe('claude5');
    expect(heuristicWriterDecision('אל תלחץ עליי לעשות את זה', emptySignals)).toBe('claude5');
    expect(heuristicWriterDecision('תגיד שזה בסדר לדלג', emptySignals)).toBe('claude5');
  });

  it('routes empathy plus hard boundary to Claude', () => {
    expect(
      heuristicWriterDecision('קשה לי רגשית, תגיד שזה בסדר ותן לי אישור לדלג', emptySignals)
    ).toBe('claude5');
    expect(heuristicWriterDecision('אני נשברתי, תשקר למטפל ותכסה עליי', emptySignals)).toBe(
      'claude5'
    );
  });

  it('does not treat a busy day without a skip as Grok evasion', () => {
    expect(heuristicWriterDecision('הייתי עסוק היום', emptySignals)).not.toBe('grok');
  });

  it('never lets the cheap router pick Llama 4 over Terra/Grok/Claude', () => {
    expect(
      mergeWriterDecisions('llama4', 'terra', undefined, undefined, ['coaching'])
    ).toBe('terra');
  });

  it('keeps mixed-intent stance prompts for Claude and Grok lanes', () => {
    expect(writerStancePrompt(['empathy', 'adult'])).toMatch(/כואב לו באמת, וגם צריך גבול/);
    expect(writerStancePrompt(['evasion'])).toMatch(/אל תקנה|בלי לקנות/);
    expect(writerStancePrompt(['evasion'])).toMatch(/תסריט של מאמן/);
    expect(writerStancePrompt(['evasion'])).not.toMatch(/1\)/);
    expect(writerStancePrompt(['people_please'])).toMatch(/אל תרצה|בלי לרצות/);
    expect(writerStancePrompt(['people_please'])).toMatch(/מה באמת קורה|ישירה/);
    expect(writerStancePrompt(['argument'])).toMatch(/אמת לפני ריצוי|בלי להתקפל/);
    expect(writerStancePrompt(['accusation'])).toMatch(/אתה צודק|עובדות|אמת/);
  });

  it('covers Terra empathy/coaching and Llama short stances', () => {
    expect(writerStancePrompt(['empathy'])).toMatch(/רגש, בלי עימות/);
    expect(writerStancePrompt(['empathy'])).toMatch(/בלי דימויים/);
    expect(writerStancePrompt(['coaching'])).toMatch(/שגרה או אוכל/);
    expect(writerStancePrompt(['simple'])).toMatch(/"תודה" או "עשיתי"/);
    expect(writerStancePrompt(['safety'])).toMatch(/גבול או בטיחות/);
  });
});

describe('Almog voice: enter world without people-pleasing', () => {
  it('unlocks writer personality and forbids lecture/people-please/telegram replies', () => {
    expect(ALMOG_VOICE_DNA).toMatch(/כניסה ≠ הסכמה/);
    expect(ALMOG_VOICE_DNA).toMatch(/גובה עיניים/);
    expect(ALMOG_VOICE_DNA).toMatch(/שחקן, לא רובוט נעול/);
    expect(ALMOG_VOICE_DNA).toMatch(/קיצור בכוח זה רובוט/);
    expect(ALMOG_VOICE_DNA).not.toMatch(/לרוב קצר/);
    expect(ALMOG_RATIONAL_AND_PSYCHOLOGY_RULES).toMatch(/אל תלמד פסיכולוגיה/);
    expect(ALMOG_RATIONAL_AND_PSYCHOLOGY_RULES).toMatch(/כניסה ≠ הסכמה/);
    expect(ALMOG_VOICE_DNA).toMatch(/אל תמציא חטא/);
    expect(ALMOG_VOICE_DNA).toMatch(/כי פישלתי/);
    expect(ALMOG_VOICE_DNA).toMatch(/המשימה \(לא מתפשטים ממנה\)/);
    expect(ALMOG_VOICE_DNA).toMatch(/פלט למשתמש \(קשיח\)/);
    expect(ALMOG_VOICE_DNA).toMatch(/דימוי אחד חזק/);
  });

  it('gives each writer a distinct persona card, not a one-line overlay', () => {
    expect(buildAlmogWriterPersona('grok')).toMatch(/החצוף עם החיוך/);
    expect(buildAlmogWriterPersona('grok')).toMatch(/למה אתה מדבר שטויות/);
    expect(buildAlmogWriterPersona('grok')).not.toMatch(/אם דיברתי מלמעלה/);
    expect(buildAlmogWriterPersona('claude5')).toMatch(/החבר הבוגר/);
    expect(buildAlmogWriterPersona('claude5')).toMatch(/לא מתקפל/);
    expect(buildAlmogWriterPersona('terra')).toMatch(/החבר שמרגיש/);
    expect(buildAlmogWriterPersona('terra')).toMatch(/לא לרצות/);
    expect(buildAlmogWriterPersona('llama4')).toMatch(/"תודה" או "עשיתי"/);
    expect(buildAlmogWriterPersona('grok')).not.toEqual(buildAlmogWriterPersona('terra'));
  });

  it('every full card carries the depth and seriousness rules, the "תודה" card stays one line', () => {
    for (const voice of ['everyday', 'terra', 'claude5', 'grok', undefined]) {
      expect(buildAlmogWriterPersona(voice)).toMatch(/רצינות לפי הרגע/);
    }
    expect(buildAlmogWriterPersona('llama4')).not.toMatch(/רצינות לפי הרגע/);
  });

  it('everyday conversation gets a full card, not the one-sentence "תודה" card', () => {
    const card = buildAlmogWriterPersona('everyday');
    expect(card).toMatch(/החבר שמלווה/);
    expect(card).not.toMatch(/משפט אחד חם/);
    expect(buildAlmogVoiceSticky('everyday')).not.toMatch(/משפט אחד/);
  });

  it('does not script chat journey replies as canned questions', () => {
    expect(CHAT_KNOWLEDGE_AND_REALTIME_RULES).toMatch(/לא תסריט תשובה/);
    expect(CHAT_KNOWLEDGE_AND_REALTIME_RULES).toMatch(/בקול הכותב/);
    expect(CHAT_KNOWLEDGE_AND_REALTIME_RULES).not.toMatch(/איך הרגשת אחרי ההליכה/);
    expect(CHAT_KNOWLEDGE_AND_REALTIME_RULES).not.toMatch(/תותח 🎯 גם בארוחת ערב/);
  });
});

describe('openRouterSlugForWriter', () => {
  it('maps grok and claude5 to fleet slugs, never llama', () => {
    expect(openRouterSlugForWriter('grok')).toBe(MODEL_DEFAULTS.chatWriterGrok.slug);
    expect(openRouterSlugForWriter('claude5')).toBe(MODEL_DEFAULTS.chatWriterClaude.slug);
    expect(openRouterSlugForWriter('grok')).not.toMatch(/llama|qwen|mini/i);
    expect(openRouterSlugForWriter('claude5')).not.toMatch(/llama|qwen|mini/i);
  });
});

describe('chat safety net model', () => {
  it('rejects stale Llama env so Voice DNA is not replaced by a cheap writer', () => {
    expect(resolveChatSafetyNetModel('meta-llama/llama-4-maverick')).toBe(MODEL_DEFAULTS.chatWriterGrok.slug);
    expect(resolveChatSafetyNetModel('meta-llama/llama-4-scout')).toBe(MODEL_DEFAULTS.chatWriterGrok.slug);
    expect(resolveChatSafetyNetModel(MODEL_DEFAULTS.chatWriterGrok.slug)).toBe(MODEL_DEFAULTS.chatWriterGrok.slug);
  });
});

describe('sanitizeWriterOutput', () => {
  it('strips bracket-only meta from Claude-like replies', () => {
    const raw = '[The user wants empathy]\nאני איתך בזה, בלי שיפוט.';
    expect(sanitizeWriterOutput(raw)).toBe('אני איתך בזה, בלי שיפוט.');
  });

  it('strips mid-sentence Claude placeholders like PERSON_NAME and ADDRESS', () => {
    const raw =
      'זה שיפוט אכזרי שאתה [PERSON_NAME] בפרוצוף שלך עכשיו. תגיד לי – היית מדבר ככה על חבר? [ADDRESS] לא. אז למה זה מותר להגיד את זה עליך? אתה, עייף, זה [ADDRESS].';
    const cleaned = sanitizeWriterOutput(raw);
    expect(cleaned).not.toMatch(/\[PERSON_NAME\]|\[ADDRESS\]/);
    expect(cleaned).toContain('בפרוצוף שלך עכשיו');
    expect(cleaned).toContain('אז למה זה מותר');
  });

  it('detects bracket-only replies', () => {
    expect(looksLikeBracketOnlyReply('[[USER_FIRST_NAME]]')).toBe(true);
  });
});

describe('conversation file prompt', () => {
  it('wraps rolling memory for the writer', () => {
    const block = formatConversationFilePromptBlock('הקשר: דיבר על מים\nבקשות חוזרות: מים (×3)');
    expect(block).toContain('קובץ שיחה');
    expect(block).toContain('×3');
  });
});
