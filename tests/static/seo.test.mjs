// What search engines read (parakeet-app's docs/SITE-14-THE-SEARCH-BASICS.md): each page's one title and one
// canonical on https://tryparakeet.app; the home's title and description, Umyt's words; the home's JSON-LD, a
// WebSite named Parakeet with nothing Google's app result would need real ratings for; the sitemap's four URLs,
// one per page; robots.txt's two Disallow lines and its Sitemap line; and (SITE-15) the link-preview picture on
// every page, the file Umyt said yes to, at 1200 x 630.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = join(ROOT, 'public');
const read = (name) => readFileSync(join(PUBLIC, name), 'utf8');

const ORIGIN = 'https://tryparakeet.app';
const TITLE = 'Parakeet: Budget Meal Planner for iPhone';
// The link-preview picture (SITE-15 §2): parakeet-app's docs/site-15/parakeet-share-1200x630.png, byte for byte.
const SHARE_FILE = join(PUBLIC, 'media', 'share-1200x630.png');
const SHARE_URL = `${ORIGIN}/media/share-1200x630.png`;
const SHARE_ALT = 'Parakeet. What’s for dinner this week?';
const SHARE_SHA256 = 'd252cd64ae5a39a6c94ed1355bc3c38a20920665ece5356fd47c92bf856dbe9c';
const DESCRIPTION = 'Pick your store and your budget. Parakeet plans dinners that share ingredients, with one grocery list and the total added up before you shop.';

// Each page, its file and its canonical: the paths the pages link to, with no .html.
const PAGES = [
  { file: 'index.html', canonical: `${ORIGIN}/` },
  { file: 'privacy.html', canonical: `${ORIGIN}/privacy` },
  { file: 'terms.html', canonical: `${ORIGIN}/terms` },
  { file: 'support.html', canonical: `${ORIGIN}/support` }
];

const headOf = (html) => {
  const m = /<head>([\s\S]*?)<\/head>/.exec(html);
  assert.ok(m, 'the page has a head');
  return m[1];
};
const all = (re, s) => [...s.matchAll(re)];
const metaProperty = (head, p) => all(new RegExp(`<meta property="${p}" content="([^"]*)">`, 'g'), head).map((m) => m[1]);
const metaName = (head, n) => all(new RegExp(`<meta name="${n}" content="([^"]*)">`, 'g'), head).map((m) => m[1]);
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

for (const { file, canonical } of PAGES) {
  test(`${file}: exactly one title and one canonical, absolute on ${ORIGIN}, and its link-preview tags`, () => {
    const head = headOf(read(file));
    const titles = all(/<title>([^<]*)<\/title>/g, head);
    assert.equal(titles.length, 1, 'one title');
    assert.equal(all(/<title\b/g, read(file)).length, 1, 'one title on the whole page');
    const canonicals = all(/<link\b[^>]*\brel="canonical"[^>]*>/g, read(file));
    assert.equal(canonicals.length, 1, 'one canonical on the whole page');
    const href = /\shref="([^"]+)"/.exec(canonicals[0][0])?.[1];
    assert.ok(href, 'the canonical has an href');
    const url = new URL(href);
    assert.equal(url.origin, ORIGIN, 'the canonical is on the site\'s own host');
    assert.ok(href.startsWith(`${ORIGIN}/`), 'the canonical is absolute');
    assert.equal(href, canonical, 'the canonical is the path the pages link to');
    assert.doesNotMatch(href, /\.html$|[?#]/, 'no .html, query or fragment');

    const title = decode(titles[0][1]);
    assert.deepEqual(metaProperty(head, 'og:type'), ['website']);
    assert.deepEqual(metaProperty(head, 'og:site_name'), ['Parakeet']);
    assert.deepEqual(metaProperty(head, 'og:title').map(decode), [title], 'og:title is the page\'s title');
    assert.deepEqual(metaProperty(head, 'og:url'), [canonical], 'og:url is the canonical');
    assert.deepEqual(metaName(head, 'twitter:card'), ['summary_large_image'], 'the large card, with the picture (SITE-15)');
    assert.deepEqual(metaProperty(head, 'og:image'), [SHARE_URL], 'og:image is the picture, absolute on the site');
    assert.deepEqual(metaProperty(head, 'og:image:width'), ['1200']);
    assert.deepEqual(metaProperty(head, 'og:image:height'), ['630']);
    assert.deepEqual(metaProperty(head, 'og:image:alt').map(decode), [SHARE_ALT]);
    assert.deepEqual(metaName(head, 'twitter:image'), [SHARE_URL], 'twitter:image is the same picture');
    assert.ok(existsSync(join(PUBLIC, new URL(SHARE_URL).pathname)), 'the picture is the file under public/');
  });
}

test('the home: §1\'s title and description exactly, the description 160 characters or fewer, and the same words in its preview tags', () => {
  const head = headOf(read('index.html'));
  assert.equal(decode(/<title>([^<]*)<\/title>/.exec(head)[1]), TITLE);
  const descriptions = metaName(head, 'description');
  assert.equal(descriptions.length, 1, 'one description');
  assert.equal(decode(descriptions[0]), DESCRIPTION);
  assert.ok([...decode(descriptions[0])].length <= 160, `the description is ${[...decode(descriptions[0])].length} characters`);
  assert.deepEqual(metaProperty(head, 'og:description').map(decode), [DESCRIPTION]);
  assert.deepEqual(metaProperty(head, 'og:locale'), ['en_US']);
});

