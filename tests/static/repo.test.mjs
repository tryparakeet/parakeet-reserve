// The repo as a whole: package.json (one dependency, three pinned devDependencies, the scripts), the identity
// scrub over everything that ships, event.mjs's constants and exports, the cookie name agreeing across the
// function, the client and the privacy page, .gitignore; the functions folder; beacon.mjs's exports, limits and
// allowlist against parakeet-app's docs/BEACON.md §3, and the request headers it may read; the schedules of
// beacon-prune.mjs and event-prune.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative } from 'node:path';
import * as mod from '../../netlify/functions/event.mjs';
import * as beacon from '../../netlify/functions/beacon.mjs';
import * as beaconDelete from '../../netlify/functions/beacon-delete.mjs';
import * as beaconOurs from '../../netlify/functions/beacon-ours.mjs';
import * as beaconPrune from '../../netlify/functions/beacon-prune.mjs';
import * as eventPrune from '../../netlify/functions/event-prune.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (f) => relative(ROOT, f);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const eventSrc = readFileSync(join(ROOT, 'netlify', 'functions', 'event.mjs'), 'utf8');
const appSrc = readFileSync(join(ROOT, 'public', 'app.js'), 'utf8');
const privacySrc = readFileSync(join(ROOT, 'public', 'privacy.html'), 'utf8');

test('package.json: name, one dependency, the pictures\' letters, jsqr and playwright pinned exactly, the scripts, engines', () => {
  assert.equal(pkg.name, 'parakeet-reserve');
  assert.equal(pkg.private, true);
  assert.deepEqual(Object.keys(pkg.dependencies || {}), ['@netlify/blobs']);
  assert.match(pkg.dependencies['@netlify/blobs'], /^\^?11\./);
  assert.deepEqual(pkg.devDependencies, { '@fontsource/outfit': '6.0.0', jsqr: '1.4.0', playwright: '1.56.1' }, 'each at one exact version, for the scripts and the tests alone');
  for (const s of ['test', 'test:e2e', 'check', 'serve']) assert.ok(pkg.scripts && pkg.scripts[s], `script ${s}`);
  assert.match(pkg.scripts.test, /node --test/);
  assert.match(pkg.scripts.test, /tests\/unit/);
  assert.match(pkg.scripts.test, /tests\/static/);
  assert.doesNotMatch(pkg.scripts.test, /e2e/, 'npm test never starts a browser');
  assert.equal(pkg.scripts['test:e2e'], 'playwright test');
  assert.equal(pkg.scripts.serve, 'node scripts/serve.mjs');
  assert.ok(pkg.engines && pkg.engines.node, 'engines.node');
  assert.ok(!pkg.scripts.postinstall && !pkg.scripts.prepare, 'no install hooks');
});

test('identity scrub: nothing of Restline ships', () => {
  const targets = [...walk(join(ROOT, 'public')), ...walk(join(ROOT, 'netlify')), join(ROOT, 'netlify.toml'), join(ROOT, 'package.json')];
  const banned = ['restline', 'Restline', 'RESTLINE', 'rl_v', 'hello@', 'E0252B', 'e0252b', 'inter.woff2', '"Inter"', 'Inter Fallback', 'restline-summary.csv', 'restline-raw-', 'restline-emails.csv'];
  for (const f of targets) {
    const src = readFileSync(f).toString('latin1'); // binaries too: media and icons carry metadata
    for (const b of banned) assert.ok(!src.includes(b), `${rel(f)} contains ${JSON.stringify(b)}`);
  }
  for (const f of [join(ROOT, 'playwright.config.mjs'), join(ROOT, 'scripts', 'serve.mjs'), join(ROOT, '.gitignore')]) {
    if (!existsSync(f)) continue;
    const src = readFileSync(f, 'utf8');
    for (const b of ['rl_v', 'hello@', 'E0252B']) assert.ok(!src.includes(b), `${rel(f)} contains ${JSON.stringify(b)}`);
  }
});

