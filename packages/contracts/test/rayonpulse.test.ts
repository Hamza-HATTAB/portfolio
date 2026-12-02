import test from 'node:test';
import assert from 'node:assert/strict';
import { compareShelfBayDeterministically } from '../src/rayonpulse.ts';

const CATALOG = [
  {
    id: 'sku-1',
    ean13: '3017620422003',
    productName: 'Pâte à Tartiner Noisette 400g',
    packSizeLabel: '400g',
    expectedPriceCents: 349,
    promoPriceCents: null,
    promoCondition: null,
    minFacings: 4,
  },
  {
    id: 'sku-2',
    ean13: '3228857000123',
    productName: 'Huile d’Olive Vierge Extra Bio 75cl',
    packSizeLabel: '75cl',
    expectedPriceCents: 890,
    promoPriceCents: 750,
    promoCondition: 'Carte Fidélité -15%',
    minFacings: 3,
  },
];

test('compareShelfBayDeterministically flags integer-cent price mismatch and NOT_OBSERVED SKUs', () => {
  const result = compareShelfBayDeterministically(
    [
      {
        detectedLabel: 'Pâte à Tartiner Noisette 400g',
        packSizeLabel: '400g',
        ean13: '3017620422003',
        shelfPriceCents: 399,
        promoTagPresent: false,
        observationStatus: 'OBSERVED',
      },
    ],
    CATALOG,
  );

  assert.equal(result.reviewStatus, 'REVIEW_REQUIRED');
  assert.equal(result.errorCount, 2);
  const priceIssue = result.findings.find((f) => f.issueType === 'PRICE_MISMATCH');
  assert.ok(priceIssue);
  assert.equal(priceIssue.priceVarianceCents, 50);
  const missingSku = result.findings.find((f) => f.issueType === 'NOT_OBSERVED');
  assert.ok(missingSku);
  assert.equal(missingSku.ean13, '3228857000123');
});

test('compareShelfBayDeterministically returns CLEAR when all catalog SKUs match', () => {
  const result = compareShelfBayDeterministically(
    [
      {
        detectedLabel: 'Pâte à Tartiner Noisette 400g',
        packSizeLabel: '400g',
        ean13: '3017620422003',
        shelfPriceCents: 349,
        promoTagPresent: false,
        observationStatus: 'OBSERVED',
      },
      {
        detectedLabel: 'Huile d’Olive Vierge Extra Bio 75cl',
        packSizeLabel: '75cl',
        ean13: '3228857000123',
        shelfPriceCents: 750,
        promoTagPresent: true,
        observationStatus: 'OBSERVED',
      },
    ],
    CATALOG,
  );

  assert.equal(result.reviewStatus, 'CLEAR');
  assert.equal(result.errorCount, 0);
});
