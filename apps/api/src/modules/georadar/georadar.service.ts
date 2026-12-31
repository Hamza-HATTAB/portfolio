import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { hashJson } from '../../jobs/idempotency.service';
import { prisma } from '../../lib/prisma';
import { geoCanonicalHost, parseGeoUrl } from './crawler.service';
import {
  assignPromptIds, comparisonSnapshotSchema, storedPromptsSchema,
  type brandInputSchema, type brandUpdateSchema, type revisionInputSchema,
} from './georadar.schemas';
import { scoreComparison, type ScoredSample } from './mention-metrics';

const scanOrder = [{ createdAt: 'desc' }, { id: 'desc' }] as const;
const sampleOrder = [{ sampledAt: 'asc' }, { id: 'asc' }] as const;

export async function lockActiveBrand(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Brand"
    WHERE "workspaceId" = ${workspaceId} AND id = ${id} AND "archivedAt" IS NULL
    FOR UPDATE
  `;
  if (!row) throw new NotFoundException('Active brand was not found');
}

function homeFields(homeUrl: string) {
  try {
    const url = parseGeoUrl(homeUrl);
    return { canonicalHost: geoCanonicalHost(url), homeUrl: url.href, domainUrl: url.href };
  } catch {
    throw new BadRequestException('homeUrl must be a public HTTPS URL on port 443');
  }
}

function isBrandConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function asScored(samples: Array<{ status: string; citedUrls: string[]; brandMatches: ScoredSample['brandMatches'] }>) {
  return samples.map((sample): ScoredSample => ({
    status: sample.status as ScoredSample['status'],
    citedUrls: sample.citedUrls,
    brandMatches: sample.brandMatches,
  }));
}

function markdownInline(value: string) {
  return value.replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/[\\`*_{}\[\]<>()#!|&~]/g, '\\$&');
}

