import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EU_ALLERGEN_CATEGORIES,
  extractAllergenEvidenceFr,
  parseLabelDateFr,
  parseLabelSectionsFr,
} from '../dist/index.js';

test('extractAllergenEvidenceFr handles oeuf/œuf ligatures, plurals, compounds, and exact raw offsets', () => {
  const ingredientsTextFr = 'Farine de blé, œufs entiers, crème fraîche, beurre, noisettes et amandes.';
  const findings = extractAllergenEvidenceFr({ ingredientsTextFr });

  const categories = findings.map((f) => f.category);
  assert.ok(categories.includes('GLUTEN'));
  assert.ok(categories.includes('EGGS'));
  assert.ok(categories.includes('MILK'));

  const nuts = findings.filter((f) => f.category === 'NUTS');
  assert.equal(nuts.length, 2);
  assert.deepEqual(
    nuts.map((n) => n.originalQuote),
    ['noisettes', 'amandes'],
  );

  for (const finding of findings) {
    assert.equal(
      ingredientsTextFr.slice(finding.startOffset, finding.endOffset),
      finding.originalQuote,
      `Offset mismatch for ${finding.substanceFr}`,
    );
    assert.equal(finding.section, 'INGREDIENT');
  }
});

test('extractAllergenEvidenceFr excludes noix de coco, beurre de cacao, and negated allergens', () => {
  const ingredientsTextFr = 'Sucre, beurre de cacao, noix de coco râpée, sans lait, farine de maïs.';
  const findings = extractAllergenEvidenceFr({ ingredientsTextFr });

  assert.equal(findings.some((f) => f.category === 'NUTS'), false);
  const milk = findings.filter((f) => f.category === 'MILK');
  assert.ok(milk.every((f) => f.basis === 'NEGATED' && f.suggestedDecision === 'DISMISSED'));
});

test('extractAllergenEvidenceFr keeps ingredient and precautionary sections separate', () => {
  const findings = extractAllergenEvidenceFr({
    ingredientsTextFr: 'Lait écrémé en poudre, sucre.',
    precautionaryTextFr: 'Traces éventuelles de soja et de noisettes.',
  });

  const milk = findings.find((f) => f.category === 'MILK');
  const soy = findings.find((f) => f.category === 'SOYBEANS');
  const hazelnut = findings.find((f) => f.category === 'NUTS');

  assert.equal(milk?.section, 'INGREDIENT');
  assert.equal(milk?.basis, 'DECLARED_INGREDIENT');
  assert.equal(soy?.section, 'PRECAUTIONARY');
  assert.equal(soy?.basis, 'PRECAUTIONARY_STATEMENT');
  assert.equal(hazelnut?.section, 'PRECAUTIONARY');
});

test('extractAllergenEvidenceFr flags bare E220 sulphites as unresolved with >10mg/kg/L caveat', () => {
  const bare = extractAllergenEvidenceFr({
    ingredientsTextFr: 'Vin blanc (conservateur : E220).',
  });
  const sulphite = bare.find((f) => f.category === 'SULPHITES');
  assert.ok(sulphite);
  assert.equal(sulphite.basis, 'SULPHITE_THRESHOLD_UNRESOLVED');
  assert.equal(sulphite.suggestedDecision, 'UNRESOLVED');
  assert.ok(sulphite.caveat && sulphite.caveat.includes('10 mg/kg'));

  const quantified = extractAllergenEvidenceFr({
    ingredientsTextFr: 'Vin blanc (sulfites : SO2 total 18 mg/L).',
  });
  const confirmed = quantified.find((f) => f.category === 'SULPHITES');
  assert.ok(confirmed);
  assert.equal(confirmed.basis, 'SULPHITE_THRESHOLD_DECLARED');
  assert.equal(confirmed.suggestedDecision, 'CONFIRMED');
});

test('parseLabelDateFr validates calendar dates, preserves partial month/year DDM, and distinguishes unreadable vs N/A', () => {
  const validDay = parseLabelDateFr('DLC : 28/02/2027');
  assert.equal(validDay.dateKind, 'DLC');
  assert.equal(validDay.datePrecision, 'DAY');
  assert.equal(validDay.dateValue, '2027-02-28');

  const invalidDay = parseLabelDateFr('DDM 30/02/2026');
  assert.equal(invalidDay.dateKind, 'UNREADABLE');
  assert.equal(invalidDay.datePrecision, 'NONE');
  assert.equal(invalidDay.dateValue, null);

  const partialMonth = parseLabelDateFr('À consommer de préférence avant fin 09/2027');
  assert.equal(partialMonth.dateKind, 'DDM');
  assert.equal(partialMonth.datePrecision, 'MONTH');
  assert.equal(partialMonth.dateValue, '2027-09');

  const partialYear = parseLabelDateFr('DDM 2028');
  assert.equal(partialYear.datePrecision, 'YEAR');
  assert.equal(partialYear.dateValue, '2028');

  const unreadable = parseLabelDateFr('DDM illisible');
  assert.equal(unreadable.dateKind, 'UNREADABLE');

  const notApplicable = parseLabelDateFr('DDM : Non applicable');
  assert.equal(notApplicable.dateKind, 'NOT_APPLICABLE');
});

test('parseLabelSectionsFr detects section headers and EU_ALLERGEN_CATEGORIES has 14 ordered categories', () => {
  assert.equal(EU_ALLERGEN_CATEGORIES.length, 14);
  const raw = 'Ingrédients : Farine de blé. Peut contenir des traces de sésame.';
  const spans = parseLabelSectionsFr(raw, 'OTHER');
  assert.equal(spans.length, 2);
  assert.equal(spans[0].section, 'INGREDIENT');
  assert.equal(spans[1].section, 'PRECAUTIONARY');
});
