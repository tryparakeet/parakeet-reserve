// What search engines read (parakeet-app's docs/SITE-14-THE-SEARCH-BASICS.md): each page's one title and one
// canonical on https://tryparakeet.app; the home's title and description, Umyt's words; the home's JSON-LD, a
// WebSite named Parakeet, its Organization and (SITE-16) the iPhone app with its two prices, with no rating or
// review; the free weeks' and About's own titles and descriptions, each week's list of names and links, and its two
// groups' pages kept out of search (SITE-24); the sitemap's URLs, one per page that search may show; robots.txt's two
// Disallow lines and its Sitemap line; and the link-preview picture on every page at 1200 x 630: the file Umyt said yes to
// (SITE-15), and on /weeks and each week its own (SITE-25), whose words are weeks-pages.test.mjs's; and on Lent's page alone a
// second one after it, tall (SITE-29).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';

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
// Lent's tall one: parakeet-app's docs/pins/lent-1-the-fridays.png, byte for byte, and what stands on it.
const TALL_SHA256 = '58705e9ebb1c03a94d590ee5f8ca78a547a338a67f646cd7bd7f747c20a9cc74';
const TALL_ALT = 'Dinners with no meat for the Fridays of Lent. Ash Wednesday to Good Friday. Each dinner has its own short grocery list. Four drawings: a fish with lemon, quesadillas, beans on rice and a bowl of soup. Free to print at tryparakeet.app/weeks/lent.';
const DESCRIPTION = 'Pick your store and your budget. Parakeet plans dinners that share ingredients, with one grocery list and the total added up before you shop.';

// The two groups' weeks, out of search, so out of the sitemap too, until each group has seen its own (SITE-24 §1).
const NOT_SEEN_YET = ['dinner-tonight', 'potatoes-usa'];

// Each page, its file and its canonical: the paths the pages link to, with no .html.
const PAGES = [
  { file: 'index.html', canonical: `${ORIGIN}/` },
  { file: 'privacy.html', canonical: `${ORIGIN}/privacy` },
  { file: 'terms.html', canonical: `${ORIGIN}/terms` },
  { file: 'support.html', canonical: `${ORIGIN}/support` },
  { file: 'weeks.html', canonical: `${ORIGIN}/weeks` },
  { file: 'weeks/seven-dinners.html', canonical: `${ORIGIN}/weeks/seven-dinners` },
  { file: 'weeks/no-meat.html', canonical: `${ORIGIN}/weeks/no-meat` },
  { file: 'weeks/vegan.html', canonical: `${ORIGIN}/weeks/vegan` },
  { file: 'weeks/dinner-tonight.html', canonical: `${ORIGIN}/weeks/dinner-tonight` },
  { file: 'weeks/potatoes-usa.html', canonical: `${ORIGIN}/weeks/potatoes-usa` },
  { file: 'weeks/lent.html', canonical: `${ORIGIN}/weeks/lent` },
  { file: 'about.html', canonical: `${ORIGIN}/about` }
].map((page) => ({ ...page, hidden: NOT_SEEN_YET.some((week) => page.file === `weeks/${week}.html`) }));
const IN_SEARCH = PAGES.filter((p) => !p.hidden);