@Injectable()
export class GeoRadarService {
  listBrands(workspaceId: string) {
    return prisma.brand.findMany({ where: { workspaceId, archivedAt: null }, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
  }

  async getBrand(workspaceId: string, id: string) {
    const brand = await prisma.brand.findUnique({
      where: { id, workspaceId },
      include: {
        competitors: {
          where: { competitorBrand: { archivedAt: null } },
          orderBy: { competitorBrandId: 'asc' },
          include: { competitorBrand: true },
        },
      },
    });
    if (!brand) throw new NotFoundException('Brand was not found');
    return brand;
  }

  async createBrand(workspaceId: string, input: z.infer<typeof brandInputSchema>) {
    try {
      return await prisma.brand.create({
        data: { ...input, ...homeFields(input.homeUrl), aliases: [...new Set(input.aliases)], workspaceId },
      });
    } catch (error) {
      if (isBrandConflict(error)) throw new ConflictException('A brand with this canonical host already exists');
      throw error;
    }
  }

  async updateBrand(workspaceId: string, id: string, input: z.infer<typeof brandUpdateSchema>) {
    const { homeUrl, aliases, ...changes } = input;
    try {
      return await prisma.$transaction(async (tx) => {
        await lockActiveBrand(tx, workspaceId, id);
        return tx.brand.update({
          where: { id, workspaceId },
          data: {
            ...changes, ...(homeUrl && homeFields(homeUrl)), aliases: aliases && [...new Set(aliases)],
          },
        });
      });
    } catch (error) {
      if (isBrandConflict(error)) throw new ConflictException('A brand with this canonical host already exists');
      throw error;
    }
  }

  async archiveBrand(workspaceId: string, id: string) {
    await prisma.$transaction(async (tx) => {
      await lockActiveBrand(tx, workspaceId, id);
      const archivedAt = new Date();
      await tx.brand.update({ where: { id, workspaceId }, data: { archivedAt } });
      await tx.promptSet.updateMany({ where: { workspaceId, brandId: id, archivedAt: null }, data: { archivedAt } });
    });
  }

  replaceCompetitors(workspaceId: string, brandId: string, competitorBrandIds: string[]) {
    if (competitorBrandIds.includes(brandId)) throw new BadRequestException('A brand cannot compete with itself');
    return prisma.$transaction(async (tx) => {
      await lockActiveBrand(tx, workspaceId, brandId);
      const competitors = await tx.brand.findMany({
        where: { workspaceId, id: { in: competitorBrandIds }, archivedAt: null }, orderBy: { id: 'asc' },
      });
      if (competitors.length !== competitorBrandIds.length) throw new NotFoundException('Competitor brand was not found');
      await tx.brandCompetitor.deleteMany({ where: { workspaceId, brandId } });
      if (competitors.length) {
        await tx.brandCompetitor.createMany({
          data: competitors.map(({ id }) => ({ workspaceId, brandId, competitorBrandId: id })),
        });
      }
      return { brandId, competitorBrandIds: competitors.map(({ id }) => id) };
    });
  }

  async listPromptSets(workspaceId: string, brandId: string) {
    await this.requireBrand(workspaceId, brandId);
    return prisma.promptSet.findMany({
      where: { workspaceId, brandId },
      include: { revisions: { orderBy: { number: 'desc' } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  createPromptSet(workspaceId: string, brandId: string, name: string) {
    return prisma.$transaction(async (tx) => {
      await lockActiveBrand(tx, workspaceId, brandId);
      return tx.promptSet.create({ data: { workspaceId, brandId, name } });
    });
  }

  createRevision(workspaceId: string, promptSetId: string, createdById: string, input: z.infer<typeof revisionInputSchema>) {
    return prisma.$transaction(async (tx) => {
      const set = await tx.promptSet.findUnique({ where: { id: promptSetId, workspaceId, archivedAt: null } });
      if (!set) throw new NotFoundException('Active prompt set was not found');
      await lockActiveBrand(tx, workspaceId, set.brandId);
      const latest = await tx.promptRevision.findFirst({
        where: { workspaceId, promptSetId }, orderBy: { number: 'desc' },
      });
      const prompts = assignPromptIds(input, latest ? storedPromptsSchema.parse(latest.prompts) : []);
      if (new Set(prompts.map(({ id }) => id)).size !== prompts.length) {
        throw new BadRequestException('Prompt IDs must be distinct');
      }
      return tx.promptRevision.create({
        data: { workspaceId, promptSetId, createdById, number: (latest?.number ?? 0) + 1, prompts },
      });
    });
  }

  async listScans(workspaceId: string, brandId: string) {
    await this.requireBrand(workspaceId, brandId);
    return prisma.scanRun.findMany({ where: { workspaceId, brandId }, orderBy: [...scanOrder] });
  }

  async getScan(workspaceId: string, id: string) {
    const run = await prisma.scanRun.findUnique({
      where: { workspaceId, id },
      include: {
        pages: { orderBy: { fetchedAt: 'asc' } },
        operationEvents: { take: 1, select: { seq: true } },
        mentions: { select: { status: true, citedUrls: true, brandMatches: true } },
      },
    });
    if (!run) throw new NotFoundException('Scan was not found');
    const { mentions, operationEvents, ...scan } = run;
    const snapshot = comparisonSnapshotSchema.safeParse(scan.comparisonSnapshot);
    return {
      ...scan,
      hasOperationEvents: operationEvents.length > 0,
      metrics: scan.source !== 'LEGACY_UNKNOWN' && snapshot.success
        ? scoreComparison([snapshot.data.primary, ...snapshot.data.competitors], asScored(mentions)) : null,
    };
  }

  async listSamples(workspaceId: string, scanRunId: string) {
    const { source } = await this.requireScan(workspaceId, scanRunId);
    const rows = await prisma.engineMention.findMany({
      where: { workspaceId, scanRunId },
      include: { citations: { orderBy: { ordinal: 'asc' } }, brandMatches: { orderBy: { brandId: 'asc' } } },
      orderBy: [...sampleOrder],
    });
    return rows.map((row) => ({ ...row, source, costMicroEur: row.costMicroEur?.toString() ?? null }));
  }

  async getPatch(workspaceId: string, scanRunId: string, id: string) {
    const page = await prisma.pageSnapshot.findUnique({
      where: { id_workspaceId_scanRunId: { id, workspaceId, scanRunId } },
      include: { siteAudits: true },
    });
    if (!page) throw new NotFoundException('Page snapshot was not found');
    const audit = page.siteAudits[0];
    if (!audit) throw new NotFoundException('Page audit was not found');
    const { operations, evidenceMap, patchSnippet: _legacy, ...metadata } = audit;
    return {
      ...metadata,
      exportable: audit.status === 'VALID',
      ...(audit.status === 'VALID' ? { operations, evidenceMap } : {}),
    };
  }

  async report(workspaceId: string, id: string) {
    const scan = await this.getScan(workspaceId, id);
    const snapshot = comparisonSnapshotSchema.safeParse(scan.comparisonSnapshot);
    const name = snapshot.success ? snapshot.data.primary.name : scan.brandId;
    const samples = await this.listSamples(workspaceId, id);
    const audits = await prisma.siteAudit.findMany({
      where: { workspaceId, scanRunId: id, status: 'VALID', pageSnapshotId: { not: null } },
      orderBy: { pageSnapshotId: 'asc' },
    });
    return [
      `# GeoRadar FR — ${markdownInline(name)}`,
      '',
      `- Source · ${scan.source}`,
      `- État · ${scan.status}`,
      `- Taux de mention · ${scan.mentionRatePercent === null ? 'Aucune réponse exploitable' : `${scan.mentionRatePercent} %`}`,
      '',
      '## Réponses',
      ...samples.map((sample) =>
        `- ${markdownInline(sample.promptText ?? sample.promptFr)} · ${markdownInline(sample.status)}`),
      '',
      '## Pages',
      ...scan.pages.map((page) => `- ${markdownInline(page.finalUrl ?? page.requestedUrl)} · ${page.fetchStatus}`),
      '',
      ...audits.flatMap((audit) => [
        `## Patch JSON-LD · ${audit.pageSnapshotId}`,
        '~~~json', JSON.stringify(audit.operations, null, 2).replace(/~/g, '\\u007e'), '~~~', '',
      ]),
    ].join('\n');
  }

  async trends(workspaceId: string, brandId: string, promptRevisionId?: string, source: 'LIVE' | 'REPLAY' = 'LIVE') {
    await this.requireBrand(workspaceId, brandId);
    if (promptRevisionId && !await prisma.promptRevision.findFirst({
      where: { id: promptRevisionId, workspaceId, promptSet: { brandId } }, select: { id: true },
    })) throw new NotFoundException('Prompt revision was not found');

    const scans = await prisma.scanRun.findMany({
      where: {
        workspaceId, brandId, source, ...(promptRevisionId && { promptRevisionId }),
        status: { in: ['COMPLETE', 'PARTIAL', 'FAILED', 'CANCELLED'] },
      },
      select: {
        id: true, createdAt: true, status: true, promptRevisionId: true, comparisonSnapshot: true,
        mentions: { select: { status: true, citedUrls: true, brandMatches: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const series = new Map<string, {
      promptRevisionId: string;
      comparisonSnapshot: z.infer<typeof comparisonSnapshotSchema>;
      points: Array<{ scanId: string; createdAt: Date; status: string; metrics: ReturnType<typeof scoreComparison> }>;
    }>();
    for (const scan of scans) {
      const snapshot = comparisonSnapshotSchema.safeParse(scan.comparisonSnapshot);
      if (!snapshot.success || !scan.promptRevisionId) continue;
      const key = hashJson([source, scan.promptRevisionId, scan.comparisonSnapshot as Prisma.InputJsonValue]);
      const group = series.get(key) ?? { promptRevisionId: scan.promptRevisionId, comparisonSnapshot: snapshot.data, points: [] };
      group.points.push({
        scanId: scan.id, createdAt: scan.createdAt, status: scan.status,
        metrics: scoreComparison([snapshot.data.primary, ...snapshot.data.competitors], asScored(scan.mentions)),
      });
      series.set(key, group);
    }
    return { brandId, source, series: [...series.values()] };
  }

  private async requireBrand(workspaceId: string, id: string) {
    if (!await prisma.brand.findUnique({ where: { workspaceId, id }, select: { id: true } })) {
      throw new NotFoundException('Brand was not found');
    }
  }

  private async requireScan(workspaceId: string, id: string) {
    const scan = await prisma.scanRun.findUnique({ where: { workspaceId, id }, select: { source: true } });
    if (!scan) throw new NotFoundException('Scan was not found');
    return scan;
  }
}
