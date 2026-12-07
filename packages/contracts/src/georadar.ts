import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { z } from 'zod';

export const GEO_AI_BOTS = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'PerplexityBot'] as const;
const robotsStatus = z.enum(['allowed', 'disallowed', 'unspecified']);

export const VisiblePageFactsSchema = z.object({
  url: z.string().url(),
  title: z.string(),
  metaDescription: z.string(),
  h1: z.string(),
  existingJsonLd: z.array(z.record(z.unknown())),
  aiBotsStatus: z.record(robotsStatus),
});
export type VisiblePageFacts = z.infer<typeof VisiblePageFactsSchema>;

export const JsonLdValidationResultSchema = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  evidenceMatched: z.array(z.string()),
});
export type JsonLdValidationResult = z.infer<typeof JsonLdValidationResultSchema>;

type RobotsStatus = z.infer<typeof robotsStatus>;
type RobotsRule = { path: string; allow: boolean; specificity: number };
type RobotsGroup = { agents: string[]; rules: RobotsRule[] };

function normalizedRobotsPath(path: string) {
  return Array.from(path, (character) =>
    character.codePointAt(0)! > 127 ? encodeURIComponent(character) : character,
  ).join('').replace(/%([0-9a-f]{2})/gi, (escape: string, hex: string) => {
    const character = String.fromCharCode(parseInt(hex, 16));
    return /[a-z0-9._~-]/i.test(character) ? character : escape.toUpperCase();
  });
}

function matchesRobotsPath(pattern: string, path: string) {
  const anchored = pattern.endsWith('$');
  const [prefix, ...segments] = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(prefix)) return false;
  if (!segments.length) return !anchored || path.length === prefix.length;

  let offset = prefix.length;
  const suffix = anchored ? segments.pop()! : '';
  const limit = path.length - suffix.length;
  if (anchored && !path.endsWith(suffix)) return false;

  for (const segment of segments) {
    if (!segment) continue;
    const match = path.indexOf(segment, offset);
    if (match < 0) return false;
    offset = match + segment.length;
    if (offset > limit) return false;
  }
  return offset <= limit;
}

/** Parse once and evaluate the longest applicable rule for each requested path. */
export function parseGeoRobots(robotsTxt: string) {
  const groups: RobotsGroup[] = [];
  let group: RobotsGroup | undefined;
  let sawRule = false;
  for (const raw of robotsTxt.replace(/^\uFEFF/, '').split(/\r\n|[\r\n]/)) {
    const line = raw.split('#', 1)[0];
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent' && /^(?:[a-z_-]+|\*)$/i.test(value)) {
      if (!group || sawRule) {
        group = { agents: [], rules: [] };
        groups.push(group);
        sawRule = false;
      }
      group.agents.push(value.toLowerCase());
    } else if (group && (key === 'allow' || key === 'disallow')) {
      sawRule = true;
      if (value.startsWith('/')) {
        const path = normalizedRobotsPath(value);
        const literal = path.replace(/\*/g, '').replace(/\$$/, '');
        const specificity = literal.replace(/%[\dA-F]{2}/g, '_').length;
        group.rules.push({ path, specificity, allow: key === 'allow' });
      }
    }
  }

  function evaluate(bot: string, url: URL): RobotsStatus {
    if (url.pathname === '/robots.txt') return 'allowed';
    const agent = bot.toLowerCase();
    const exact = groups.filter((candidate) => candidate.agents.includes(agent));
    const applicable = exact.length ? exact : groups.filter((candidate) => candidate.agents.includes('*'));
    if (!applicable.length) return 'unspecified';

    const path = normalizedRobotsPath(url.pathname + url.search);
    let winner: RobotsRule | undefined;
    for (const { rules } of applicable) {
      for (const rule of rules) {
        if (winner && (rule.specificity < winner.specificity ||
          (rule.specificity === winner.specificity && (winner.allow || !rule.allow)))) continue;
        if (matchesRobotsPath(rule.path, path)) winner = rule;
      }
    }
    return winner && !winner.allow ? 'disallowed' : 'allowed';
  }

  return evaluate;
}

