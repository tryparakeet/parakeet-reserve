// public/: what ships. No vh units (svh only), no external URL but the links a visitor follows, nothing
// inline, no Netlify Forms; the page's ids, every data-tap value of BUTTONS but play, the one script and
// the one stylesheet, the viewport flags, the pictures, the exact copy; every page's footer; the legal
// pages' promises; Privacy's part about the app; Support's words; About's questions, the brief's fourteen lines
// and the pages its other facts stand on; robots.txt; app.js's endpoint, cookie name and transport. The free
// weeks have a file of their own, weeks-pages.test.mjs.

import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, extname, relative } from 'node:path';
import { BUTTONS, PAGES } from '../../netlify/functions/event.mjs';
import { aboutPage } from '../../scripts/about-page.mjs';
import { piecesOf } from '../../scripts/page-frame.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = join(ROOT, 'public');
const TEXT_EXT = new Set(['.html', '.css', '.js', '.mjs', '.txt', '.svg', '.json', '.webmanifest', '.xml']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const files = walk(PUBLIC);
const textFiles = files.filter((f) => TEXT_EXT.has(extname(f).toLowerCase()));
const read = (name) => readFileSync(join(PUBLIC, name), 'utf8');
const rel = (f) => relative(ROOT, f);

const index = read('index.html');
const privacy = read('privacy.html');
const terms = read('terms.html');
const support = read('support.html');
const about = read('about.html');
const css = read('styles.css');
const app = read('app.js');

// The one link off the site: Support sends refunds to Apple. A visitor follows it; the page loads nothing
// from it (the CSP allows only 'self'), so it is the one http(s) URL allowed in public/.
const APPLE_LINK = '<a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>';

// Terms' one link out (SITE-12 §1.3): the name of Apple's standard license, to the license itself.
const EULA_LINK = '<a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">Licensed Application End User License Agreement</a>';

// Privacy's one link out (SITE-11 §1.4; SITE-12, Umyt's answer 4): in the last words of Subscriptions., to
// RevenueCat's Data Processing Addendum, the terms it keeps the purchase records under, in place of its
// privacy policy.
const REVENUECAT_LINK = '<a href="https://www.revenuecat.com/dpa">its data processing terms</a>';

// The site's own address (SITE-14): what search engines read names the pages by their full URLs on
// https://tryparakeet.app, in each page's head (the canonical, og:url, og:image and twitter:image (SITE-15),
// Lent's pin:media (SITE-29), and the home's JSON-LD), in sitemap.xml and on robots.txt's Sitemap line. Nothing
// loads from them: in a page only those places may hold one, so a script, stylesheet or picture at the full
// address still fails. The home's JSON-LD also names its vocabulary, schema.org, once.
const OWN_URL = /https:\/\/tryparakeet\.app\/[^"\s<]*/g;
const OWN_URL_TAGS = /<link rel="canonical" href="https:\/\/tryparakeet\.app\/[^"]*">|<meta property="og:url" content="https:\/\/tryparakeet\.app\/[^"]*">|<meta (?:property="(?:og:image|pin:media)"|name="twitter:image") content="https:\/\/tryparakeet\.app\/media\/share-[a-z0-9-]+\.png">/g;
// The free weeks (SITE-24): /weeks and each week under it, with the pages their dinners' names open.
const DATA = JSON.parse(readFileSync(join(ROOT, 'data', 'weeks.json'), 'utf8'));
const WEEKS = new Map([['weeks.html', []], ...DATA.pages
  .map((page) => [join('weeks', `${page.slug}.html`), (page.dinners ?? page.nights).map((dinner) => dinner.url)])]
  .map(([name, urls]) => [join(PUBLIC, name), urls]));
const OWN_URL_FILES = [...['index.html', 'privacy.html', 'terms.html', 'support.html', 'about.html', 'sitemap.xml', 'robots.txt'].map((n) => join(PUBLIC, n)), ...WEEKS.keys()];
const SCHEMA_CONTEXT = '"@context": "https://schema.org"';
// The App Store page (SITE-16): Apple's badge in the white tile and the bar and the header's "Get it for iPhone"
// link to it, in the same tab with nothing added, and the search graph names it twice (sameAs, installUrl)
const APP_STORE = 'https://apps.apple.com/us/app/id6837571317';
const APP_STORE_HREF = `href="${APP_STORE}" data-tap="app_store"`;
const BADGE_IMG = '<img src="/download-on-the-app-store.svg" width="120" height="40" alt="Download on the App Store">';
const NOTE = 'Free for the first week on the yearly plan, then $29.99 a year. Monthly is $9.99, with no free week.';
const JSON_LD = /<script type="application\/ld\+json">[\s\S]*?<\/script>/g;

// The other links off the site: 'Recipes from' (SITE-10 §2.3; SITE-13; SITE-18 §1), the twelve recipe sources that said yes to being
// named on the site, in order of their dinners in the app, each a link to its own site that opens in a new tab.
// Like Apple's, the page loads nothing from them.
const SOURCES = [
  ['NHLBI', 'https://www.nhlbi.nih.gov/'],
  ['Dinner Tonight, Texas A&M AgriLife', 'https://dinnertonight.tamu.edu/'],
  ['Potatoes USA', 'https://potatogoodness.com/'],
  ['Gluten Free & More', 'https://glutenfreeandmore.com/'],
  ['Bean Institute', 'https://beaninstitute.com/'],
  ['Iowa Pork Producers Association', 'https://www.iowapork.org/'],
  ['USDA Team Nutrition', 'https://www.fna.usda.gov/tn'],
  ['Lentils.org', 'https://www.lentils.org/'],
  ['National Pork Board', 'https://www.pork.org/'],
  ['Physicians Committee', 'https://www.pcrm.org/'],
  ['NutritionFacts.org', 'https://nutritionfacts.org/'],
  ['USA Pulses', 'https://usapulses.org/']
];
// Under the chips (SITE-13 §2): a name on the row is no endorsement, for every group on it.
const SOURCES_NOTE = '<p class="sources-note">Being listed here doesn’t mean a group endorses, recommends or approves of Parakeet.</p>';
const sourceLink = ([name, url]) => `<li><a class="chip" href="${url}" target="_blank" rel="noopener">${name.replace(/&/g, '&amp;')}</a></li>`;
// About's links off the site (SITE-24 §5): the App Store page, by the app's name there and by the store's, and the same
// twelve groups, a line each.
const ABOUT_APP_STORE = [`<a ${APP_STORE_HREF}>Parakeet: Budget Meal Planner</a>`, `<a ${APP_STORE_HREF}>App Store</a>`];
const aboutLink = (source) => sourceLink(source).replace(' class="chip"', '');

// Text as a visitor reads it: tags removed, entities decoded, whitespace collapsed.
function textOf(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function count(re, s) {
  return (s.match(re) || []).length;
}

test('the public dir has the expected text files', () => {
  for (const name of ['index.html', 'styles.css', 'app.js', 'weeks.js', 'privacy.html', 'terms.html', 'support.html', 'about.html', 'robots.txt', 'sitemap.xml', 'favicon.svg']) {
    assert.ok(files.some((f) => f === join(PUBLIC, name)), `public/${name} exists`);
  }
  for (const page of WEEKS.keys()) assert.ok(files.includes(page), `${rel(page)} exists`);
});

test('no vh, dvh or lvh unit anywhere in public/ (svh only)', () => {
  for (const f of textFiles) {
    const src = readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /\d(vh|dvh|lvh)\b/, `${rel(f)} uses a vh unit`);
  }
});

test('no external URL in public/ but the App Store page on the home (SITE-16), the one link to Apple on Support, the one to Apple\'s license on Terms (SITE-12 §1.3), the one to RevenueCat\'s data processing terms on Privacy (SITE-11 §1.4, SITE-12), the twelve recipe sources on the home and on About, each dinner\'s page on its free week (SITE-24), and the site\'s own address where search engines read it (SITE-14): no http(s)://, no protocol-relative URL, no @import, url(https) or data: in CSS', () => {
  for (const f of textFiles) {
    let src = readFileSync(f, 'utf8');
    if (extname(f) === '.svg' || extname(f) === '.html' || extname(f) === '.xml') src = src.replace(/\sxmlns(:[a-z]+)?="[^"]*"/g, '');
    if (OWN_URL_FILES.includes(f)) {
      if (extname(f) === '.html') {
        src = src.replace(/<head>[\s\S]*?<\/head>/, (head) => head
          .replace(OWN_URL_TAGS, '')
          .replace(JSON_LD, (block) => block.replace(OWN_URL, '').split(`"${APP_STORE}"`).join('')));   // in the head, those places only
      }
      else src = src.replace(OWN_URL, '');
    }
    if (f === join(PUBLIC, 'index.html')) src = src.replace(SCHEMA_CONTEXT, '');   // the first one only
    if (f === join(PUBLIC, 'index.html')) for (let i = 0; i < 3; i++) src = src.replace(APP_STORE_HREF, '');   // the header, the white tile, the bar
    if (f === join(PUBLIC, 'support.html')) src = src.replace(APPLE_LINK, '');   // the first one only
    if (f === join(PUBLIC, 'terms.html')) src = src.replace(EULA_LINK, '');   // the first one only
    if (f === join(PUBLIC, 'privacy.html')) src = src.replace(REVENUECAT_LINK, '');   // the first one only
    if (f === join(PUBLIC, 'index.html')) for (const source of SOURCES) src = src.replace(sourceLink(source), '');   // once each
    if (f === join(PUBLIC, 'about.html')) for (const link of [...ABOUT_APP_STORE, ...SOURCES.map(aboutLink)]) src = src.replace(link, '');   // once each
    if (WEEKS.has(f)) {
      src = src.replace(APP_STORE_HREF, '').replace(SCHEMA_CONTEXT, '');   // Apple's badge and the vocabulary, once each
      for (const url of WEEKS.get(f)) src = src.replace(`<a href="${url}" target="_blank" rel="noopener">`, '').replace(`"url": "${url}"`, '');   // each dinner's name and its line for search engines
    }
    assert.doesNotMatch(src, /https?:\/\//, `${rel(f)} has an http(s) URL`);
    assert.doesNotMatch(src, /(src|href|action|poster|content)=["']\/\//i, `${rel(f)} has a protocol-relative URL`);
    assert.doesNotMatch(src, /url\(\s*["']?\/\//i, `${rel(f)} has a protocol-relative url()`);
    assert.doesNotMatch(src, /["']\/\/[a-z0-9]/i, `${rel(f)} has a protocol-relative string`);
  }
  assert.doesNotMatch(css, /@import/, 'styles.css has no @import');
  assert.doesNotMatch(css, /url\(\s*["']?https?:/i, 'styles.css has no url(https…)');
  assert.doesNotMatch(css, /data:/, 'styles.css has no data: URL');
  assert.doesNotMatch(css, /@font-face/, 'styles.css has no font file');
});

test('no http(s) URL inside the binary files of public/ either: the media and the icons carry no encoder metadata', () => {
  // scripts/make-placeholder-media.sh strips the muxer tag and x264's SEI (its version string holds a URL);
  // a clip encoded elsewhere would fail here, which is the point
  const binaries = files.filter((f) => !TEXT_EXT.has(extname(f).toLowerCase()));
  assert.ok(binaries.length >= 3, 'the clip, the poster and the icons are there');
  for (const f of binaries) {
    const bytes = readFileSync(f).toString('latin1');
    assert.doesNotMatch(bytes, /https?:\/\//, `${rel(f)} carries an http(s) URL`);
  }
});

test('nothing inline and no Netlify Forms in any html (but one JSON-LD block, data the browser never runs, on the home (SITE-14) and on each free week (SITE-24))', () => {
  for (const f of textFiles.filter((x) => extname(x) === '.html')) {
    let src = readFileSync(f, 'utf8');
    if (f === join(PUBLIC, 'index.html') || WEEKS.has(f)) {
      assert.equal(count(JSON_LD, src), 1, `${rel(f)} has one JSON-LD block`);
      src = src.replace(JSON_LD, '');
    }
    assert.doesNotMatch(src, /\sstyle\s*=/i, `${rel(f)} has an inline style attribute`);
    assert.doesNotMatch(src, /<script(?![^>]*\ssrc=)[^>]*>/i, `${rel(f)} has an inline script`);
    assert.doesNotMatch(src, /\son[a-z]+\s*=/i, `${rel(f)} has an inline event handler`);
    assert.doesNotMatch(src, /<style\b/i, `${rel(f)} has a style element`);
    for (const form of src.match(/<form\b[^>]*>/gi) || []) {
      assert.doesNotMatch(form, /netlify|data-netlify|netlify-honeypot/i, `${rel(f)}: a form with Netlify attributes`);
    }
  }
});

test('index.html head: title, description, theme-color, viewport flags, one deferred /app.js, one /styles.css', () => {
  assert.match(index, /<title>Parakeet: Budget Meal Planner for iPhone<\/title>/, 'SITE-14 §1');
  assert.match(index, /<meta name="description" content="Pick your store and your budget\. Parakeet plans dinners that share ingredients, with one grocery list and the total added up before you shop\.">/, 'SITE-14 §1');
  assert.match(index, /<meta name="theme-color" content="#FBF6EC">/i, 'the browser bar is cream (DESIGN.md §4)');
  assert.match(index, /<meta name="color-scheme" content="light">/);
  const viewport = /<meta name="viewport" content="([^"]+)">/.exec(index);
  assert.ok(viewport, 'viewport meta');
  for (const flag of ['width=device-width', 'initial-scale=1', 'viewport-fit=cover', 'interactive-widget=resizes-content']) {
    assert.ok(viewport[1].split(/\s*,\s*/).includes(flag), `viewport has ${flag}`);
  }
  const scripts = index.replace(JSON_LD, '').match(/<script\b[^>]*>/gi) || [];
  assert.equal(scripts.length, 1, 'one script element, besides the JSON-LD data block (SITE-14)');
  assert.match(scripts[0], /\ssrc="\/app\.js"/);
  assert.match(scripts[0], /\sdefer\b/);
  assert.doesNotMatch(scripts[0], /\sasync\b|\stype="module"/);
  const sheets = index.match(/<link\b[^>]*rel="stylesheet"[^>]*>/gi) || [];
  assert.equal(sheets.length, 1, 'one stylesheet');
  assert.match(sheets[0], /\shref="\/styles\.css"/);
  assert.doesNotMatch(index, /rel="preload"/, 'no preload');
});

test('index.html ids: each required id exactly once', () => {
  for (const id of ['sheet', 'sheet-panel', 'step-2', 'step-3', 'sheet-title-2', 'email-form', 'email', 'not-sent', 'pk-mark']) {
    assert.equal(count(new RegExp(`\\sid="${id}"`, 'g'), index), 1, `id="${id}" exactly once`);
  }
  for (const id of ['price', 'step-1', 'sheet-title-1', 'hold']) {
    assert.equal(count(new RegExp(`\\sid="${id}"`, 'g'), index), 0, `id="${id}" went with the plan step (SITE-16)`);
  }
});

// Where the page's counted taps sit: the header (the computer's "Get it for iPhone"), the white tile (the
// computer's first screen) and the bar (the phone's). app_store and android each sit in all three; an Android
// phone shows only its own (for-android), and an iPhone and a computer show Apple's badge (the header: its sky
// button) with the "Android" text button on its left (for-reserve, SITE-17, SITE-16). The sheet holds none:
// its plan step closed on launch day.
function placeOf(html, start, end) {
  const from = html.indexOf(start);
  assert.ok(from >= 0, `${start} is on the page`);
  const to = html.indexOf(end, from + start.length);
  assert.ok(to > from, `${end} follows ${start}`);
  return { from, to };
}

test('index.html data-tap: each is one of event.mjs\'s BUTTONS; app_store and android in the header, the white tile and the bar; reserve, the plans and play kept only in the allowlist', () => {
  const places = {
    header: placeOf(index, '<header class="top">', '</header>'),
    'white tile': placeOf(index, '<div class="first-words">', '<div class="first-tile">'),
    bar: placeOf(index, '<div class="cta">', '<div class="lede"')
  };
  const taps = [...index.matchAll(/<([a-z]+)\b[^>]*\sdata-tap="([^"]*)"[^>]*>/g)].map((m) => ({ tag: m[1], tap: m[2], html: m[0], at: m.index }));
  assert.equal(taps.length, count(/\sdata-tap=/g, index), 'every data-tap is read');
  const byPlace = {};
  for (const t of taps) {
    assert.equal(t.tag, t.tap === 'app_store' ? 'a' : 'button', `${t.html}: ${t.tap === 'app_store' ? 'a link' : 'a button'}`);
    assert.ok(BUTTONS.has(t.tap), `${t.tap} is one of BUTTONS`);
    const where = Object.keys(places).filter((p) => t.at > places[p].from && t.at < places[p].to);
    assert.equal(where.length, 1, `${t.html}: in the header, the white tile or the bar`);
    (byPlace[where[0]] ||= []).push(t.tap);
    if (t.tap === 'app_store') {
      assert.ok(t.html.includes(` ${APP_STORE_HREF}>`), `${t.html}: the App Store page, with data-tap last`);
      assert.doesNotMatch(t.html, /\starget=|\srel=|\?/, `${t.html}: the same tab, nothing added to the link`);
    }
    if (t.tap === 'android') assert.match(t.html, /\sclass="[^"]*\bfor-(android|reserve)\b/, `${t.html}: shown for its device`);
    if (t.tap === 'android' && /\bfor-reserve\b/.test(t.html)) assert.match(t.html, /^<button class="alt [^"]*" type="button" data-tap="android">$/, `${t.html}: the "Android" text button`);
  }
  assert.deepEqual(byPlace, {
    header: ['android', 'app_store', 'android'],
    'white tile': ['android', 'app_store', 'android'],
    bar: ['android', 'app_store', 'android']
  });
  for (const t of taps.filter((x) => x.tap === 'app_store')) {
    // the header's link itself, each badge through its row (the row is shown on an iPhone and a computer)
    const row = /class="badge/.test(t.html) ? index.slice(index.lastIndexOf('<div class="reserve-row', t.at), t.at) : t.html;
    assert.match(row, /^<(a|div) class="[^"]*\bfor-reserve\b/, `${t.html}: shown on an iPhone and a computer`);
  }
  assert.deepEqual([...new Set(taps.map((t) => t.tap))].sort(), ['android', 'app_store'], 'only the App Store links and Android\'s buttons on the page');
  assert.deepEqual([...BUTTONS].sort(), ['android', 'app_store', 'plan_monthly', 'plan_yearly', 'play', 'print', 'reserve', 'send'], 'reserve, the plans and play are still allowlisted, for pages kept from before');
  assert.doesNotMatch(app, /'play'/, 'app.js never sends play');
  const said = [...read('weeks.js').matchAll(/\bcount\('([^']*)'\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(said)].sort(), ['print', 'send'], 'a free week\'s two are said by weeks.js (SITE-30), and app.js sends the row');
  assert.doesNotMatch(index, /data-tap="(reserve|plan_yearly|plan_monthly)"|data-plan=|role="radio"|\sid="hold"/, 'no Reserve, no plan and no Hold my spot');
  assert.doesNotMatch(index, /data-tap="[^"]*"[^>]*data-tap=/, 'no element carries two data-tap attributes');
});

test('the pages a row can say (event.mjs\'s PAGES) are the pages of public/ that load app.js, each by its address (SITE-30)', () => {
  const counting = files.filter((f) => extname(f) === '.html' && readFileSync(f, 'utf8').includes('<script src="/app.js" defer>'));
  assert.deepEqual([...PAGES].sort(), counting.map((f) => `/${relative(PUBLIC, f).replace(/(^index)?\.html$/, '')}`).sort());
});

test('index.html pictures: no clip; the bird and the wordmark inline (currentColor); every img sized and decoded async under /media but Apple\'s badge; the phones\' screens; no seen target', () => {
  assert.doesNotMatch(index, /<video\b/i, 'no video');
  assert.doesNotMatch(index, /walkthrough/, 'the walkthrough clip is gone from the page');
  assert.doesNotMatch(index, /dish-|class="(app|week|dinners?)"/, 'the drawn week and its dish photos are gone');
  assert.match(index, /<symbol id="pk-mark" viewBox="228 90 572 856"><g fill="currentColor">/);
  assert.match(index, /<symbol id="pk-word" viewBox="68 -726 4140 737"><path fill="currentColor" d="M188 -257V-379H340Q/, 'the outlined wordmark (Outfit Bold), its fill currentColor');
  assert.equal(count(/\sid="pk-word"/g, index), 1);
  assert.equal(count(/<use href="#pk-mark"\/>/g, index), 1, 'the bird once: the footer\'s whole white bird');
  assert.equal(count(/<use href="#pk-word"\/>/g, index), 2, 'the wordmark twice: the header and the footer');
  assert.match(index, /<header class="top">\s*<img class="logo-icon" [^>]*>\s*<svg class="logo-word" role="img" aria-label="Parakeet" focusable="false"><use href="#pk-word"\/><\/svg>\s*<a class="top-link" href="#faq">FAQ<\/a>\s*<button class="alt top-alt for-reserve" type="button" data-tap="android">Android<\/button>\s*<a class="top-btn for-reserve" href="https:\/\/apps\.apple\.com\/us\/app\/id6837571317" data-tap="app_store">Get it for iPhone<\/a>\s*<button class="top-btn for-android" type="button" data-tap="android">Email me when it’s on Android<\/button>\s*<\/header>/, 'the header: the icon beside the wordmark, named Parakeet, then the computer\'s FAQ, Android and its small "Get it for iPhone", no badge (Android\'s button on Android)');
  assert.match(index, /<div class="giant" aria-hidden="true">\s*<svg class="giant-bird" focusable="false"><use href="#pk-mark"\/><\/svg>\s*<svg class="giant-word" focusable="false"><use href="#pk-word"\/><\/svg>\s*<\/div>/, 'the footer: the bird beside the giant wordmark, aria-hidden');
  const all = index.match(/<img\b[^>]*>/gi) || [];
  assert.equal(all.length, 14, 'the icon, three bezels, the phones\' eight screens and Apple\'s badge twice');
  assert.deepEqual(all.filter((i) => i.includes('download-on-the-app-store')), [BADGE_IMG, BADGE_IMG], 'Apple\'s badge, its own file at the root, named as Apple names it, sized only through its height (styles.css), loaded at once');
  const imgs = all.filter((i) => !i.includes('download-on-the-app-store'));
  for (const img of imgs) {
    assert.match(img, /\ssrc="\/media\/[a-z0-9-]+\.webp"/, `${img}: a WebP under /media`);
    assert.match(img, /\swidth="\d+"/, `${img}: width`);
    assert.match(img, /\sheight="\d+"/, `${img}: height`);
    assert.match(img, /\sdecoding="async"/, `${img}: decoding async`);
    assert.match(img, /\salt=""/, `${img}: decorative (the phone carries the label)`);
  }
  assert.match(imgs[0], /^<img class="logo-icon" src="\/media\/icon-v2-30\.webp" srcset="[^"]*\/media\/icon-v2-90\.webp 90w[^"]*" sizes="[^"]+" width="30" height="30"/, 'the icon: one srcset for its three sizes at 1x to 3x');
  const screens = imgs.filter((i) => /class="shot/.test(i));
  const name = (i) => /\/media\/screen-([a-z]+)-/.exec(i)[1];
  assert.deepEqual(screens.map(name), ['week', 'list', 'total', 'nights', 'budget', 'week', 'list', 'yours'], 'the first screen\'s three, the story\'s four, the price\'s one');
  for (const i of screens) {
    const set = /\ssrcset="([^"]+)"/.exec(i);
    assert.ok(set && /-420\.webp 420w, \/media\/[a-z0-9-]+-640\.webp 640w$/.test(set[1]), `${i}: srcset at 420 and 640 wide`);
    assert.match(i, /\ssizes="[^"]+"/, `${i}: sizes`);
    assert.match(i, /\swidth="420" height="911"/, `${i}: its size`);
  }
  screens.slice(0, 3).forEach((i, n) => {
    assert.match(i, new RegExp(`class="shot answer-${n + 1}"`), `${i}: changes with the answer line`);
    assert.doesNotMatch(i, /loading=/, `${i}: the first screen's screens load at once`);
  });
  for (const i of screens.slice(3)) assert.match(i, /\sloading="lazy"/, `${i}: the story's and the price's screens load lazily`);
  assert.equal(count(/<div class="phone" role="img" aria-label="Parakeet on an iPhone\.">/g, index), 2, 'the first screen\'s phone and the story\'s');
  assert.equal(count(/<div class="phone" role="img" aria-label="Parakeet on an iPhone: a price you typed\.">/g, index), 1);
  assert.equal(count(/class="phone"/g, index), 3, 'no other phone: what\'s left over is in live text since SITE-31');
  assert.doesNotMatch(index, /plan-price|id="price"/, 'the plan step\'s price, the seen event\'s target, went with it');
});

// Apple's badge (SITE-16): parakeet-app's docs/apple/download-on-the-app-store.svg, copied byte for byte; its
// SHA-256 and size are the ones docs/apple/SOURCE.md gives. Never edited: sized only by the img's height in
// styles.css (48 in the bar, 56 in the white tile), its width following its proportions; it never moves on its own.
const BADGE_SHA256 = 'a26fc5b38380272c92e9019a2eb8b45542a66814b3e2b203772db8904b9fb99f';

test('Apple\'s badge: its file byte for byte, sized only through its height, never animated, and a plain link to the App Store page', () => {
  const file = readFileSync(join(PUBLIC, 'download-on-the-app-store.svg'));
  assert.equal(file.length, 10804, 'its size as SOURCE.md gives it');
  assert.equal(createHash('sha256').update(file).digest('hex'), BADGE_SHA256, 'its SHA-256 as SOURCE.md gives it');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...cssNoComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const badgeRules = rules.filter((r) => /\.(first-)?badge\b/.test(r.sel));
  assert.ok(badgeRules.length >= 3, 'the badge\'s rules');
  for (const r of badgeRules) {
    assert.doesNotMatch(r.body, /\b(transition|animation|transform|opacity|filter|clip|mask|border|background|box-shadow|object-fit|aspect-ratio)\b/, `${r.sel}: nothing that moves, shades, crops or redraws it`);
    assert.doesNotMatch(r.sel, /:hover|:active/, `${r.sel}: no hover or press look`);
  }
  assert.match(cssNoComments, /\n\.badge img \{\s*width: auto;\s*height: 48px;\s*\}/, 'the bar\'s: 48 tall, its width following');
  assert.match(cssNoComments, /\.first-badge img \{ height: 56px; \}/, 'the white tile\'s: 56 tall');
  assert.match(cssNoComments, /\.badge \{[^}]*-webkit-tap-highlight-color: transparent;/, 'no press shade on a tap');
});

test('index.html answer line: the two passing answers are aria-hidden, the last is the readable text', () => {
  const lines = [...index.matchAll(/<p class="answer-line [^"]*"([^>]*)>([^<]*)<\/p>/g)];
  assert.deepEqual(lines.map((m) => m[2]), ['You pick the budget. We pick the dinners.', 'Groceries add up. We’ll do the adding.', 'Know what dinner costs before you shop.']);
  assert.match(lines[0][1], /aria-hidden="true"/);
  assert.match(lines[1][1], /aria-hidden="true"/);
  assert.doesNotMatch(lines[2][1], /aria-hidden/);
});

// Every page's footer: the address, then Privacy, Terms, Support, the free weeks and About under one label (SITE-24 §7).
// The old address is gone.
function pageFooter(html, name) {
  assert.match(html, /<p class="foot-contact">Contact: <a href="mailto:support\.parakeet@gmail\.com">support\.parakeet@gmail\.com<\/a><\/p>/, `${name}: the contact line`);
  assert.match(html, /<nav class="foot-links" aria-label="More pages"><a href="\/privacy">Privacy<\/a><a href="\/terms">Terms<\/a><a href="\/support">Support<\/a><a href="\/weeks">Print a week of dinners<\/a><a href="\/about">About<\/a><\/nav>/, `${name}: Privacy, Terms, Support, the free weeks, then About, labelled "More pages"`);
  assert.ok(!html.includes('app.parakeet@'), `${name}: the old address is gone`);
}

test('index.html copy, verbatim', () => {
  const text = textOf(index);
  const strings = [
    'Parakeet',
    'What’s for dinner this week?',
    'You pick the budget. We pick the dinners.',
    'Groceries add up. We’ll do the adding.',
    'Know what dinner costs before you shop.',
    'Get it for iPhone',
    NOTE,
    'Parakeet is iPhone only for now. We plan to bring it to Android. Leave your email and you’ll get 2 free weeks when it’s there.',
    'Email me when it’s on Android',
    'Planning dinners for the whole week?',
    'You pick your store and your budget, and it plans your week’s dinners so they share ingredients, with one grocery list and the total added up before you shop.',
    'Pick how many nights.', 'Set your budget.', 'We plan the dinners.', 'You get the grocery list.',
    'Don’t want one? Swap it for another dinner, and see your new total.',
    'Type the price of an item, and your list remembers it for that store.',
    'If half a bag of spinach is left over, it shows the day it’s good until.',   // the rest of this part: more-questions.test.mjs
    'What if somebody at home can’t have milk?',
    'More questions, and what we can’t know',
    'Stores Walmart Kroger Target Aldi H-E-B Sprouts Whole Foods Trader Joe’s Meijer Wegmans Hy-Vee Albertsons Lidl',
    'Prices',
    'We use the regular price for the whole pack you’d actually buy. At some stores we read a few prices and estimate the rest. Your total at the register may come out a little different.',
    'Recipes',
    'The recipes come from food and health groups who said yes to sharing them. Each one shows who made it, and most link to the original. None will be made by AI.',
    'Didn’t find your answer? Visit our support page', // its period follows the link's end (the markup is matched below)
    'Parakeet is on the App Store.',
    'Contact: support.parakeet@gmail.com',
    'Privacy',
    'Terms',
    'Support',
    'Print a week of dinners',
    'About',
    '© 2026 Parakeet.',
    'Where should we email you?',
    'That didn’t send. Check your connection and try again.',
    'Send',
    'We’ll email when Parakeet is on Android, with your 2 free weeks.',
    'We’ll email you when it’s on Android, with your 2 free weeks, and maybe once before, to ask if you’d like to try it early. Nothing else.'
  ];
  for (const s of strings) assert.ok(text.includes(s), `index.html says: ${s}`);
  // SITE-16: reservations close on every device, and the words that said "in development" or "at launch" go
  for (const gone of ['Reserve', 'reserve', 'in development', 'at launch', 'when we launch', 'coming soon', 'Which plan do you want?', 'Hold my spot', 'Send my invite', 'reserved for', 'Your spot is saved', 'Nothing will be charged today', 'We don’t charge anything today', 'When does Parakeet launch?', 'Do you charge anything today?', 'What does it cost after that?', 'one email, on launch day', '14 days free']) {
    assert.ok(!text.includes(gone), `index.html no longer says: ${gone}`);
  }
  for (const gone of ['5 dinners that fit your budget.', 'FREE WEEKS', 'Totals are estimates', 'cooked by a real person first', 'Some will come from food creators, and some will be tested recipes from the USDA.', "You're on the list.", 'Done', 'More soon', 'Real people will cook every recipe', 'Cheese quesadillas', 'Chicken wraps', '$58.12', 'food groups and home cooks',
    // the part that SITE-31 put its own in place of
    'Swipe a food away', 'Mark what’s already in your kitchen', 'Does it help with leftovers?', 'your diet, your allergies and the foods you skip']) {
    assert.ok(!text.includes(gone), `index.html no longer says: ${gone}`);
  }
  assert.match(index, /<h1>What’s for dinner this week\?<\/h1>/);
  assert.match(index, /<h2>Planning dinners for the whole week\?<\/h2>/);
  assert.match(index, /<ul class="chips">(<li class="chip">[^<]+<\/li>){13}<\/ul>/, 'the thirteen stores as chips, nothing else in the list');
  const stores = [...index.matchAll(/<h2 class="label">Stores<\/h2>\s*(<ul class="chips">(?:<li class="chip">[^<]+<\/li>){13}<\/ul>)/g)].map((m) => m[1]);
  assert.equal(stores.length, 2, 'the stores twice: on a computer\'s first screen and, on a phone, further down');
  assert.equal(stores[1], stores[0], 'the same stores, in the same order');
  assert.match(index, /<div class="first-stores">\s*<h2 class="label">Stores<\/h2>/, 'the computer\'s stores tile');
  assert.ok(index.includes(`<p class="android-line for-android">Parakeet is iPhone only for now. We plan to bring it to Android. Leave your email and you’ll get 2 free weeks when it’s there.</p>
      <div class="reserve-row first-row for-reserve">
        <button class="alt for-reserve" type="button" data-tap="android">Android</button>
        <a class="badge first-badge" ${APP_STORE_HREF}>${BADGE_IMG}</a>
      </div>
      <button class="btn first-btn for-android" type="button" data-tap="android">Email me when it’s on Android</button>
      <p class="first-note for-reserve">${NOTE}</p>
    </div>`), 'the computer\'s white tile: its row, Android then Apple\'s badge (Android\'s button on Android), and the line under it (SITE-16)');
  assert.ok(index.includes(`<div class="cta">
    <div class="reserve-row for-reserve">
      <button class="alt for-reserve" type="button" data-tap="android">Android</button>
      <a class="badge" ${APP_STORE_HREF}>${BADGE_IMG}</a>
    </div>
    <p class="cta-note for-reserve">${NOTE}</p>`), 'the bar\'s row: Android, then Apple\'s badge, over the line under it (SITE-16)');
  assert.equal(count(/class="badge/g, index), 2, 'one badge per layout: the bar on a phone, the white tile on a computer, none in the header');
  assert.equal(count(/>Android<\/button>/g, index), 3, '"Android" beside the badge twice and the header\'s "Get it for iPhone"');
  assert.equal(count(/<p class="story-line">/g, index), 4, 'the story\'s four lines');
  // SITE-06: 'We plan the dinners.' alone has the swap sentence under it (S-393, S-1440)
  assert.match(index, /<div class="story-step story-step-sub"><p class="story-line">We plan the dinners\.<\/p><p class="story-sub">Don’t want one\? Swap it for another dinner, and see your new total\.<\/p><\/div>/, 'the swap sentence, under its line in its step');
  assert.equal(count(/class="story-sub"/g, index), 1, 'one sentence under a story line');
  // SITE-31: the pair of cards and the card under it, right after the price and before the stores
  assert.match(index, /<div class="tile-yours" data-reveal="rise">[\s\S]*?<\/div>\s*<\/div>\s*<!--[^>]*-->\s*<div class="pair">\s*<section class="case" [\s\S]*?<\/section>\s*<section class="case case-milk" [\s\S]*?<\/section>\s*<\/div>\s*<details class="ask" data-reveal>[\s\S]*?<\/section>\s*<\/div>\s*<p class="ask-end">[\s\S]*?<\/p>\s*<\/div>\s*<\/details>\s*<div class="stores" data-reveal>/, 'the pair, then the card that opens the questions');
  // SITE-06: under the questions' tile, the support line, its link to the support page
  assert.match(index, /<\/section>\s*<p class="faq-more">Didn’t find your answer\? Visit our <a href="\/support">support page<\/a>\.<\/p>\s*<\/main>/, 'the support line, under the questions and before the footer');
  assert.match(index, /<p class="android-line for-android">Parakeet is iPhone only for now\. We plan to bring it to Android\. Leave your email and you’ll get 2 free weeks when it’s there\.<\/p>/, 'Android\'s line, under the answer line, with its two free weeks (SITE-16 §2b)');
  assert.match(index, /<button class="btn-final for-android" type="button" data-tap="android">Email me when it’s on Android<\/button>/, 'Android\'s button, in the bar');
  assert.ok(index.includes(`<div class="sheet-root" id="sheet" hidden>`), 'the sheet, with no plan picked: it holds Android\'s step only');
  assert.match(index, /<div class="sheet" id="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title-2" tabindex="-1">/);
  assert.match(index, /<div class="step" id="step-2">\s*<h2 class="sheet-title" id="sheet-title-2">Where should we email you\?<\/h2>/, 'the email step, shown from the start');
  assert.match(index, /<button class="btn" type="submit">Send<\/button>/, 'one submit button: Send');
  assert.match(index, /<\/label>\s*<p class="sheet-small" id="not-sent" role="alert" hidden>That didn’t send\. Check your connection and try again\.<\/p>\s*<button class="btn" type="submit">/, 'the line that it didn\'t send, under the field in the small print\'s look, in an alert, hidden until then (SITE-22 §1)');
  assert.match(index, /<input id="email"[^>]*\splaceholder="Your email address"/);
  assert.match(index, /<div class="step" id="step-3" role="status" hidden>\s*<p class="done">We’ll email <b class="done-email"><\/b> when Parakeet is on Android, with your 2 free weeks\.<\/p>\s*<\/div>/, 'Android\'s done line, with its two free weeks (SITE-16 §2b)');
  assert.match(index, /<p class="sheet-small">We’ll email you when it’s on Android, with your 2 free weeks, and maybe once before, to ask if you’d like to try it early\. Nothing else\.<\/p>/, 'Android\'s small line, with its two free weeks (SITE-16 §2b)');
  assert.doesNotMatch(index, /class="[^"]*\bif-(reserve|yearly|monthly|android)\b|data-picked|class="plans?\b|class="tag\b|class="tick"/, 'no plan step and no line that hangs on a plan');
  assert.match(index, /<a href="mailto:support\.parakeet@gmail\.com">support\.parakeet@gmail\.com<\/a>/);
  assert.match(index, /<a href="\/privacy">Privacy<\/a>/);
  assert.match(index, /<a href="\/terms">Terms<\/a>/);
  assert.match(index, /<a href="\/support">Support<\/a>/);
  pageFooter(index, 'index');
  assert.equal(count(/\sdata-reveal\b/g, index), 11, 'the headline, the story\'s tile, the price, the pair\'s two cards, the card under them, the stores, Prices and Recipes, Recipes from, the questions and the footer rise in once');
  assert.equal(count(/\sdata-reveal="rise"/g, index), 2, 'the two tiles with a phone only rise, with no fade');
  assert.doesNotMatch(/<p class="faq-more"[^>]*>/.exec(index)[0], /data-reveal/, 'the support line doesn\'t move: nothing new moves in the questions');
  assert.equal(count(/\bRestline\b/g, index) + count(/\brestline\b/g, index), 0);
});

// The home's header and footer on Privacy, Terms, Support and About (SITE-04 §6.1, P-393, P-1440): the cream browser
// bar, the home's two symbols, the home's icon beside the wordmark as one link home named Parakeet (no Reserve),
// the page's own words, then the home's footer, the same markup with no rise-in, all in the home's column. No
// script: nothing moves and nothing is counted on these pages. About alone (SITE-24 §5) has the home's script and
// email step, for its link to the list for Android, so its visits and taps count as the home's do.
function legalHeader(html, name, { emailStep = false } = {}) {
  assert.match(html, /<meta name="theme-color" content="#FBF6EC">/i, `${name}: theme-color is cream, as on every page (SITE-04 §6.1)`);
  const defs = (s) => /<svg class="defs"[\s\S]*?<\/svg>/.exec(s)[0];
  assert.equal(defs(html), defs(index), `${name}: the home's bird and wordmark symbols`);
  assert.equal(count(/<use href="#pk-mark"\/>/g, html), 1, `${name}: the bird once, in the footer`);
  assert.equal(count(/<use href="#pk-word"\/>/g, html), 2, `${name}: the wordmark twice, the header and the footer`);
  const icon = /<img class="logo-icon" [^>]*>/.exec(index)[0];
  const header = '<header class="top">\n  <a class="logo-link" href="/">' + icon + '<svg class="logo-word" role="img" aria-label="Parakeet" focusable="false"><use href="#pk-word"/></svg></a>\n</header>\n<main class="legal-main';
  assert.ok(html.includes('<div class="page">\n' + header), `${name}: the home's icon and wordmark, one link home, at the top of the home's column`);
  if (!emailStep) assert.doesNotMatch(html, /data-tap|<button\b/, `${name}: no Reserve`);
  const footer = (s) => /<footer class="footer"[^>]*>[\s\S]*?<\/footer>/.exec(s)[0];
  assert.equal(footer(html), footer(index).replace(' data-reveal', ''), `${name}: the home's footer, the same markup, with no rise-in`);
  if (emailStep) {
    const sheet = (s) => /<div class="sheet-root" id="sheet" hidden>[\s\S]*?\n<\/div>/.exec(s)[0];
    assert.ok(html.includes(`</footer>\n</div>\n\n${sheet(index)}\n</body>`), `${name}: the footer closes the column, and the home's email step follows it`);
    assert.deepEqual(html.match(/<script\b[^>]*>/gi), ['<script src="/app.js" defer>'], `${name}: the site's one script`);
  } else {
    assert.match(html, /<\/footer>\n<\/div>\n<\/body>/, `${name}: the footer closes the column`);
    assert.doesNotMatch(html, /<script\b/i, `${name}: no script`);
  }
}

test('privacy.html: the cookie, the retention, nothing sold or shared but a tester\'s address, deletion, the address, the row contents; no launch email', () => {
  const text = textOf(privacy);
  assert.ok(text.includes('pk_v'), 'names the cookie pk_v');
  for (const s of ['90 days', 'ever sold or shared', 'list of testers', 'deleted', 'support.parakeet@gmail.com']) {
    assert.ok(text.toLowerCase().includes(s.toLowerCase()), `privacy says: ${s}`);
  }
  for (const s of ['tapped', 'printed', 'seconds on the page', 'device type', 'TikTok', 'Instagram', 'Facebook', 'email']) {
    assert.ok(text.includes(s), `privacy lists the row contents: ${s}`);
  }
  for (const gone of ['in development', 'launch plus 90 days', 'one email, on launch day', 'send one email when Parakeet launches']) {
    assert.ok(!text.includes(gone), `privacy no longer says: ${gone} (SITE-16)`);
  }
  assert.match(text, /Nothing is charged on this website\./);
  assert.match(privacy, /<a href="mailto:support\.parakeet@gmail\.com">/);
  assert.match(privacy, /<link rel="stylesheet" href="\/styles\.css">/);
  legalHeader(privacy, 'privacy');
  pageFooter(privacy, 'privacy');
});

// The privacy page's part about the app (SITE-01 §4, Umyt's words, Nov 17), in the page's style: its heading
// (P-393 makes each bold lead-in a heading over its part), the page's ’ for each apostrophe, after the page's own
// parts and before Subscriptions. SITE-11 §1 brings it to BEACON.md §3, note by note and value by value, and
// says the counts, not the app as a whole, never carry the phone's identifiers. SITE-18 §2 names the random id App ID,
// as the app's Settings shows it. SITE-30 §5 adds January's: whether the prices loaded, a press on the button that starts a
// plan and how it ended, where the app came from, and where somebody first heard about it. SITE-23: the phone's own backup, the
// food to use up without the app's name for it, and the allergies, which stay on the phone.
const IN_THE_APP = 'The app counts what people do in it, so we can see what works and fix what doesn’t: the app opened, setup’s pages, a week built, a recipe opened, a dish looked up on its source or the web, the list opened and ticked, a price typed, a dinner marked cooked, a thumb, a swap, a dinner hidden, a list or a recipe shared and whether it was sent, the grocery day, My Kitchen opened, an item marked gone or past its date, whether reminders are allowed, the paywall, the plans and whether their prices loaded, a press on the button that starts a plan, a purchase that ended with no plan, the free week or a code’s free time, a paid plan started and a restore. Each count carries the time, the app’s version, whether your phone is an iPhone or an Android, and your App ID, a random id the app makes when it’s installed. On iPhone, a count can also say whether the app came from the App Store or is a test build. Some also carry the store chain, the first three digits of the ZIP code, the household’s size, the diet, the budget, how many nights, the week’s estimated total, which dinners were picked, the plan, how a purchase ended (closed, waiting or failed), the week, night, dinner or grocery item a count is about, the screen that opened the paywall or the plans, the day the grocery day moved to, how many foods the app shows you to use up and, for a food marked gone, how many days it kept and had left. If you answer where you first heard about Parakeet, your pick from our list is counted too. When you tell us your store, a food you skip or a way you cook is missing, we count the pick from our list, and for a store the first three digits of the ZIP code; nothing you type is sent. The counts never carry a name, an email, your exact location or full ZIP code, the phone’s identifiers, your notes, your own list items or the prices you type. Your notes, your lists, the prices you type and the allergies you pick stay on your phone. If your phone backs up its apps, to iCloud or to your Google account, that copy has them too. It’s yours, and we can’t see it. The counts are stored on Netlify, in the United States, and kept 2 years, then deleted.';

// SITE-23: no note of the app has a place for an allergy, and no file of it that sends something names one. So the page says it
// once, with the other things that stay on the phone, and right after it that a backup of the phone has them too.
test('privacy.html: the allergies somebody picks stay on their phone, as their notes, lists and prices do, and no count is said to carry one (SITE-23)', () => {
  const stays = 'Your notes, your lists, the prices you type and the allergies you pick stay on your phone.';
  const [, app] = /<h2>In the app\.<\/h2>\s*<p>([\s\S]*?)<\/p>/.exec(privacy);
  assert.ok(app.includes(` ${stays} If your phone backs up its apps, to iCloud or to your Google account, that copy has them too.`), 'after what the counts never carry, and before the backup');
  assert.deepEqual(textOf(privacy).split(/(?<=[.?!])\s+/).filter((sentence) => /allerg/i.test(sentence)), [stays], 'the page names allergies nowhere else');
});

// Your age group. (SITE-23): what the phone tells the app where the law makes it ask, after In the app. and before
// Subscriptions., with no tag inside.
const AGE_GROUP = 'Some states make every app ask the phone how old the person is. Where that’s the law, your phone tells Parakeet one of four groups: under 13, 13 to 15, 16 or 17, or 18 and over. Parakeet doesn’t keep the group and sends it to nobody. If the answer is under 18, the app tells us nothing about how you use it.';

// The part about subscriptions (SITE-11 §1.4, the brief's words, with the page's ’): after Your age group., before
// Deletion., its last words a link to RevenueCat's own privacy policy. SITE-23: who takes the payment, and what RevenueCat's
// code sends, on each kind of phone.
const SUBSCRIPTIONS = 'On iPhone, Apple takes the payment for a plan, and on Android, Google Play does. We never see your card, your Apple Account or your Google account. To know whether you have a plan, the app uses RevenueCat, a subscription service. The app sends it nothing about you: no name, no email and no location. RevenueCat gets your purchases from Apple or Google Play under an id it makes itself. On iPhone, its code also sends the id Apple gives your iPhone for our apps, which isn’t the advertising id, and with a purchase, that the app hasn’t asked to track you, which it never does. On Android, it sends neither the advertising id nor the phone’s Android ID. RevenueCat keeps these under its data processing terms with us.';

// Outside services. (SITE-12 §2, Umyt's words of Dec 16): who keeps the data for us and under what, after
// Subscriptions. and before Deletion., with no tag inside. SITE-23: and who has a tester's address.
const OUTSIDE = 'Two outside services keep your data for us: Netlify, which stores the website’s counts and email addresses and the app’s counts, and RevenueCat, which keeps the purchase records. Each uses it to run its service for us, under its data processing terms with us, which protect it at least as well as this page does. If you test the Android app, Google Play has your address too. Emails between you and us go through Gmail, Google’s email service, under Google’s own privacy policy.';

// Deletion (SITE-11 §1.5, the main session's words with Umyt's yes, Dec 16): the support address, then the App ID
// for the app's counts (SITE-18 §2), then how to have the purchase record deleted at RevenueCat, by either store's order
// (SITE-23).
const DELETION = 'Any address or id is deleted on request, at any time: support.parakeet@gmail.com. For the app’s counts, send us your App ID. It’s at the bottom of the app’s Settings, and a tap copies it. To have your purchase record deleted at RevenueCat, delete the app first, since it starts a new record whenever it opens, then send us the order ID from Apple’s receipt email, or the order number from Google Play’s, which starts with GPA. This doesn’t cancel your plan. You cancel it in your iPhone’s Settings, or in Google Play.';

test('privacy.html: each part under its heading; the part about the app, word for word, after Where.; then Your age group. (SITE-23), Subscriptions., Outside services. and Deletion.', () => {
  const main = /<main class="legal-main">([\s\S]*?)<\/main>/.exec(privacy);
  assert.ok(main, 'the main');
  const blocks = [...main[1].matchAll(/<(h1|h2|p)( class="[^"]+")?>([\s\S]*?)<\/\1>/g)].map((m) => [m[1] + (m[2] || ''), m[3]]);
  assert.deepEqual(blocks.map((b) => b[0]), ['h1', 'p', ...Array(10).fill(['h2', 'p']).flat(), 'p class="legal-sign-off"'], 'the title, its date, ten headings each over its part, then the closing line');
  assert.deepEqual(blocks.filter((b) => b[0] === 'h2').map((b) => b[1]), ['What this page collects.', 'Why.', 'What is not collected.', 'How long.', 'Where.', 'In the app.', 'Your age group.', 'Subscriptions.', 'Outside services.', 'Deletion.']);
  assert.equal(main[1].replace(/<(h1|h2|p)( class="[^"]+")?>[\s\S]*?<\/\1>/g, '').trim(), '', 'nothing else in the main');
  assert.doesNotMatch(main[1], /<b>/, 'no bold lead-in left');
  const app = blocks[13][1];
  assert.equal(blocks[12][1], 'In the app.');
  assert.equal(textOf(app), IN_THE_APP);
  assert.doesNotMatch(app, /</, 'no tag inside');
  assert.doesNotMatch(app, /'/, 'no straight apostrophe: the page uses ’');
  assert.equal(count(/In the app\./g, privacy), 1);
  assert.ok(!app.includes('It never sends'), 'the counts, not the app, never carry the phone’s identifiers');
  assert.equal(blocks[14][1], 'Your age group.');
  assert.equal(blocks[15][1], AGE_GROUP);
  assert.equal(blocks[16][1], 'Subscriptions.');
  assert.equal(blocks[17][1].replace(/<[^>]+>/g, ''), SUBSCRIPTIONS);
  assert.equal(blocks[17][1].replace(/<a href="https:\/\/www\.revenuecat\.com\/dpa">its data processing terms<\/a> with us\.$/, ''), SUBSCRIPTIONS.replace(/its data processing terms with us\.$/, ''), 'its words "its data processing terms", and only they, link to RevenueCat\'s Data Processing Addendum');
  assert.equal(count(/<a href="https:\/\/www\.revenuecat\.com\/dpa">/g, privacy), 1);
  assert.doesNotMatch(privacy, /revenuecat\.com\/privacy-policy|its own privacy policy/, 'the old link and its words are gone');
  assert.equal(blocks[18][1], 'Outside services.');
  assert.equal(blocks[19][1], OUTSIDE);
  assert.doesNotMatch(blocks[19][1], /</, 'no tag inside');
  assert.doesNotMatch(blocks[19][1], /\bonly\b/, 'claims nothing more than the processors\' terms promise');
  assert.equal(count(/Outside services\./g, privacy), 1);
  assert.equal(blocks[20][1], 'Deletion.');
});

// Privacy, word for word: today's words with SITE-03 §2's three edits for Android (the buttons and the email in
// What this page collects., Why. in its corrected wording, the Android addresses in How long.), and the boards' ’
// for each apostrophe. Deletion keeps the support address as a link. SITE-11 §1: the date under the title, as Terms
// has one, Subscriptions. after In the app., and Deletion's line on RevenueCat. SITE-12 §2: Outside services.
// between Subscriptions. and Deletion., the date it was built, and Subscriptions.' last words on RevenueCat's
// data processing terms (Umyt's answer 4). SITE-17 §2: Android's button is tapped on every device, and its date. SITE-18 §2:
// the App ID in In the app. and Deletion., and its date. SITE-20 §4: what's shared and the kind of phone, in In the app.
// SITE-22 §6: how long the cookie stays, the screen's size, whether a program runs the browser, the totals that stay, and
// its date, the day of the merge. SITE-30 §5: a free week printed, and its list sent or copied, a new Why., what January's
// version sends, in In the app., and its date, the day it goes live. SITE-23: the list of testers, the phone's own backup, the
// age group, and Google Play beside Apple.
test('privacy.html: word for word, with SITE-03 §2\'s three Android edits, SITE-11\'s subscriptions and deletion, SITE-12\'s outside services and Subscriptions.\' last words, SITE-17\'s buttons, SITE-16\'s launch-day words, SITE-18\'s App ID, SITE-20\'s shares and kind of phone, SITE-22\'s cookie, times, screen, address and totals, SITE-30\'s prints, sends, reasons, January\'s notes and date, and SITE-23\'s testers, backup, age group and Google Play', () => {
  const main = /<main class="legal-main">([\s\S]*?)<\/main>/.exec(privacy);
  const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  assert.deepEqual([...main[1].matchAll(/<(h1|h2|p)(?: class="[^"]+")?>([\s\S]*?)<\/\1>/g)].map((m) => [m[1], plain(m[2])]), [
    ['h1', 'Privacy'],
    ['p', 'Last updated: January 11, 2027.'],
    ['h2', 'What this page collects.'],
    ['p', 'A random id in a cookie named pk_v, kept until 90 days after your last visit, so one visitor is not counted twice. Event rows, each with its time: the page viewed, which buttons were tapped (the App Store links and Android’s, and before launch Reserve, Yearly and Monthly), whether a free week was printed, and whether its list was sent or copied, whether the plan price came into view before launch, seconds on the page, the utm tags in the link, the website the link was opened from, the device type, the screen’s size, the browser’s identification string, whether the browser says a program is running it, and whether the page opened inside the TikTok, Instagram or Facebook app. An email address, only if one is typed in for Android, with the day it came and the source in its link.'],
    ['h2', 'Why.'],
    ['p', 'To count how many visitors go to the App Store and where they came from (and before launch, how many picked a plan), to see which pages and free weeks are read, printed and sent, to check the page works inside the apps, and to write to people who asked for Android.'],
    ['h2', 'What is not collected.'],
    ['p', 'No name, no location, no advertising identifiers, no third-party analytics, no pixels. Nothing here is ever sold or shared, with one exception: if you say yes to testing the Android app, your address goes on Google Play’s list of testers.'],
    ['h2', 'How long.'],
    ['p', 'Event rows are kept 90 days, then deleted. Only each day’s totals stay, with no id in them. An address left for Android is kept until 90 days after Parakeet is on Android, then deleted. It is used to tell you when it’s out, and maybe once before, to ask if you’d like to try it early, and nothing else. If you say yes to trying it early, we also write to you about the test and add your address to Google Play’s list of testers. That’s how Google lets you in, and we take it off when the test is over. If we stop planning Android, we delete these addresses.'],
    ['h2', 'Where.'],
    ['p', 'The page and its counter run on Netlify; the data is stored there, in the United States.'],
    ['h2', 'In the app.'],
    ['p', IN_THE_APP],
    ['h2', 'Your age group.'],
    ['p', AGE_GROUP],
    ['h2', 'Subscriptions.'],
    ['p', SUBSCRIPTIONS],
    ['h2', 'Outside services.'],
    ['p', OUTSIDE],
    ['h2', 'Deletion.'],
    ['p', DELETION],
    ['p', 'Nothing is charged on this website. Plans are bought in the app, through Apple or Google Play.']
  ]);
  assert.match(main[1], /<p>Any address or id is deleted on request, at any time: <a href="mailto:support\.parakeet@gmail\.com">support\.parakeet@gmail\.com<\/a>\. For the app’s counts, send us your App ID\. [^<]* To have your purchase record deleted at RevenueCat, [^<]*<\/p>/, 'Deletion: the address, a link, then the App ID\'s line and RevenueCat\'s with no tag');
  assert.doesNotMatch(main[1], /'/, 'no straight apostrophe: the boards\' ’');
  assert.doesNotMatch(main[1], /, and to send one email/, 'Why. in SITE-03\'s corrected wording, one "and" fewer');
});

test('terms.html: on the App Store, the plans and their prices, the Android list, the trademarks, the address; no reservation', () => {
  const text = textOf(terms);
  for (const s of ['Parakeet is on the App Store.', '$29.99', '$9.99', 'support.parakeet@gmail.com', 'Apple', 'two free weeks (14 days)', 'App Store is a service mark of Apple Inc.', 'Android and Google Play are trademarks of Google LLC.']) {
    assert.ok(text.includes(s), `terms says: ${s}`);
  }
  for (const gone of ['in development', 'reserve', 'Reserving', 'launch email', 'offer code', 'one email, on launch day']) {
    assert.ok(!text.includes(gone), `terms no longer says: ${gone} (SITE-16)`);
  }
  assert.match(terms, /<link rel="stylesheet" href="\/styles\.css">/);
  legalHeader(terms, 'terms');
  pageFooter(terms, 'terms');
});

// Terms in seven parts (SITE-12 §1.2, SITE-16 §2), each an h2 over its paragraphs, as Privacy has them: the app,
// under Apple's standard license or Google Play's terms; the plans; the prices; food allergies (SITE-23); the Android list; the
// trademarks, Apple's and Google's each on its own (SITE-23); the questions.
test('terms.html: the title, its date, then seven headings in order, each over its part, and nothing else', () => {
  const main = /<main class="legal-main">([\s\S]*?)<\/main>/.exec(terms);
  assert.ok(main, 'the main');
  const blocks = [...main[1].matchAll(/<(h1|h2|p)>([\s\S]*?)<\/\1>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(blocks.map((b) => b[0]), ['h1', 'p', 'h2', 'p', 'h2', ...Array(8).fill('p'), 'h2', 'p', 'h2', 'p', 'h2', 'p', 'h2', 'p', 'p', 'h2', 'p'], 'the title, its date, then each heading over its paragraphs');
  assert.deepEqual(blocks.filter((b) => b[0] === 'h2').map((b) => b[1]), ['The app.', 'Plans.', 'Prices in the app.', 'Food allergies.', 'The Android list.', 'Trademarks.', 'Questions.']);
  assert.equal(main[1].replace(/<(h1|h2|p)>[\s\S]*?<\/\1>/g, '').trim(), '', 'nothing else in the main');
});

// The app's part links the name of Apple's license, and only it, to the license (SITE-12 §1.3), in the page's
// own link style: a plain link, as Privacy's link to RevenueCat is, with no class and no new tab.
test('terms.html: The app.\'s words link Apple\'s Licensed Application End User License Agreement, once, as written', () => {
  const main = /<main class="legal-main">([\s\S]*?)<\/main>/.exec(terms)[1];
  assert.equal(terms.split(EULA_LINK).length, 2, 'the one link to Apple\'s license, as written');
  assert.equal(count(/<a /g, main), 2, 'two links in the main: Apple\'s license and the address');
  assert.match(main, new RegExp('<h2>The app\\.</h2>\\n  <p>These terms are for the Parakeet app on iPhone and Android\\. On iPhone, Apple’s standard license for apps, its ' + EULA_LINK.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + ', applies to the app, together with these terms\\. On Android, Google Play’s own terms apply, together with these terms\\.</p>'), 'the link sits on those words in The app.');
});

// Terms, word for word (SITE-12 §1, with Umyt's answers of Dec 16): the date it was built; The app. under
// Apple's license; Plans. from the page's own plan paragraphs, with the app's "free week" for "free trial";
// the prices; from launch day (SITE-16 §2, §2b) the Android list in one paragraph, with its two free weeks and
// "This website is provided as is." at its end, and Apple's marks; and the address as a link. SITE-23: paying, canceling
// and refunds on an iPhone and on Android, a plan for one kind of phone, food allergies, the list of testers, and Google's marks.
test('terms.html: word for word, in its seven parts (SITE-12 §1, SITE-16 §2), for an iPhone and for Android (SITE-23)', () => {
  const main = /<main class="legal-main">([\s\S]*?)<\/main>/.exec(terms);
  assert.ok(main, 'the main');
  const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const blocks = /<(h1|h2|p)>([\s\S]*?)<\/\1>/g;
  assert.deepEqual([...main[1].matchAll(blocks)].map((m) => [m[1], plain(m[2])]), [
    ['h1', 'Terms'],
    ['p', 'Last updated: December 27, 2026.'],
    ['h2', 'The app.'],
    ['p', 'These terms are for the Parakeet app on iPhone and Android. On iPhone, Apple’s standard license for apps, its Licensed Application End User License Agreement, applies to the app, together with these terms. On Android, Google Play’s own terms apply, together with these terms.'],
    ['h2', 'Plans.'],
    ['p', 'You pay to use Parakeet. Yearly is $29.99 a year and starts with a free week for new subscribers. Monthly is $9.99 a month, with no free week. On iPhone you pay through Apple, and on Android you pay through Google Play.'],
    ['p', 'On iPhone, payment is charged to your Apple Account when you confirm the purchase. With the free week, the first charge comes when it ends, unless you cancel at least 24 hours before it ends.'],
    ['p', 'On iPhone, your subscription renews automatically at the end of each year or month, unless you cancel at least 24 hours before the period ends. The renewal is charged to your Apple Account in the 24 hours before the period ends.'],
    ['p', 'On Android, payment is charged to your Google Play account when you confirm the purchase. With the free week, the first charge comes when it ends, unless you cancel before that. Your subscription renews automatically at the end of each year or month, unless you cancel before the period ends. Google may hold the amount on your card up to 48 hours before a renewal.'],
    ['p', 'You can cancel anytime. On iPhone, open Settings, tap your name, then Subscriptions. On Android, open Google Play, tap your picture, then Payments & subscriptions, then Subscriptions. Deleting the app doesn’t cancel a plan. You keep Parakeet until the end of the period you paid for, or the end of your free week.'],
    ['p', 'A plan works only on the kind of phone you bought it on. One bought on an iPhone doesn’t work on Android, and one bought on Android doesn’t work on an iPhone.'],
    ['p', 'If a plan you buy during your free week starts right away, the rest of the free week ends.'],
    ['p', 'On iPhone, refunds are handled by Apple, not by us. You can ask Apple for one at reportaproblem.apple.com. On Android, you can ask Google Play for a refund, or write to us.'],
    ['h2', 'Prices in the app.'],
    ['p', 'Grocery totals in the app add up estimates of regular shelf prices, never sale prices, and any prices you type in yourself. They don’t include tax and can differ from what a store charges on the day. Parakeet isn’t affiliated with or endorsed by any store.'],
    ['h2', 'Food allergies.'],
    ['p', 'Parakeet plans dinners. It isn’t medical advice. Dinners with the allergies you pick are left out. But brands differ, labels change, and we haven’t read them all. So read every label, every time.'],
    ['h2', 'The Android list.'],
    ['p', 'An address left for Android is kept until 90 days after Parakeet is on Android, then deleted. It is used to tell you when it’s out, and maybe once before, to ask if you’d like to try it early, and nothing else. If you say yes to trying it early, we also write to you about the test and add your address to Google Play’s list of testers. That’s how Google lets you in, and we take it off when the test is over. Everyone on the Android list gets two free weeks (14 days) when Parakeet is on Android, sent with that email. Replying to that email, or writing to the address below, removes it. This website is provided as is.'],
    ['h2', 'Trademarks.'],
    ['p', 'Apple, the Apple logo and iPhone are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of Apple Inc., registered in the U.S. and other countries.'],
    ['p', 'Android and Google Play are trademarks of Google LLC.'],
    ['h2', 'Questions.'],
    ['p', 'Write to us at support.parakeet@gmail.com.']
  ]);
  assert.match(main[1], /<p>Write to us at <a href="mailto:support\.parakeet@gmail\.com">support\.parakeet@gmail\.com<\/a>\.<\/p>/, 'the address, a link, as the old last paragraph linked it');
  assert.doesNotMatch(main[1], /'/, 'no straight apostrophe: the page uses ’');
  assert.doesNotMatch(main[1], /trial/, 'the app\'s "free week", never "free trial"');
  assert.doesNotMatch(main[1], /This page describes it before launch/, 'the old first paragraph is gone');
  assert.match(terms, /<footer class="footer">\n  <p>Parakeet is on the App Store\.<\/p>/, 'the footer\'s launch-day line (SITE-16 §2)');
  assert.ok(textOf(privacy).includes('An address left for Android is kept until 90 days after Parakeet is on Android, then deleted. It is used to tell you when it’s out, and maybe once before, to ask if you’d like to try it early, and nothing else. If you say yes to trying it early, we also write to you about the test and add your address to Google Play’s list of testers. That’s how Google lets you in, and we take it off when the test is over.'), 'the same four sentences as Privacy\'s (SITE-23)');
});

// SITE-23: what picking an allergy does, and right after it what it can't do, so nobody reads the first without the second.
test('terms.html: "Food allergies." right after "Prices in the app.": no medical advice, what is left out, and then to read every label (SITE-23)', () => {
  const [, before, part, after] = /<h2>([^<]*)<\/h2>\s*<p>[^<]*<\/p>\s*<h2>Food allergies\.<\/h2>\s*<p>([^<]*)<\/p>\s*<h2>([^<]*)<\/h2>/.exec(terms);
  assert.deepEqual([before, after], ['Prices in the app.', 'The Android list.']);
  assert.deepEqual(part.split(/(?<=\.) /), [
    'Parakeet plans dinners.',
    'It isn’t medical advice.',
    'Dinners with the allergies you pick are left out.',
    'But brands differ, labels change, and we haven’t read them all.',
    'So read every label, every time.'
  ]);
  assert.equal(count(/allerg/gi, textOf(terms)), 2, 'Terms names allergies in this part alone: its heading, and the sentence on what is left out');
});

test('support.html: word for word (the address, seven questions and their answers, for an iPhone and for Android, SITE-23), the one link to Apple, the questions at 20/700', () => {
  const main = /<main class="legal-main legal-questions">([\s\S]*?)<\/main>/.exec(support);
  assert.ok(main, 'the main');
  // inline tags (the two links) drop out without a space, so each line reads as written
  const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const blocks = /<(h1|h2|p)>([\s\S]*?)<\/\1>/g;
  assert.deepEqual([...main[1].matchAll(blocks)].map((m) => [m[1], plain(m[2])]), [
    ['h1', 'Support'],
    ['p', 'Write to us at support.parakeet@gmail.com with a question, a problem or an idea. We read every email.'],
    ['h2', 'How do I cancel?'],
    ['p', 'On iPhone, open Settings, tap your name, then Subscriptions. On Android, open Google Play, tap your picture, then Payments & subscriptions, then Subscriptions. Tap Parakeet and cancel it there. Deleting the app doesn’t cancel a plan. If you don’t want to pay after your free week, cancel at least a day before it ends.'],
    ['h2', 'Can I get a refund?'],
    ['p', 'On iPhone, refunds come from Apple. You can ask for one at reportaproblem.apple.com. On Android, ask Google Play, or write to us.'],
    ['h2', 'How do I get my plan back on a new phone?'],
    ['p', 'Use the same Apple Account or Google account as before. Open Parakeet and tap Restore purchases on the screen with the plans.'],
    ['h2', 'Does my plan work on both an iPhone and an Android phone?'],
    ['p', 'No. A plan works only on the kind of phone you bought it on.'],
    ['h2', 'Where do I type my code?'],
    ['p', 'Open Parakeet and answer its questions. On the screen with the plans, tap View plans. Under the button there, you’ll see “Have a code?” Tap it and type your code.'],
    ['h2', 'Why is my total different at the register?'],
    ['p', 'Every price is an estimate of the regular shelf price, never a sale price, and prices don’t include tax. When you type what you paid, Parakeet remembers it for that item at that store.'],
    ['h2', 'Do I need an account?'],
    ['p', 'No. There’s no account and no sign-in. Your notes, your lists and the prices you type stay on your phone.']
  ]);
  assert.equal(main[1].replace(blocks, '').trim(), '', 'nothing else in the main');
  assert.match(main[1], /<p>Write to us at <a href="mailto:support\.parakeet@gmail\.com">support\.parakeet@gmail\.com<\/a> with /);
  assert.equal(support.split(APPLE_LINK).length, 2, 'the one link to Apple, as written');
  assert.match(support, /<title>Support — Parakeet<\/title>/);
  assert.match(support, /<link rel="stylesheet" href="\/styles\.css">/);
  assert.match(css, /\.legal-main\.legal-questions h2 \{ font-size: 20px; font-weight: 700; line-height: 1\.3; color: var\(--ink\); \}/, 'the questions are the H2 of DESIGN.md §3: 20/700, ink, on both layouts');
  assert.match(css, /\.legal-main h2 \+ p \{ margin-top: 6px; \}/, 'each answer sits close under its question');
  legalHeader(support, 'support');
  pageFooter(support, 'support');
});

// SITE-23: after a yes to trying it early, an address goes on Google Play's list of testers, so a page that says nothing is
// ever shared or sold says that too, and in the same words on each.
test('no page says that nothing is ever shared or sold without the testers\' exception, in the same words on each (SITE-23)', () => {
  const exception = ', with one exception: if you say yes to testing the Android app, your address goes on Google Play’s list of testers.';
  const never = /(?:\b(?:never|not|nothing|nobody|no one)\b|n’t\b)[^.?!:;]*\b(?:shared?|sharing|sell|sold)\b/i;
  const says = textFiles.filter((f) => extname(f) === '.html').flatMap((f) => textOf(readFileSync(f, 'utf8')).split(/(?<=[.?!])\s+/)
    .filter((sentence) => never.test(sentence) && !sentence.endsWith(exception))
    .map((sentence) => `${relative(PUBLIC, f)}: ${sentence}`));
  assert.deepEqual(says, []);
});

// SITE-23: how to cancel, and which kind of phone a plan works on, stand on both pages.
test('Terms and Support: canceling on an iPhone and on Android, and a plan for one kind of phone, in the same words (SITE-23)', () => {
  for (const words of [
    'On iPhone, open Settings, tap your name, then Subscriptions. On Android, open Google Play, tap your picture, then Payments & subscriptions, then Subscriptions.',
    'Deleting the app doesn’t cancel a plan.',
    'A plan works only on the kind of phone you bought it on.'
  ]) {
    assert.ok(textOf(terms).includes(words), `terms: ${words}`);
    assert.ok(textOf(support).includes(words), `support: ${words}`);
  }
});

// About (SITE-24 §5), made by scripts/make-pages.mjs: each fact under a question a person asks, the answer in the first sentence
// under it. The lines marked with the brief's number are its own words; the rest is held to the pages it stands on.
const aboutStores = [.../<div class="stores"[\s\S]*?<ul class="chips">([\s\S]*?)<\/ul>/.exec(index)[1].matchAll(/<li class="chip">([^<]+)<\/li>/g)].map((m) => m[1]);
const ABOUT = [
  ['What is Parakeet?', 'Parakeet: Budget Meal Planner is an iPhone app that plans a week of dinners for your grocery budget, at the store you pick, and adds up one grocery list before you shop.'],   // 1
  ['Are there other apps called Parakeet?', 'Other apps and products are called Parakeet too. This one is the meal planner, on the App Store as Parakeet: Budget Meal Planner.'],   // 2
  ['Who is it for?', 'Parakeet is for people in the United States who want to know what dinner costs before they shop.'],
  ['Where can I get it?', 'Parakeet has been on the App Store since December 20, 2026, for iPhone, in the United States.'],
  ['Is it on Android?', 'Parakeet isn’t on Android yet.', 'Email me when it’s on Android'],   // 12
  ['What does it cost?', 'Yearly is $29.99 a year and starts with a free week for new subscribers. Monthly is $9.99 a month, with no free week. You need one of the two to use the app. Billing is through Apple.'],
  ['Can it plan around my grocery budget?', 'You set what you want to spend for the week, from $40 to $200, or ask for the cheapest week.'],   // 3
  ['How many people does it plan for?', 'It plans dinners for one to six people, on one to seven nights a week. It plans dinners, not breakfast or lunch.'],   // 4
  ['Does it have my store?', `Parakeet estimates prices at ${aboutStores.slice(0, -1).join(', ')} and ${aboutStores.at(-1)}. It isn’t connected to any store, and it isn’t affiliated with or endorsed by any of them.`],
  ['Can it order my groceries?', 'Parakeet doesn’t order groceries or fill a store’s cart, and it doesn’t show sales, coupons or live prices.'],   // 5
  ['How accurate are the prices?', 'Every price is an estimate of the regular shelf price at your store’s chain, for the whole pack you’d actually buy, and never a sale price. It says “est.” beside it until you type what you paid. At some stores we read a few prices and estimate the rest. Your total at the register may come out a little different.'],
  ['Does it remember what I paid?', 'When you type what you paid, Parakeet remembers that price for that item at that store. It stays on your iPhone.'],   // 7
  ['How does the grocery list work?', 'Your list counts whole packs, the way the store sells them, and adds up the total before you shop. Totals don’t include tax.'],   // 6
  ['Does it help me waste less food?', 'We pick dinners that share ingredients, so one bunch of parsley can go into two. If half a bag of spinach is left over, the app shows the day it’s good until. Food can go bad sooner, so check it before you cook. And the app doesn’t plan next week around what’s left yet.',   // 8, and 9 under it: as the home's part on the two says it
    'More about leftovers'],
  ['Can it plan around a diet or an allergy?', 'A week can be vegetarian, vegan or pescatarian. Pick an allergy, like dairy, and dinners with that food are left out. If a label we’ve read says “may contain milk,” dinners with that food are left out too. But brands differ, labels change, and we haven’t read them all. So read every label, every time.',
    'The allergies you can pick are dairy, eggs, gluten, peanuts, tree nuts, soy, sesame, shellfish and fish. Allergic to something else? We can’t leave it out, so read each recipe’s ingredients and swap any dinner that has it.',
    'What we can’t know about allergies'],
  ['How many dinners does it have?', `Parakeet has ${DATA.live.dinners} dinners. Some of them are Chicken Fajitas, Skillet Lasagna and Spinach Quesadillas. Each recipe shows who published it.`],   // 10
  ['Where do the recipes come from?', 'The recipes come from food and health groups. Most link to the original. None will be made by AI. These are some of the groups.', ...SOURCES.map(([name]) => name), 'Being listed here doesn’t mean a group endorses, recommends or approves of Parakeet.'],
  ['Is it a chatbot?', 'There’s no chatbot in Parakeet. The app works out your week on your iPhone, from recipes their publishers wrote.'],   // 11
  ['Does it have an account, ads or tracking?', 'There’s no account and no sign-in, there are no ads, and nothing is used to track you. Your notes, your lists and the prices you type stay on your iPhone. The app does count what people do in it, like how many weeks of dinners get planned, but never with a name. Our privacy page says what it counts.'],
  ['Who makes Parakeet?', 'Parakeet is made by Umytjan Baynazarov.']   // 13
];

test('about.html: word for word, each fact under a person\'s question with its answer first, and the day it last changed at its foot', () => {
  const main = /<main class="legal-main legal-questions">([\s\S]*?)<\/main>/.exec(about);
  assert.ok(main, 'the main');
  const day = /<p class="legal-sign-off">This page last changed on <time datetime="(\d{4}-\d\d-\d\d)"(?: data-stand-in)?>([^<]+)<\/time>\.<\/p>\s*$/.exec(main[1]);   // 14; a day can stand in until the real one is known
  assert.ok(day, 'the day, at the foot');
  assert.equal(day[2], new Date(`${day[1]}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }), 'one day, written twice');
  const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const blocks = [...main[1].slice(0, day.index).matchAll(/<(h1|h2|p|li|button)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => [m[1], plain(m[2])]);
  const [h1, ...rest] = blocks;
  assert.deepEqual(h1, ['h1', 'About Parakeet']);
  const questions = [];
  for (const [tag, words] of rest) tag === 'h2' ? questions.push([words]) : questions.at(-1).push(words);
  assert.deepEqual(questions, ABOUT);
  assert.equal(plain(main[1]), [...blocks.map(([, words]) => words), `This page last changed on ${day[2]}.`].join(' '), 'and nothing else in the main');
  assert.equal(/<meta name="description" content="([^"]*)">/.exec(about)[1], ABOUT[0][1].replace(': Budget Meal Planner', ''), 'its description is its first answer');
  for (const [question] of ABOUT) assert.match(question, /^[A-Z][^?]*\?$/, 'a question, by its mark');
  assert.ok(about === aboutPage(DATA, index, piecesOf(index), { day: day[1], standsIn: day[0].includes(' data-stand-in') }), 'public/about.html: run node scripts/make-pages.mjs again');
  legalHeader(about, 'about', { emailStep: true });
  pageFooter(about, 'about');
});

test('about.html: every other fact stands on another page already, and its links are the App Store\'s, the twelve groups\' and our own', () => {
  const answer = (question) => ABOUT.find(([q]) => q === question)[1];
  const stands = (words, page, name) => { for (const sentence of words) assert.ok(textOf(page).includes(sentence), `${name}: ${sentence}`); };
  assert.equal(aboutStores.length, 13, 'the home\'s thirteen stores');
  const cost = answer('What does it cost?');
  stands([cost], index, 'the plans, as the home says them');
  // Terms has them too, and says in its own words that you pay to use the app, and through whom on each kind of phone: this
  // page and the home speak of the iPhone until Android is out (SITE-23).
  stands(cost.match(/[^.]+(?:\.\d\d[^.]*)?\./g).map((s) => s.trim()).filter((s) => !['You need one of the two to use the app.', 'Billing is through Apple.'].includes(s)), terms, 'the plans, as Terms says them');
  stands(['At some stores we read a few prices and estimate the rest. Your total at the register may come out a little different.', 'for the whole pack you’d actually buy', 'The recipes come from food and health groups', 'None will be made by AI.'], index, 'as the home says it');
  stands(['Every price is an estimate of the regular shelf price', 'There’s no account and no sign-in', 'Your notes, your lists and the prices you type stay on your phone.'], support, 'as Support says it');   // "your phone" there, for both kinds (SITE-23)
  stands(['isn’t affiliated with or endorsed by any'], terms, 'the stores, as Terms says it');
  assert.ok(index.includes(SOURCES_NOTE) && about.includes(SOURCES_NOTE.replace(' class="sources-note"', '')), 'the line under the groups, as the home has it');
  const main = /<main[\s\S]*<\/main>/.exec(about)[0];
  assert.deepEqual(main.match(/<a [^>]*>[^<]*<\/a>/g), [...ABOUT_APP_STORE, '<a href="/#left-over">More about leftovers</a>', '<a href="/allergies">What we can’t know about allergies</a>', ...SOURCES.map((s) => aboutLink(s).replace(/<\/?li>/g, '')), '<a href="/privacy">Our privacy page</a>']);
  assert.equal(count(/<button /g, main), 1, 'one button: the email step for Android');
  assert.ok(main.includes('<button class="alt" type="button" data-tap="android">Email me when it’s on Android</button>'));
});

test('about.html: "AI" once, in the promise; and it never says "only", "the first" or "nobody else"', () => {
  assert.equal(count(/\bAI\b/g, textOf(about)), 1, '"AI" once');
  assert.doesNotMatch(textOf(about), /\bonly\b|\bthe first\b|\b(nobody|no one) else\b|\bno other\b|\bunique\w*|\bunlike\b/i);
  assert.doesNotMatch(about, /'[^"]*<\/(p|h1|h2|li|button)>/, 'no straight apostrophe: the page uses ’');
});

test('styles.css: the legal pages\' words in P-393\'s and P-1440\'s sizes, a 680 column on a computer, the header not sticky there', () => {
  const rule = (src, sel) => {
    const m = new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.+()]/g, '\\$&')} \\{([^}]*)\\}`).exec(src);
    assert.ok(m, `${sel} has a rule`);
    return m[1];
  };
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const wide = /@media \(min-width: 900px\) \{([\s\S]*?)\n\}/.exec(cssNoComments)[1];
  const phone = cssNoComments.slice(0, cssNoComments.indexOf('@media (min-width: 900px)'));
  assert.match(rule(phone, '.legal-main'), /max-width: var\(--col\);[^}]*padding: 24px var\(--gutter\) 0;/, 'the home\'s column, 24 above the title');
  assert.match(rule(phone, '.legal-main h1'), /margin-bottom: 28px;\s*font-size: 40px;\s*font-weight: 700;\s*line-height: 1\.05;\s*letter-spacing: -0\.03em;/, 'the title 40 at 1.05, 28 above the words');
  assert.match(rule(phone, '.legal-main p'), /margin-top: 16px;\s*font-size: 16px;\s*line-height: 24px;\s*color: var\(--ink-70\);/, 'the text 16/24, Terms\' paragraphs 16 apart');
  assert.match(rule(phone, '.legal-main h2'), /margin-top: 28px;\s*font-size: 17px;\s*font-weight: 600;\s*line-height: 22px;\s*color: var\(--ink\);\s*text-wrap: balance;/, 'a heading 17/22 semibold, 28 above it, balanced so no line ends on one word (DESIGN.md §4)');
  assert.doesNotMatch(cssNoComments, /\.legal-main[^{]*h2 \{[^}]*text-wrap: (wrap|pretty|stable)/, 'and nothing undoes it, on Support\'s questions or on a computer');
  assert.match(rule(wide, 'body.legal .top'), /position: static;/, 'the header scrolls away: it holds no Reserve');
  assert.match(rule(wide, '.legal-main'), /max-width: 760px;\s*padding: 24px 40px 0;/, 'a 680 column');
  assert.match(rule(wide, '.legal-main h1'), /font-size: 64px;/, 'the title 64');
  assert.match(rule(wide, '.legal-main p'), /font-size: 17px;\s*line-height: 26px;/, 'the text 17/26');
  assert.match(rule(wide, '.legal-main h2'), /font-size: 19px;\s*line-height: 25px;/, 'a heading 19/25');
});

test('robots.txt keeps crawlers off /admin and /api/ and names the sitemap (SITE-14 §3)', () => {
  const lines = read('robots.txt').trim().split(/\r?\n/).map((l) => l.trim());
  assert.deepEqual(lines, ['User-agent: *', 'Disallow: /admin', 'Disallow: /api/', 'Sitemap: https://tryparakeet.app/sitemap.xml']);
});

test('app.js: the endpoint, the cookie name, the transport, no http literal, no video state, the scroll fade', () => {
  assert.match(app, /ENDPOINT = '\/api\/event'/);
  assert.match(app, /COOKIE = 'pk_v'/);
  for (const s of ['sendBeacon', 'keepalive', 'visibilitychange', 'pagehide', 'pageshow', 'IntersectionObserver', 'visualViewport']) {
    assert.ok(app.includes(s), `app.js uses ${s}`);
  }
  // post() and ask() send every row through request(), with keepalive: true. Apple's badge and "Get it for iPhone" leave
  // the page at once, so where sendBeacon is missing or says no, keepalive is what keeps the app_store row (SITE-16,
  // SITE-18 §3); and it's what sends an address whose page is closed right after Send (SITE-22 §1).
  const body = (name, args) => {
    const found = new RegExp(`function ${name}\\(${args}\\) \\{[\\s\\S]*?\\n  \\}\\n`).exec(app);
    assert.ok(found, `app.js has ${name}()`);
    return found[0];
  };
  const options = /win\.fetch\(ENDPOINT, \{([\s\S]*?)\n {4}\}\)/.exec(body('request', 'body'));
  assert.ok(options, 'request() sends a row with fetch');
  assert.match(options[1], /\n {6}keepalive: true,\n/, 'with keepalive: true');
  assert.match(body('post', 'body, attempt'), /\brequest\(body\)/, 'post() goes through it');
  assert.match(body('ask', 'body, answer'), /\brequest\(body\)/, 'and so does ask()');
  assert.equal(count(/\bfetch\(/g, app), 1, 'no other fetch in the script');
  assert.doesNotMatch(app, /keepalive\s*:\s*false/, 'and app.js never sends keepalive: false');
  assert.doesNotMatch(app, /http/, 'no http literal in app.js');
  assert.doesNotMatch(app, /'answer'/, 'the answer event is gone');
  assert.doesNotMatch(app, /'video'|'blocked'|'playing'/, 'hero B has no clip: no video row, no video state');
  assert.doesNotMatch(app, /via|'seen'|selectedPlan|holdButton|data-plan|'reserve'/, 'no plan, no Hold my spot, no seen and no Reserve: reservations closed on launch day (SITE-16)');
  assert.match(app, /payload\('email', \{ email: v, plan: 'android' \}\)/, 'the email row carries Android\'s plan, the only one left');
  assert.equal(count(/'email'/g, app), 2, 'the email row is made in one place, sendAddress(), which waits for the answer (SITE-22 §1); the other is the field\'s id');
  assert.match(app, /if \(button === 'app_store'\) beacon\('tap', \{ button: button \}\);\s*else send\('tap', \{ button: button \}\);[\s\S]*?openSheet\(\)/, 'every tap is sent once, before its action: an App Store link\'s the way the leave goes, Android\'s with send() (SITE-18 §3)');
  assert.doesNotMatch(app, /preventDefault\(\)[^\n]*\n[^\n]*app_store|app_store[^\n]*preventDefault|location\.(href|assign)|window\.open/, 'the App Store links stay plain links: the script never holds or redirects them');
  assert.match(app, /\.style\.setProperty\('--vvh'/, 'the sheet height follows the visual viewport');
  assert.match(app, /classList\.add\('in'\)/, 'the scroll fade adds .in');
  assert.match(app, /var android = device === 'android';\s*if \(android\) root\.classList\.add\('android'\);/, 'an Android phone gets its words (html.android), set first');
  assert.match(app, /if \(button === 'android'\) openSheet\(\);/, 'Android\'s button opens the sheet on its email step');
  assert.match(app, /showStep\(2\);/, 'the email step, the only one');
  assert.doesNotMatch(css, /data-picked|\.if-(reserve|yearly|monthly|android)|\.plan\b|#hold|\.tick\b/, 'no plan step left in the styles');
});

test('styles.css: the DESIGN.md tokens exactly (§2), no other colour, one gradient (the band) and no glow, svh, the system font stack', () => {
  const tokens = {
    '--sky': '#4FA8E8', '--ink': '#0E1B26', '--cream': '#FBF6EC', '--white': '#FFFFFF', '--sky-soft': '#E3F1FC',
    '--ink-70': 'rgba(14, 27, 38, 0.70)', '--ink-62': 'rgba(14, 27, 38, 0.62)', '--ink-48': 'rgba(14, 27, 38, 0.48)',
    '--ink-22': 'rgba(14, 27, 38, 0.22)', '--ink-10': 'rgba(14, 27, 38, 0.10)'
  };
  const root = /:root\s*\{([^}]*)\}/.exec(css);
  assert.ok(root, ':root block');
  for (const [name, value] of Object.entries(tokens)) {
    const m = new RegExp(`${name}:\\s*([^;]+);`).exec(root[1]);
    assert.ok(m, `${name} is defined`);
    assert.equal(m[1].trim().toUpperCase(), value.toUpperCase(), `${name} is ${value}`);
  }
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const outsideRoot = cssNoComments.replace(/:root\s*\{[^}]*\}/, '');
  const colorDecl = (m) => !/^#(FBF6EC|0E1B26|4FA8E8|FFFFFF|E3F1FC)$/i.test(m);
  assert.deepEqual((cssNoComments.match(/#[0-9a-f]{3,8}\b/gi) || []).filter(colorDecl), [], 'no hex colour outside the four tokens and sky-soft');
  assert.deepEqual(outsideRoot.match(/#[0-9a-f]{3,8}\b/gi) || [], [], 'hex colours live in :root only');
  assert.deepEqual(outsideRoot.match(/rgba?\([^)]*\)/gi) || [], [], 'derived colours live in :root only');
  for (const old of ['--bg', '--bg-2', '--surface', '--sheet', '--fg', '--fg-2', '--fg-3', '--accent', '--accent-ink', '--hairline', '--hair-strong', '--shadow', '--focus']) {
    assert.doesNotMatch(cssNoComments, new RegExp(`${old}\\b(?!-)`), `the old token ${old} is gone`);
  }
  const gradients = cssNoComments.match(/[^{}]*\{[^{}]*gradient\([^}]*\}/g) || [];
  assert.equal(gradients.length, 1, 'one gradient: the final button\'s band (DESIGN.md §2, §5)');
  assert.match(gradients[0], /^\s*\.btn-final\.band::after\s*\{[^}]*background: linear-gradient\(90deg, var\(--cream-0\), var\(--cream-24\), var\(--cream-0\)\);[^}]*animation: band 1\.8s 1s 3 both;/, 'the band: cream at 24% in its middle, three 1.8 s turns from 1 s');
  assert.match(cssNoComments, /@keyframes band \{\s*0% \{ transform: translateX\(-110%\); animation-timing-function: ease-in-out; \}\s*66\.667%, 100% \{ transform: translateX\(330%\); \}/, 'each turn crosses in 1.2 s, then rests 0.6 s');
  assert.match(root[1], /--cream-24:\s*rgba\(251, 246, 236, 0\.24\);/);
  assert.match(root[1], /--cream-0:\s*rgba\(251, 246, 236, 0\);/);
  assert.match(app, /if \(android && !reduced && !\(win\.matchMedia && win\.matchMedia\('\(min-width: 900px\)'\)\.matches\)\)/, 'the band runs only on an Android phone\'s bar, never with Reduce Motion');
  assert.match(css, /html, body \{ background-color: var\(--cream\); \}/, 'the page is cream');
  assert.match(css, /\.btn\s*\{[^}]*background:\s*var\(--sky\)[^}]*color:\s*var\(--ink\)/, 'the button is ink on sky');
  assert.match(css, /100svh/);
  assert.match(css, /-apple-system/);
  assert.doesNotMatch(css, /Inter/);
  assert.match(css, /\.cta\s*\{[^}]*position:\s*fixed[^}]*bottom:\s*0/, 'the bottom bar is pinned to the bottom');
  const unpinned = /@media ([^{]*)\{[^@]*?\.cta \{ position: relative;/.exec(cssNoComments);
  assert.ok(unpinned, 'the bar sits in the page under a media query');
  for (const q of unpinned[1].split(',')) assert.match(q, /max-height: \d+(\.\d+)?px/, `${q.trim()}: only in a window too short for the words, a 200 px phone and the bar`);
  assert.match(unpinned[1], /\(scripting: none\) and \(max-width: 267\.98px\) and \(max-height: 699\.98px\)/, 'with the script off, a window where the H1 takes a third line has its own height');
  assert.match(unpinned[1], /\(scripting: none\) and \(min-width: 278px\) and \(max-width: 289\.98px\) and \(max-height: 649\.98px\)/, 'and one where "Android" takes its own line over the badge (SITE-16)');
  assert.match(cssNoComments, /@media \(max-width: 289\.98px\) \{\s*:root \{ --cta-h: calc\(197px \+ var\(--bar-pb\)\); \}/, 'the bar\'s fallback height counts "Android" on its own line over the badge (SITE-16)');
  assert.match(cssNoComments, /\nhtml\.bar-in-page \.cta \{ position: relative;/, 'or where app.js has measured the page and found the window too short');
  assert.equal(count(/\.cta \{ position: relative;/g, cssNoComments), 3, 'nowhere else: the iPhone\'s heights, Android\'s and the measured one');
  assert.match(app, /root\.classList\.toggle\('bar-in-page', short\)/, 'app.js sets it, and takes it off, as the window changes');
  assert.match(app, /root\.classList\.toggle\('bar-measured', !!bar\)/, 'app.js marks the page measured wherever it measured the bar');
  const byHeight = [...cssNoComments.matchAll(/@media ([^{]*)\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)].filter((m) => /height/.test(m[1]));
  const barHeights = byHeight.filter((m) => /\.cta \{/.test(m[2]));
  assert.equal(barHeights.length, 2, 'two sets of heights for the bar: the iPhone\'s page and Android\'s');
  for (const m of barHeights) {
    for (const sel of [...m[2].matchAll(/([^{}]+)\{/g)].map((x) => x[1].trim())) {
      assert.match(sel, /^html[^ ]*:not\(\.bar-measured\) /, `${sel}: the heights give way once app.js has measured the page, so its measure decides both ways`);
    }
  }
  // and one for the computer's story tile: held at --story-top (88 + 8k, k from 0 at 1024 wide to 1 at 1440)
  // with its floor of 280, it needs a window of 368 + (width - 1024) / 52, drawn in 1 px steps
  const holdHeights = byHeight.filter((m) => !/\.cta \{/.test(m[2]));
  assert.equal(holdHeights.length, 1, 'one more set: a computer window too short to hold the story\'s tile');
  assert.match(cssNoComments, /--k: calc\(\(100vw - 1024px\) \/ 416\);/);
  assert.match(cssNoComments, /--story-top: clamp\(88px, 88px \+ 8 \* var\(--k\), 96px\);/, 'the held tile\'s top: 88 to 96');
  assert.match(cssNoComments, /--story-tile: max\(280px, /, 'the tile\'s floor: 280, its phone at 200');
  const steps = [[900, 367.98], ...Array.from({ length: 8 }, (_, j) => [1024.02 + 52 * j, 368.98 + j])];
  assert.deepEqual(holdHeights[0][1].split(',').map((q) => q.trim()),
    steps.map(([w, h]) => `(min-width: ${+w.toFixed(2)}px) and (max-height: ${+h.toFixed(2)}px)`),
    'from 900 wide, in a window under 280 + 88 + (width - 1024) / 52 px');
  assert.deepEqual([...holdHeights[0][2].matchAll(/([^{}]+)\{([^}]*)\}/g)].map((x) => [x[1].trim(), x[2].replace(/\s+/g, ' ').trim()]), [
    ['.story-pin', 'position: relative; top: auto;'],
    ['.story-step:last-child', 'min-height: var(--step-h);']
  ], 'there the story\'s tile isn\'t held and scrolls with its lines, its fourth step as tall as the others');
  assert.match(app, /200 \+ parseFloat\(tile\.paddingTop\) \+ parseFloat\(tile\.paddingBottom\)/, 'counting a 200 px phone with its tile\'s padding');
  assert.match(css, /--sheet-pad-bottom:[^;]*env\(safe-area-inset-bottom/, 'with the bottom safe-area inset');
  assert.match(css, /\[data-reveal\]\.in\s*\{\s*animation:\s*rise 500ms var\(--curve\) both;/, 'the rise: 500 ms on the standard curve, only once .in is added');
  assert.doesNotMatch(cssNoComments, /\[data-reveal\](?!\.in|\.wait)[^{,]*\{[^}]*opacity:\s*0/, 'the parts are visible at rest');
  assert.match(cssNoComments, /\[data-reveal\]\.wait\s*\{\s*opacity:\s*0;\s*transform:\s*translateY\(14px\);\s*\}/, 'the waiting state is the script\'s .wait');
  assert.doesNotMatch(index, /class="[^"]*\bwait\b/, 'the markup never waits: only app.js adds .wait');
  assert.match(app, /classList\.add\('wait'\)/, 'app.js adds the waiting state');
  assert.match(app, /var shownH = windowH - pinnedBarH\(\);\s*for \([^)]*\) \{\s*if \(reveals\[rv\]\.getBoundingClientRect\(\)\.top > shownH\)/, 'only to a part whose top is out of sight at load: below the window, or under the pinned bar');
  assert.match(app, /threshold: 0\.12/, 'it rises once 12% of it shows, as the boards do it');
  // the story's focus line (SITE-04 §6.3, §6.9 #3): a computer's is the window's middle; a phone's is halfway
  // between the held tile's bottom and the bar's top, worked out from the page's boxes
  const focusBlock = /\/\* -+ the story's focus -+[\s\S]*?\n  \} \} catch \(e\) \{\}\n/.exec(app);
  assert.ok(focusBlock, 'app.js has the story\'s focus');
  const focus = focusBlock[0].replace(/\/\*[\s\S]*?\*\//g, '').replace(/[ \t]*\/\/[^\n]*/g, '');   // its code, without the comments
  assert.match(focus, /if \(wide && wide\.matches\) return '-50%';/, 'on a computer, the window\'s middle');
  assert.match(focus, /if \(pinStyle && \/sticky\/\.test\(pinStyle\.position\)\) \{\s*tileEnd = \(parseFloat\(pinStyle\.top\) \|\| 0\) \+ storyTile\.offsetTop \+ storyTile\.getBoundingClientRect\(\)\.height;/,
    'on a phone, the held tile\'s bottom: the pin\'s sticky top, the tile\'s place in the pin as laid out (not as its rise moves it) and its height');
  assert.match(focus, /var tileEnd = 0;/, 'or the window\'s top where the tile isn\'t held');
  assert.match(focus, /var barTop = windowH;\s*if \(cta && cta\.offsetHeight && win\.getComputedStyle\(cta\)\.position === 'fixed'\) barTop = cta\.getBoundingClientRect\(\)\.top;/,
    'and the bar\'s top where it is pinned, or the window\'s bottom where it sits in the page');
  assert.match(focus, /return -Math\.round\(\(windowH - \(tileEnd \+ barTop\) \/ 2\) \* 100\) \/ 100;/, 'halfway between them, as a bottom margin in px');
  assert.match(focus, /rootMargin: '100000px 0px ' \+ \(typeof margin === 'number' \? margin \+ 'px' : margin\) \+ ' 0px'/, 'the observer\'s root runs from far above the window down to the focus line');
  assert.equal(count(/new IntersectionObserver\(/g, focus), 1, 'one observer for the story');
  assert.match(focus, /Math\.abs\(margin - storyMargin\) < 0\.5\)\)\) return;\s*storyMargin = margin;\s*if \(storyObs\) storyObs\.disconnect\(\);\s*crossed = \[\];/,
    'built again only where the line has moved half a pixel or more, the old one disconnected first, so one is live');
  assert.match(focus, /if \(!storyRaf\) storyRaf = win\.requestAnimationFrame\(watchStory\);/, 'a frame later, once however many asked');
  for (const [hook, what] of [
    [/barPlaced = queueStory;/, 'as the bar is placed'],
    [/win\.addEventListener\('resize', queueStory\);/, 'on a resize'],
    [/win\.addEventListener\('load', queueStory\);/, 'at load'],
    [/wide\.addEventListener\('change', queueStory\);\s*else if \(wide && wide\.addListener\) wide\.addListener\(queueStory\);/, 'as the window crosses 900 wide'],
    [/new win\.ResizeObserver\(queueStory\)\.observe\(storyTile\)/, 'as the tile changes size']
  ]) assert.match(focus, hook, `the focus line is worked out again ${what}`);
  assert.match(app, /root\.classList\.toggle\('bar-measured', !!bar\);[^\n]*\n\s*if \(barPlaced\) barPlaced\(\);/, 'placeBar tells the story when it has placed the bar');
  assert.doesNotMatch(app, /-34%|0\.66|\b66%/, 'nothing left of the old focus line at 66% of the window');
  assert.equal(count(/new IntersectionObserver\(/g, app), 2, 'one observer each: the rise, the story (seen went with the plan step, SITE-16)');
  assert.doesNotMatch(focus, /scroll/, 'the story\'s focus listens to no scroll');
  assert.deepEqual([...app.matchAll(/([\w.]+)\.addEventListener\(\s*['"]scroll['"]/g)].map((m) => m[1]), ['win.visualViewport'],
    'no scroll listener on the page: the one there is is the visual viewport\'s, which fits the open sheet to a keyboard or a pinch zoom');
  assert.doesNotMatch(app, /\bonscroll\b/, 'nor an onscroll');
  // the phone's story tile: the boards' 404, shorter only where a whole story line wouldn't fit above the bar
  assert.match(cssNoComments, /\n\.story-tile \{[^}]*height: clamp\(244px, var\(--window-h\) - var\(--cta-h\) - 98px, 404px\);/,
    'the phone\'s tile: the window less the bar less 98 (a whole story line with air), from 244 to the boards\' 404');
  assert.doesNotMatch(cssNoComments, /\.story-tile \{[^}]*(0\.66|66svh)/, 'no term left from the old focus line at 66% of the window');
  assert.match(css, /\.story\.focus \.story-line\s*\{\s*opacity:\s*0\.62;\s*\}/, 'the lines out of focus are ink at 62%');
  assert.match(cssNoComments, /\n\.story-line \{[^}]*text-wrap: balance;/, 'the story\'s lines are headlines, balanced so no line ends on one word (DESIGN.md §4), on both layouts');
  assert.doesNotMatch(cssNoComments, /\.story-line \{[^}]*text-wrap: (wrap|pretty|stable)/, 'and nothing undoes it');
  assert.match(cssNoComments, /\.sheet \{[^}]*transform: translateY\(100%\);\s*transition: transform 320ms var\(--curve\);/, 'the phone\'s sheet rises, and slides down, in 320 ms');
  assert.match(cssNoComments, /\.sheet-backdrop \{[^}]*opacity: 0;\s*transition: opacity 200ms linear;/, 'the dim fades out in 200 ms');
  assert.match(cssNoComments, /\.sheet-root\.open \.sheet-backdrop \{\s*opacity: 1;/, 'and fades in as the sheet opens');
  assert.match(cssNoComments, /transform: translateY\(12px\);\s*opacity: 0;\s*transition: transform 240ms var\(--curve\), opacity 240ms var\(--curve\);/, 'the computer\'s dialog rises 12 px as it fades in, and drops as it fades out, in 240 ms');
  assert.match(cssNoComments, /@keyframes step-in \{\s*from \{ opacity: 0; transform: translateY\(4px\); \}/, 'the done line rises 4 px as it fades in');
  assert.match(cssNoComments, /\.step\.step-in \{ animation: step-in 200ms var\(--curve\) both; \}/, 'in 200 ms');
  assert.match(app, /showStep\(3, true\)/, 'a good address moves on to the done line');
  assert.doesNotMatch(cssNoComments + app, /tick-pop|popTick|step-out/, 'the plan rows\' tick and the step that left went with the plan step (SITE-16)');
  assert.match(css, /@keyframes rise\s*\{\s*from\s*\{\s*opacity:\s*0;\s*transform:\s*translateY\(14px\)/);
  for (const n of [1, 2, 3]) {
    assert.match(css, new RegExp(`\\.answer-${n}\\s*\\{\\s*animation:\\s*answer-${n} 5\\.8s ease-in-out 0\\.3s both;`), `answer ${n}: the one 5.8 s pass from 0.3 s, as the boards run it`);
  }
  assert.match(css, /@keyframes answer-3\s*\{\s*0%, 93\.1%\s*\{\s*opacity:\s*0;\s*\}\s*100%\s*\{\s*opacity:\s*1;\s*\}/, 'the last answer fades in at the end and stays');
  assert.match(css, /\.first-words\s*\{\s*animation:\s*first-in 600ms var\(--curve\) both;/, 'at load the words rise 16 px and fade in');
  assert.match(css, /@media \(min-width: 900px\) \{[^@]*\.first-words\s*\{\s*animation-name:\s*first-rise;\s*\}\s*\.first-words > :not\(\.first-row\)\s*\{\s*animation:\s*first-fade 600ms var\(--curve\) both;/, 'on a computer the white tile only rises, its words fade in, and the row with Apple\'s badge only rises (SITE-16)');
  assert.match(css, /@keyframes first-fade\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*to\s*\{\s*opacity:\s*1;\s*\}\s*\}/, 'the words\' fade, apart from their rise');
  assert.match(css, /\.first-tile\s*\{\s*animation:\s*first-rise 600ms var\(--curve\) 100ms both;/, 'the phone\'s tile rises 100 ms later');
  assert.match(css, /@keyframes first-rise\s*\{\s*from\s*\{\s*transform:\s*translateY\(16px\);\s*\}\s*to\s*\{\s*transform:\s*none;\s*\}\s*\}/, 'the phone\'s tile only rises: the bezel never fades');
  assert.match(css, /--curve:\s*cubic-bezier\(0\.22, 1, 0\.36, 1\);/, 'the standard curve');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.answer-1, \.answer-2, \.answer-3\s*\{\s*animation:\s*none;/, 'reduced motion: the answers do not move');
  assert.doesNotMatch(cssNoComments, /box-shadow:\s*0\s+\d+px\s+\d+px/, 'flat: no drop shadow');
});

// Splits a CSS value at its top-level commas (not those inside var(), cubic-bezier() and the like).
function splitTop(value) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth += 1;
    else if (value[i] === ')') depth -= 1;
    else if (value[i] === ',' && depth === 0) {
      parts.push(value.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(value.slice(from).trim());
  return parts;
}

// A browser without :has() (an Android phone's from before 2022) drops the whole rule it stands in, whatever else is in its list.
test('styles.css: Send\'s look while it waits, and when it\'s done, has a rule without :has()', () => {
  const [, list, look] = /([^{}]*\.btn\[aria-disabled="true"\][^{}]*)\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  assert.deepEqual(list.split(',').map((s) => s.trim()), ['.btn[disabled]', '.btn[aria-disabled="true"]']);
  assert.match(look, /background: var\(--ink-10\);\s*color: var\(--ink-48\);/);
});

test('styles.css and app.js: only transform and opacity move (SITE-04 §6.3, DESIGN.md §6)', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const MOVES = new Set(['opacity', 'transform']);

  // every @keyframes animates transform or opacity; a frame may also set its own timing function
  const keyframes = [...cssNoComments.matchAll(/@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)];
  assert.ok(keyframes.length > 0, 'the page has keyframes');
  assert.equal(keyframes.length, count(/@(?:-webkit-)?keyframes\b/g, cssNoComments), 'every @keyframes read whole');
  for (const [, name, body] of keyframes) {
    const props = [...body.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
    assert.ok(props.length > 0, `@keyframes ${name} sets something`);
    for (const p of props) {
      assert.ok(MOVES.has(p) || p === 'animation-timing-function', `@keyframes ${name}: ${p} moves; only transform and opacity may`);
    }
  }

  // every transition names transform or opacity (never all, never a bare duration), or is none
  const transitions = [...cssNoComments.matchAll(/(?:^|[;{\s])((?:-webkit-)?transition(?:-property)?)\s*:\s*([^;}]*)/g)];
  assert.ok(transitions.length > 0, 'the page has transitions');
  for (const [, prop, value] of transitions) {
    if (value.trim() === 'none') continue;
    for (const item of splitTop(value)) {
      const name = item.split(/\s+/)[0];
      assert.ok(MOVES.has(name), `${prop}: ${value.trim()}: ${name} moves; only transform and opacity may`);
    }
  }

  // and the script moves nothing by itself: no Web Animations, no transition or animation set inline
  assert.doesNotMatch(app, /\.animate\(/, 'app.js starts no Web Animation');
  assert.doesNotMatch(app, /\.style\.(?:webkit)?(?:transition|animation)\b|setProperty\(\s*['"](?:-webkit-)?(?:transition|animation)/i, 'app.js sets no transition or animation inline');
});

// The questions above the footer (SITE-04 §6.10, eight since SITE-31; DESIGN.md §4, §6 and §8): Umyt's words, word for word, the
// iPhone's and Android's split by for-reserve and for-android, the browser's own details and summary with
// nothing that moves, and the computer header's FAQ link, which jumps at once and isn't counted.
// The questions from launch day (SITE-16 §2, §2b): "When does Parakeet launch?" and "Do you charge anything
// today?" went; the cost and cancelling are in the Terms' words; the email answer is Android's on every device;
// "Is it on Android?" ends with the two free weeks. SITE-23: the email answer says where a tester's address goes.
const FAQ_IPHONE = [
  ['What does it cost?', 'Yearly is $29.99 a year and starts with a free week for new subscribers. Monthly is $9.99 a month, with no free week. You need one of the two to use the app. Billing is through Apple.'],
  ['How do I cancel?', 'Cancel in your iPhone’s Settings, at least a day before your free week ends. The app reminds you 2 days before, if you turn on its reminders.'],
  ['Does it fit my family?', 'You pick your budget, how many people and which nights. You can keep every dinner kid-friendly, and make some nights vegetarian.'],
  ['Can it skip foods I don’t eat?', 'Yes. Pick your diet and the foods you skip, like pork, mushrooms or cilantro, and we leave out the dinners that don’t fit. It also plans around what you cook with, whether that’s an oven, a slow cooker or an air fryer. Is it an allergy? Read the part on food allergies.'],
  ['Can it remind me?', 'Yes, if you turn reminders on. It can remind you about tonight’s dinner, planning next week, typing what you paid, and what’s left after your dinners.'],
  ['Do I need an account?', 'No. There’s nothing to sign up for. Your notes, your lists and the prices you type stay on your phone.'],
  ['Is it on Android?', 'Parakeet is iPhone only for now. We plan to bring it to Android. Tap “Android” and we’ll tell you when it’s there, with 2 free weeks.'],
  ['What do you do with my email?', 'We’ll email you when it’s on Android, and maybe once before, to ask if you’d like to try it early, and never for anything else. We never sell or share it, with one exception: if you say yes to testing the Android app, your address goes on Google Play’s list of testers. We delete it 90 days after Parakeet is on Android.']
];
const FAQ_ANDROID = {
  6: 'Parakeet is iPhone only for now. We plan to bring it to Android. Tap “Email me when it’s on Android” and we’ll tell you when it’s there, with 2 free weeks.'
};
const FAQ_RESERVE_ONLY = [0, 1];   // the cost, cancelling: hidden on an Android phone
const WHOLE = /<span class="whole">([^<]*)<\/span>/g;
// SITE-31 took the question on leftovers away, and put this link in "Can it skip foods I don't eat?".
const FAQ_ALLERGIES = 'Read the part on <a href="#food-allergies">food allergies</a>.';

test('Recipes from (SITE-10 §2.3): after Prices and Recipes and before the questions, its label, then the twelve sources in order, each a link to its site in a new tab, with no image and no count, then the line that a name there is no endorsement (SITE-13)', () => {
  const m = /<div class="facts" data-reveal>[\s\S]*?<\/div>\s*<\/div>\s*<div class="sources" data-reveal>([\s\S]*?)<\/div>\s*<section class="faq" id="faq"/.exec(index);
  assert.ok(m, 'the tile, right after Prices and Recipes and before the questions');
  const tile = m[1];
  assert.match(tile, /^\s*<h2 class="label">Recipes from<\/h2>\s*<ul class="chips">/, 'its label, then the chips');
  const links = [...tile.matchAll(/<li><a ([^>]*)>([^<]*)<\/a><\/li>/g)];
  assert.deepEqual(links.map((l) => textOf(l[2])), SOURCES.map(([name]) => name), 'the twelve names, in order');
  assert.deepEqual(links.map((l) => (/href="([^"]*)"/.exec(l[1]) || [])[1]), SOURCES.map(([, url]) => url), 'each one\'s link, in order');
  for (const l of links) {
    assert.match(l[1], /\brel="noopener"/, `${l[2]}: rel="noopener"`);
    assert.match(l[1], /\btarget="_blank"/, `${l[2]}: a new tab`);
    assert.match(l[1], /^class="chip" /, `${l[2]}: a chip`);
    assert.doesNotMatch(l[1], /data-tap/, `${l[2]}: never counted`);
  }
  assert.equal(tile.replace(/<h2 class="label">Recipes from<\/h2>/, '').replace(/<ul class="chips">/, '').replace(/<\/ul>/, '').replace(SOURCES_NOTE, '').replace(/<li><a [^>]*>[^<]*<\/a><\/li>/g, '').trim(), '', 'nothing else in the tile');
  assert.equal(tile, `\n    <h2 class="label">Recipes from</h2>\n    <ul class="chips">${SOURCES.map(sourceLink).join('')}</ul>\n    ${SOURCES_NOTE}\n  `, 'the markup, exactly');
  assert.doesNotMatch(tile, /<(img|svg|picture|video|use)\b|url\(|background-image/i, 'no image in the tile: names only, never a logo');
  assert.equal(count(/class="sources"/g, index), 1, 'one tile, on a phone and a computer');
});

test('index.html: the questions, word for word, between Prices and Recipes and the footer', () => {
  const start = index.indexOf('<section class="faq" id="faq" aria-labelledby="faq-title" data-reveal>');
  assert.ok(start > index.indexOf('<div class="facts" data-reveal>'), 'the questions come after Prices and Recipes');
  const end = index.indexOf('</section>', start);
  assert.ok(end > start && end < index.indexOf('</main>') && end < index.indexOf('<footer'), 'and before the footer, inside the page\'s main');
  const faq = index.slice(start, end);
  assert.match(faq, /^<section[^>]*>\s*<h2 class="label" id="faq-title">Questions<\/h2>\s*<div class="faq-list">/, 'labeled Questions, as the other tiles are labeled');

  const plus = '<svg class="faq-plus" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"><path d="M5 12h14"/><path class="faq-v" d="M12 5v14"/></svg>';
  const details = [...faq.matchAll(/<details([^>]*)>([\s\S]*?)<\/details>/g)];
  assert.equal(details.length, 8, 'eight questions');
  details.forEach(([, attrs, inner], i) => {
    const [question, answer] = FAQ_IPHONE[i];
    assert.equal(attrs, FAQ_RESERVE_ONLY.includes(i) ? ' class="for-reserve"' : '', `${question}: ${FAQ_RESERVE_ONLY.includes(i) ? 'hidden on Android' : 'on every phone'}; it starts closed, and any number can be open (no open, no name)`);
    assert.ok(inner.includes(`<summary><span class="faq-q">${question}</span>${plus}</summary>`), `${question}: the summary holds the question and the plus, hidden from VoiceOver`);
    const ps = [...inner.replace(WHOLE, '$1').replace(FAQ_ALLERGIES, 'Read the part on food allergies.').matchAll(/<p( class="[^"]+")?>([^<]*)<\/p>/g)].map((m) => [m[1] || '', m[2]]);
    if (i in FAQ_ANDROID) {
      assert.deepEqual(ps, [[' class="for-reserve"', answer], [' class="for-android"', FAQ_ANDROID[i]]], `${question}: the iPhone's answer, then Android's`);
    } else {
      assert.deepEqual(ps, [['', answer]], `${question}: its answer`);
    }
  });
  assert.deepEqual([...faq.matchAll(WHOLE)].map((m) => m[1]), ['its reminders.', 'nights vegetarian.'], 'the last words that stay together, where the last is a long one');
  assert.equal(count(/<a\b/g, faq), 1, 'one link in the answers');
  assert.ok(faq.includes(`${FAQ_ALLERGIES}</p>`), 'it opens the part on food allergies (more-questions.test.mjs)');
  assert.equal(count(/<details\b/g, index), 8 + 1 + 14, 'no other details on the page but the card under the pair and its fourteen questions (SITE-31)');
  for (const gone of ['When does Parakeet launch?', 'Do you charge anything today?', 'What does it cost after that?']) assert.ok(!faq.includes(gone), `no longer asked: ${gone}`);
});

test('the questions: nothing moves, and the header\'s FAQ jumps at once and isn\'t counted', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...cssNoComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const faqRules = rules.filter((r) => /\.faq|\.ask|details|summary/.test(r.sel));
  assert.ok(faqRules.length >= 10, 'the questions\' rules');
  for (const r of faqRules) assert.doesNotMatch(r.body, /\b(transition|animation)\b/, `${r.sel}: no transition or animation`);
  assert.doesNotMatch(cssNoComments, /interpolate-size|::details-content/, 'no opening animation');
  assert.doesNotMatch(cssNoComments, /(?<![\w-])scroll-behavior/, 'no smooth scrolling: the FAQ link jumps (the sheet\'s overscroll-behavior is another thing)');
  assert.doesNotMatch(app, /scroll-?behavior|behavior:\s*['"]smooth/i, 'app.js scrolls nothing smoothly');
  // but for the card under the pair: the addresses that lead there open it (SITE-31; more-questions.test.mjs)
  const ours = /\n {2}\/\* -+ the addresses that open the card under the pair[\s\S]*?(?=\n {2}\/\* -+ sheet -+ \*\/)/;
  assert.match(app, ours);
  assert.doesNotMatch(app.replace(ours, ''), /\bfaq\b|<details|\bdetails\b|summary/i, 'app.js leaves the questions to the browser');

  const body = (sel) => rules.filter((r) => r.sel === sel).map((r) => r.body).join(';');
  assert.match(body('.faq summary'), /list-style: none;/, 'the summary has no marker');
  assert.match(body('.faq summary::-webkit-details-marker'), /display: none;/, 'nor Safari\'s');
  assert.match(body('.faq summary'), /min-height: 56px;/, 'a phone\'s rows are 56 tall');
  assert.match(body('.faq-q'), /text-wrap: balance;/, 'a question never ends on one word');
  assert.match(body('.faq details[open] .faq-v'), /opacity: 0;/, 'open, the plus is a minus');
  assert.match(body('.faq-plus path'), /stroke-width: 1\.8px;[\s\S]*vector-effect: non-scaling-stroke;/, 'the plus in the 1.8 px line of the sheet\'s X');
  assert.match(cssNoComments, /--faq-line: clamp\(1\.8px, 1\.8px \+ 0\.2 \* var\(--k\), 2px\);/, '2 px at 28');
  assert.match(cssNoComments, /\.faq \{[^}]*scroll-margin-top: calc\(var\(--top-h\) \+ env\(safe-area-inset-top, 0px\) \+ 16px\);/, 'the link lands the questions 16 px under the sticky header');

  assert.equal(count(/href="#faq"/g, index), 1, 'one link to the questions');
  assert.match(index, /<a class="top-link" href="#faq">FAQ<\/a>/, 'the header\'s FAQ, not counted (no data-tap)');
  assert.match(body('.top-link'), /height: 44px;/, 'its target is 44 px tall');
  assert.match(cssNoComments, /\.top-link, \.top-alt, \.top-btn, \.first-row, \.first-btn, \.first-note, \.first-stores \{ display: none; \}/, 'a phone\'s header has no FAQ, Android or Reserve');
  for (const page of [privacy, terms, support]) assert.doesNotMatch(page, /#faq|top-link/, 'the legal pages\' header has no FAQ');
});

// SITE-06: the swap sentence follows its line's focus in the same 200 ms, ink-70 in focus and ink-62 out of it.
// Only opacity moves (DESIGN.md §6), so out of focus it is ink-70 at 0.62 / 0.70, which on the cream is ink-62.
test('the swap sentence: ink-70, and ink-62 out of focus by opacity alone, in the story line\'s 200 ms', () => {
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...cssNoComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const rule = (sel) => rules.filter((r) => r.sel === sel).map((r) => r.body).join(';');
  assert.match(rule('.story-sub'), /color: var\(--ink-70\);[\s\S]*transition: opacity 200ms ease-out;/);
  assert.match(rule('.story-line'), /transition: opacity 200ms ease-out;/, 'the line\'s own 200 ms');
  const out = Number(/opacity: ([\d.]+);/.exec(rule('.story.focus .story-sub'))[1]);
  assert.ok(Math.abs(0.70 * out - 0.62) < 1e-5, `ink-70 at ${out} is ink-62`);
  assert.match(rule('.story.focus .story-line.on + .story-sub'), /opacity: 1;/, 'in focus, ink-70');
  assert.match(cssNoComments, /\.story-line, \.story-sub, \.story \.shot \{ transition: none; \}/, 'Reduce Motion: at once');
});
