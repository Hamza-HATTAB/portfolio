import test from 'node:test';
import assert from 'node:assert/strict';
import { matchEuAllergensFr } from '../src/allergens.ts';

test('matchEuAllergensFr separates ingredient matches from precautionary traces and enforces REVIEW_REQUIRED', () => {
  const res = matchEuAllergensFr(
    'Farine de froment (blé), beurre concentré (lait), jaune d’oeuf.',
    'Peut contenir des traces de noisettes et de soja.',
  );

  assert.equal(res.reviewStatus, 'REVIEW_REQUIRED');
  const ingAllergens = res.ingredientMatches.map((m) => m.allergen).sort();
  const precAllergens = res.precautionaryMatches.map((m) => m.allergen).sort();

  assert.deepEqual(ingAllergens, ['EGGS', 'GLUTEN', 'MILK']);
  assert.deepEqual(precAllergens, ['NUTS', 'SOYBEANS']);
});

test('matchEuAllergensFr normalizes French accents and matches sulphites E220', () => {
  const res = matchEuAllergensFr(
    'Moutarde de Dijon (anhydride sulfureux E220), lactosérum, sésame.',
    null,
  );

  const ingAllergens = res.ingredientMatches.map((m) => m.allergen).sort();
  assert.deepEqual(ingAllergens, ['MILK', 'MUSTARD', 'SESAME', 'SULPHITES']);
  assert.equal(res.precautionaryMatches.length, 0);
});
