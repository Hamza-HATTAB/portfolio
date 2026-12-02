import { z } from 'zod';

export const VisiblePageFactsSchema = z.object({
  url: z.string().url(),
  title: z.string(),
  metaDescription: z.string(),
  h1: z.string(),
  existingJsonLd: z.array(z.record(z.unknown())),
  aiBotsStatus: z.record(z.enum(['allowed', 'disallowed', 'unspecified'])),
});
export type VisiblePageFacts = z.infer<typeof VisiblePageFactsSchema>;

export const JsonLdValidationResultSchema = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  evidenceMatched: z.array(z.string()),
});
export type JsonLdValidationResult = z.infer<typeof JsonLdValidationResultSchema>;

/**
 * Deterministic HTML & robots.txt extractor (no LLM).
 */
export function extractVisiblePageFacts(
  html: string,
  pageUrl: string,
  robotsTxt = '',
): VisiblePageFacts {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaMatch = html.match(
    /<meta[^>]+name=["']description["'][^>]+content=(?:"([^"]*)"|'([^']*)')[^>]*>/i,
  );
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);

  const existingJsonLd: Array<Record<string, unknown>> = [];
  const ldRegex =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existingJsonLd.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Ignore malformed existing JSON-LD; LangGraph proposal will replace it
    }
  }

  const bots = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'PerplexityBot'];
  const aiBotsStatus: Record<string, 'allowed' | 'disallowed' | 'unspecified'> = {};
  for (const bot of bots) {
    const block = new RegExp(`User-agent:\\s*${bot}[\\s\\S]*?(?=User-agent:|$)`, 'i').exec(
      robotsTxt,
    );
    if (!block) {
      aiBotsStatus[bot] = 'unspecified';
    } else if (/Disallow:\s*\//i.test(block[0])) {
      aiBotsStatus[bot] = 'disallowed';
    } else {
      aiBotsStatus[bot] = 'allowed';
    }
  }

  const stripTags = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  return {
    url: pageUrl,
    title: titleMatch ? stripTags(titleMatch[1]) : '',
    metaDescription: metaMatch ? (metaMatch[1] ?? metaMatch[2] ?? '').trim() : '',
    h1: h1Match ? stripTags(h1Match[1]) : '',
    existingJsonLd,
    aiBotsStatus,
  };
}

/**
 * Counts brand hits once per successful sample; tracks failed samples separately.
 */
export function computeMentionMetrics(
  samples: Array<{ status: 'ok' | 'provider_error'; brandMentioned: boolean; citedUrls: string[] }>,
) {
  const attempted = samples.length;
  const successfulSamples = samples.filter((s) => s.status === 'ok');
  const failedCount = attempted - successfulSamples.length;
  const brandHits = successfulSamples.filter((s) => s.brandMentioned).length;
  const mentionRatePercent =
    successfulSamples.length > 0
      ? Math.round((brandHits / successfulSamples.length) * 1000) / 10
      : 0;

  const domainCounts = new Map<string, number>();
  for (const s of successfulSamples) {
    for (const rawUrl of s.citedUrls) {
      try {
        const host = new URL(rawUrl).hostname.replace(/^www\./, '');
        domainCounts.set(host, (domainCounts.get(host) ?? 0) + 1);
      } catch {
        // Skip invalid URLs
      }
    }
  }

  const topCitedDomains = Array.from(domainCounts.entries())
    .map(([domain, citations]) => ({ domain, citations }))
    .sort((a, b) => b.citations - a.citations);

  return {
    attempted,
    successful: successfulSamples.length,
    failedCount,
    brandHits,
    mentionRatePercent,
    topCitedDomains,
  };
}

/**
 * Validates a proposed JSON-LD string against Schema.org basics and visible page facts.
 */
export function validateJsonLdProposal(
  rawJson: string,
  facts: VisiblePageFacts,
): JsonLdValidationResult {
  const errors: string[] = [];
  const evidenceMatched: string[] = [];

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      errors: [`Invalid JSON syntax: ${(err as Error).message}`],
      evidenceMatched: [],
    };
  }

  if (parsed['@context'] !== 'https://schema.org') {
    errors.push('Missing or non-standard @context ("https://schema.org")');
  }
  if (typeof parsed['@type'] !== 'string' || !parsed['@type']) {
    errors.push('Missing @type');
  }
  if (typeof parsed['name'] !== 'string' || !parsed['name']) {
    errors.push('Missing required "name" field');
  } else {
    const haystack = `${facts.title} ${facts.h1}`.toLowerCase();
    if (haystack.includes(String(parsed['name']).toLowerCase())) {
      evidenceMatched.push(`name matches visible title/h1`);
    } else {
      errors.push('Proposed "name" is not grounded in visible page title or h1');
    }
  }

  if (parsed['url'] === facts.url) {
    evidenceMatched.push(`url matches target ${facts.url}`);
  } else {
    errors.push(`Proposed "url" must match ${facts.url}`);
  }

  if (typeof parsed['description'] === 'string' && parsed['description'].length > 10) {
    if (facts.metaDescription && facts.metaDescription.includes(parsed['description'].slice(0, 20))) {
      evidenceMatched.push('description grounded in meta description');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    evidenceMatched,
  };
}
