import { Injectable } from '@nestjs/common';
import type { GeoSampleStatus } from '@portfolio/contracts';
import { z } from 'zod';

export const GEO_ENGINE = 'gemini';
const defaultModel = 'gemini-3.5-flash-lite';
const modelPattern = /^gemini-[a-z0-9.-]{1,80}$/;
const tokens = z.number().int().min(0).max(2_147_483_647);
const wellFormed = (value: string) => !/[\u0000\uD800-\uDFFF]/u.test(value);
const safeText = z.string().refine(wellFormed);

const providerResponse = z.object({
  responseId: z.string().max(200).refine(wellFormed).optional(),
  modelVersion: z.string().max(120).refine(wellFormed).optional(),
  usageMetadata: z.object({
    promptTokenCount: tokens.optional(),
    candidatesTokenCount: tokens.optional(),
  }).optional(),
  candidates: z.array(z.object({
    finishReason: z.string().optional(),
    content: z.object({
      parts: z.array(z.object({ text: safeText.optional(), thought: z.boolean().optional() })),
    }).optional(),
    groundingMetadata: z.object({
      groundingChunks: z.array(z.object({
        web: z.object({ uri: safeText.optional(), title: safeText.optional() }).optional(),
      })).optional(),
      groundingSupports: z.array(z.object({
        segment: z.object({
          partIndex: tokens.optional(), startIndex: tokens.optional(), endIndex: tokens,
        }).optional(),
        groundingChunkIndices: z.array(tokens).optional(),
      })).optional(),
    }).optional(),
  })),
});

export interface GroundedCitation {
  url: string;
  title?: string;
  answerStart: number;
  answerEnd: number;
}

export interface GroundedSample {
  status: GeoSampleStatus;
  answerText?: string;
  actualModel?: string;
  errorCode?: string;
  citations: GroundedCitation[];
  inputTokens?: number;
  outputTokens?: number;
  providerRequestId?: string;
  confirmedUnbilled?: boolean;
}

export function sampleFailure(status: Exclude<GeoSampleStatus, 'OK' | 'UNGROUNDED'>, errorCode: string): GroundedSample {
  return { status, errorCode, citations: [] };
}

function citationUrl(raw: string | undefined) {
  if (!raw || raw.length > 4096) return;
  try {
    const url = new URL(raw);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

export function parseGeminiSample(payload: unknown): GroundedSample {
  const parsed = providerResponse.safeParse(payload);
  if (!parsed.success) return sampleFailure('INVALID_RESPONSE', 'MALFORMED_PROVIDER_RESPONSE');

  const response = parsed.data;
  const meta = {
    actualModel: response.modelVersion,
    inputTokens: response.usageMetadata?.promptTokenCount,
    outputTokens: response.usageMetadata?.candidatesTokenCount,
    providerRequestId: response.responseId,
  };
  const candidate = response.candidates[0];
  const parts = new Map<number, { text: string; offset: number }>();
  let answerText = '';
  candidate?.content?.parts.forEach((part, index) => {
    if (!part.text || part.thought) return;
    if (parts.size) answerText += '\n';
    parts.set(index, { text: part.text, offset: answerText.length });
    answerText += part.text;
  });
  if (!answerText.trim() || (candidate.finishReason && !['STOP', 'MAX_TOKENS'].includes(candidate.finishReason))) {
    return { ...sampleFailure('INVALID_RESPONSE', 'MISSING_USABLE_ANSWER'), ...meta };
  }

  const citations = new Map<string, GroundedCitation>();
  const grounding = candidate.groundingMetadata;
  for (const support of grounding?.groundingSupports ?? []) {
    if (!support.segment) continue;
    const { partIndex = 0, startIndex = 0, endIndex } = support.segment;
    const part = parts.get(partIndex);
    if (!part) continue;
    // Gemini reports UTF-8 byte offsets. The API exposes offsets into its JavaScript answer string.
    const bytes = Buffer.from(part.text);
    if (endIndex <= startIndex || endIndex > bytes.length) continue;
    if ((bytes[startIndex] & 0xc0) === 0x80 || (bytes[endIndex] & 0xc0) === 0x80) continue;
    const answerStart = part.offset + bytes.subarray(0, startIndex).toString().length;
    const answerEnd = answerStart + bytes.subarray(startIndex, endIndex).toString().length;

    for (const index of support.groundingChunkIndices ?? []) {
      const web = grounding?.groundingChunks?.[index]?.web;
      const url = citationUrl(web?.uri);
      if (!url) continue;
      citations.set(JSON.stringify([url, answerStart, answerEnd]), {
        url, title: web?.title?.slice(0, 500).replace(/[\uD800-\uDFFF]/gu, '\uFFFD'), answerStart, answerEnd,
      });
    }
  }

  return {
    ...meta, status: citations.size ? 'OK' : 'UNGROUNDED', answerText,
    citations: [...citations.values()].sort((a, b) => a.answerStart - b.answerStart || a.answerEnd - b.answerEnd),
  };
}

export type GeoPriceQuote =
  | { status: 'READY'; reservationMicroEur: bigint; priceVersion: string }
  | { status: 'UNAVAILABLE' | 'SKIPPED_BUDGET'; errorCode: string };

@Injectable()
export class GroundedProvider {
  get requestedModel() {
    const configured = process.env.GEO_GEMINI_MODEL;
    return configured && modelPattern.test(configured) ? configured : defaultModel;
  }

  quote(requestedModel: string): GeoPriceQuote {
    if (!process.env.GEMINI_API_KEY) return { status: 'UNAVAILABLE', errorCode: 'PROVIDER_NOT_CONFIGURED' };
    const amount = process.env.GEO_GEMINI_RESERVATION_MICRO_EUR;
    const priceVersion = process.env.GEO_GEMINI_PRICE_VERSION?.trim();
    if (requestedModel !== this.requestedModel || !priceVersion || !/^[\w.-]{1,80}$/.test(priceVersion) ||
      !amount || !/^[1-9]\d{0,17}$/.test(amount)) {
      return { status: 'SKIPPED_BUDGET', errorCode: 'PRICE_NOT_CONFIGURED' };
    }
    return { status: 'READY', reservationMicroEur: BigInt(amount), priceVersion };
  }

  async sample(prompt: string, requestedModel: string): Promise<GroundedSample> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !modelPattern.test(requestedModel)) {
      return { ...sampleFailure('UNAVAILABLE', 'PROVIDER_NOT_CONFIGURED'), confirmedUnbilled: true };
    }

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${requestedModel}:generateContent`,
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
          headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { candidateCount: 1, maxOutputTokens: 1024 },
          }),
        },
      );
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        const quota = response.status === 429;
        const status = quota ? 'QUOTA' : 'UNAVAILABLE';
        return sampleFailure(status, `PROVIDER_HTTP_${response.status}`);
      }
      return parseGeminiSample(await response.json());
    } catch (error) {
      if (error instanceof SyntaxError) return sampleFailure('INVALID_RESPONSE', 'MALFORMED_PROVIDER_RESPONSE');
      return sampleFailure('UNAVAILABLE', 'PROVIDER_REQUEST_FAILED');
    }
  }
}