test('event.mjs: GATE_START literal, SITE_ORIGINS of .netlify.app origins only, the CSV filenames', () => {
  assert.match(eventSrc, /export const GATE_START = Date\.parse\('2026-10-24T05:00:00\.000Z'\);/);
  assert.equal(mod.GATE_START, Date.parse('2026-10-24T05:00:00.000Z'));
  const origins = /const SITE_ORIGINS = \[([^\]]*)\];/.exec(eventSrc);
  assert.ok(origins, 'SITE_ORIGINS literal');
  const list = [...origins[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  assert.ok(list.length >= 1, 'at least one origin');
  for (const o of list) assert.match(o, /^https:\/\/[a-z0-9-]+\.netlify\.app$/, `${o} is a .netlify.app origin`);
  assert.ok(list.includes('https://tryparakeet.netlify.app'), 'the site origin');
  assert.ok(eventSrc.includes("'parakeet-summary.csv'"));
  assert.ok(eventSrc.includes('`parakeet-raw-${only}.csv`'));
  assert.ok(eventSrc.includes("'parakeet-emails.csv'"));
});

test('event.mjs: the exact allowlists and version', () => {
  assert.deepEqual([...mod.EVENTS].sort(), ['email', 'leave', 'pageview', 'seen', 'tap', 'video']);
  assert.deepEqual([...mod.BUTTONS].sort(), ['android', 'app_store', 'plan_monthly', 'plan_yearly', 'play', 'print', 'reserve', 'send']);
  assert.deepEqual([...mod.PLANS].sort(), ['android', 'monthly', 'yearly']);
  assert.equal(mod.SUMMARY_VERSION, 11);
  assert.doesNotMatch(eventSrc, /'answer'/, 'the answer event is gone');
  for (const b of mod.BUTTONS) {
    assert.ok(mod.VID_SETS.includes(b), `VID_SETS has ${b}`);
    assert.ok(mod.COUNTERS.includes('n_tap_' + b), `COUNTERS has n_tap_${b}`);
  }
});

test('event.mjs exports: createHandler, a default handler, the pure functions; never handler', () => {
  assert.match(eventSrc, /^export function createHandler\(/m);
  assert.match(eventSrc, /^export default createHandler\(\);/m);
  assert.doesNotMatch(eventSrc, /^export (const|function|async function) handler\b/m, 'no named handler export');
  assert.doesNotMatch(eventSrc, /^export \{[^}]*\bhandler\b/m, 'no named handler export');
  assert.equal(typeof mod.default, 'function');
  assert.equal(typeof mod.createHandler, 'function');
  for (const name of ['flagOf', 'isBotPageview', 'newSummary', 'newBucket', 'addRow', 'mergeSummary', 'resolveVisitors', 'finalizeDay', 'finalizeBucket', 'summaryRows']) {
    assert.equal(typeof mod[name], 'function', `export ${name}`);
  }
  for (const name of ['EVENTS', 'BUTTONS', 'PLANS', 'VID_SETS', 'GATE_START', 'SUMMARY_VERSION', 'BOT_UA', 'APP_LABEL_UA', 'RAW_COLUMNS', 'EMAIL_COLUMNS', 'SUMMARY_COLUMNS']) {
    assert.ok(name in mod, `export ${name}`);
  }
  assert.ok(!('handler' in mod), 'no handler export');
});

test('the cookie name agrees across event.mjs, app.js and privacy.html', () => {
  const fn = /'Set-Cookie': `([a-z_]+)=\$\{vid\}; Max-Age=\$\{COOKIE_MAX_AGE\}; Path=\/; SameSite=Lax; Secure`/.exec(eventSrc);
  assert.ok(fn, 'the function sets the cookie');
  const client = /var COOKIE = '([a-z_]+)';/.exec(appSrc);
  assert.ok(client, 'the client names its cookie');
  assert.equal(fn[1], 'pk_v');
  assert.equal(client[1], fn[1]);
  assert.ok(privacySrc.includes(fn[1]), 'privacy.html names the cookie');
  assert.match(eventSrc, /const COOKIE_MAX_AGE = 90 \* 24 \* 60 \* 60;/);
  assert.match(appSrc, /90 \* 24 \* 60 \* 60/);
});

test('.gitignore keeps node_modules, test output and env files out', () => {
  const lines = readFileSync(join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim());
  for (const entry of ['node_modules/', '.netlify/', 'test-results/', 'playwright-report/', '.env']) assert.ok(lines.includes(entry), `.gitignore has ${entry}`);
});

test('netlify/functions holds the eight functions and the ZIP3 table, nothing else Netlify would deploy as one', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'netlify', 'functions')).sort(), ['beacon-admin.mjs', 'beacon-delete.mjs', 'beacon-ours.mjs', 'beacon-prune.mjs', 'beacon.mjs', 'event-admin.mjs', 'event-prune.mjs', 'event.mjs', 'zip3-states.json']);
});

