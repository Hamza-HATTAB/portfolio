import type { Region } from '@portfolio/mobile';

export const sectionFields = {
  INGREDIENT: 'ingredientsTextFr', PRECAUTIONARY: 'precautionaryTextFr', OTHER: 'otherTextFr',
} as const;

export type Section = keyof typeof sectionFields;
export type Field = typeof sectionFields[Section];
export type FrenchSections = Record<Field, string>;
export type PhotoKind = 'INGREDIENT' | 'PRECAUTIONARY' | 'LOT' | 'DATE';
export type LabelPhoto = { assetId: string; kind: PhotoKind; orientation: number | null; width: number; height: number; region: Region };

export const photoLabels: Record<PhotoKind, string> = {
  INGREDIENT: 'Liste des ingrédients', PRECAUTIONARY: 'Mention de traces', LOT: 'Numéro de lot', DATE: 'Date (DLC ou DDM)',
};
export const wholeImage: Region = { x: 0, y: 0, w: 1, h: 1 };

export type EvidenceDecision = { decision: 'CONFIRMED' | 'DISMISSED' | 'UNRESOLVED'; reason: string };
export type DateDecision = 'ACCEPTED' | 'UNRESOLVED' | 'NOT_APPLICABLE';
export type RevisionRef = { id: string; version: number; etag: string };

export type ReviewDraft = {
  sections: FrenchSections;
  dateWording: string;
  correctionReason: string;
  decisions: Record<string, EvidenceDecision>;
  dateDecision?: DateDecision;
  dateReason: string;
  signIntent?: SignPayload;
};

type SignPayload = {
  decisions: { evidenceId: string; decision: EvidenceDecision['decision']; reason?: string }[];
  dateDecision: Exclude<DateDecision, 'UNRESOLVED'>;
  reason?: string;
};

export function toFrenchSections(sections: Partial<Record<Field, string | null>>): FrenchSections {
  return { ingredientsTextFr: sections.ingredientsTextFr ?? '',
    precautionaryTextFr: sections.precautionaryTextFr ?? '', otherTextFr: sections.otherTextFr ?? '' };
}

export function reclassify(sections: FrenchSections, source: Field, target: Section, quote: string, offset?: number | null) {
  const field = sectionFields[target];
  if (field === source) return sections;
  const text = sections[source];
  const first = text.indexOf(quote);
  const at = offset != null && text.slice(offset, offset + quote.length) === quote
    ? offset : first === text.lastIndexOf(quote) ? first : -1;
  if (!quote || at < 0) throw new Error('La citation a changé. Déplacez le texte dans la rubrique voulue avant d’enregistrer.');
  return {
    ...sections,
    [source]: text.slice(0, at) + text.slice(at + quote.length),
    [field]: sections[field] ? `${sections[field]}\n${quote}` : quote,
  };
}

export function signPayload(draft: ReviewDraft, evidence: { id: string; basis: string }[], dateKind: string): SignPayload | null {
  if (!draft.dateDecision || draft.dateDecision === 'UNRESOLVED'
    || (draft.dateDecision === 'NOT_APPLICABLE' && !draft.dateReason.trim())
    || (draft.dateDecision === 'ACCEPTED' && dateKind === 'UNREADABLE')) return null;
  const decisions: SignPayload['decisions'] = [];
  for (const entry of evidence) {
    const choice = draft.decisions[entry.id];
    if (!choice || choice.decision === 'UNRESOLVED') return null;
    const reason = choice.reason.trim() || undefined;
    if (!reason && (choice.decision === 'DISMISSED' || entry.basis === 'SULPHITE_THRESHOLD_UNRESOLVED')) return null;
    decisions.push({ evidenceId: entry.id, decision: choice.decision, reason });
  }
  return { decisions, dateDecision: draft.dateDecision, reason: draft.dateReason.trim() || undefined };
}

export function isCurrentRevision(expected: RevisionRef, current: { id: string; version: number } | null, etag: string | null) {
  return !!current && current.id === expected.id && current.version === expected.version && etag === expected.etag;
}
