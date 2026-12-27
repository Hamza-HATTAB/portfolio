import { Injectable } from '@nestjs/common';
import { parseGeoRobots } from '@portfolio/contracts';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { runJsonLdPatchGraph } from '../modules/georadar/georadar.graph';
import { matchSampleBrands, scoreComparison, type ComparisonBrand } from '../modules/georadar/mention-metrics';
import { decideRobots, extractPageSnapshot } from '../modules/georadar/page-facts';
import type { StoredPrompt } from '../modules/georadar/georadar.schemas';
import { fixtureFile, fixtureJson } from './demo-manifest';
import { requireLocalReplay } from './fixture-registry';

export const GEO_REPLAY_MODEL = 'demo-v1';
export const GEO_REPLAY_HOST = 'maison-valmont-lyon.fr';

export const geoFixture = () => z.object({
  prompts: z.array(z.string()), passages: z.array(z.string()),
}).parse(fixtureJson('georadar/responses/answers.json'));

@Injectable()
export class GeoReplayService {
  async persist(tx: Prisma.TransactionClient, input: {
    workspaceId: string; scanRunId: string; brands: ComparisonBrand[]; prompts: StoredPrompt[];
    at: Date; variant: number; scenario?: 'partial' | 'unavailable';
  }) {
    const { workspaceId, scanRunId, brands, prompts, at, variant, scenario } = input;
    requireLocalReplay(workspaceId);
    const where = { workspaceId, scanRunId };
    const fixture = geoFixture();
    const samples = [];
    for (const [index, prompt] of prompts.entries()) {
      const first = brands[(index + variant) % brands.length];
      const second = brands[(index * 2 + variant + 1) % brands.length];
      const passage = fixture.passages[fixture.prompts.indexOf(prompt.text)];
      if (!passage) throw new Error('Prompt is not registered for GeoRadar replay');
      const unavailable = scenario === 'unavailable' || (scenario === 'partial' && index === 0);
      const opening = `${first.name} ${passage}`;
      const supporting = first.id === second.id || index < variant % 4 ? '' : ` ${second.name} propose aussi des commandes groupées sur devis.`;
      const answerText = unavailable ? null : opening + supporting;
      const citations = unavailable ? [] : [
        { url: first.homeUrl, title: first.name, answerStart: 0, answerEnd: opening.length },
        ...(supporting ? [{ url: second.homeUrl, title: second.name, answerStart: opening.length + 1, answerEnd: opening.length + supporting.length }] : []),
      ];
      const brandMatches = matchSampleBrands(answerText ?? undefined, brands);
      const citedUrls = citations.map(({ url }) => url);
      const status = unavailable ? 'UNAVAILABLE' as const : 'OK' as const;
      const sampleId = `${scanRunId}-sample-${index}`;
      await tx.engineMention.create({ data: {
        ...where, id: sampleId, promptId: prompt.id, promptText: prompt.text, promptFr: prompt.text,
        engine: 'fixture', model: GEO_REPLAY_MODEL, requestedModel: GEO_REPLAY_MODEL, answerText,
        groundingStatus: unavailable ? 'MISSING' : 'GROUNDED', groundedSearch: !unavailable,
        status, errorCode: unavailable ? 'REPLAY_SCENARIO_UNAVAILABLE' : null,
        costMicroEur: 0n, sampledAt: at, brandMentioned: brandMatches[0].mentioned, citedUrls,
      } });
      await tx.sampleCitation.createMany({ data: citations.map((citation, ordinal) => ({
        ...citation, id: `${sampleId}-citation-${ordinal}`, workspaceId, sampleId, ordinal: ordinal + 1,
      })) });
      await tx.sampleBrandMatch.createMany({ data: brandMatches.map((match, ordinal) => ({
        ...match, id: `${sampleId}-brand-${ordinal}`, workspaceId, sampleId,
      })) });
      samples.push({ status, citedUrls, brandMatches });
    }

    const robots = parseGeoRobots(fixtureFile('georadar/robots/robots.txt').toString('utf8'));
    const pages = [['valmont', '/'], ['buffets', '/buffets']] as const;
    for (const [file, path] of pages) {
      const url = new URL(path, brands[0].homeUrl);
      const bytes = fixtureFile(`georadar/pages/${file}.html`);
      const decision = decideRobots(url, 'OK', robots);
      const snapshot = extractPageSnapshot(bytes.toString('utf8'), bytes, url.href, decision);
      const result = await runJsonLdPatchGraph({ facts: snapshot.facts, evidence: snapshot.facts.evidence, parseIssues: snapshot.parseIssues });
      const id = `${scanRunId}-${file}`;
      const { existingJsonLd, ...facts } = snapshot.facts;
      await tx.pageSnapshot.create({ data: {
        ...where, id, requestedUrl: url.href, finalUrl: url.href, httpStatus: 200, fetchStatus: 'OK',
        fetchedAt: at, contentSha256: snapshot.contentSha256, robotsDecision: { ...decision },
        facts: facts as unknown as Prisma.InputJsonObject,
        existingJsonLd: existingJsonLd as Prisma.InputJsonValue, parseIssues: snapshot.parseIssues,
      } });
      await tx.siteAudit.create({ data: {
        ...where, id: `${id}-patch`, pageSnapshotId: id, status: result.status,
        inputHash: snapshot.contentSha256, errors: result.errors, attempts: result.attempts,
        method: result.method, graphVersion: result.graphVersion, hasJsonLd: existingJsonLd.length > 0, hasLlmsTxt: false,
        ...(result.status === 'VALID' && { operations: result.operations.map(operation => ({ ...operation })), evidenceMap: { ...result.evidenceMap } }),
      } });
    }
    const [primary] = scoreComparison(brands, samples);
    return {
      status: scenario === 'unavailable' ? 'FAILED' as const : scenario ? 'PARTIAL' as const : 'COMPLETE' as const,
      failureCode: scenario ? 'REPLAY_SCENARIO_UNAVAILABLE' : null,
      mentionRatePercent: primary.mentionRatePercent,
    };
  }
}