type DomNode = DefaultTreeAdapterTypes.Node;
type DomElement = DefaultTreeAdapterTypes.Element;

function* walkDom(root: DomNode): Generator<DomNode> {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    yield node;
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i]);
    }
  }
}

function attribute(element: DomElement, name: string) {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

function isHidden(node: DomNode) {
  return 'tagName' in node && (
    ['script', 'style', 'template', 'noscript', 'svg'].includes(node.tagName) ||
    attribute(node, 'hidden') !== undefined || attribute(node, 'aria-hidden') === 'true'
  );
}

function isElementVisible(element: DomElement) {
  for (let node: DomNode | null = element; node; node = 'parentNode' in node ? node.parentNode : null) {
    if (isHidden(node)) return false;
  }
  return true;
}

function cleanFact(value: string) {
  return value.replace(/[\u0000-\u001f\u007f\s]+/gu, ' ').trim().slice(0, 2048).replace(/[\uD800-\uDFFF]/gu, '\uFFFD');
}

function visibleText(element: DomElement) {
  let content = '';
  const pending: DomNode[] = [element];
  while (pending.length) {
    const node = pending.pop()!;
    if (isHidden(node)) continue;
    if ('value' in node && node.nodeName === '#text') content += node.value;
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i]);
    }
  }
  return cleanFact(content);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function canStoreJson(value: unknown, depth = 0): boolean {
  if (depth > 40) return false;
  if (typeof value === 'string') return !/[\u0000\uD800-\uDFFF]/u.test(value);
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => canStoreJson(item, depth + 1));
  if (isJsonObject(value)) {
    return Object.entries(value).every(([key, item]) =>
      key !== '__proto__' && canStoreJson(key) && canStoreJson(item, depth + 1),
    );
  }
  return true;
}

export function parseGeoHtml(html: string, pageUrl: string) {
  const document = parse(html);
  const facts: Omit<VisiblePageFacts, 'aiBotsStatus'> = {
    url: pageUrl, title: '', metaDescription: '', h1: '', existingJsonLd: [],
  };
  const parseIssues: string[] = [];
  const links = new Set<string>();
  let scriptNumber = 0;
  let baseHref: string | undefined;
  for (const node of walkDom(document)) {
    if (!('tagName' in node) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    if (node.tagName === 'title' && !facts.title) facts.title = visibleText(node);
    if (node.tagName === 'h1' && !facts.h1 && isElementVisible(node)) facts.h1 = visibleText(node);
    if (node.tagName === 'meta' && !facts.metaDescription &&
      attribute(node, 'name')?.trim().toLowerCase() === 'description') {
      facts.metaDescription = cleanFact(attribute(node, 'content') ?? '');
    }
    if (node.tagName === 'base' && baseHref === undefined) baseHref = attribute(node, 'href');
    if (node.tagName === 'a' && links.size < 200) {
      const href = attribute(node, 'href');
      if (href) links.add(href);
    }
    if (node.tagName === 'script' && attribute(node, 'type')?.trim().toLowerCase() === 'application/ld+json') {
      scriptNumber++;
      try {
        const content = node.childNodes.map((child) => 'value' in child ? child.value : '').join('');
        const parsed: unknown = JSON.parse(content);
        const entries = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of entries) {
          if (!isJsonObject(item)) parseIssues.push(`INVALID_JSON_LD_ROOT:${scriptNumber}`);
          else if (!canStoreJson(item)) parseIssues.push(`UNSUPPORTED_JSON_LD_VALUE:${scriptNumber}`);
          else facts.existingJsonLd.push(item);
        }
      } catch {
        parseIssues.push(`MALFORMED_JSON_LD:${scriptNumber}`);
      }
    }
  }
  return { facts, baseHref, links: [...links], parseIssues: [...new Set(parseIssues)].slice(0, 100) };
}

export function extractVisiblePageFacts(html: string, pageUrl: string, robotsTxt = ''): VisiblePageFacts {
  const { facts } = parseGeoHtml(html, pageUrl);
  const evaluate = parseGeoRobots(robotsTxt);
  const url = new URL(pageUrl);
  const aiBotsStatus = Object.fromEntries(GEO_AI_BOTS.map((bot) => [bot, evaluate(bot, url)]));
  return { ...facts, aiBotsStatus };
}

