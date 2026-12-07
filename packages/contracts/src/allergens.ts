import { ANNEX_II_TERMS_FR, EU_ALLERGEN_CATEGORIES, type EuAllergen } from './annex-ii.fr.ts';

export type LabelSection = 'INGREDIENT' | 'PRECAUTIONARY' | 'OTHER';
export interface LabelSectionsFr {
  ingredientsTextFr?: string | null;
  precautionaryTextFr?: string | null;
  otherTextFr?: string | null;
}

export type AllergenEvidenceBasis =
  | 'DECLARED_INGREDIENT' | 'PRECAUTIONARY_STATEMENT' | 'OTHER_TEXT' | 'NEGATED'
  | 'SULPHITE_THRESHOLD_DECLARED' | 'SULPHITE_THRESHOLD_UNRESOLVED';

export interface AllergenFindingFr {
  category: EuAllergen;
  substanceFr: string;
  section: LabelSection;
  sourceField: keyof LabelSectionsFr;
  originalQuote: string;
  startOffset: number;
  endOffset: number;
  basis: AllergenEvidenceBasis;
  suggestedDecision: 'CONFIRMED' | 'DISMISSED' | 'UNRESOLVED';
  caveat: string | null;
}

function foldFr(raw: string) {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of raw) {
    const start = offset;
    offset += char.length;
    const folded = char.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[’‘]/g, "'").replace(/\u00a0|\u202f/g, ' ');
    if (!folded && ends.length) ends[ends.length - 1] = offset;
    for (let i = 0; i < folded.length; i++) {
      starts.push(start);
      ends.push(offset);
    }
    text += folded;
  }
  return { text, starts, ends };
}

