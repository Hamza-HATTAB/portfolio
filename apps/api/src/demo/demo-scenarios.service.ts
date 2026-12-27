import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthorizedWorkspaceRequest } from '../auth/decorators';
import { requireIdempotencyKey } from '../jobs/idempotency.service';
import { WORKER_HEARTBEAT_KEY } from '../jobs/job-worker.service';
import { prisma } from '../lib/prisma';
import { RedisService } from '../lib/redis.service';
import { LabelExtractionProcessor } from '../modules/allergenscan/label-extraction.processor';
import { LiveGeoScanService } from '../modules/georadar/live-scan.service';
import { ShelfExtractionProcessor } from '../modules/rayonpulse/shelf-extraction.processor';
import { demoManifest, fixtureId } from './demo-manifest';
import { requireLocalReplay } from './fixture-registry';

@Injectable()
export class DemoScenariosService {
  constructor(
    private readonly shelf: ShelfExtractionProcessor,
    private readonly labels: LabelExtractionProcessor,
    private readonly geo: LiveGeoScanService,
    private readonly redis: RedisService,
  ) {}

  async list(workspaceId: string) {
    requireLocalReplay(workspaceId);
    const [scan, workerHeartbeat] = await Promise.all([
      prisma.scanRun.findUnique({ where: { id: fixtureId('scan-11'), workspaceId }, select: { brandId: true } }),
      this.redis.readyClient?.get(WORKER_HEARTBEAT_KEY).catch(() => null),
    ]);
    return {
      installed: !!scan, version: 'v1', source: 'REPLAY', workerHeartbeat: workerHeartbeat ?? null,
      scenarios: scan ? {
        geo: { brandId: scan.brandId, scanId: fixtureId('scan-11') },
        rayon: { bayId: fixtureId('bay-a04'), auditId: fixtureId('audit-0'), capturedAt: demoManifest().capturedAt },
        allergen: { establishmentId: fixtureId('lyon-kitchen'), scanId: fixtureId('label-scan-1') },
      } : null,
    };
  }

  async start(request: AuthorizedWorkspaceRequest, scenario: string, header?: string) {
    const workspaceId = request.workspace.id;
    requireLocalReplay(workspaceId);
    const key = requireIdempotencyKey(header);
    if (scenario === 'shelf-full' || scenario === 'shelf-partial') {
      const coverage = scenario === 'shelf-full' ? 'FULL_BAY' : 'PARTIAL';
      return this.shelf.submit(workspaceId, request.principal.id, fixtureId('bay-a04'), key,
        { assetId: fixtureId('shelf'), capturedAt: demoManifest().capturedAt, coverage }, true);
    }
    if (scenario === 'brioche') {
      return this.labels.submit(request, fixtureId('delivery-line-0'), fixtureId('label'), key, undefined, true);
    }
    if (scenario === 'visibility') {
      const reference = await prisma.scanRun.findUniqueOrThrow({ where: { id: fixtureId('scan-11'), workspaceId } });
      return this.geo.submit(workspaceId, request.principal.id, key, reference.brandId, fixtureId('prompt-revision-1'), 'REPLAY');
    }
    throw new NotFoundException('Unknown replay scenario');
  }
}