test('Privacy, Terms and Support: no description and no JSON-LD (the site\'s name lives on the home)', () => {
  for (const file of ['privacy.html', 'terms.html', 'support.html']) {
    const html = read(file);
    assert.deepEqual(metaName(headOf(html), 'description'), [], `${file}: no description`);
    assert.deepEqual(metaProperty(headOf(html), 'og:description'), [], `${file}: no og:description`);
    assert.deepEqual(metaProperty(headOf(html), 'og:locale'), [], `${file}: no og:locale (the home's alone)`);
    assert.doesNotMatch(html, /application\/ld\+json/, `${file}: no JSON-LD`);
  }
});

// Every string anywhere in the JSON (keys aside), so a nested value can't hide.
function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}
function keys(v, out = []) {
  if (Array.isArray(v)) for (const x of v) keys(x, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keys(x, out); }
  return out;
}

test('the home\'s JSON-LD: one block in the head that parses, a WebSite named Parakeet at the canonical, its Organization, and no ratings, reviews, offers, prices or @ in a value', () => {
  const html = read('index.html');
  const blocks = all(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, html);
  assert.equal(blocks.length, 1, 'one JSON-LD block');
  assert.ok(headOf(html).includes(blocks[0][0]), 'in the head');
  const data = JSON.parse(blocks[0][1]);
  assert.equal(data['@context'], 'https://schema.org');
  const graph = data['@graph'];
  assert.ok(Array.isArray(graph), 'a @graph');
  assert.deepEqual(graph.map((n) => n['@type']), ['WebSite', 'Organization'], 'two nodes, a WebSite and an Organization');

  const canonical = /<link rel="canonical" href="([^"]+)">/.exec(html)[1];
  const site = graph.find((n) => n['@type'] === 'WebSite');
  assert.equal(site.name, 'Parakeet');
  assert.equal(site.url, canonical, 'the WebSite\'s url is the home\'s canonical');
  assert.equal(site['@id'], `${ORIGIN}/#website`);
  assert.deepEqual(site.alternateName, ['Parakeet: Budget Meal Planner']);
  assert.deepEqual(site.publisher, { '@id': `${ORIGIN}/#organization` });

  const org = graph.find((n) => n['@type'] === 'Organization');
  assert.equal(org['@id'], `${ORIGIN}/#organization`);
  assert.equal(org.name, 'Parakeet');
  assert.equal(org.url, `${ORIGIN}/`);
  assert.equal(org.logo, `${ORIGIN}/assets/apple-touch-icon.png`);
  assert.ok(existsSync(join(PUBLIC, 'assets', 'apple-touch-icon.png')), 'the logo is the icon already there');

  const banned = ['aggregateRating', 'review', 'offers', 'price'];
  for (const k of keys(data)) {
    for (const b of banned) assert.ok(!k.toLowerCase().includes(b.toLowerCase()), `no ${b} (found the key ${k})`);
  }
  for (const s of strings(data)) {
    assert.ok(!s.includes('@'), `no @ inside a value (an email): ${s}`);
    for (const b of banned) assert.ok(!s.toLowerCase().includes(b.toLowerCase()), `no ${b} (found the value ${s})`);
    assert.notEqual(s, 'SoftwareApplication', 'no SoftwareApplication markup');
  }
  assert.ok(!('sameAs' in site) && !('sameAs' in org), 'no sameAs before launch day');
});

test('sitemap.xml parses and lists exactly the four canonical URLs, each one a page in public/ that names it as its canonical', () => {
  const xml = read('sitemap.xml');
  const shape = /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n((?:\s*<url><loc>[^<&]+<\/loc><\/url>\n)*)<\/urlset>\n?$/;
  const m = shape.exec(xml);
  assert.ok(m, 'a urlset of <url><loc> entries and nothing else: no lastmod, priority or changefreq');
  const locs = all(/<loc>([^<]+)<\/loc>/g, m[1]).map((x) => x[1]);
  assert.deepEqual(locs, PAGES.map((p) => p.canonical), 'the four canonical URLs, in order');
  for (const loc of locs) {
    const page = PAGES.find((p) => p.canonical === loc);
    assert.ok(page, `${loc} is a page's canonical`);
    assert.ok(existsSync(join(PUBLIC, page.file)), `${loc} is public/${page.file}`);
    assert.ok(read(page.file).includes(`<link rel="canonical" href="${loc}">`), `public/${page.file} names ${loc} as its canonical`);
  }
});

test('robots.txt still has both Disallow lines and now ends with the Sitemap line', () => {
  const lines = read('robots.txt').trim().split(/\r?\n/).map((l) => l.trim());
  assert.ok(lines.includes('Disallow: /admin'), 'Disallow: /admin');
  assert.ok(lines.includes('Disallow: /api/'), 'Disallow: /api/');
  assert.equal(lines.at(-1), `Sitemap: ${ORIGIN}/sitemap.xml`, 'the Sitemap line, last');
});

// A PNG: the 8-byte signature, then IHDR first, its width and height big-endian (PNG spec §11.2.2).
test('the link-preview picture is there: a PNG at 1200 x 630, the file Umyt said yes to, byte for byte', () => {
  assert.ok(existsSync(SHARE_FILE), 'public/media/share-1200x630.png');
  const buf = readFileSync(SHARE_FILE);
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'the PNG signature');
  assert.equal(buf.toString('latin1', 12, 16), 'IHDR', 'IHDR first');
  assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [1200, 630], '1200 x 630');
  assert.equal(createHash('sha256').update(buf).digest('hex'), SHARE_SHA256, 'parakeet-app\'s docs/site-15/parakeet-share-1200x630.png, byte for byte');
});
