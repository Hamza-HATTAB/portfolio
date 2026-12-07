import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMentionMetrics,
  extractVisiblePageFacts,
  validateJsonLdProposal,
} from '../src/georadar.ts';

test('extractVisiblePageFacts parses title, meta description, h1, and robots.txt', () => {
  const html = `<html><head><title>Maison Valmont — Lyon</title><meta name="description" content="Buffets artisanaux au levain naturel à Lyon."></head><body><h1>Maison Valmont</h1></body></html>`;
  const robots = `User-agent: GPTBot\nAllow: /\nUser-agent: ClaudeBot\nDisallow: /\n`;

  const facts = extractVisiblePageFacts(html, 'https://maison-valmont-lyon.fr', robots);
  assert.equal(facts.title, 'Maison Valmont — Lyon');
  assert.equal(facts.h1, 'Maison Valmont');
  assert.equal(facts.aiBotsStatus.GPTBot, 'allowed');
  assert.equal(facts.aiBotsStatus.ClaudeBot, 'disallowed');
  assert.equal(facts.existingJsonLd.length, 0);
});

test('computeMentionMetrics counts successful responses separately from provider errors', () => {
  const metrics = computeMentionMetrics([
    { status: 'ok', brandMentioned: true, citedUrls: ['https://maison-valmont-lyon.fr'] },
    { status: 'ok', brandMentioned: false, citedUrls: ['https://www.lyon-food.fr/top'] },
    { status: 'provider_error', brandMentioned: false, citedUrls: [] },
  ]);

  assert.equal(metrics.attempted, 3);
  assert.equal(metrics.successful, 2);
  assert.equal(metrics.failedCount, 1);
  assert.equal(metrics.brandHits, 1);
  assert.equal(metrics.mentionRatePercent, 50);
  assert.equal(metrics.topCitedDomains[0].domain, 'maison-valmont-lyon.fr');
});

test('validateJsonLdProposal rejects ungrounded names and accepts fact-grounded JSON-LD', () => {
  const facts = {
    url: 'https://maison-valmont-lyon.fr',
    title: 'Maison Valmont — Lyon',
    metaDescription: 'Buffets artisanaux au levain naturel à Lyon.',
    h1: 'Maison Valmont',
    existingJsonLd: [],
    aiBotsStatus: {},
  };

  const invalid = validateJsonLdProposal(
    JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Fake Corp', url: facts.url }),
    facts,
  );
  assert.equal(invalid.valid, false);

  const valid = validateJsonLdProposal(
    JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'Maison Valmont',
      url: facts.url,
      description: 'Buffets artisanaux au levain naturel à Lyon.',
    }),
    facts,
  );
  assert.equal(valid.valid, true);
  assert.ok(valid.evidenceMatched.length >= 2);
});

test('DOM extraction handles reordered attributes, entities, hidden headings and JSON-LD arrays', () => {
  const facts = extractVisiblePageFacts(
    `<!doctype html><title>Échange &amp; Co.</title>
    <meta content="Du café &amp; du thé" NAME=description>
    <script type="application/ld+json">[{"name":"Échange & Co."}]</script>
    <h1 hidden>Placeholder</h1><h1><span>Échange</span> &amp; Co.</h1>`,
    'https://example.com/',
  );
  assert.equal(facts.title, 'Échange & Co.');
  assert.equal(facts.h1, 'Échange & Co.');
  assert.equal(facts.metaDescription, 'Du café & du thé');
  assert.deepEqual(facts.existingJsonLd, [{ name: 'Échange & Co.' }]);
});

test('robots rules use the selected group, path specificity, wildcards, and allow on ties', () => {
  const robots = [
    'User-agent: *', 'Disallow: /', '',
    'User-agent: GPTBot', 'User-agent: ClaudeBot', 'Disallow: /catalog*', '',
    'User-agent: gptbot', 'Allow: /catalog/open$', 'Disallow: /catalog/open$', '',
    'User-agent: PerplexityBot', 'Disallow: /caf%C3%A9?q=*', 'Allow: /catalog/',
  ].join('\n');
  const evaluate = (path: string) => extractVisiblePageFacts('', `https://example.com${path}`, robots).aiBotsStatus;
  assert.deepEqual(evaluate('/catalog/open'), {
    GPTBot: 'allowed', ClaudeBot: 'disallowed', 'Google-Extended': 'disallowed', PerplexityBot: 'allowed',
  });
  assert.equal(evaluate('/catalog/open?draft=1').GPTBot, 'disallowed');
  assert.equal(evaluate('/café?q=lyon').PerplexityBot, 'disallowed');
  assert.equal(evaluate('/café').PerplexityBot, 'allowed');
});

test('quota, unavailable and ungrounded answers contribute no eligible samples', () => {
  const metrics = computeMentionMetrics([
    { status: 'QUOTA', brandMentioned: true, citedUrls: [] },
    { status: 'UNAVAILABLE', brandMentioned: false, citedUrls: [] },
    { status: 'UNGROUNDED', brandMentioned: true, citedUrls: [] },
  ]);
  assert.equal(metrics.successful, 0);
  assert.equal(metrics.mentionRatePercent, null);
  assert.equal(metrics.emptyReason, 'Aucune réponse exploitable');
});

test('JSON-LD validation rejects ungrounded rating, city and description fields', () => {
  const facts = extractVisiblePageFacts('<h1>Échange</h1>', 'https://example.com/');
  const base = { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Échange', url: facts.url };
  assert.equal(validateJsonLdProposal(JSON.stringify(base), facts).valid, true);
  for (const fields of [
    { aggregateRating: { ratingValue: 4.9, reviewCount: 297 } },
    { address: { addressLocality: 'Paris' } },
    { description: 'Paris' },
  ]) {
    const result = validateJsonLdProposal(JSON.stringify({ ...base, ...fields }), facts);
    assert.equal(result.valid, false);
    assert.match(result.errors[0], /Ungrounded field/);
  }
  assert.equal(validateJsonLdProposal('null', facts).valid, false);
});