// Netlify reads each function's config from its source when it builds. A function with a `path` answers there and nowhere
// else, and the Free plan takes two limits, so each is on a function with one path (SITE-22 §7).
test('the functions\' addresses and schedules, and the two limits: 120 requests a minute from one address on /api/event and on /beacon', async () => {
  const limit = { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] };
  const want = {
    'beacon-admin.mjs': { path: '/admin/app' },
    'beacon-delete.mjs': undefined,
    'beacon-ours.mjs': { path: '/admin/app/ours' },
    'beacon-prune.mjs': { schedule: '@daily' },
    'beacon.mjs': { path: '/beacon', rateLimit: limit },
    'event-admin.mjs': { path: '/admin' },
    'event-prune.mjs': { schedule: '@daily' },
    'event.mjs': { path: '/api/event', rateLimit: limit }
  };
  for (const [file, config] of Object.entries(want)) {
    const src = readFileSync(join(ROOT, 'netlify', 'functions', file), 'utf8');
    assert.deepEqual((await import(`../../netlify/functions/${file}`)).config, config, file);
    const written = /^export const config = (\{[\s\S]*?\});$/m.exec(src);
    if (config) assert.deepEqual(new Function(`'use strict'; return ${written[1]}`)(), config, `${file}: plain values, nothing Netlify would have to run`);
    else assert.equal(written, null);
  }
  assert.ok(appSrc.includes("'/api/event'"), 'the page sends to event.mjs\'s address');
});

test('event-admin.mjs and beacon-admin.mjs are the same handlers at the reads\' addresses, and take nothing in', async () => {
  for (const [file, from, path, body] of [
    ['event-admin.mjs', './event.mjs', '/admin', { event: 'pageview', vid: 'a'.repeat(24) }],
    ['beacon-admin.mjs', './beacon.mjs', '/admin/app', { install: '11111111-2222-4333-8444-555555555555', build: 'release', version: '1.1.1', events: [] }]
  ]) {
    const src = readFileSync(join(ROOT, 'netlify', 'functions', file), 'utf8');
    assert.ok(src.includes(`import { createHandler } from '${from}';\n\nexport default createHandler();\n`), file);
    const { default: handler } = await import(`../../netlify/functions/${file}`);
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await handler(new Request(`https://tryparakeet.app${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
      assert.equal(res.status, 405, `${method} ${path}`);
    }
  }
});

// Netlify's own local server finds a function by its address in capitals too, and nothing says that its limit does.
test('an address in capitals or with a %-code is none of ours: 404, whatever is sent there', async () => {
  for (const file of ['event.mjs', 'event-admin.mjs', 'beacon.mjs', 'beacon-admin.mjs', 'beacon-ours.mjs']) {
    const { default: handler, config } = await import(`../../netlify/functions/${file}`);
    for (const path of [config.path.toUpperCase(), `${config.path.toUpperCase()}/`, config.path.replace('/a', '/A'), config.path.replace(/.$/, (c) => `%${c.charCodeAt(0).toString(16)}`)]) {
      if (path === config.path) continue;
      for (const method of ['POST', 'GET']) {
        const res = await handler(new Request(`https://tryparakeet.app${path}`, { method, body: method === 'POST' ? '{}' : undefined }));
        assert.equal(res.status, 404, `${method} ${path}`);
      }
    }
  }
});

const beaconSrc = readFileSync(join(ROOT, 'netlify', 'functions', 'beacon.mjs'), 'utf8');
const pruneSrc = readFileSync(join(ROOT, 'netlify', 'functions', 'beacon-prune.mjs'), 'utf8');

