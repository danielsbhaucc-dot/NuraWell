import { afterEach, describe, expect, it } from 'vitest';
import { createPiiShield } from '@/lib/ai/privacy/pii-shield';
import { findLearnedNames, learnedNameMatcher, mergeNameKeys, nameKey, MAX_LEARNED_NAME_KEYS } from '@/lib/ai/privacy/learned-names';
import { _setNameKeySaver, _setPiiSeedLoader, guardOutboundBody } from '@/lib/ai/privacy/outbound-pii-guard';

const SECRET = 'test-secret';

describe('learned names (digests only)', () => {
  it('a key is a short digest, stable, and never contains the name', () => {
    const k = nameKey('זיואל', SECRET);
    expect(k).toMatch(/^[0-9a-f]{16}$/);
    expect(nameKey('זיואל', SECRET)).toBe(k);
    expect(nameKey('זיואל', 'other')).not.toBe(k);
    expect(nameKey('א', SECRET)).toBeNull();
  });

  it('matches the bare word and the word with a Hebrew prefix', () => {
    const match = learnedNameMatcher([nameKey('זיואל', SECRET) as string], SECRET);
    if (!match) throw new Error('matcher expected');
    expect(findLearnedNames('זיואל לא ענה לי, וזיואל גם לא התקשר', match)).toEqual(['זיואל']);
    expect(findLearnedNames('דיברתי עם דנה', match)).toEqual([]);
  });

  it('merge keeps order, drops duplicates and caps the list', () => {
    expect(mergeNameKeys(['a'], ['a'])).toBeNull();
    expect(mergeNameKeys(['a'], ['b', 'b'])).toEqual(['a', 'b']);
    const many = Array.from({ length: MAX_LEARNED_NAME_KEYS + 5 }, (_, i) => `k${i}`);
    expect(mergeNameKeys([], many)?.length).toBe(MAX_LEARNED_NAME_KEYS);
  });

  it('the shield masks a learned name with no naming context', () => {
    const shield = createPiiShield({ name_matcher: learnedNameMatcher([nameKey('זיואל', SECRET) as string], SECRET) });
    const out = shield.tokenizeText('זיואל שוב לא ענה לי');
    expect(out).not.toContain('זיואל');
    expect(shield.detokenizeText(out)).toBe('זיואל שוב לא ענה לי');
  });

  it('reports names found by context detectors', () => {
    const shield = createPiiShield({});
    shield.tokenizeText('החבר שלי זיואל שוב לא ענה');
    expect(shield.drainDetectedPersonNames()).toEqual(['זיואל']);
    expect(shield.drainDetectedPersonNames()).toEqual([]);
  });
});

describe('outbound guard learns from user messages only', () => {
  const prev = process.env.PII_NAME_HASH_KEY;
  afterEach(() => {
    process.env.PII_NAME_HASH_KEY = prev;
  });

  it('saves digests of new names from the user turn, not from the system prompt', async () => {
    process.env.PII_NAME_HASH_KEY = SECRET;
    const saved: string[][] = [];
    _setNameKeySaver((_uid, keys) => {
      saved.push(keys);
      return Promise.resolve();
    });
    _setPiiSeedLoader(() => Promise.resolve({ full_name: 'נועה ברקוביץ', name_keys: [] }));
    await guardOutboundBody(
      {
        messages: [
          { role: 'system', content: 'החבר שלי גדעוןש מדבר בשם המערכת' },
          { role: 'user', content: 'החבר שלי זיואל שוב לא ענה' },
        ],
      },
      'user-learn-1'
    );
    expect(saved).toEqual([[nameKey('זיואל', SECRET)]]);
    expect(JSON.stringify(saved)).not.toContain('זיואל');
  });
});
