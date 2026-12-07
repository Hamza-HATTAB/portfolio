import { createHash } from 'node:crypto';
import {
  GEO_AI_BOTS, geoFieldEvidence, parseGeoHtml, parseGeoRobots, type VisiblePageFacts,
} from '@portfolio/contracts';
import type { GeoFetchStatus } from '../../generated/prisma/enums';

export const GEO_CRAWLER_AGENT = 'GeoRadarBot';
export type RobotsEvaluator = ReturnType<typeof parseGeoRobots>;
type BotDecision = ReturnType<RobotsEvaluator> | 'unknown';

export interface RobotsDecision {
  fetchStatus: GeoFetchStatus;
  crawler: BotDecision;
  bots: Record<string, BotDecision>;
}

export function decideRobots(
  url: URL,
  status: GeoFetchStatus,
  evaluate?: RobotsEvaluator,
): RobotsDecision {
  const decide = (agent: string) => evaluate?.(agent, url) ?? 'unknown';
  return {
    fetchStatus: status,
    crawler: decide(GEO_CRAWLER_AGENT),
    bots: Object.fromEntries(GEO_AI_BOTS.map((agent) => [agent, decide(agent)])),
  };
}

export function extractPageSnapshot(html: string, bytes: Buffer, url: string, robots: RobotsDecision) {
  const { facts, baseHref, links, parseIssues } = parseGeoHtml(html, url);
  const aiBotsStatus = Object.fromEntries(Object.entries(robots.bots).map(([agent, decision]) => [
    agent, decision === 'unknown' ? 'unspecified' : decision,
  ]));
  const visibleFacts: VisiblePageFacts = { ...facts, aiBotsStatus };
  return {
    facts: { ...visibleFacts, evidence: geoFieldEvidence(visibleFacts) },
    links,
    baseHref,
    parseIssues,
    contentSha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
