import 'server-only';

import { openrouter } from '@/lib/module-api/agent/lib-ai-client';
import { withDefaultAiFeature } from '@/lib/module-api/agent/lib-ai-usage-meter';
import { modelSlug } from '@/lib/module-api/agent/lib-ai-models';
import { withHebrewRetry } from '@/lib/text/ai-hebrew';

/** Two tries must fit the route's 60s limit. */
const TIMEOUT_MS = 25_000;

export async function generateAltTextForImage(input: {
  imageUrl: string;
  title?: string | null;
  context?: string | null;
}): Promise<string> {
  const titleHint = input.title?.trim() ? `כותרת הקובץ: ${input.title.trim()}.` : '';
  const contextHint = input.context?.trim() ? `הקשר: ${input.context.trim()}.` : '';

  return withHebrewRetry(
    (hint) => askForAlt(input.imageUrl, `כתוב alt בעברית לתמונה זו. ${titleHint} ${contextHint}`.trim() + hint),
    (alt) => alt
  );
}

async function askForAlt(imageUrl: string, prompt: string): Promise<string> {
  const completion = await withDefaultAiFeature('image_alt_text', () => openrouter.chat.completions.create({
    model: modelSlug('altText'),
    temperature: 0.2,
    max_tokens: 400,
    messages: [
      {
        role: 'system',
        content:
          'אתה כותב טקסט חלופי (alt) קצר ומדויק בעברית לתמונות באתר בריאות ואורח חיים. ' +
          'הימנע מ"תמונה של" — תאר את התוכן המשמעותי בלבד. עד 120 תווים. החזר רק את הטקסט, ללא מרכאות.',
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: prompt,
          },
          {
            type: 'image_url',
            image_url: { url: imageUrl },
          },
        ],
      },
    ],
  }, { timeout: TIMEOUT_MS, maxRetries: 0 }));

  const alt = completion.choices[0]?.message?.content?.trim();
  if (!alt) throw new Error('לא התקבל טקסט חלופי מהמודל');
  return alt.slice(0, 500);
}
