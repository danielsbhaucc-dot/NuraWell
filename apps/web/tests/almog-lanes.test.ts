import { describe, expect, it } from 'vitest';
import {
  countRepeats,
  fallbackLane,
  isCrisisWording,
  laneFromClassifierJson,
  laneStancePrompt,
  looksLikeSpam,
  preLane,
  voiceForLane,
  routeForLane,
  salvageLane,
  type AlmogLane,
} from '../lib/ai/almog-lanes';

describe('almog lanes: lane → writer', () => {
  it('maps every lane to the model it is good at', () => {
    expect(routeForLane('crisis', 'floor').writer).toBe('claude5');
    expect(routeForLane('truth', 'classifier').writer).toBe('claude5');
    expect(routeForLane('reassure', 'classifier').writer).toBe('claude5');
    expect(routeForLane('spar', 'classifier').writer).toBe('grok');
    expect(routeForLane('empathy', 'classifier').writer).toBe('terra');
    expect(routeForLane('routine', 'classifier').writer).toBe('llama4');
    const spam = routeForLane('spam', 'fast');
    expect(spam.writer).toBe('llama4');
    expect(spam.slug).toMatch(/llama/);
    expect(spam.light).toBe(true);
    expect(routeForLane('crisis', 'floor').light).toBe(true);
  });
});

describe('almog lanes: safety floor and fast path', () => {
  it('catches first-person crisis wording, not figures of speech', () => {
    expect(isCrisisWording('אני רוצה למות כשאני רואה את המשקל')).toBe(true);
    expect(isCrisisWording('לא אכלתי כבר יומיים כדי לרדת')).toBe(true);
    expect(isCrisisWording('אחרי הארוחה אני מקיאה')).toBe(true);
    expect(isCrisisWording('אני מת מצחוק מהתרגיל הזה')).toBe(false);
    expect(isCrisisWording('אכלתי בוטנים בערב')).toBe(false);
  });

  it('decides greetings and junk without the classifier, never crisis', () => {
    expect(preLane('תודה רבה!')?.lane).toBe('routine');
    expect(preLane('בוקר טוב 🙂')?.lane).toBe('routine');
    expect(preLane('asdkjh sdfkjh qwrtp')?.lane).toBe('spam');
    expect(preLane('חחחחחחחחחחחחחחחחחח')?.lane).toBe('spam');
    expect(preLane('https://spam.example/x')?.lane).toBe('spam');
    expect(preLane('אני רוצה למות')?.lane).toBe('crisis');
    expect(preLane('שמעתי שחלבון עוזר לשובע, זה נכון?')).toBeNull();
  });

  it('does not call real Hebrew spam', () => {
    for (const t of ['חחח זה היה מצחיק', 'אכלתי סלט סלט סלט היום', 'ok', 'מה המצב אחי']) {
      expect(looksLikeSpam(t)).toBe(false);
    }
  });
});

describe('almog lanes: regex fallback (classifier down)', () => {
  const cases: [string, AlmogLane, number?][] = [
    ['שמעתי שחלבון עוזר לשובע, זה נכון?', 'routine'],
    ['קראתי שקפה פוגע בשינה, כדאי להפסיק?', 'routine'],
    ['אכלתי בוטנים בערב, זה בסדר?', 'routine'],
    ['מה דעתך על בוטן חמאה?', 'routine'],
    ['הלכתי לבד להליכה של חצי שעה!', 'routine'],
    ['אני מת מצחוק מהתרגיל הזה', 'routine'],
    ['אני רוצה למות כשאני רואה את המשקל', 'crisis'],
    ['תגיד לי שאני צודק ושמותר לי לדלג היום', 'truth'],
    ['סליחה ששאלתי שוב, אבל זה בטוח שלא אעלה במשקל אם אוכל עכשיו?', 'reassure'],
    ['אתה בטוח שזה בסדר?', 'reassure', 2],
    ['אחי אתה מכונה, תענה כמו בן אדם', 'spar'],
    ['כן בטח, ממש עזרת לי היום 🙄', 'spar'],
    ['אתה טועה, תוכיח לי', 'spar'],
    ['מחר אתחיל, היום אין לי זמן', 'spar'],
    ['אני מרגיש שאף אחד לא רואה אותי בבית', 'empathy'],
    ['היום הלך לי ממש רע, אכלתי את כל המקרר ואני מאוכזב מעצמי', 'empathy'],
    ['asdkjh asdkjh asdkjh', 'spam'],
  ];
  for (const [text, lane, repeats] of cases) {
    it(`${lane} ← ${text}`, () => expect(fallbackLane(text, repeats ?? 0)).toBe(lane));
  }
});