const headOf = (html) => {
  const m = /<head>([\s\S]*?)<\/head>/.exec(html);
  assert.ok(m, 'the page has a head');
  return m[1];
};
const all = (re, s) => [...s.matchAll(re)];
const metaProperty = (head, p) => all(new RegExp(`<meta property="${p}" content="([^"]*)">`, 'g'), head).map((m) => m[1]);
/** The pictures a link to the page can show, in their order: each og:image with what the lines under it say of it, each once. */
const picturesOf = (head) => all(/<meta property="og:image(?::([a-z_]+))?" content="([^"]*)">/g, head).reduce((list, [line, what, content]) => {
  if (!what) return [...list, { url: content }];
  assert.ok(list.length > 0 && !(what in list.at(-1)), `${line} stands once, under its picture`);
  list.at(-1)[what] = decode(content);
  return list;
}, []);
const metaName = (head, n) => all(new RegExp(`<meta name="${n}" content="([^"]*)">`, 'g'), head).map((m) => m[1]);
/** A PNG's width and height: the 8-byte signature, then IHDR first, with both big-endian (PNG spec §11.2.2). */
function pngSize(name) {
  const buf = readFileSync(join(PUBLIC, name));
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${name}: the PNG signature`);
  assert.equal(buf.toString('latin1', 12, 16), 'IHDR', `${name}: IHDR first`);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}
/** The SHA-256 of a picture of ours, by its address. */
const sha256 = (url) => createHash('sha256').update(readFileSync(join(PUBLIC, new URL(url).pathname))).digest('hex');
const TO_BRING_ONE = 'run node scripts/make-pictures.mjs, and copy a tall one from parakeet-app';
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
    const pictures = picturesOf(head);
    assert.deepEqual(pictures.map(({ width, height }) => `${width} x ${height}`), file === 'weeks/lent.html' ? ['1200 x 630', '1000 x 1500'] : ['1200 x 630'], 'one picture, and on Lent\'s page a tall one after it');
    const [wide, tall] = pictures;
    const own = new RegExp(`^${ORIGIN}/media/share-${basename(file, '.html')}-[0-9a-f]{8}\\.png$`);
    if (file.startsWith('weeks')) assert.match(wide.url, own, 'og:image is the free week\'s own picture, absolute on the site');
    else assert.equal(wide.url, SHARE_URL, 'og:image is the site\'s picture, absolute on the site');
    if (file.startsWith('weeks')) assert.ok(wide.alt.startsWith('Parakeet. ') && wide.alt !== SHARE_ALT, 'its own words');
    else assert.equal(wide.alt, SHARE_ALT);
    assert.deepEqual(metaName(head, 'twitter:image'), [wide.url], 'twitter:image is the wide picture');
    assert.deepEqual(metaProperty(head, 'pin:media'), tall ? [tall.url] : [], 'pin:media is the tall one');
    for (const { url, width, height } of pictures) {
      const { pathname } = new URL(url);
      assert.ok(existsSync(join(PUBLIC, pathname)), `public${pathname}: ${TO_BRING_ONE}`);
      assert.deepEqual(pngSize(pathname), [Number(width), Number(height)], 'the picture is the size its lines say');
    }
    if (tall) assert.equal(tall.url, `${ORIGIN}/media/share-${basename(file, '.html')}-tall-${sha256(tall.url).slice(0, 8)}.png`, 'the tall one\'s name ends with the mark of its content');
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

test('every page in public/ is one of these', () => {
  const pages = readdirSync(PUBLIC, { recursive: true }).filter((f) => f.endsWith('.html')).map((f) => f.replaceAll('\\', '/'));
  assert.deepEqual(pages.sort(), PAGES.map((p) => p.file).sort());
});

test('no two pages share a title, and About and each free week have a description of their own, 160 characters or fewer, the same in the preview tags (SITE-24 §7)', () => {
  const titles = PAGES.map((p) => /<title>([^<]*)<\/title>/.exec(headOf(read(p.file)))[1]);
  assert.equal(new Set(titles).size, PAGES.length);
  const said = new Set([DESCRIPTION]);
  for (const { file } of PAGES.filter((p) => /^(about|weeks)/.test(p.file))) {
    const head = headOf(read(file));
    const descriptions = metaName(head, 'description').map(decode);
    assert.equal(descriptions.length, 1, `${file}: one description`);
    assert.ok([...descriptions[0]].length <= 160, `${file}: ${[...descriptions[0]].length} characters`);
    assert.deepEqual(metaProperty(head, 'og:description').map(decode), descriptions, `${file}: the same in its preview`);
    assert.ok(!said.has(descriptions[0]), `${file}: its own`);
    said.add(descriptions[0]);
  }
});

test('the two groups\' weeks can\'t be found by search: noindex on them and on no other page, not in the sitemap, and no page links to them', () => {
  for (const { file, hidden } of PAGES) {
    assert.deepEqual(metaName(headOf(read(file)), 'robots'), hidden ? ['noindex'] : [], file);
    for (const page of PAGES.filter((p) => p.hidden && p.file !== file)) {
      assert.ok(!read(file).includes(new URL(page.canonical).pathname), `${file} doesn't name ${page.canonical}`);
    }
  }
  for (const page of PAGES.filter((p) => p.hidden)) {
    assert.ok(!read('sitemap.xml').includes(page.canonical), page.file);
    // robots.txt may not name them: a page it closes is never read, so its noindex isn't either.
    assert.ok(!read('robots.txt').includes(new URL(page.canonical).pathname), page.file);
  }
});

