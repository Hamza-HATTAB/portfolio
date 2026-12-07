import { z } from 'zod';

export const EU_ALLERGEN_CATEGORIES = [
  'GLUTEN', 'CRUSTACEANS', 'EGGS', 'FISH', 'PEANUTS', 'SOYBEANS', 'MILK',
  'NUTS', 'CELERY', 'MUSTARD', 'SESAME', 'SULPHITES', 'LUPIN', 'MOLLUSCS',
] as const;

export const EuAllergenEnum = z.enum(EU_ALLERGEN_CATEGORIES);
export type EuAllergen = z.infer<typeof EuAllergenEnum>;

export const EU_ALLERGEN_LABELS_FR: Record<EuAllergen, string> = {
  GLUTEN: 'Céréales contenant du gluten',
  CRUSTACEANS: 'Crustacés',
  EGGS: 'Œufs',
  FISH: 'Poissons',
  PEANUTS: 'Arachides',
  SOYBEANS: 'Soja',
  MILK: 'Lait',
  NUTS: 'Fruits à coque',
  CELERY: 'Céleri',
  MUSTARD: 'Moutarde',
  SESAME: 'Graines de sésame',
  SULPHITES: 'Anhydride sulfureux et sulfites',
  LUPIN: 'Lupin',
  MOLLUSCS: 'Mollusques',
};

export const ANNEX_II_FR = EU_ALLERGEN_CATEGORIES.map((category) => ({
  category,
  labelFr: EU_ALLERGEN_LABELS_FR[category],
}));

export const ANNEX_II_RULESET_VERSION = 'eu-1169-2011-annex-ii-fr-v1';

// Patterns operate on accent-folded French. Specific nuts and cereals retain their own canonical names.
export const ANNEX_II_TERMS_FR: Record<EuAllergen, ReadonlyArray<readonly [string, string]>> = {
  GLUTEN: [
    ['blé', 'bles?|froments?'], ['orge', 'orges?'], ['seigle', 'seigles?'], ['avoine', 'avoines?'],
    ['épeautre', '(?:petit\\s+)?epeautres?|engrain'], ['blé de Khorasan', 'ble\\s+(?:de\\s+)?khorasan|kamut'],
    ['triticale', 'triticales?'], ['gluten', 'glutens?'],
  ],
  CRUSTACEANS: [
    ['crustacés', 'crustaces?'], ['crevette', 'crevettes?'], ['crabe', 'crabes?'], ['homard', 'homards?'],
    ['langoustine', 'langoustines?'], ['langouste', 'langoustes?'], ['écrevisse', 'ecrevisses?'], ['krill', 'krill'],
  ],
  EGGS: [['œuf', 'oeufs?'], ['ovalbumine', 'ovalbumines?'], ['lysozyme', 'lysozymes?']],
  FISH: [
    ['poissons', 'poissons?'], ['saumon', 'saumons?'], ['thon', 'thons?'], ['cabillaud', 'cabillauds?|morues?'],
    ['anchois', 'anchois'], ['sardine', 'sardines?'], ['truite', 'truites?'], ['maquereau', 'maquereaux?'],
  ],
  PEANUTS: [['arachide', 'arachides?|cacahuetes?|cacahouetes?']],
  SOYBEANS: [['soja', 'sojas?|soyas?'], ['edamame', 'edamames?'], ['tofu', 'tofus?']],
  MILK: [
    ['lait', 'laits?'], ['lactose', 'lactoses?'], ['caséine', 'caseines?|caseinates?'],
    ['lactosérum', 'lactoserums?|petits?[- ]laits?'], ['beurre', 'beurres?'],
    ['crème', 'cremes?'], ['fromage', 'fromages?'], ['yaourt', 'yaourts?|yogourts?'],
    ['babeurre', 'babeurres?'],
  ],
  NUTS: [
    ['amande', 'amandes?'], ['noisette', 'noisettes?'], ['noix de cajou', 'noix\\s+de\\s+cajou|cajous?'],
    ['noix de pécan', 'noix\\s+de\\s+pecan|pecans?'], ['noix du Brésil', 'noix\\s+(?:du|de)\\s+bresil'],
    ['noix de macadamia', 'noix\\s+(?:de\\s+macadamia|du\\s+queensland)|macadamias?'],
    ['pistache', 'pistaches?'], ['noix', 'noix'], ['fruits à coque', 'fruits?\\s+a\\s+coques?'],
  ],
  CELERY: [['céleri', 'celeris?']],
  MUSTARD: [['moutarde', 'moutardes?']],
  SESAME: [['sésame', 'sesames?|tahin(?:i|e|a)?']],
  SULPHITES: [
    ['sulfites', '(?:bi|meta(?:bi)?|hydrogeno)?sul(?:f|ph)ites?'],
    ['anhydride sulfureux', 'anhydride\\s+sulfureux|dioxyde\\s+de\\s+soufre|so[2₂]'],
    ['sulfites', 'e\\s*22[0-8]'],
  ],
  LUPIN: [['lupin', 'lupins?']],
  MOLLUSCS: [
    ['mollusques', 'mollusques?'], ['moule', 'moules?'], ['huître', 'huitres?'], ['calamar', 'calamars?|calmars?'],
    ['seiche', 'seiches?'], ['escargot', 'escargots?'], ['poulpe', 'poulpes?'], ['palourde', 'palourdes?'],
    ['coquille Saint-Jacques', 'coquilles?\\s+saint[- ]jacques'], ['bulot', 'bulots?'],
  ],
};
