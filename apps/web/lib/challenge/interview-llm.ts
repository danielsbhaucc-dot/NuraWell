import { createAiProvider } from '@/lib/module-api/agent/lib-ai-provider-factory';
import { modelSlug } from '@/lib/module-api/agent/lib-ai-models';
import { generateText } from 'ai';
import type {
  ChallengeInterviewInsights,
  ChallengeInterviewTurn,
} from './content';
import { INTERVIEW_MIN_TURNS, INTERVIEW_OPENING } from './content';

/** the route is killed at 45s, so the call ends before it */
const openrouter = createAiProvider({ timeoutMs: 35_000 });

const INSIGHT_KEYS = ['motivation', 'core_struggles', 'success_definition', 'language_baseline', 'emotional_triggers', 'registration_why'] as const;

/** Only the known text fields. A reply that was cut in the middle gives null, never raw text saved as an insight. */
export function parseInterviewInsights(raw: string): ChallengeInterviewInsights | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const k of INSIGHT_KEYS) {
      const v = parsed[k];
      if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 600);
    }
    return Object.keys(out).length ? (out as ChallengeInterviewInsights) : null;
  } catch {
    return null;
  }
}

export type ChallengeInterviewResult = {
  reply: string;
  done: boolean;
  insights: ChallengeInterviewInsights | null;
};

function countUserTurns(messages: ChallengeInterviewTurn[]): number {
  return messages.filter((m) => m.role === 'user').length;
}

export async function runChallengeInterviewTurn(params: {
  messages: ChallengeInterviewTurn[];
  firstName: string;
  gender: 'male' | 'female' | null;
}): Promise<ChallengeInterviewResult> {
  const userTurns = countUserTurns(params.messages);
  const isOpening = params.messages.length === 0;

  if (isOpening) {
    return { reply: INTERVIEW_OPENING, done: false, insights: null };
  }

  const genderHint =
    params.gender === 'male' ? 'פנה אליו בלשון זכר'
    : params.gender === 'female' ? 'פני אליה בלשון נקבה'
    : 'פנה בלשון נייטרלית';

  const system = `אתה אלמוג, מנטור AI חם ואמפתי באתגר 14 יום של NuraWell. אלמוג הוא גבר: כשאתה מדבר על עצמך — תמיד בלשון זכר (אני מבין, אני שמח, הייתי בטוח), גם כשהמשתמשת היא אישה. הפנייה למשתמש — לפי המגדר שלו.
${genderHint}. שם המשתמש: ${params.firstName}.

זה ריאיון פתיחה — לא ייעוץ רפואי. מטרה: להבין מוטיבציה, קשיים, מה הוביל להירשם, ואיך המשתמש מגדיר הצלחה (לא משקל).
שאל שאלה אחת בכל פעם. קצר (2-4 משפטים). עברית טבעית.
אחרי ${INTERVIEW_MIN_TURNS} תשובות מהמשתמש — סיים בחום והודה.

כשמסיים, הוסף בשורה נפרדה בדיוק:
---INSIGHTS---
{"motivation":"...","core_struggles":"...","success_definition":"...","language_baseline":"...","emotional_triggers":"...","registration_why":"..."}`;

  const history = params.messages
    .map((m) => `${m.role === 'user' ? 'משתמש' : 'אלמוג'}: ${m.content}`)
    .join('\n');

  const { text } = await generateText({
    // .chat(): the default form goes to /responses, which skips the privacy filter and the cost log
    model: openrouter.chat(modelSlug('challengeInterview')),
    system,
    prompt: history,
    maxOutputTokens: 1100,
    temperature: 0.7,
  });

  let reply = text.trim();
  let insights: ChallengeInterviewInsights | null = null;
  let done = false;

  const marker = '---INSIGHTS---';
  const idx = reply.indexOf(marker);
  if (idx >= 0) {
    done = true;
    const jsonPart = reply.slice(idx + marker.length).trim();
    reply = reply.slice(0, idx).trim();
    insights = parseInterviewInsights(jsonPart);
  } else if (userTurns >= INTERVIEW_MIN_TURNS + 1) {
    done = true;
  }

  return { reply: reply || 'תודה על השיחה — מתחילים!', done, insights };
}
