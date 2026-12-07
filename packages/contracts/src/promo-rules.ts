export interface ShelfPromotion {
  kind: 'UNCONDITIONAL' | 'LOYALTY';
  priceCents: number;
  conditionText?: string | null;
}

export function normalizeShelfText(text: string) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function compareShelfPrice(input: {
  baseCents: number | null;
  promotions: readonly ShelfPromotion[];
  shelfCents: number | null;
  promoTag: boolean;
  promoText?: string | null;
}) {
  const { baseCents, promotions, shelfCents, promoTag, promoText } = input;
  const text = normalizeShelfText(promoText ?? '');
  const unconditional = promotions.filter(({ kind }) => kind === 'UNCONDITIONAL')
    .sort((a, b) => a.priceCents - b.priceCents)[0];
  const loyaltyOffers = promotions.filter(({ kind }) => kind === 'LOYALTY');
  const expectedCents = unconditional?.priceCents ?? baseCents;
  const explicitlyUnconditional = /\b(?:sans carte|pour tous|sans condition|no (?:loyalty|membership|card)|without (?:a )?(?:loyalty|membership|card)|all customers|no conditions?)\b/.test(text);
  const namedOffers = loyaltyOffers.filter(({ conditionText }) => {
    const condition = normalizeShelfText(conditionText ?? '');
    return condition.length > 0 && ` ${text} `.includes(` ${condition} `);
  });
  const loyalty = !explicitlyUnconditional && (namedOffers.length > 0
    || /\b(?:loyalty|members?|membership|fidelite|adherents?|avec (?:la )?carte|carte (?:du magasin|de membre))\b/.test(text));

  if (loyalty) {
    const applicable = namedOffers.length ? namedOffers : loyaltyOffers;
    if (applicable.some((offer) => offer.priceCents === shelfCents)) {
      return { issue: 'OK', expectedCents: shelfCents, reason: 'Loyalty price is displayed with its eligibility condition.' } as const;
    }
    return {
      issue: 'PROMO_MISMATCH',
      expectedCents: applicable.length === 1 ? applicable[0].priceCents : null,
      reason: 'The displayed loyalty price does not match an active loyalty offer.',
    } as const;
  }
  if (shelfCents === null || (expectedCents === null && !promoTag)) {
    return { issue: 'AMBIGUOUS_MATCH', expectedCents, reason: 'The shelf price or captured regular price is unavailable.' } as const;
  }
  if (shelfCents !== expectedCents && loyaltyOffers.some((offer) => offer.priceCents === shelfCents)) {
    return { issue: 'PROMO_MISMATCH', expectedCents, reason: 'The loyalty price is displayed without its eligibility condition.' } as const;
  }
  if ((promoTag && !unconditional) || (unconditional && shelfCents !== expectedCents)) {
    return { issue: 'PROMO_MISMATCH', expectedCents, reason: 'The displayed promotion does not match the active unconditional offer.' } as const;
  }
  if (shelfCents !== expectedCents) {
    return { issue: 'PRICE_MISMATCH', expectedCents, reason: 'The shelf price differs from the captured regular price.' } as const;
  }
  return { issue: 'OK', expectedCents, reason: 'The shelf price matches the captured offer.' } as const;
}
