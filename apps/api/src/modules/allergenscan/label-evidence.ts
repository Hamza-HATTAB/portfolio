import { extractAllergenEvidenceFr, type LabelSectionsFr } from '@portfolio/contracts';
import type { Prisma } from '../../generated/prisma/client';

export function createLabelEvidence(
  tx: Prisma.TransactionClient, workspaceId: string, revisionId: string, sections: LabelSectionsFr,
) {
  const data = extractAllergenEvidenceFr(sections).map(({ suggestedDecision, ...finding }) => ({
    ...finding, workspaceId, revisionId,
  }));
  return tx.allergenEvidence.createMany({ data });
}