export type GeoSampleStatus = 'OK' | 'UNGROUNDED' | 'QUOTA' | 'UNAVAILABLE' | 'INVALID_RESPONSE' | 'SKIPPED_BUDGET';

export function computeMentionMetrics(
  samples: ReadonlyArray<{ status: GeoSampleStatus | 'ok' | 'provider_error'; brandMentioned: boolean; citedUrls: string[] }>,
) {
  const eligible = samples.filter((sample) => sample.status === 'OK' || sample.status === 'ok');
  const successful = eligible.length;
  const brandHits = eligible.filter((sample) => sample.brandMentioned).length;
  const domainCounts = new Map<string, number>();
  for (const sample of eligible) {
    for (const rawUrl of sample.citedUrls) {
      try {
        const host = new URL(rawUrl).hostname.replace(/^www\./, '');
        if (host) domainCounts.set(host, (domainCounts.get(host) ?? 0) + 1);
      } catch {
        // A malformed citation is excluded.
      }
    }
  }

  return {
    attempted: samples.length,
    successful,
    failedCount: samples.length - successful,
    brandHits,
    mentionRatePercent: successful ? Math.round(1000 * brandHits / successful) / 10 : null,
    emptyReason: successful ? null : 'Aucune réponse exploitable',
    topCitedDomains: [...domainCounts].map(([domain, citations]) => ({ domain, citations }))
      .sort((a, b) => b.citations - a.citations),
  };
}

export const GeoFieldEvidenceSchema = z.object({
  id: z.string(),
  field: z.enum(['@context', '@type', 'name', 'url', 'description']),
  source: z.enum(['url', 'h1', 'title', 'metaDescription']),
  value: z.string(),
});
export type GeoFieldEvidence = z.infer<typeof GeoFieldEvidenceSchema>;

export function geoFieldEvidence(facts: Pick<VisiblePageFacts, 'url' | 'h1' | 'title' | 'metaDescription'>) {
  const evidence: GeoFieldEvidence[] = [
    { id: 'page:url', field: 'url', source: 'url', value: facts.url },
    { id: 'page:context', field: '@context', source: 'url', value: 'https://schema.org' },
    { id: 'page:type', field: '@type', source: 'url', value: 'WebPage' },
  ];
  if (facts.h1) evidence.push({ id: 'page:h1', field: 'name', source: 'h1', value: facts.h1 });
  if (facts.title) evidence.push({ id: 'page:title', field: 'name', source: 'title', value: facts.title });
  if (facts.metaDescription) evidence.push({
    id: 'page:description', field: 'description', source: 'metaDescription', value: facts.metaDescription,
  });
  return evidence;
}

export function validateJsonLdProposal(
  rawJson: string,
  facts: VisiblePageFacts,
  existing?: Record<string, unknown>,
): JsonLdValidationResult {
  const errors: string[] = [];
  const evidenceMatched: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, errors: ['Invalid JSON syntax'], evidenceMatched };
  }
  if (!isJsonObject(parsed)) return { valid: false, errors: ['Expected a JSON-LD object'], evidenceMatched };

  if (parsed['@context'] !== 'https://schema.org') errors.push('Expected a Schema.org @context');
  if (typeof parsed['@type'] !== 'string' || !parsed['@type']) errors.push('Missing @type');
  if (typeof parsed.name !== 'string' || !parsed.name) errors.push('Missing name');
  if (parsed.url !== facts.url) errors.push('URL must match the fetched page');

  const evidence = geoFieldEvidence(facts);
  for (const [field, value] of Object.entries(parsed)) {
    if (existing && Object.hasOwn(existing, field) && JSON.stringify(existing[field]) === JSON.stringify(value)) continue;
    const matched = evidence.find((item) => item.field === field && item.value === value);
    if (matched) evidenceMatched.push(matched.id);
    else errors.push(`Ungrounded field: ${field}`);
  }
  return { valid: errors.length === 0, errors, evidenceMatched };
}
