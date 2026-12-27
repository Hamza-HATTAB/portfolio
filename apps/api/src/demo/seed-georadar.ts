import type { Prisma } from '../generated/prisma/client';
import { ALLOWLISTED_BRAND } from '../modules/georadar/demo/replay-fixture';
import { demoWorkspace as workspaceId, fixtureId } from './demo-manifest';
import { GEO_REPLAY_HOST, GEO_REPLAY_MODEL, GeoReplayService, geoFixture } from './geo-replay.service';

export async function seedGeoRadar(tx: Prisma.TransactionClient, actorId: string) {
  const fixtureBrands = [
    { ...ALLOWLISTED_BRAND, canonicalHost: GEO_REPLAY_HOST },
    { name: 'Atelier des Canuts', domainUrl: 'https://atelier-des-canuts.example', canonicalHost: 'atelier-des-canuts.example', verticalFr: 'Traiteur lyonnais' },
    { name: 'Four du Rhône', domainUrl: 'https://four-du-rhone.example', canonicalHost: 'four-du-rhone.example', verticalFr: 'Boulangerie artisanale' },
  ];
  const brands = [];
  const date = (day: number) => new Date(Date.UTC(2026, 10, day, 9));
  for (const [index, brand] of fixtureBrands.entries()) {
    const { id, name, homeUrl, canonicalHost, aliases, verticalFr } = await tx.brand.upsert({
      where: { workspaceId_canonicalHost: { workspaceId, canonicalHost: brand.canonicalHost } },
      update: {},
      create: { ...brand, id: fixtureId(`brand-${index}`), workspaceId, homeUrl: new URL(brand.domainUrl).href, createdAt: date(1) },
    });
    brands.push({ id, name, homeUrl, canonicalHost, aliases, verticalFr });
  }
  const [primary, ...competitors] = brands;
  await tx.brandCompetitor.createMany({
    data: competitors.map(({ id }, index) => ({ id: fixtureId(`competitor-${index}`), workspaceId, brandId: primary.id, competitorBrandId: id })),
    skipDuplicates: true,
  });
  const sets = ['Visibilité traiteur à Lyon', 'Commandes de bureaux'];
  await tx.promptSet.createMany({
    data: sets.map((name, index) => ({ id: fixtureId(`prompt-set-${index}`), name, workspaceId, brandId: primary.id, createdAt: date(1) })),
    skipDuplicates: true,
  });
  const { prompts: text } = geoFixture();
  const revisions = [0, 1, 2].map(index => ({
    id: fixtureId(`prompt-revision-${index}`), workspaceId,
    promptSetId: fixtureId(`prompt-set-${index === 2 ? 1 : 0}`),
    number: index === 1 ? 2 : 1, createdById: actorId, createdAt: date(index + 1),
    prompts: text.map((prompt, ordinal) => ({ id: fixtureId(`prompt-${ordinal}`), text: prompt }))
      .filter((_, ordinal) => index !== 2 || ordinal !== 0),
  }));
  await tx.promptRevision.createMany({ data: revisions, skipDuplicates: true });
  const replay = new GeoReplayService();
  for (let index = 0; index < 14; index++) {
    const id = fixtureId(`scan-${index}`);
    if (await tx.scanRun.findUnique({ where: { id, workspaceId } })) continue;
    const at = date(index + 4);
    const revision = revisions[index < 4 ? 0 : index < 12 ? 1 : 2];
    await tx.scanRun.create({ data: {
      id, workspaceId, brandId: primary.id, promptRevisionId: revision.id, source: 'REPLAY',
      comparisonSnapshot: { primary, competitors, requestedModel: GEO_REPLAY_MODEL },
      createdAt: at, startedAt: at, finishedAt: at,
    } });
    const output = await replay.persist(tx, {
      workspaceId, scanRunId: id, brands, prompts: revision.prompts, at, variant: index,
      scenario: index === 12 ? 'partial' : index === 13 ? 'unavailable' : undefined,
    });
    await tx.scanRun.update({ where: { id, workspaceId }, data: output });
  }
  return primary.id;
}