const ingredientHeader = /\b(?:liste\s+des\s+)?ingredients?\s*:/;
const precautionHeader = /\b(?:peu(?:t|vent)\s+contenir\b(?:\s+(?:des?\s+)?traces?(?:\s+(?:eventuelles?|possibles?))?)?|traces?\s+(?:eventuelles?|possibles?)\b|traces?\s*(?=:|de\b|d'))/;
const otherHeader = /\b(?:autres?\s+(?:mentions?|informations?)\s*:|(?:valeurs?\s+nutritionnelles?|conservation|conditions\s+de\s+conservation|poids\s+net|lot|origine|fabricant|conseils?\s+de\s+preparation|ddm|dlc)\s*:|a\s+consommer\s+(?:de\s+preference|jusqu'))/;
const header = new RegExp([ingredientHeader.source, precautionHeader.source, otherHeader.source].join('|'), 'g');
const sections = [
  ['ingredientsTextFr', 'INGREDIENT'], ['precautionaryTextFr', 'PRECAUTIONARY'], ['otherTextFr', 'OTHER'],
] as const;

function sectionSpans(text: string, initialSection: LabelSection) {
  const spans = [];
  let start = 0;
  let section = initialSection;
  for (const match of text.matchAll(header)) {
    const index = match.index;
    if (index > start) spans.push({ section, start, end: index });
    section = ingredientHeader.test(match[0]) ? 'INGREDIENT'
      : precautionHeader.test(match[0]) ? 'PRECAUTIONARY' : 'OTHER';
    start = index + match[0].length;
  }
  if (start < text.length) spans.push({ section, start, end: text.length });
  return spans;
}

/** Offsets are half-open UTF-16 offsets into the input text, including original whitespace. */
export function parseLabelSectionsFr(raw: string, initialSection: LabelSection = 'OTHER') {
  const { text, starts, ends } = foldFr(raw);
  return sectionSpans(text, initialSection).map(({ section, start, end }) => ({
    section, startOffset: starts[start], endOffset: ends[end - 1],
    originalQuote: raw.slice(starts[start], ends[end - 1]),
  }));
}

const terms = EU_ALLERGEN_CATEGORIES.flatMap((category) =>
  ANNEX_II_TERMS_FR[category].map(([substanceFr, pattern]) => ({
    category, substanceFr, regex: new RegExp(`\\b(?:${pattern})\\b`, 'g'),
  })),
);
const exclusions = /\b(?:noix\s+de\s+coco|beurres?\s+de\s+cacao|(?:laits?|cremes?|beurres?)\s+(?:vegetal(?:e?s?|aux)|(?:de\s+|d')(?:coco|riz|avoine|amandes?|arachides?|soja|noisettes?)))\b/g;
const negation = /\b(?:sans|absence\s+de|exempt(?:e?s?)\s+de|ne\s+contient\s+pas(?:\s+de|\s+d')?|non\s+contient)\b/;
const sulphiteCaveat = 'Vérifier la concentration en SO₂ total du produit prêt à consommer. Le seuil est strictement supérieur à 10 mg/kg ou 10 mg/L.';

function isNegated(text: string, index: number) {
  const clause = text.slice(0, index).split(/[.;:\n()[\]]|\b(?:avec|mais|contient)\b(?<!ne contient)/).pop() ?? '';
  return negation.test(clause);
}

// Accept a nearby, quantified declaration only when the concentration is stated as total SO₂.
function sulphiteThreshold(text: string, end: number) {
  const clause = text.slice(end, end + 110).split(/;|\n|\.(?!\d)|,(?!\d)/, 1)[0];
  const quantified = /^\s*[:(–-]?\s*(?:so[2₂]\s+total\s*[:=]?\s*)?(>?)[ \t]*(\d+(?:[,.]\d+)?)\s*mg\s*\/\s*(?:kg|l(?:itre)?s?)\b/.exec(clause);
  if (!quantified || !/\bso[2₂]\s+total\b/.test(clause)) return null;
  const amount = Number(quantified[2].replace(',', '.'));
  return amount > 10 || (amount === 10 && quantified[1] === '>') ? end + quantified[0].length : null;
}

export function extractAllergenEvidenceFr(input: LabelSectionsFr): AllergenFindingFr[] {
  return sections.flatMap(([sourceField, initialSection]) => {
    const raw = input[sourceField];
    if (!raw) return [];
    const { text, starts, ends } = foldFr(raw);
    return sectionSpans(text, initialSection).flatMap(({ section, start, end }) => {
      const segment = text.slice(start, end);
      const excluded = [...segment.matchAll(exclusions)];
      const candidates = terms.flatMap(({ category, substanceFr, regex }) =>
        [...segment.matchAll(regex)].map((match) => ({
          category, substanceFr, index: match.index, length: match[0].length,
        })),
      ).sort((a, b) => a.index - b.index || b.length - a.length);
      const findings: AllergenFindingFr[] = [];
      let lastEnd = 0;
      for (const { category, substanceFr, index, length } of candidates) {
        if (index < lastEnd || excluded.some((match) => index === match.index)) continue;
        lastEnd = index + length;
        const negated = isNegated(segment, index);
        const thresholdEnd = category === 'SULPHITES' && !negated ? sulphiteThreshold(segment, lastEnd) : null;
        const basis = negated ? 'NEGATED'
          : category === 'SULPHITES' ? (thresholdEnd ? 'SULPHITE_THRESHOLD_DECLARED' : 'SULPHITE_THRESHOLD_UNRESOLVED')
          : section === 'INGREDIENT' ? 'DECLARED_INGREDIENT'
          : section === 'PRECAUTIONARY' ? 'PRECAUTIONARY_STATEMENT' : 'OTHER_TEXT';
        const startOffset = starts[start + index];
        const endOffset = ends[start + (thresholdEnd ?? lastEnd) - 1];
        findings.push({
          category, substanceFr, section, sourceField, startOffset, endOffset,
          originalQuote: raw.slice(startOffset, endOffset), basis,
          suggestedDecision: negated ? 'DISMISSED'
            : basis === 'SULPHITE_THRESHOLD_UNRESOLVED' || section === 'OTHER' ? 'UNRESOLVED' : 'CONFIRMED',
          caveat: basis === 'SULPHITE_THRESHOLD_UNRESOLVED' ? sulphiteCaveat : null,
        });
      }
      return findings;
    });
  });
}

export interface AllergenMatchSpan extends AllergenFindingFr {
  allergen: EuAllergen;
  matchedTerm: string;
}

export function matchEuAllergensFr(ingredientsTextFr: string, precautionaryTextFr: string | null) {
  const matches = extractAllergenEvidenceFr({ ingredientsTextFr, precautionaryTextFr })
    .filter(({ basis }) => basis !== 'NEGATED')
    .map((finding): AllergenMatchSpan => ({
      ...finding, allergen: finding.category, matchedTerm: foldFr(finding.originalQuote).text,
    }));
  return {
    ingredientMatches: matches.filter(({ section }) => section === 'INGREDIENT'),
    precautionaryMatches: matches.filter(({ section }) => section === 'PRECAUTIONARY'),
    otherMatches: matches.filter(({ section }) => section === 'OTHER'),
    reviewStatus: 'REVIEW_REQUIRED' as const,
  };
}

export const LABEL_DATE_KINDS = ['DDM', 'DLC', 'UNREADABLE', 'NOT_APPLICABLE'] as const;
export const LABEL_DATE_PRECISIONS = ['DAY', 'MONTH', 'YEAR', 'NONE'] as const;

export interface LabelDateFr {
  dateKind: (typeof LABEL_DATE_KINDS)[number];
  datePrecision: (typeof LABEL_DATE_PRECISIONS)[number];
  dateValue: string | null;
  dateWording: string | null;
}

const dateHeader = /\b(ddm|a\s+consommer\s+de\s+preference(?:\s+avant(?:\s+fin)?)?|dlc|a\s+consommer\s+jusqu(?:'au|e?\s+au))\b/;
const yearPattern = '(\\d{4})';
const separator = '[-/.]';
const isoDay = new RegExp(`^${yearPattern}-(\\d{2})-(\\d{2})$`);
const frenchDay = new RegExp(`^(\\d{1,2})${separator}(\\d{1,2})${separator}${yearPattern}$`);
const frenchMonth = new RegExp(`^(\\d{1,2})${separator}${yearPattern}$`);
const monthNames = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

export function parseLabelDateFr(dateWording: string | null | undefined): LabelDateFr {
  const unreadable: LabelDateFr = { dateKind: 'UNREADABLE', datePrecision: 'NONE', dateValue: null, dateWording: dateWording ?? null };
  if (!dateWording) return unreadable;
  const normalized = foldFr(dateWording).text.trim();
  if (/^(?:(?:date|ddm|dlc)\s*:\s*)?(?:non applicable|sans objet)\.?$/.test(normalized)) {
    return { ...unreadable, dateKind: 'NOT_APPLICABLE' };
  }

  const header = dateHeader.exec(normalized);
  if (!header) return unreadable;
  const dateKind = /^(ddm|a\s+consommer\s+de)/.test(header[0]) ? 'DDM' : 'DLC';
  const value = normalized.slice(header.index + header[0].length)
    .replace(/^\s*[:–-]?\s*(?:le\s+)?/, '').replace(/[.]$/, '').trim();
  const iso = isoDay.exec(value);
  const fr = frenchDay.exec(value);
  const month = frenchMonth.exec(value);
  const named = /^(?:(\d{1,2})(?:er)?\s+)?([a-z]+)\s+(\d{4})$/.exec(value);
  const yearOnly = /^\d{4}$/.test(value);
  const year = Number(iso?.[1] ?? fr?.[3] ?? month?.[2] ?? named?.[3] ?? (yearOnly ? value : NaN));
  const monthNumber = Number(iso?.[2] ?? fr?.[2] ?? month?.[1] ?? (named ? monthNames.indexOf(named[2]) + 1 : 1));
  const dayValue = iso?.[3] ?? fr?.[1] ?? named?.[1];
  const day = Number(dayValue ?? 1);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!Number.isInteger(year) || year < 1 || monthNumber < 1 || monthNumber > 12 || day < 1 || day > daysInMonth[monthNumber - 1]) {
    return unreadable;
  }

  const datePrecision = yearOnly ? 'YEAR' : dayValue ? 'DAY' : 'MONTH';
  const yearText = String(year).padStart(4, '0');
  const monthText = String(monthNumber).padStart(2, '0');
  const dayText = String(day).padStart(2, '0');
  const dateValue = yearOnly ? yearText : dayValue ? `${yearText}-${monthText}-${dayText}` : `${yearText}-${monthText}`;
  return { dateKind, datePrecision, dateValue, dateWording };
}
