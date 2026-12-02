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
    JSON.stringify({ '@context': 'https://schema.org', '@type': 'LocalBusiness', name: 'Fake Corp', url: facts.url }),
    facts,
  );
  assert.equal(invalid.valid, false);

  const valid = validateJsonLdProposal(
    JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      name: 'Maison Valmont',
      url: facts.url,
      description: 'Buffets artisanaux au levain naturel à Lyon.',
    }),
    facts,
  );
  assert.equal(valid.valid, true);
  assert.ok(valid.evidenceMatched.length >= 2);
});