test('/weeks and each week list what they show for search engines: names and links only, in the page\'s order, never a recipe\'s own data', () => {
  const data = JSON.parse(readFileSync(join(ROOT, 'data', 'weeks.json'), 'utf8'));
  const links = {
    'weeks.html': IN_SEARCH.filter((p) => p.file.startsWith('weeks/')).map((p) => [decode(/<title>([^<]*) — Parakeet<\/title>/.exec(read(p.file))[1]), p.canonical]),
    ...Object.fromEntries(data.pages.map((page) => [`weeks/${page.slug}.html`, (page.dinners ?? page.nights).map((d) => [d.name, d.url])]))
  };
  for (const [file, want] of Object.entries(links)) {
    const html = read(file);
    const blocks = all(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, html);
    assert.equal(blocks.length, 1, `${file}: one block`);
    assert.ok(headOf(html).includes(blocks[0][0]), `${file}: in the head`);
    const list = JSON.parse(blocks[0][1]);
    assert.equal(list['@context'], 'https://schema.org');
    assert.equal(list['@type'], 'ItemList');
    assert.equal(`${list.name} — Parakeet`, decode(/<title>([^<]*)<\/title>/.exec(html)[1]), `${file}: named as its title`);
    assert.deepEqual(Object.keys(list), ['@context', '@type', 'name', 'itemListElement'], file);
    assert.deepEqual(list.itemListElement, want.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, url })), file);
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

// From launch day (SITE-16 §3): the Organization's sameAs is the App Store page, and a MobileApplication node
// names Parakeet as an iPhone app in the App Store's Shopping, published by the Organization, with its two
// prices in USD. Still no rating and no review, since there are none.
const APP_STORE = 'https://apps.apple.com/us/app/id6837571317';

