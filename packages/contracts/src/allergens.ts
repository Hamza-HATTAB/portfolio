import type { EuAllergen } from './index';

const EU_ALLERGEN_TERMS_FR: Record<EuAllergen, string[]> = {
  GLUTEN: ['ble', 'froment', 'orge', 'seigle', 'avoine', 'epeautre', 'kamut', 'gluten'],
  CRUSTACEANS: ['crustace', 'crevette', 'crabe', 'homard', 'langoustine'],
  EGGS: ['oeuf', 'ovalbumine', 'lysozyme'],
  FISH: ['poisson', 'saumon', 'thon', 'cabillaud', 'anchois'],
  PEANUTS: ['arachide', 'cacahuete'],
  SOYBEANS: ['soja', 'lecithine de soja', 'edamame', 'tofu'],
  MILK: ['lait', 'lactose', 'caseine', 'lactoserum', 'beurre', 'creme', 'fromage'],
  NUTS: ['amande', 'noisette', 'noix', 'cajou', 'pecan', 'pistache', 'macadamia'],
  CELERY: ['celeri'],
  MUSTARD: ['moutarde'],
  SESAME: ['sesame', 'tahini'],
  SULPHITES: ['sulfite', 'bisulfite', 'anhydride sulfureux', 'e220', 'e221', 'e222', 'e223', 'e224', 'e228'],
  LUPIN: ['lupin'],
  MOLLUSCS: ['mollusque', 'moule', 'huitre', 'calamar', 'seiche', 'escargot'],
};

function normalizeFr(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export interface AllergenMatchSpan {
  allergen: EuAllergen;
  matchedTerm: string;
  section: 'INGREDIENTS' | 'PRECAUTIONARY';
}

/**
 * Deterministic EU Reg. 1169/2011 Annex II matcher separating ingredient list
 * from precautionary ("peut contenir") statements. Always flags REVIEW_REQUIRED.
 */
export function matchEuAllergensFr(
  ingredientsTextFr: string,
  precautionaryTextFr: string | null,
): {
  ingredientMatches: AllergenMatchSpan[];
  precautionaryMatches: AllergenMatchSpan[];
  reviewStatus: 'REVIEW_REQUIRED';
} {
  const normIng = normalizeFr(ingredientsTextFr);
  const normPrec = precautionaryTextFr ? normalizeFr(precautionaryTextFr) : '';

  const ingredientMatches: AllergenMatchSpan[] = [];
  const precautionaryMatches: AllergenMatchSpan[] = [];

  for (const [allergen, terms] of Object.entries(EU_ALLERGEN_TERMS_FR) as Array<
    [EuAllergen, string[]]
  >) {
    for (const term of terms) {
      const re = new RegExp(`\\b${term}s?\\b`, 'i');
      if (re.test(normIng)) {
        ingredientMatches.push({ allergen, matchedTerm: term, section: 'INGREDIENTS' });
        break;
      }
    }
    if (normPrec) {
      for (const term of terms) {
        const re = new RegExp(`\\b${term}s?\\b`, 'i');
        if (re.test(normPrec)) {
          precautionaryMatches.push({ allergen, matchedTerm: term, section: 'PRECAUTIONARY' });
          break;
        }
      }
    }
  }

  return {
    ingredientMatches,
    precautionaryMatches,
    reviewStatus: 'REVIEW_REQUIRED',
  };
}