test('beacon.mjs exports: createHandler, a default handler, prune and the pure functions; never a schedule or handler', () => {
  assert.match(beaconSrc, /^export function createHandler\(/m);
  assert.match(beaconSrc, /^export default createHandler\(\);/m);
  assert.ok(!('schedule' in beacon.config), 'a schedule would take its address away');
  assert.doesNotMatch(beaconSrc, /^export (const|function|async function) handler\b/m, 'no named handler export');
  assert.equal(typeof beacon.default, 'function');
  for (const name of ['createHandler', 'checkNote', 'noteHash', 'rowsOf', 'prune', 'keptFrom', 'stateOfZip3', 'newSummary', 'newFacts', 'addRow', 'mergeSummary', 'finalizeRead', 'numbers']) {
    assert.equal(typeof beacon[name], 'function', `export ${name}`);
  }
  for (const name of ['NOTES', 'VALUES', 'NIGHT_IDS', 'CHAIN_IDS', 'DIET_IDS', 'PLAN_IDS', 'OFFERS', 'KINDS', 'MARKS', 'BUILDS', 'HOWS', 'FIFTY_STATES', 'SUMMARY_VERSION']) {
    assert.ok(name in beacon, `export ${name}`);
  }
  assert.ok(!('handler' in beacon), 'no handler export');
});

test('beacon.mjs: SITE-01\'s limits, the 2 years of BEACON.md §6, and its stores', () => {
  assert.equal(beacon.MAX_BODY, 64 * 1024);
  assert.equal(beacon.MAX_NOTES, 200);
  assert.equal(beacon.DAILY_CAP, 2000);
  assert.equal(beacon.AT_BACK_MS, 90 * 24 * 3600 * 1000);
  assert.equal(beacon.AT_AHEAD_MS, 24 * 3600 * 1000);
  assert.equal(beacon.KEEP_YEARS, 2);
  assert.equal(beacon.CAP_KEEP_DAYS, 2);
  assert.ok(beacon.PRUNE_BUDGET_MS < 30000, 'a scheduled function gets 30 seconds');
  assert.deepEqual([beacon.EVENTS_STORE, beacon.SUMMARIES_STORE, beacon.CAPS_STORE, beacon.OURS_STORE], ['app-events', 'app-summaries', 'app-caps', 'app-ours']);
});

test('beacon.mjs: January\'s version, from which on a code is noted right, and the day the counts of what was dropped begin', () => {
  assert.equal(beacon.JANUARY, '1.2.0');
  assert.equal(beacon.LOST_SINCE, '2027-01-03');
  assert.deepEqual([...beacon.GROUPS], ['real_people', 'people_with_a_code', 'ours', 'before_launch']);
  assert.equal(beacon.SUMMARY_VERSION, 5);
});

// parakeet-app's docs/BEACON.md §3 as of Nov 29 (16573a5; the leftovers notes of ENGINE-15, SITE-05), with see_dish
// (SITE-08), not_listed (Dec 11, SITE-09), shared (SITE-20 §1) and Dec 30's four (59441ad8, SITE-30): each note and its props. A change to the contract comes there first, with Umyt's yes, then here.
const BEACON_MD_3 = {
  open: ['first'],
  onboarding_page: ['page'],
  onboarding_done: ['chain', 'zip3', 'people', 'nights', 'diet', 'budget'],
  week_built: ['week', 'kind', 'nights', 'total', 'budget', 'chain', 'zip3', 'dinners'],
  recipe_opened: ['dinner', 'week'],
  see_dish: ['dinner', 'where'],
  swap: ['week', 'night', 'from', 'to'],
  thumb: ['dinner', 'mark'],
  hide: ['dinner', 'on'],
  cooked: ['dinner', 'week', 'night', 'on'],
  list_opened: ['week'],
  list_tick: ['week'],
  price_typed: ['item', 'chain'],
  grocery_day: ['week', 'how', 'day'],
  kitchen_opened: ['left'],
  left_gone: ['item', 'week', 'days_left', 'days_in'],
  left_expired: ['item', 'week'],
  paywall_seen: ['from'],
  plans_seen: ['from'],
  trial_started: ['plan', 'offer'],
  subscribed: ['plan'],
  restored: ['found'],
  notifications: ['allowed'],
  not_listed: ['screen', 'pick', 'zip3'],
  shared: ['what', 'done'],
  buy_pressed: ['plan'],
  buy_stopped: ['plan', 'how'],
  no_prices: [],
  heard: ['where']
};

// parakeet-app's docs/UI-58-DONT-SEE-YOURS.md, "The store list" (Dec 11): the 101 ids, by its five groups.
const UI_58_STORES = [
  'bakers', 'city_market', 'dillons', 'food_4_less', 'foods_co', 'fred_meyer', 'frys', 'gerbes', 'harris_teeter', 'jay_c', 'king_soopers', 'marianos', 'metro_market', 'pay_less', 'pick_n_save', 'qfc', 'ralphs', 'ruler_foods', 'smiths',
  'acme', 'amigos', 'andronicos', 'balduccis', 'carrs', 'haggen', 'jewel_osco', 'kings', 'market_street', 'pavilions', 'randalls', 'safeway', 'shaws', 'star_market', 'tom_thumb', 'united_supermarkets', 'vons',
  'bjs', 'costco', 'food_lion', 'giant_company', 'giant_food', 'hannaford', 'martins', 'publix', 'sams_club', 'shoprite', 'stop_and_shop', 'winn_dixie',
  'cardenas', 'dollar_general', 'el_super', 'family_dollar', 'fiesta_mart', 'food_bazaar', 'foodmaxx', 'grocery_outlet', 'lidl', 'market_basket', 'northgate', 'save_a_lot', 'smart_and_final', 'vallarta', 'winco',
  'amazon_fresh', 'bashas', 'big_y', 'brookshire_brothers', 'brookshires', 'c_town', 'coborns', 'cub', 'dierbergs', 'fareway', 'festival_foods', 'food_city', 'fresh_market', 'fresh_thyme', 'gelsons', 'giant_eagle', 'h_mart', 'harps', 'homeland', 'iga', 'ingles', 'key_food', 'lowes_foods', 'lucky', 'lunds_byerlys', 'natural_grocers', 'piggly_wiggly', 'price_chopper', 'raleys', 'ranch_99', 'rouses', 'save_mart', 'schnucks', 'stater_bros', 'super_1', 'tops', 'weis', 'woodmans'
];

test('beacon.mjs: the notes and props are exactly BEACON.md §3\'s, with its values, and never a price', () => {
  assert.deepEqual(Object.keys(beacon.NOTES).sort(), Object.keys(BEACON_MD_3).sort());
  for (const [name, props] of Object.entries(BEACON_MD_3)) assert.deepEqual(Object.keys(beacon.NOTES[name]).sort(), [...props].sort(), name);
  assert.deepEqual([...beacon.NIGHT_IDS], ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
  // the app's twelve chains, in its order (parakeet-app's ENGINE-14 §1; SITE-02), Albertsons in Publix's place (SITE-07), and Lidl last (SITE-20 §3)
  assert.deepEqual([...beacon.CHAIN_IDS], ['walmart', 'kroger', 'target', 'aldi', 'heb', 'sprouts', 'wholefoods', 'traderjoes', 'meijer', 'wegmans', 'hyvee', 'albertsons', 'lidl']);
  assert.deepEqual([...beacon.DIET_IDS], ['anything', 'pescatarian', 'vegetarian', 'vegan']);
  assert.deepEqual([...beacon.PLAN_IDS], ['yearly', 'monthly']);
  assert.deepEqual([...beacon.OFFERS], ['free_week', 'code']);
  assert.deepEqual([...beacon.KINDS], ['first', 'this', 'next', 'rebuild']);
  assert.deepEqual([...beacon.MARKS], ['up', 'down', 'none']);
  assert.deepEqual([...beacon.BUILDS], ['release', 'dev']);
  assert.deepEqual([...beacon.PHONES], ['iphone', 'android']); // the batch's phone (SITE-20 §2)
  assert.deepEqual([...beacon.HOWS], ['tick', 'tap']);
  assert.deepEqual([...beacon.WHERES], ['source', 'web']); // see_dish's where (parakeet-app's src/state/beaconNotes.ts)
  assert.deepEqual([...beacon.SHARED], ['list', 'recipe']); // shared's what (SITE-20 §1)
  assert.deepEqual([...beacon.STOPS], ['cancelled', 'waiting', 'failed']); // buy_stopped's how (SITE-30)
  assert.deepEqual([...beacon.HEARD_IDS], ['tiktok', 'instagram_facebook', 'youtube', 'app_store', 'friends_family', 'web_email_group', 'reddit', 'other'], 'heard\'s where, in the order of the app\'s page');
  // not_listed's lists (BEACON.md §3, Dec 11): its screens, the appliances, and the 101 ids of parakeet-app's
  // docs/UI-58-DONT-SEE-YOURS.md, "The store list", none of them one of our chains but Lidl, which stays for the apps already out (SITE-20 §3)
  assert.deepEqual([...beacon.LIST_SCREENS], ['store', 'skip', 'appliance']);
  assert.deepEqual([...beacon.LIST_APPLIANCES], ['pressure_cooker', 'grill', 'microwave', 'rice_cooker', 'toaster_oven', 'other']);
  assert.deepEqual([...beacon.WANTED_STORES].sort(), [...UI_58_STORES].sort());
  assert.equal(new Set(beacon.WANTED_STORES).size, 101);
  assert.deepEqual(beacon.WANTED_STORES.filter((id) => beacon.CHAIN_IDS.includes(id) || id === 'other'), ['lidl']);
  assert.ok(Object.isFrozen(beacon.WANTED_STORES) && Object.isFrozen(beacon.LIST_SCREENS) && Object.isFrozen(beacon.LIST_APPLIANCES));
  const neverSent = ['price', 'text', 'note', 'search', 'item_name', 'name', 'email', 'zip', 'ip', 'lat', 'lon', 'location', 'idfv', 'idfa', 'device'];
  for (const [name, props] of Object.entries(beacon.NOTES)) {
    assert.deepEqual(Object.keys(props).filter((p) => neverSent.includes(p)), [], `${name} carries nothing that never leaves the phone (BEACON.md §2)`);
    for (const kind of Object.values(props)) assert.ok(kind.replace(/\?$/, '') in beacon.VALUES, `${name}: ${kind} is a kind the check knows`);
  }
  assert.deepEqual(Object.entries(beacon.NOTES).flatMap(([n, p]) => Object.entries(p).filter(([, k]) => k.endsWith('?')).map(([k]) => `${n}.${k}`)), ['open.first', 'not_listed.zip3'], 'open\'s first may be left out; not_listed\'s zip3 is checked with the whole note');
  assert.ok(Object.isFrozen(beacon.NOTES) && Object.values(beacon.NOTES).every((p) => Object.isFrozen(p)), 'the allowlist cannot be changed at run time');
});

test('beacon.mjs reads no request header but the key and the length, nothing about the phone or the network, and of Netlify\'s context only waitUntil', () => {
  const headers = [...beaconSrc.matchAll(/headers\.get\('([^']+)'\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(headers, ['content-length', 'x-beacon-key']);
  assert.doesNotMatch(beaconSrc, /user-agent|x-forwarded-for|client-ip|x-nf-|x-real-ip|context\.(ip|geo)|\.ip\b/i);
  assert.doesNotMatch(beaconSrc, /headers\.(entries|forEach|keys|values)\b|\.\.\.req\.headers|Object\.fromEntries\(req\.headers/);
  // Netlify's context holds the visitor's address and place too: the handler takes it for waitUntil() alone (SITE-18 §4.3)
  assert.match(beaconSrc, /async function handler\(req, context\) \{/);
  assert.deepEqual([...new Set([...beaconSrc.matchAll(/\bcontext(\??\.\w+|\??\.?\[)/g)].map((m) => m[1]))], ['.waitUntil'], 'nothing else of it is read');
  assert.doesNotMatch(beaconSrc, /\.\.\.context\b|[=(:]\s*context\s*[;,}]/, 'nor is it taken apart, copied or kept');
});

test('beacon-prune.mjs: prune() from beacon.mjs on Netlify\'s daily schedule', () => {
  assert.match(pruneSrc, /^import \{ prune \} from '\.\/beacon\.mjs';$/m);
  assert.match(pruneSrc, /^export default async function run\(\) \{$/m);
  assert.match(pruneSrc, /^export const config = \{ schedule: '@daily' \};$/m);
  assert.deepEqual(beaconPrune.config, { schedule: '@daily' });
});

test('event-prune.mjs: on Netlify\'s daily schedule, inside the 30 seconds it gives; it logs its report, and what failed by day or name', () => {
  const src = readFileSync(join(ROOT, 'netlify', 'functions', 'event-prune.mjs'), 'utf8');
  assert.match(src, /^export default async function run\(\) \{$/m);
  assert.match(src, /^export const config = \{ schedule: '@daily' \};$/m);
  assert.deepEqual(eventPrune.config, { schedule: '@daily' });
  assert.ok(Number(/^const BUDGET_MS = (\d+) \* 1000;$/m.exec(src)[1]) <= 25);
  assert.deepEqual([...src.matchAll(/(?:logger|console)\.(?:log|error)\((.*)\);/g)].map((m) => m[1]), [
    '`event-prune: ${JSON.stringify(await cleanUp())}`',
    "'event-prune failed', what, err", // a day, or a word
    "'event-prune failed', day, err"
  ]);
});

test('beacon-delete.mjs: a default handler with no schedule and no path of its own; it reads no request header, nothing of Netlify\'s context, and logs counts only', () => {
  const src = readFileSync(join(ROOT, 'netlify', 'functions', 'beacon-delete.mjs'), 'utf8');
  assert.equal(typeof beaconDelete.default, 'function');
  assert.equal(typeof beaconDelete.createHandler, 'function');
  assert.ok(!('config' in beaconDelete) && !('handler' in beaconDelete));
  assert.ok(beaconDelete.DELETE_BUDGET_MS <= 8000, 'the read\'s budget');
  assert.doesNotMatch(src, /\.headers\b|\bcontext\b/);
  assert.doesNotMatch(src, /<script|<img|\bstyle=/i, 'a plain form: no script, image or inline style');
  // every line it can write, literally
  assert.deepEqual([...src.matchAll(/logger\.(?:log|error)\((.*)\);/g)].map((m) => m[1]), [
    "'beacon-delete: failed'",
    // an App ID's, then a visitor's (SITE-22 §2)
    '`beacon-delete: find ${JSON.stringify({ failed: work.failed, done: false })}`',
    '`beacon-delete: ${JSON.stringify({ ...work.gone, failed: work.failed, done })}`',
    '`beacon-delete: find ${JSON.stringify({ failed: work.failed, done: false })}`',
    '`beacon-delete: ${JSON.stringify({ ...work.gone, failed: work.failed, done })}`'
  ]);
});

test('beacon-ours.mjs: it reads no request header and nothing of Netlify\'s context, holds no App ID, and logs one line that says nothing', () => {
  const src = readFileSync(join(ROOT, 'netlify', 'functions', 'beacon-ours.mjs'), 'utf8');
  assert.equal(typeof beaconOurs.default, 'function');
  assert.equal(typeof beaconOurs.createHandler, 'function');
  assert.ok(!('handler' in beaconOurs));
  assert.doesNotMatch(src, /\.headers\b|\bcontext\b/);
  assert.doesNotMatch(src, /<script|<img|\bstyle=/i, 'a plain form: no script, image or inline style');
  assert.doesNotMatch(src, /[0-9a-f]{8}-[0-9a-f]{4}-/i, 'the list is in the site\'s storage, never here');
  assert.deepEqual([...src.matchAll(/(?:logger|console)\.(?:log|error)\((.*)\);/g)].map((m) => m[1]), ["'beacon-ours: failed'"]);
});

test('the differential baseline is present and frozen', () => {
  const base = readFileSync(join(ROOT, 'tests', 'previous', 'summary-v6.mjs'), 'utf8');
  assert.match(base, /summary version 6/i);
  assert.match(base, /do not edit/i);
  assert.match(base, /6251e27/);
  assert.doesNotMatch(base, /^import\s/m, 'the baseline imports nothing');
});

test('the two counters before SITE-30 are present and frozen, and nothing live uses them', () => {
  for (const [name, version] of [['beacon-v4.mjs', 4], ['event-v10.mjs', 10]]) {
    const base = readFileSync(join(ROOT, 'tests', 'previous', name), 'utf8');
    assert.match(base, new RegExp(`^// .*before SITE-30 \\(parakeet-reserve main cccb262, summary version ${version}\\)`), name);
    assert.match(base, /do not edit/i, name);
    assert.match(base, new RegExp(`^export const SUMMARY_VERSION = ${version};$`, 'm'), name);
  }
  for (const f of walk(join(ROOT, 'netlify'))) assert.ok(!readFileSync(f, 'utf8').includes('previous/'), rel(f));
});
