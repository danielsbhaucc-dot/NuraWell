import {
  TTS_MODEL_ID,
  TTS_OUTPUT_FORMAT,
  TTS_VOICE_ID,
  TTS_VOICE_SETTINGS,
} from './constants';
import { prepareTtsPrompt } from './text';
import { recordBatchUsage } from '@/lib/module-api/agent/lib-ai-usage-meter';

export type TtsFeature = 'tts_sos' | 'tts_step_questions' | 'tts_challenge_intro';

/** Characters ElevenLabs says it counted; the text length when the header is missing. */
export function billedCharacters(headers: Headers, prepared: string): number {
  const reported = Number(headers.get('character-cost') ?? headers.get('x-character-count'));
  return Number.isFinite(reported) && reported > 0 ? Math.round(reported) : prepared.length;
}

export async function synthesizeQuestionSpeech(text: string, feature: TtsFeature): Promise<Buffer> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('חסר ELEVENLABS_API_KEY — הוסף מפתח API מהמנוי שלך ב-ElevenLabs');
  }

  const prepared = prepareTtsPrompt(text);
  if (!prepared) {
    throw new Error('טקסט השאלה ריק');
  }

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${TTS_VOICE_ID}?output_format=${TTS_OUTPUT_FORMAT}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: prepared,
      model_id: TTS_MODEL_ID,
      voice_settings: TTS_VOICE_SETTINGS,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(
      `ElevenLabs TTS נכשל (${res.status}): ${errBody.slice(0, 240) || res.statusText}`
    );
  }

  const audio = Buffer.from(await res.arrayBuffer());
  // The plan is a fixed monthly price (its receipt is in the ledger), so a call adds characters and not dollars.
  await recordBatchUsage({ feature, model: `elevenlabs/${TTS_MODEL_ID}`, usage: { prompt_tokens: billedCharacters(res.headers, prepared), cost: 0 } });
  return audio;
}
