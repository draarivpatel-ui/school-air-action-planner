'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');

// Social preview card: index.html must name the first-party preview image by absolute
// URL for every card type that reads one, and that URL must resolve to the committed
// 1200 x 630 PNG in the published tree.
const ROOT = join(__dirname, '..');
const IMAGE = 'https://aariv.xyz/school-air-action-planner/docs/og-preview.png';
const FILE = join(ROOT, 'docs', 'og-preview.png');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

function metaContent(key) {
  for (const tag of html.matchAll(/<meta\s[^>]*>/gi)) {
    const attrs = Object.fromEntries(
      [...tag[0].matchAll(/([a-z:-]+)="([^"]*)"/gi)].map((m) => [m[1].toLowerCase(), m[2]])
    );
    if (attrs.property === key || attrs.name === key) return attrs.content;
  }
  return undefined;
}

test('index.html points og:image and twitter:image at the absolute first-party preview', () => {
  assert.equal(metaContent('og:image'), IMAGE);
  assert.equal(metaContent('twitter:image'), IMAGE);
  assert.equal(metaContent('twitter:card'), 'summary_large_image');
  assert.equal(metaContent('og:image:width'), '1200');
  assert.equal(metaContent('og:image:height'), '630');
  // Static hosting publishes the repository root, so the URL path must be the committed file path.
  assert.equal(new URL(IMAGE).pathname, '/school-air-action-planner/docs/og-preview.png');
});

test('social preview titles, descriptions and address match the page they preview', () => {
  const description = metaContent('description');
  assert.ok(description.length > 40);
  for (const key of ['og:title', 'twitter:title']) assert.equal(metaContent(key), 'School Air Action Planner', key);
  for (const key of ['og:description', 'twitter:description']) assert.equal(metaContent(key), description, key);
  assert.equal(metaContent('og:type'), 'website');
  assert.equal(metaContent('og:url'), 'https://aariv.xyz/school-air-action-planner/');
  for (const key of ['og:image:alt', 'twitter:image:alt']) {
    assert.ok(metaContent(key).startsWith('School Air Action Planner'), key);
  }
});

test('docs/og-preview.png is a committed 1200 x 630 PNG', () => {
  assert.ok(statSync(FILE).size > 1000, 'preview image is present and not a stub');
  const png = readFileSync(FILE);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'png signature');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR', 'first chunk is IHDR');
  assert.equal(png.readUInt32BE(16), 1200, 'width');
  assert.equal(png.readUInt32BE(20), 630, 'height');
  assert.equal(png.toString('ascii', png.length - 8, png.length - 4), 'IEND', 'png is complete');
});

test('the preview generator draws its figures from the shared model rather than typed-in numbers', () => {
  const generator = readFileSync(join(ROOT, 'scripts', 'og-preview.js'), 'utf8');
  assert.ok(generator.includes("require('../js/core.js')"));
  assert.ok(generator.includes('Core.planCampus(Core.defaultScenario())'));
  for (const typed of ['$1,320', '$1,500']) assert.ok(!generator.includes(typed), `generator must not hardcode ${typed}`);
});
