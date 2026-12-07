import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareShelfBayDeterministically, isValidEan13, type CatalogSkuRecord, type ObservedShelfTag,
} from '../src/rayonpulse.ts';

const coffee: CatalogSkuRecord = {
  id: 'coffee', ean13: '3017620422003', productName: 'Café moulu Arabica', packQuantity: '100',
  packUnit: 'g', packCount: 1, expectedPriceCents: 349, minFacings: 3,
};
const oil: CatalogSkuRecord = {
  id: 'oil', ean13: '3228857000128', productName: 'Huile d’olive', packSizeLabel: '75cl',
  expectedPriceCents: 890, minFacings: 2,
  promotions: [{ kind: 'LOYALTY', priceCents: 750, conditionText: 'Club Rayon' }],
};
const coffeeTag: ObservedShelfTag = {
  detectedLabel: 'CAFE moulu arabica 100 g', packSizeLabel: '100g', ean13: null,
  shelfPriceCents: 349, promoTagPresent: false, observationStatus: 'OBSERVED',
};
const oilTag: ObservedShelfTag = {
  ...coffeeTag, detectedLabel: 'Huile d’olive', packSizeLabel: '75cl', ean13: oil.ean13, shelfPriceCents: 890,
};

test('requires the whole normalized name and exact normalized pack, including item count', () => {
  const compare = (tag: ObservedShelfTag, catalog = [coffee]) =>
    compareShelfBayDeterministically([tag], catalog, 'PARTIAL').findings[0].issueType;

  assert.equal(compare(coffeeTag), 'OK');
  assert.equal(compare({ ...coffeeTag, detectedLabel: 'Café moulu Arabica', packSizeLabel: '0,1 kg' }), 'OK');
  assert.equal(compare({ ...coffeeTag, detectedLabel: 'Café moulu Arabica 250g', packSizeLabel: '250g' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare({ ...coffeeTag, detectedLabel: 'Café moulu Arabica', packSizeLabel: '2 x 50g' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare({ ...coffeeTag, detectedLabel: 'Café moulu Arabica', packSizeLabel: '100ml' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare({ ...coffeeTag, detectedLabel: 'Café moulu' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare(coffeeTag, [coffee, { ...coffee, id: 'different-sku', ean13: oil.ean13 }]), 'AMBIGUOUS_MATCH');
});

test('validates EAN-13 and prioritizes a trusted barcode while flagging contradictory packs', () => {
  assert.equal(isValidEan13(coffee.ean13), true);
  assert.equal(isValidEan13(oil.ean13), true);
  assert.equal(isValidEan13('3017620422004'), false);
  assert.equal(isValidEan13('301762042200'), false);

  const unknownName = { ...coffeeTag, detectedLabel: 'Smudged label', packSizeLabel: null };
  const compare = (tag: ObservedShelfTag) =>
    compareShelfBayDeterministically([tag], [coffee], 'PARTIAL').findings[0].issueType;
  assert.equal(compare({ ...unknownName, ean13: coffee.ean13 }), 'OK');
  assert.equal(compare({ ...unknownName, ean13: coffee.ean13, packSizeLabel: '250g' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare({ ...coffeeTag, ean13: coffee.ean13, detectedLabel: 'Café moulu Arabica 250g' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare({ ...unknownName, ean13: '3017620422004' }), 'AMBIGUOUS_MATCH');
  assert.equal(compare({ ...coffeeTag, ean13: '3017620422004' }), 'OK');
  assert.equal(compare({ ...coffeeTag, ean13: oil.ean13 }), 'AMBIGUOUS_MATCH');
});

test('compares against the captured store price and reports full-bay absence for review', () => {
  const observed = [{ ...coffeeTag, shelfPriceCents: 399 }];
  const result = compareShelfBayDeterministically(observed, [coffee, oil], 'FULL_BAY');
  assert.equal(result.reviewStatus, 'REVIEW_REQUIRED');
  assert.deepEqual(result.findings.map(({ issueType, expectedPriceCents, priceVarianceCents, requiresReview }) =>
    [issueType, expectedPriceCents, priceVarianceCents, requiresReview]), [
    ['PRICE_MISMATCH', 349, 50, true], ['NOT_OBSERVED', 890, null, true],
  ]);
  const otherStore = compareShelfBayDeterministically(observed, [{ ...coffee, expectedPriceCents: 399 }, oil], 'PARTIAL');
  assert.equal(otherStore.reviewStatus, 'CLEAR');
  assert.deepEqual(otherStore.findings.map(({ issueType }) => issueType), ['OK']);
  assert.deepEqual(compareShelfBayDeterministically([], [oil], 'PARTIAL').findings, []);
  assert.deepEqual(compareShelfBayDeterministically([
    { ...oilTag, observationStatus: 'NOT_OBSERVED' },
  ], [oil], 'PARTIAL').findings, []);
});

test('only an explicitly conditional tag can clear a loyalty offer', () => {
  const compare = (tag: ObservedShelfTag, sku = oil) => compareShelfBayDeterministically([tag], [sku]).findings[0];
  assert.equal(compare(oilTag).expectedPriceCents, 890);
  assert.equal(compare({ ...oilTag, shelfPriceCents: 750 }).issueType, 'PROMO_MISMATCH');
  assert.equal(compare({ ...oilTag, shelfPriceCents: 750, promoTagPresent: true, promoText: 'Promo pour tous' }).issueType, 'PROMO_MISMATCH');
  assert.equal(compare({ ...oilTag, shelfPriceCents: 750, promoTagPresent: true, promoText: 'Sans carte de fidélité' }).issueType, 'PROMO_MISMATCH');
  assert.equal(compare({ ...oilTag, shelfPriceCents: 700, promoTagPresent: true, promoText: 'Carte de fidélité' }).issueType, 'PROMO_MISMATCH');
  assert.equal(compare({ ...oilTag, shelfPriceCents: 750, promoTagPresent: true, promoText: 'Club Rayon' }).issueType, 'OK');

  const unconditional: CatalogSkuRecord = { ...oil, promotions: [{ kind: 'UNCONDITIONAL', priceCents: 800 }] };
  assert.equal(compare({ ...oilTag, shelfPriceCents: 800, promoTagPresent: true }, unconditional).issueType, 'OK');
  assert.equal(compare({ ...oilTag, shelfPriceCents: 890, promoTagPresent: true }, unconditional).issueType, 'PROMO_MISMATCH');
});

test('low facings require confirmation even when the shelf price is correct', () => {
  const result = compareShelfBayDeterministically([{ ...coffeeTag, facings: 1 }], [coffee], 'PARTIAL');
  assert.deepEqual(result.findings.map(({ issueType, requiresReview }) => [issueType, requiresReview]), [['LOW_FACINGS', true]]);
});