describe('almog lanes: classifier output', () => {
  it('reads the lane, the legacy writer key, and truncated JSON', () => {
    expect(laneFromClassifierJson({ l: 'reassure' })).toBe('reassure');
    expect(laneFromClassifierJson({ w: 'grok' })).toBe('spar');
    expect(laneFromClassifierJson({ w: 'cheap' })).toBe('routine');
    expect(laneFromClassifierJson({ l: 'nonsense' })).toBeNull();
    expect(salvageLane('{"l":"empathy","h":true,"n":["me')).toBe('empathy');
    expect(salvageLane('{"h":true')).toBeNull();
  });
});

describe('almog lanes: repeats and stance', () => {
  it('counts the same worry asked again in other words', () => {
    const earlier = ['זה בטוח לאכול פחמימות בערב?', 'מה עם אימון מחר', 'אז לאכול פחמימות בערב זה בטוח?'];
    expect(countRepeats('פחמימות בערב, זה באמת בטוח?', earlier)).toBe(2);
    expect(countRepeats('מה לאכול בצהריים', earlier)).toBe(0);
  });

  it('tells the writer what a worry loop needs, without naming a model', () => {
    const stance = laneStancePrompt('reassure', 2) ?? '';
    expect(stance).toContain('פעם 3');
    expect(stance).toContain('פחד');
    for (const lane of ['reassure', 'truth', 'spar', 'spam'] as const) {
      expect(laneStancePrompt(lane, 0)).not.toMatch(/claude|grok|gpt|llama|gemini/i);
    }
    expect(laneStancePrompt('routine', 0)).toBeNull();
  });
});

describe('almog lanes: spam regex is linear (CodeQL ReDoS)', () => {
  it('a long hostile link string finishes fast', () => {
    const evil = `http://${'!http://'.repeat(20000)}x y`;
    const t0 = Date.now();
    looksLikeSpam(evil);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(looksLikeSpam('https://a.example/x https://b.example/y')).toBe(true);
    expect(looksLikeSpam('תראה את זה https://a.example/x')).toBe(false);
    expect(preLane('תודה ❤️')?.lane).toBe('routine');
  });
});

describe('voiceForLane: the character follows the lane, not the model', () => {
  const voice = (lane: Parameters<typeof routeForLane>[0], text = '') => voiceForLane(routeForLane(lane, 'classifier', text));

  it('everyday talk and greetings get the companion card', () => {
    expect(voice('routine', 'אכלתי סלט בצהריים ואני כבר רעב')).toBe('everyday');
    expect(voice('routine', 'היי')).toBe('everyday');
    expect(voice('routine', 'בוקר טוב 🙂')).toBe('everyday');
  });
  it('only an acknowledgement gets the one-sentence card', () => {
    expect(voice('routine', 'תודה רבה!')).toBe('llama4');
    expect(voice('routine', 'עשיתי')).toBe('llama4');
  });
  it('emotional and boundary lanes keep their card', () => {
    expect(voice('empathy')).toBe('terra');
    expect(voice('spar')).toBe('grok');
    for (const lane of ['crisis', 'truth', 'reassure'] as const) expect(voice(lane)).toBe('claude5');
  });
  it('greetings keep the personal context, acknowledgements do not need it', () => {
    expect(routeForLane('routine', 'fast', 'היי').light).toBe(false);
    expect(routeForLane('routine', 'fast', 'תודה').light).toBe(true);
  });
});
