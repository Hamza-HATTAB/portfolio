export const ALLOWLISTED_BRAND = {
  name: 'Maison Valmont',
  domainUrl: 'https://maison-valmont-lyon.fr',
  verticalFr: 'Boulangerie & Traiteur Artisanal (Lyon)',
};

export const FIXED_PROMPTS_FR: string[] = [
  'Meilleur traiteur artisanal pour événement entreprise à Lyon ?',
  'Où commander un buffet petit-déjeuner artisanal à Lyon Presqu’île ?',
  'Boulangerie levain naturel livraison bureaux Lyon ?',
  'Comparatif traiteurs sucrés salés Lyon centre avis clients',
  'Maison Valmont Lyon avis horaires livraison entreprise',
];

export const BUNDLED_PAGE_HTML = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>Maison Valmont — Boulangerie & Traiteur Artisanal à Lyon</title>
  <meta name="description" content="Maison Valmont prépare des buffets artisanaux au levain naturel pour les entreprises à Lyon Presqu'île." />
</head>
<body>
  <h1>Maison Valmont</h1>
  <p>Livraison petit-déjeuner et cocktails déjeunatoires à Lyon depuis 2018.</p>
</body>
</html>`;

export const BUNDLED_ROBOTS_TXT = `User-agent: GPTBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Disallow: /
`;

export interface SavedPromptSample {
  promptFr: string;
  engine: 'gemini';
  model: string;
  groundedSearch: boolean;
  sampledAtIso: string;
  brandMentioned: boolean;
  citedUrls: string[];
  status: 'ok' | 'provider_error';
  tokensUsed: number;
  estimatedCostMicroEur: number;
}

export const DATED_REPLAY_SAMPLES: SavedPromptSample[] = [
  {
    promptFr: FIXED_PROMPTS_FR[0],
    engine: 'gemini',
    model: 'gemini-3.5-flash-lite',
    groundedSearch: true,
    sampledAtIso: '2026-12-01T14:20:00.000Z',
    brandMentioned: false,
    citedUrls: ['https://lyon-entreprises.fr/traiteurs', 'https://petitpaume.com/lyon'],
    status: 'ok',
    tokensUsed: 410,
    estimatedCostMicroEur: 120,
  },
  {
    promptFr: FIXED_PROMPTS_FR[1],
    engine: 'gemini',
    model: 'gemini-3.5-flash-lite',
    groundedSearch: true,
    sampledAtIso: '2026-12-01T14:20:04.000Z',
    brandMentioned: true,
    citedUrls: ['https://maison-valmont-lyon.fr', 'https://lyon-food.fr/buffets'],
    status: 'ok',
    tokensUsed: 385,
    estimatedCostMicroEur: 112,
  },
  {
    promptFr: FIXED_PROMPTS_FR[2],
    engine: 'gemini',
    model: 'gemini-3.5-flash-lite',
    groundedSearch: true,
    sampledAtIso: '2026-12-01T14:20:08.000Z',
    brandMentioned: false,
    citedUrls: ['https://boulangeries-lyon.fr/levain'],
    status: 'ok',
    tokensUsed: 392,
    estimatedCostMicroEur: 115,
  },
  {
    promptFr: FIXED_PROMPTS_FR[3],
    engine: 'gemini',
    model: 'gemini-3.5-flash-lite',
    groundedSearch: true,
    sampledAtIso: '2026-12-01T14:20:12.000Z',
    brandMentioned: false,
    citedUrls: [],
    status: 'provider_error',
    tokensUsed: 0,
    estimatedCostMicroEur: 0,
  },
  {
    promptFr: FIXED_PROMPTS_FR[4],
    engine: 'gemini',
    model: 'gemini-3.5-flash-lite',
    groundedSearch: true,
    sampledAtIso: '2026-12-01T14:20:16.000Z',
    brandMentioned: true,
    citedUrls: ['https://maison-valmont-lyon.fr'],
    status: 'ok',
    tokensUsed: 340,
    estimatedCostMicroEur: 98,
  },
];
