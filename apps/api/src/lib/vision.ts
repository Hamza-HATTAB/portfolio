import { createHash } from 'node:crypto';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { HumanMessage } from '@langchain/core/messages';
import { z } from 'zod';

export function computeBase64Sha256(base64Payload: string): string {
  const clean = base64Payload.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  return createHash('sha256').update(buf).digest('hex');
}

type VisionImage = {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
};

export class VisionFailure extends Error {
  constructor(readonly code: 'PROVIDER_UNAVAILABLE' | 'PROVIDER_QUOTA_EXHAUSTED' | 'INVALID_PROVIDER_RESPONSE') {
    super(code);
  }
}

export async function extractStructuredVision<T>(params: VisionImage & {
  additionalImages?: VisionImage[];
  prompt: string;
  schema: z.ZodSchema<T>;
  fallback?: () => T;
  signal?: AbortSignal;
}): Promise<{ data: T; source: 'gemini_vision' | 'fixture_fallback' }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    if (params.fallback) return { data: params.fallback(), source: 'fixture_fallback' };
    throw new VisionFailure('PROVIDER_UNAVAILABLE');
  }

  try {
    const model = new ChatGoogleGenerativeAI({
      apiKey,
      model: 'gemini-3.5-flash-lite',
      temperature: 0,
    });

    const msg = new HumanMessage({
      content: [
        { type: 'text', text: params.prompt },
        ...[params, ...(params.additionalImages ?? [])].map(({ imageBase64, mimeType }) => ({
          type: 'image_url' as const,
          image_url: { url: `data:${mimeType};base64,${imageBase64.replace(/^data:[^;]+;base64,/, '')}` },
        })),
      ],
    });

    const res = await model.invoke([msg], { signal: params.signal });
    const rawText = typeof res.content === 'string' ? res.content : JSON.stringify(res.content);
    const jsonText = rawText.replace(/^```json\s*|\s*```$/g, '').trim();
    const parsed = params.schema.parse(JSON.parse(jsonText));
    return { data: parsed, source: 'gemini_vision' };
  } catch (error) {
    const failure = error as { status?: number; statusCode?: number; cause?: { status?: number } } | undefined;
    if ([failure?.status, failure?.statusCode, failure?.cause?.status].includes(429)) {
      throw new VisionFailure('PROVIDER_QUOTA_EXHAUSTED');
    }
    if (error instanceof SyntaxError || error instanceof z.ZodError) throw new VisionFailure('INVALID_PROVIDER_RESPONSE');
    throw new VisionFailure('PROVIDER_UNAVAILABLE');
  }
}