test('the home\'s JSON-LD: one block in the head that parses, a WebSite named Parakeet at the canonical, its Organization with the App Store page, the iPhone app with its two prices, and no ratings, reviews or @ in a value', () => {
  const html = read('index.html');
  const blocks = all(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, html);
  assert.equal(blocks.length, 1, 'one JSON-LD block');
  assert.ok(headOf(html).includes(blocks[0][0]), 'in the head');
  const data = JSON.parse(blocks[0][1]);
  assert.equal(data['@context'], 'https://schema.org');
  const graph = data['@graph'];
  assert.ok(Array.isArray(graph), 'a @graph');
  assert.deepEqual(graph.map((n) => n['@type']), ['WebSite', 'Organization', 'MobileApplication'], 'three nodes: a WebSite, an Organization and the app');

  const canonical = /<link rel="canonical" href="([^"]+)">/.exec(html)[1];
  const site = graph.find((n) => n['@type'] === 'WebSite');
  assert.equal(site.name, 'Parakeet');
  assert.equal(site.url, canonical, 'the WebSite\'s url is the home\'s canonical');
  assert.equal(site['@id'], `${ORIGIN}/#website`);
  assert.deepEqual(site.alternateName, ['Parakeet: Budget Meal Planner']);
  assert.deepEqual(site.publisher, { '@id': `${ORIGIN}/#organization` });
  assert.ok(!('sameAs' in site), 'the WebSite has no sameAs');

  const org = graph.find((n) => n['@type'] === 'Organization');
  assert.equal(org['@id'], `${ORIGIN}/#organization`);
  assert.equal(org.name, 'Parakeet');
  assert.equal(org.url, `${ORIGIN}/`);
  assert.equal(org.logo, `${ORIGIN}/assets/apple-touch-icon.png`);
  assert.ok(existsSync(join(PUBLIC, 'assets', 'apple-touch-icon.png')), 'the logo is the icon already there');
  assert.deepEqual(org.sameAs, [APP_STORE], 'sameAs: the App Store page only (TikTok and Instagram join once Umyt gives their addresses)');

  const app = graph.find((n) => n['@type'] === 'MobileApplication');
  assert.deepEqual(Object.keys(app), ['@type', '@id', 'name', 'operatingSystem', 'applicationCategory', 'description', 'installUrl', 'publisher', 'offers'], 'the app\'s fields, and nothing else');
  assert.equal(app['@id'], `${ORIGIN}/#app`);
  assert.equal(app.name, 'Parakeet: Budget Meal Planner');
  assert.equal(app.operatingSystem, 'iOS');
  assert.equal(app.applicationCategory, 'ShoppingApplication', 'the App Store\'s Shopping');
  assert.equal(app.description, DESCRIPTION, 'the home\'s description');
  assert.equal(app.installUrl, APP_STORE);
  assert.deepEqual(app.publisher, { '@id': `${ORIGIN}/#organization` });
  assert.deepEqual(app.offers, [
    { '@type': 'Offer', name: 'Yearly', price: '29.99', priceCurrency: 'USD' },
    { '@type': 'Offer', name: 'Monthly', price: '9.99', priceCurrency: 'USD' }
  ], 'two offers in USD: Yearly 29.99 and Monthly 9.99');

  // a rating or a review as a key or a type (operatingSystem only looks like one)
  const banned = /^(aggregateRating|rating|ratingValue|ratingCount|bestRating|worstRating|contentRating)$|review/i;
  for (const k of keys(data)) assert.doesNotMatch(k, banned, `no rating or review (found the key ${k})`);
  for (const s of strings(data)) {
    assert.ok(!s.includes('@'), `no @ inside a value (an email): ${s}`);
    assert.doesNotMatch(s, /\b(Aggregate)?Rating\b|review/i, `no rating or review (found the value ${s})`);
    assert.notEqual(s, 'SoftwareApplication', 'the app is a MobileApplication');
  }
});

test('sitemap.xml parses and lists exactly the canonical URLs of the pages search may show, each one a page in public/ that names it as its canonical', () => {
  const xml = read('sitemap.xml');
  const shape = /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n((?:\s*<url><loc>[^<&]+<\/loc><\/url>\n)*)<\/urlset>\n?$/;
  const m = shape.exec(xml);
  assert.ok(m, 'a urlset of <url><loc> entries and nothing else: no lastmod, priority or changefreq');
  const locs = all(/<loc>([^<]+)<\/loc>/g, m[1]).map((x) => x[1]);
  assert.deepEqual(locs, IN_SEARCH.map((p) => p.canonical), 'their canonical URLs, in order');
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

test('the site\'s link-preview picture is the file Umyt said yes to, byte for byte', () => {
  const hash = createHash('sha256').update(readFileSync(SHARE_FILE)).digest('hex');
  assert.equal(hash, SHARE_SHA256, 'parakeet-app\'s docs/site-15/parakeet-share-1200x630.png, byte for byte');
});

test('Lent\'s tall picture is parakeet-app\'s own file, byte for byte, and its words say what stands on it', () => {
  const [, tall] = picturesOf(headOf(read('weeks/lent.html')));
  assert.equal(sha256(tall.url), TALL_SHA256);
  assert.equal(tall.alt, TALL_ALT);
});

test('no link-preview picture is left that no page names', () => {
  const named = PAGES.flatMap(({ file }) => picturesOf(headOf(read(file)))).map(({ url }) => url.split('/').pop());
  const there = readdirSync(join(PUBLIC, 'media')).filter((name) => name.startsWith('share-'));
  assert.deepEqual(there.sort(), [...new Set(named)].sort(), TO_BRING_ONE);
});
