import { computeMentionMetrics, type GeoSampleStatus } from '@portfolio/contracts';

export interface ComparisonBrand {
  id: string;
  name: string;
  canonicalHost: string;
  homeUrl: string;
  verticalFr: string;
  aliases: string[];
}

const graphemes = new Intl.Segmenter('fr', { granularity: 'grapheme' });
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function matchSampleBrands(answer: string | undefined, brands: readonly ComparisonBrand[]) {
  let normalizedAnswer = '';
  const offsets: { start: number; end: number }[] = [];
  if (answer) {
    for (const { segment, index } of graphemes.segment(answer)) {
      const normalized = fold(segment);
      normalizedAnswer += normalized;
      for (let i = 0; i < normalized.length; i++) {
        offsets.push({ start: index, end: index + segment.length });
      }
    }
  }

  return brands.map(({ id: brandId, name, aliases }) => {
    const candidates = [name, ...aliases].flatMap((alias) => {
      const normalized = fold(alias.trim());
      if (!normalized || !normalizedAnswer) return [];
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(normalized)}(?![\\p{L}\\p{N}])`, 'u');
      const match = pattern.exec(normalizedAnswer);
      if (!match) return [];
      return [{
        matchedAlias: alias,
        answerStart: offsets[match.index].start,
        answerEnd: offsets[match.index + match[0].length - 1].end,
      }];
    });
    const best = candidates.sort((a, b) => a.answerStart - b.answerStart || b.answerEnd - a.answerEnd)[0];
    return { brandId, mentioned: !!best, ...best };
  });
}

export interface ScoredSample {
  status: GeoSampleStatus;
  citedUrls: string[];
  brandMatches: { brandId: string; mentioned: boolean }[];
}

export function scoreComparison(brands: readonly ComparisonBrand[], samples: readonly ScoredSample[]) {
  return brands.map((brand) => ({
    brandId: brand.id,
    ...computeMentionMetrics(samples.map((sample) => ({
      status: sample.status,
      brandMentioned: sample.brandMatches.some((match) => match.brandId === brand.id && match.mentioned),
      citedUrls: sample.citedUrls,
    }))),
  }));
}
