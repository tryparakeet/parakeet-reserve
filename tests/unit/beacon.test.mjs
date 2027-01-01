// POST /beacon through beacon.mjs's createHandler(): the key, the batch's limits, the note-by-note check against
// parakeet-app's docs/BEACON.md §3 (a bad note is dropped, never the batch), the at window, the stored batch, the daily
// cap, the copies left at the door (SITE-18 §4), and that no stored row holds an IP address or a user agent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MAX_BODY, MAX_NOTES, DAILY_CAP, NOTES } from '../../netlify/functions/beacon.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { createBeaconTest, send, sendOk, readApp, batch, note, noteRows, lostValues, netlifyContext, installId, BEACON_KEY, T0 } from '../helpers/beacon.mjs';
import { DAY, HOUR } from '../helpers/http.mjs';

const I = installId('receiver');
const AT = '2026-10-25T11:59:00.000Z'; // a minute before T0, when the batches arrive
const ROW_KEYS = ['at', 'build', 'install', 'name', 'phone', 'props', 'received', 'version'];
const BATCH_KEYS = ['build', 'install', 'notes', 'phone', 'received', 'version'];

// What the counter keeps of a note (SITE-18 §4.2): 16 hex of the SHA-256 of the build, its name, at and props; and of a note
// that was dropped (SITE-30), of the build and the note as it came.
const short = (what) => createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
const hashOf = (n) => short(['release', n.name, n.at, n.props]);
const droppedHashOf = (raw) => short(['release', raw]);

// One good note of each kind in BEACON.md §3.
const GOOD = {
  open: { first: true },
  onboarding_page: { page: 'onboarding/(questions)/zip' },
  onboarding_done: { chain: 'walmart', zip3: '752', people: 2, nights: 5, diet: 'anything', budget: 100 },
  week_built: { week: '2026-10-25', kind: 'first', nights: 5, total: 58.12, budget: 100, chain: 'walmart', zip3: '752', dinners: ['bean_chili', 'chicken_tacos', 'salmon_rice', 'veggie_wraps', 'quesadillas'] },
  recipe_opened: { dinner: 'bean_chili', week: '2026-10-25' },
  see_dish: { dinner: 'bean_chili', where: 'source' },
  swap: { week: '2026-10-25', night: 'tue', from: 'bean_chili', to: 'chicken_tacos' },
  thumb: { dinner: 'bean_chili', mark: 'up' },
  hide: { dinner: 'salmon_rice', on: true },
  cooked: { dinner: 'bean_chili', week: '2026-10-25', night: 'mon', on: true },
  list_opened: { week: '2026-10-25' },
  list_tick: { week: '2026-10-25' },
  price_typed: { item: 'black_beans', chain: 'walmart' },
  grocery_day: { week: '2026-10-25', how: 'tick', day: -1 },
  kitchen_opened: { left: 4 },
  left_gone: { item: 'cilantro', week: '2026-10-18', days_left: 2, days_in: 1 },
  left_expired: { item: 'sour_cream', week: '2026-10-18' },
  paywall_seen: { from: 'home' },
  plans_seen: { from: 'settings/index' },
  trial_started: { plan: 'yearly', offer: 'free_week' },
  subscribed: { plan: 'monthly' },
  restored: { found: false },
  notifications: { allowed: true },
  not_listed: { screen: 'store', pick: 'ralphs', zip3: '900' },
  shared: { what: 'list', done: true },
  buy_pressed: { plan: 'yearly' },
  buy_stopped: { plan: 'yearly', how: 'cancelled' },
  no_prices: {},
  heard: { where: 'tiktok' }
};

async function stored(body, opts) {
  const t = createBeaconTest(opts);
  const res = await send(t.handler, body);
  assert.equal(res.status, 204, await res.text());
  return { ...t, rows: noteRows(t.blobs) };
}

async function turnedAway(body, status, error, sendOpts = {}, testOpts = {}) {
  const t = createBeaconTest(testOpts);
  const res = await send(t.handler, body, sendOpts);
  const text = await res.text();
  assert.equal(res.status, status, `${JSON.stringify(body)?.slice(0, 120)} -> ${text}`);
  assert.equal(JSON.parse(text).error, error);
  assert.equal(noteRows(t.blobs).length, 0, 'no note stored');
  assert.equal(t.blobs.rows('app-caps').length, 0, 'no count kept');
  // a batch refused whole is counted by its reason (SITE-30; tests/unit/beacon-lost.test.mjs); a wrong key isn't
  assert.deepEqual(t.blobs.rows('app-events').map((value) => value.refused), status === 400 ? [error] : []);
}

test('the test set covers every note of BEACON.md §3', () => {
  assert.deepEqual(Object.keys(GOOD).sort(), Object.keys(NOTES).sort());
});

test('a good batch: 204, no body, no-store; one value for the batch, with the install, build, version, phone, the time it arrived and each note\'s name, at and props', async () => {
  const events = Object.entries(GOOD).map(([name, props]) => note(name, props, AT));
  const t = createBeaconTest();
  const res = await send(t.handler, batch(I, events, { version: '1.2.0' }));
  assert.equal(res.status, 204);
  assert.equal(await res.text(), '');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(res.headers.get('set-cookie'), null, 'no cookie');
  const rows = noteRows(t.blobs);
  assert.equal(rows.length, events.length);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ROW_KEYS);
    assert.equal(row.install, I);
    assert.equal(row.build, 'release');
    assert.equal(row.version, '1.2.0');
    assert.equal(row.phone, 'iphone', 'a batch that names no phone is an iPhone\'s');
    assert.equal(row.at, AT);
    assert.equal(row.received, T0);
    assert.deepEqual(row.props, GOOD[row.name], `${row.name} keeps its props as sent`);
  }
  assert.deepEqual(rows.map((r) => r.name).sort(), Object.keys(GOOD).sort());
  const batches = t.blobs.rows('app-events');
  assert.equal(batches.length, 1, 'one write for the batch');
  assert.deepEqual(Object.keys(batches[0]).sort(), BATCH_KEYS);
  assert.deepEqual(batches[0].notes, events.map(({ name, at, props }) => ({ name, at, props })), 'the notes in the batch\'s order, each with its name, at and props only');
  assert.deepEqual(t.blobs.dump('app-caps'), { [`2026-10-25/${I}`]: { n: events.length, last: events.map(hashOf) } }, 'the counter: how many, and a hash of each');
  assert.deepEqual(t.logs, [], 'nothing dropped, nothing logged');
});

test('the key is day/hour/<ms>-<16 hex>-batch of the time the batch arrived; at is kept as UTC ISO 8601', async () => {
  const t = createBeaconTest({ t0: '2026-10-24T23:59:59.500Z' });
  await sendOk(t.handler, batch(I, [note('open', { first: true }, '2026-10-24T18:59:00-05:00')]));
  t.clock.advance(HOUR);
  await sendOk(t.handler, batch(I, [note('list_opened', { week: '2026-10-24' }, '2026-10-25T00:30:00Z')]));
  const dump = t.blobs.dump('app-events');
  const keys = Object.keys(dump);
  const ms = Date.parse('2026-10-24T23:59:59.500Z');
  assert.match(keys[0], new RegExp(`^2026-10-24/23/${ms}-[0-9a-f]{16}-batch$`));
  assert.match(keys[1], new RegExp(`^2026-10-25/00/${ms + HOUR}-[0-9a-f]{16}-batch$`));
  assert.equal(dump[keys[0]].notes[0].at, '2026-10-24T23:59:00.000Z', 'an offset is kept as the same instant in UTC');
  assert.equal(dump[keys[1]].notes[0].at, '2026-10-25T00:30:00.000Z');
});

test('401 for a wrong or missing x-beacon-key, 503 while BEACON_KEY is not set; nothing stored', async () => {
  const body = batch(I, [note('open', { first: true }, AT)]);
  await turnedAway(body, 401, 'unauthorized', { key: 'wrong' });
  await turnedAway(body, 401, 'unauthorized', { key: BEACON_KEY.slice(0, -1) });
  await turnedAway(body, 401, 'unauthorized', { key: BEACON_KEY + 'x' });
  await turnedAway(body, 401, 'unauthorized', { key: null });
  await turnedAway(body, 401, 'unauthorized', { key: null, headers: { authorization: `Bearer ${BEACON_KEY}` } });
  await turnedAway(body, 503, 'BEACON_KEY is not set in the Netlify environment', {}, { env: { BEACON_KEY: undefined } });
  await turnedAway(body, 503, 'BEACON_KEY is not set in the Netlify environment', {}, { env: { BEACON_KEY: '' } });
});

test('400 for a body over 64 KB, by bytes; a body of exactly 64 KB is read', async () => {
  const body = batch(I, [note('open', { first: true }, AT)]);
  const text = JSON.stringify(body);
  const exact = text + ' '.repeat(MAX_BODY - Buffer.byteLength(text));
  assert.equal(Buffer.byteLength(exact), MAX_BODY);
  const t = createBeaconTest();
  assert.equal((await send(t.handler, null, { raw: exact })).status, 204);
  assert.equal(noteRows(t.blobs).length, 1);
  await turnedAway(null, 400, 'too large', { raw: exact + ' ' });
  // 2-byte characters: under 64 K characters, over 64 KB
  const wide = JSON.stringify(batch(I, [note('open', { first: true }, AT)], { version: '1.0.0' })).slice(0, -1) + `,"pad":"${'é'.repeat(MAX_BODY / 2)}"}`;
  assert.ok(wide.length < MAX_BODY + 100 && Buffer.byteLength(wide) > MAX_BODY);
  await turnedAway(null, 400, 'too large', { raw: wide });
});

test('400 for more than 200 notes; 200 are read', async () => {
  const events = (n) => Array.from({ length: n }, (_, i) => note('list_tick', { week: '2026-10-25' }, new Date(Date.parse(AT) - i * 1000).toISOString()));
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, events(MAX_NOTES)));
  assert.equal(noteRows(t.blobs).length, MAX_NOTES);
  await turnedAway(batch(I, events(MAX_NOTES + 1)), 400, 'too many notes');
});

test('400 for an install that is not a lowercase UUID, a build that is not release or dev, or a batch that is not one', async () => {
  const events = [note('open', { first: true }, AT)];
  await turnedAway(batch(I.toUpperCase(), events), 400, 'bad install');
  await turnedAway(batch(I.replace(/-/g, ''), events), 400, 'bad install');
  await turnedAway(batch(I + '0', events), 400, 'bad install');
  await turnedAway(batch('', events), 400, 'bad install');
  await turnedAway({ build: 'release', events }, 400, 'bad install');
  await turnedAway(batch(42, events), 400, 'bad install');
  await turnedAway(batch(I, events, { build: 'beta' }), 400, 'bad build');
  await turnedAway(batch(I, events, { build: 'Release' }), 400, 'bad build');
  await turnedAway({ install: I, events }, 400, 'bad build');
  await turnedAway({ install: I, build: 'dev' }, 400, 'bad events');
  await turnedAway({ install: I, build: 'dev', events: {} }, 400, 'bad events');
  await turnedAway(null, 400, 'bad json', { raw: 'not json' });
  await turnedAway(null, 400, 'bad json', { raw: '[]' });
  await turnedAway(null, 400, 'bad json', { raw: 'null' });
  await turnedAway(null, 400, 'bad json', { raw: '' });
});

test('phone: iphone, android, or none, which is an iPhone; any other value is a 400 and nothing is stored', async () => {
  const events = [note('open', { first: true }, AT), note('shared', { what: 'list', done: null }, AT)];
  for (const [phone, kept] of [[undefined, 'iphone'], ['iphone', 'iphone'], ['android', 'android']]) {
    for (const build of ['release', 'dev']) {
      const t = await stored(batch(I, events, { phone, build }));
      assert.equal(t.blobs.rows('app-events')[0].phone, kept);
      assert.deepEqual(t.rows.map((r) => [r.phone, r.build, r.name]), [[kept, build, 'open'], [kept, build, 'shared']]);
    }
  }
  for (const phone of ['', 'iPhone', 'Android', 'ipad', 'ios', ' android', null, 0, true, {}, ['android']]) {
    await turnedAway(batch(I, events, { phone }), 400, 'bad phone');
    await turnedAway(batch(I, events, { phone, build: 'dev' }), 400, 'bad phone');
  }
});

test('a copy is known by the same rules on either phone, and when only the phone is new: the app updated between the two sends', async () => {
  const events = [note('open', { first: true }, AT), note('shared', { what: 'recipe', done: true }, AT)];
  for (const phones of [['android', 'android'], ['iphone', 'iphone'], [undefined, 'iphone']]) {
    const t = createBeaconTest();
    for (const phone of phones) await sendOk(t.handler, batch(I, events, { phone }));
    assert.equal(noteRows(t.blobs).length, 2, phones.join(' then '));
    assert.deepEqual(t.blobs.dump('app-caps'), { [`2026-10-25/${I}`]: { n: 2, last: events.map(hashOf) } }, 'the counter is the one main kept');
    // two days on no counter is looked at, so it is stored again, as today
    t.clock.set('2026-10-27T12:00:00.000Z');
    await sendOk(t.handler, batch(I, events, { phone: phones[1] }));
    assert.equal(noteRows(t.blobs).length, 4);
  }
});

test('a dev batch is stored as dev; an empty batch is read and stores nothing; a version that is not one is kept empty', async () => {
  const dev = await stored(batch(I, [note('open', { first: true }, AT)], { build: 'dev', version: '1.0.0 (build 7) <script>' }));
  assert.equal(dev.rows[0].build, 'dev');
  assert.equal(dev.rows[0].version, '');
  const empty = await stored(batch(I, []));
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.blobs.rows('app-caps').length, 0);
});

test('a note with an unknown name or prop, a missing prop or a value §3 does not allow is dropped; the rest of the batch is kept', async () => {
  const W = { ...GOOD.week_built };
  const bad = [
    note('opened', { first: true }, AT),
    note('Open', {}, AT),
    note('toString', {}, AT),
    note('swap', { ...GOOD.swap, text: 'chicken tacos' }, AT),
    note('price_typed', { ...GOOD.price_typed, price: 3.48 }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, zip: '75201' }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, zip3: '75201' }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, zip3: 752 }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, chain: 'safeway' }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, diet: 'keto' }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, people: 0 }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, people: 2.5 }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, budget: -1 }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, budget: '100' }, AT),
    note('week_built', { ...W, nights: 8 }, AT),
    note('week_built', { ...W, kind: 'again' }, AT),
    note('week_built', { ...W, total: null }, AT),
    note('week_built', { ...W, total: Number.MAX_VALUE }, AT),
    note('week_built', { ...W, week: '2026-02-30' }, AT),
    note('week_built', { ...W, week: '10/25/2026' }, AT),
    note('week_built', { ...W, dinners: 'bean_chili' }, AT),
    note('week_built', { ...W, dinners: [...W.dinners, 'a', 'b', 'c'] }, AT),
    note('week_built', { ...W, dinners: ['Chicken tacos'] }, AT),
    note('recipe_opened', { dinner: 'Chicken tacos', week: '2026-10-25' }, AT),
    note('recipe_opened', { dinner: '__proto__', week: '2026-10-25' }, AT),
    note('swap', { ...GOOD.swap, night: 'monday' }, AT),
    note('thumb', { dinner: 'bean_chili', mark: 'meh' }, AT),
    note('hide', { dinner: 'bean_chili', on: 'true' }, AT),
    note('cooked', { ...GOOD.cooked, on: 1 }, AT),
    note('price_typed', { item: 'my own item!', chain: 'walmart' }, AT),
    note('onboarding_page', { page: 'My notes' }, AT),
    note('paywall_seen', { from: 'https://example.com' }, AT),
    note('trial_started', { plan: 'weekly', offer: 'free_week' }, AT),
    note('trial_started', { plan: 'yearly', offer: 'trial' }, AT),
    note('subscribed', { plan: 'com.tryparakeet.parakeet.yearly' }, AT),
    note('restored', { found: 'yes' }, AT),
    note('notifications', { allowed: null }, AT),
    note('open', { first: 'true' }, AT),
    note('cooked', { dinner: 'bean_chili', week: '2026-10-25', night: 'mon' }, AT),
    note('week_built', (({ total, ...rest }) => rest)(W), AT),
    note('list_opened', {}, AT),
    note('list_tick', [], AT),
    note('list_tick', 'week', AT),
    'open',
    null,
    [note('open', {}, AT)]
  ];
  const good = [note('open', { first: true }, AT), note('list_opened', { week: '2026-10-25' }, AT), note('week_built', W, AT)];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [...bad.slice(0, 20), good[0], ...bad.slice(20), good[1], good[2]]));
  const rows = noteRows(t.blobs);
  assert.deepEqual(rows.map((r) => r.name).sort(), ['list_opened', 'open', 'week_built']);
  assert.deepEqual(t.blobs.dump('app-caps'), {
    [`2026-10-25/${I}`]: { n: 3, last: [...good.map(hashOf), ...bad.map(droppedHashOf)] },
    '2026-10-25/names': ['opened', 'text', 'price', 'zip'] // the names that aren't ours, of the notes and the props
  });
  // the log names the reasons, the notes and the props, never a value
  assert.equal(t.logs.length, 1);
  const [kind, line] = t.logs[0];
  assert.equal(kind, 'log');
  assert.match(line, new RegExp(`^beacon: kept 3 of ${bad.length + good.length} \\(release\\); dropped `));
  const dropped = JSON.parse(line.slice(line.indexOf('{')));
  assert.equal(Object.values(dropped).reduce((a, b) => a + b, 0), bad.length);
  for (const k of ['name:opened', 'name:?', 'shape', 'props:list_tick', 'prop:swap:text', 'prop:price_typed:price', 'prop:onboarding_done:zip', 'value:onboarding_done:zip3', 'value:week_built:week', 'value:recipe_opened:dinner', 'missing:cooked:on', 'missing:week_built:total', 'missing:list_opened:week', 'value:subscribed:plan']) {
    assert.ok(k in dropped, `logged ${k}: ${line}`);
  }
  for (const value of ['chicken tacos', '3.48', '75201', 'safeway', 'Chicken tacos', 'my own item', 'My notes', 'example.com', 'weekly', 'com.tryparakeet']) {
    assert.ok(!line.includes(value), `the log never holds a value: ${value}`);
  }
  assert.deepEqual(lostValues(t.blobs), [{ day: '2026-10-25', build: 'release', version: '1.0.0', phone: 'iphone', dropped }], 'and the same counts are kept (SITE-30)');
});

// The four leftovers notes (parakeet-app's docs/BEACON.md §3, ENGINE-15; SITE-05 §1), each prop required.
const LEFTOVERS = ['grocery_day', 'kitchen_opened', 'left_gone', 'left_expired'];

test('each leftovers note is kept with good props, at the edges of its ranges too', async () => {
  const edges = [
    note('grocery_day', { week: '2026-10-25', how: 'tap', day: -14 }, AT),
    note('grocery_day', { week: '2026-10-25', how: 'tick', day: 6 }, AT),
    note('grocery_day', { week: '2026-10-25', how: 'tap', day: 0 }, AT),
    note('kitchen_opened', { left: 0 }, AT),
    note('kitchen_opened', { left: 999 }, AT),
    note('left_gone', { item: 'cilantro', week: '2026-10-25', days_left: 0, days_in: 0 }, AT),
    note('left_gone', { item: 'ground_beef', week: '2026-10-25', days_left: 366, days_in: 366 }, AT)
  ];
  const good = LEFTOVERS.map((name) => note(name, GOOD[name], AT));
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [...good, ...edges]));
  const rows = noteRows(t.blobs);
  assert.equal(rows.length, good.length + edges.length);
  const sent = [...good, ...edges].map((n) => JSON.stringify([n.name, n.props])).sort();
  assert.deepEqual(rows.map((r) => JSON.stringify([r.name, r.props])).sort(), sent, 'each kept with its props as sent');
  assert.deepEqual(t.logs, [], 'nothing dropped');
});

test('a leftovers note with a missing prop, an unknown prop or a value outside its range is dropped; never the batch', async () => {
  const without = (o, key) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
  const G = GOOD;
  const missing = LEFTOVERS.flatMap((name) => Object.keys(G[name]).map((key) => [`missing:${name}:${key}`, note(name, without(G[name], key), AT)]));
  const unknown = [
    ['prop:grocery_day:date', note('grocery_day', { ...G.grocery_day, date: '2026-10-24' }, AT)],
    ['prop:kitchen_opened:items', note('kitchen_opened', { ...G.kitchen_opened, items: ['cilantro'] }, AT)],
    ['prop:left_gone:amount', note('left_gone', { ...G.left_gone, amount: 0.5 }, AT)],
    ['prop:left_expired:name', note('left_expired', { ...G.left_expired, name: 'Sour cream' }, AT)]
  ];
  const values = [
    ['value:grocery_day:how', note('grocery_day', { ...G.grocery_day, how: 'swipe' }, AT)],
    ['value:grocery_day:day', note('grocery_day', { ...G.grocery_day, day: -15 }, AT)],
    ['value:grocery_day:day', note('grocery_day', { ...G.grocery_day, day: 7 }, AT)],
    ['value:grocery_day:day', note('grocery_day', { ...G.grocery_day, day: 1.5 }, AT)],
    ['value:grocery_day:day', note('grocery_day', { ...G.grocery_day, day: '2' }, AT)],
    ['value:grocery_day:week', note('grocery_day', { ...G.grocery_day, week: '2026-02-30' }, AT)],
    ['value:kitchen_opened:left', note('kitchen_opened', { left: -1 }, AT)],
    ['value:kitchen_opened:left', note('kitchen_opened', { left: 1000 }, AT)],
    ['value:kitchen_opened:left', note('kitchen_opened', { left: null }, AT)],
    ['value:left_gone:days_left', note('left_gone', { ...G.left_gone, days_left: -1 }, AT)],
    ['value:left_gone:days_left', note('left_gone', { ...G.left_gone, days_left: 367 }, AT)],
    ['value:left_gone:days_in', note('left_gone', { ...G.left_gone, days_in: -1 }, AT)],
    ['value:left_gone:days_in', note('left_gone', { ...G.left_gone, days_in: 367 }, AT)],
    ['value:left_gone:days_in', note('left_gone', { ...G.left_gone, days_in: 0.5 }, AT)],
    ['value:left_gone:item', note('left_gone', { ...G.left_gone, item: 'Cilantro' }, AT)],
    ['value:left_expired:item', note('left_expired', { ...G.left_expired, item: 'Sour_cream' }, AT)],
    ['value:left_expired:week', note('left_expired', { ...G.left_expired, week: '10/18/2026' }, AT)]
  ];
  const bad = [...missing, ...unknown, ...values];
  const good = [note('open', { first: true }, AT), ...LEFTOVERS.map((name) => note(name, G[name], AT))];
  for (const [reason, n] of bad) {
    const t = createBeaconTest();
    const res = await send(t.handler, batch(I, [n, ...good]));
    assert.equal(res.status, 204, `${reason}: the batch is never turned away`);
    assert.deepEqual(noteRows(t.blobs).map((r) => r.name).sort(), ['open', ...LEFTOVERS].sort(), `${reason}: the rest kept`);
    assert.deepEqual(t.logs, [['log', `beacon: kept ${good.length} of ${good.length + 1} (release); dropped ${JSON.stringify({ [reason]: 1 })}`]], JSON.stringify(n));
  }
  assert.equal(missing.length, 10, 'every prop of the four is required (3, 1, 4 and 2)');
});

test('see_dish is kept with where source and where web; a where not one of the two, no where or an extra prop is dropped, and the same batch\'s other notes are kept', async () => {
  // SITE-08: the app writes it when 'See it on [source]' or 'Search the web' is tapped in a recipe's More menu (UI-42)
  const kept = [note('see_dish', { dinner: 'bean_chili', where: 'source' }, AT), note('see_dish', { dinner: 'chicken_tacos', where: 'web' }, AT)];
  const others = [note('open', { first: true }, AT), note('recipe_opened', GOOD.recipe_opened, AT)];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [...kept, ...others]));
  const rows = noteRows(t.blobs);
  assert.deepEqual(rows.map((r) => JSON.stringify([r.name, r.props])).sort(), [...kept, ...others].map((n) => JSON.stringify([n.name, n.props])).sort(), 'each kept with its props as sent');
  assert.deepEqual(t.logs, [], 'nothing dropped');

  const bad = [
    ['value:see_dish:where', note('see_dish', { dinner: 'bean_chili', where: 'photo' }, AT)],
    ['missing:see_dish:where', note('see_dish', { dinner: 'bean_chili' }, AT)],
    ['prop:see_dish:search', note('see_dish', { dinner: 'bean_chili', where: 'web', search: 'bean chili' }, AT)]
  ];
  const good = [...kept, ...others];
  for (const [reason, n] of bad) {
    const t2 = createBeaconTest();
    const res = await send(t2.handler, batch(I, [n, ...good]));
    assert.equal(res.status, 204, `${reason}: the batch is never turned away`);
    assert.deepEqual(noteRows(t2.blobs).map((r) => r.name).sort(), good.map((g) => g.name).sort(), `${reason}: the rest kept`);
    assert.deepEqual(t2.logs, [['log', `beacon: kept ${good.length} of ${good.length + 1} (release); dropped ${JSON.stringify({ [reason]: 1 })}`]], JSON.stringify(n));
  }
});

test('not_listed is kept with a pick its screen takes, and a zip3 on a store note only; any other is dropped, and the same batch\'s other notes are kept', async () => {
  // SITE-09: the app writes it when a choice is picked in a "Don't see yours?" list (UI-58; BEACON.md §3, Dec 11)
  const NL = (props) => note('not_listed', props, AT);
  const kept = [
    NL({ screen: 'store', pick: 'ralphs', zip3: '900' }), // a store pick with a zip3
    NL({ screen: 'store', pick: 'lidl', zip3: '221' }), // Lidl, one of our chains now, from the apps already out (SITE-20 §3)
    NL({ screen: 'store', pick: 'costco', zip3: null }), // a store pick with a null zip3
    NL({ screen: 'store', pick: 'other', zip3: '752' }), // other on each screen
    NL({ screen: 'skip', pick: 'other' }),
    NL({ screen: 'appliance', pick: 'other' }),
    NL({ screen: 'skip', pick: 'red_bell_pepper' }), // an item id on skip
    ...['pressure_cooker', 'grill', 'microwave', 'rice_cooker', 'toaster_oven'].map((pick) => NL({ screen: 'appliance', pick })) // each appliance
  ];
  const others = [note('open', { first: true }, AT), note('onboarding_done', GOOD.onboarding_done, AT)];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [...kept, ...others]));
  const rows = noteRows(t.blobs);
  assert.deepEqual(rows.map((r) => JSON.stringify([r.name, r.props])).sort(), [...kept, ...others].map((n) => JSON.stringify([n.name, n.props])).sort(), 'each kept with its props as sent');
  assert.deepEqual(t.logs, [], 'nothing dropped');

  const bad = [
    ['value:not_listed:screen', NL({ screen: 'diet', pick: 'other' })], // an unknown screen
    ['value:not_listed:pick', NL({ screen: 'appliance', pick: 'ralphs' })], // a store id on appliance
    ['value:not_listed:pick', NL({ screen: 'store', pick: 'aldi', zip3: '752' })], // not a store of the list: one of our chains
    ['value:not_listed:pick', NL({ screen: 'store', pick: 'trader_joes_2', zip3: '752' })], // an unknown store id
    ['value:not_listed:pick', NL({ screen: 'appliance', pick: 'air_fryer' })], // an appliance not on the list
    ['prop:not_listed:zip3', NL({ screen: 'skip', pick: 'cilantro', zip3: '752' })], // a zip3 on a skip note
    ['prop:not_listed:zip3', NL({ screen: 'appliance', pick: 'grill', zip3: null })], // a zip3 on an appliance note
    ['missing:not_listed:zip3', NL({ screen: 'store', pick: 'ralphs' })], // a store note with no zip3
    ['missing:not_listed:pick', NL({ screen: 'skip' })], // a missing pick
    ['prop:not_listed:search', NL({ screen: 'store', pick: 'other', zip3: '752', search: 'my corner store' })] // an extra prop
  ];
  const good = [...kept, ...others];
  for (const [reason, n] of bad) {
    const t2 = createBeaconTest();
    const res = await send(t2.handler, batch(I, [n, ...good]));
    assert.equal(res.status, 204, `${reason}: the batch is never turned away`);
    assert.deepEqual(noteRows(t2.blobs).map((r) => r.name).sort(), good.map((g) => g.name).sort(), `${reason}: the rest kept`);
    assert.deepEqual(t2.logs, [['log', `beacon: kept ${good.length} of ${good.length + 1} (release); dropped ${JSON.stringify({ [reason]: 1 })}`]], JSON.stringify(n));
  }
});

test('shared is kept with a list or a recipe and a done of true, false or null; a missing, an extra or a wrong prop is dropped, and the same batch\'s other notes are kept', async () => {
  // SITE-20 §1: the app writes it once a share sheet closes; done is null when the phone can't tell
  const S = (props) => note('shared', props, AT);
  const kept = ['list', 'recipe'].flatMap((what) => [true, false, null].map((done) => S({ what, done })));
  const good = [...kept, note('open', { first: true }, AT)];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, good));
  assert.deepEqual(noteRows(t.blobs).map((r) => ({ name: r.name, at: r.at, props: r.props })), good, 'each kept with its props as sent');
  assert.deepEqual(t.logs, [], 'nothing dropped');

  const bad = [
    ['missing:shared:what', S({ done: true })],
    ['missing:shared:done', S({ what: 'list' })], // never read as null: the app says when it can't tell
    ['missing:shared:what', S({})],
    ['value:shared:what', S({ what: 'week', done: true })],
    ['value:shared:what', S({ what: 'List', done: true })],
    ['value:shared:what', S({ what: null, done: true })],
    ['value:shared:done', S({ what: 'list', done: 'true' })],
    ['value:shared:done', S({ what: 'recipe', done: 1 })],
    ['prop:shared:to', S({ what: 'list', done: true, to: 'someone@example.com' })], // never who it went to
    ['prop:shared:text', S({ what: 'list', done: true, text: 'milk, eggs' })], // never the text
    ['prop:shared:dinner', S({ what: 'recipe', done: true, dinner: 'bean_chili' })]
  ];
  for (const [reason, n] of bad) {
    const t2 = createBeaconTest();
    await sendOk(t2.handler, batch(I, [n, ...good]));
    assert.deepEqual(noteRows(t2.blobs).map((r) => ({ name: r.name, at: r.at, props: r.props })), good, `${reason}: the rest kept`);
    assert.deepEqual(t2.logs, [['log', `beacon: kept ${good.length} of ${good.length + 1} (release); dropped ${JSON.stringify({ [reason]: 1 })}`]], JSON.stringify(n));
  }
});

// SITE-30: the four the app writes from January's version on (parakeet-app's docs/BEACON.md §3, Dec 30)
test('buy_pressed, buy_stopped, no_prices and heard are kept with each of their values; a missing, an extra or a wrong prop is dropped, and the same batch\'s other notes are kept', async () => {
  const kept = [
    ...['yearly', 'monthly'].map((plan) => note('buy_pressed', { plan }, AT)),
    ...['yearly', 'monthly'].flatMap((plan) => ['cancelled', 'waiting', 'failed'].map((how) => note('buy_stopped', { plan, how }, AT))),
    note('no_prices', {}, AT),
    ...['tiktok', 'instagram_facebook', 'youtube', 'app_store', 'friends_family', 'web_email_group', 'reddit', 'other'].map((where) => note('heard', { where }, AT)),
    note('onboarding_page', { page: 'heard' }, AT) // the question's page, a route's name like any other
  ];
  const good = [...kept, note('open', { first: true }, AT)];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, good));
  assert.deepEqual(noteRows(t.blobs).map((r) => ({ name: r.name, at: r.at, props: r.props })), good, 'each kept with its props as sent');
  assert.deepEqual(t.logs, [], 'nothing dropped');
  const bare = await stored(batch(I, [{ name: 'no_prices', at: AT }, { name: 'no_prices', at: '2026-10-25T11:58:00.000Z', props: null }]));
  assert.deepEqual(bare.rows.map((r) => r.props), [{}, {}], 'no_prices has no props, so it may leave them out');

  const bad = [
    ['missing:buy_pressed:plan', note('buy_pressed', {}, AT)],
    ['value:buy_pressed:plan', note('buy_pressed', { plan: 'weekly' }, AT)],
    ['prop:buy_pressed:price', note('buy_pressed', { plan: 'yearly', price: 35.99 }, AT)],
    ['missing:buy_stopped:how', note('buy_stopped', { plan: 'yearly' }, AT)],
    ['missing:buy_stopped:plan', note('buy_stopped', { how: 'cancelled' }, AT)],
    ['value:buy_stopped:how', note('buy_stopped', { plan: 'yearly', how: 'tap' }, AT)], // grocery_day's word, not this note's
    ['value:buy_stopped:how', note('buy_stopped', { plan: 'yearly', how: null }, AT)],
    ['value:grocery_day:how', note('grocery_day', { ...GOOD.grocery_day, how: 'cancelled' }, AT)], // and the other way
    ['prop:no_prices:from', note('no_prices', { from: 'home' }, AT)],
    ['missing:heard:where', note('heard', {}, AT)],
    ['value:heard:where', note('heard', { where: 'TikTok' }, AT)],
    ['value:heard:where', note('heard', { where: 'web' }, AT)], // see_dish's word, not this note's
    ['value:see_dish:where', note('see_dish', { dinner: 'bean_chili', where: 'tiktok' }, AT)]
  ];
  for (const [reason, n] of bad) {
    const t2 = createBeaconTest();
    await sendOk(t2.handler, batch(I, [n, ...good]));
    assert.deepEqual(noteRows(t2.blobs).map((r) => ({ name: r.name, at: r.at, props: r.props })), good, `${reason}: the rest kept`);
    assert.deepEqual(t2.logs, [['log', `beacon: kept ${good.length} of ${good.length + 1} (release); dropped ${JSON.stringify({ [reason]: 1 })}`]], JSON.stringify(n));
  }
});

test('appstore: true and false are kept with the batch and given to each of its rows; anything else is read as left out, never a 400; without it a batch is stored as before', async () => {
  const events = [note('open', { first: true }, AT), note('heard', { where: 'reddit' }, AT)];
  for (const phone of [undefined, 'iphone', 'android']) {
    const kept = phone || 'iphone';
    for (const appstore of [true, false]) {
      const t = await stored(batch(I, events, { phone, appstore, build: appstore ? 'release' : 'dev' }));
      assert.deepEqual(Object.keys(t.blobs.rows('app-events')[0]).sort(), [...BATCH_KEYS, 'appstore'].sort());
      assert.equal(t.blobs.rows('app-events')[0].appstore, appstore);
      assert.deepEqual(t.rows.map((r) => [r.appstore, r.phone, r.name]), [[appstore, kept, 'open'], [appstore, kept, 'heard']]);
      for (const row of t.rows) assert.deepEqual(Object.keys(row).sort(), [...ROW_KEYS, 'appstore'].sort());
    }
    for (const appstore of [undefined, null, 'true', 'false', '', 0, 1, {}, [false], 'TestFlight']) {
      const t = await stored(batch(I, events, { phone, appstore }));
      assert.deepEqual(Object.keys(t.blobs.rows('app-events')[0]).sort(), BATCH_KEYS, `${JSON.stringify(appstore)}: nothing of it is kept`);
      for (const row of t.rows) assert.deepEqual(Object.keys(row).sort(), ROW_KEYS);
      assert.deepEqual(t.logs, []);
      assert.equal(t.blobs.rows('app-events').length, 1);
    }
  }
});

test('a note at each of the eight new chains and at Lidl is kept, in all three notes that carry a chain; a chain that isn\'t ours is still dropped', async () => {
  // the eight the app adds to its four (parakeet-app's ENGINE-14 §1; SITE-02), Albertsons in Publix's place (SITE-07);
  // and Lidl (SITE-20 §3)
  const added = ['heb', 'sprouts', 'wholefoods', 'traderjoes', 'meijer', 'wegmans', 'hyvee', 'albertsons', 'lidl'];
  // not ours: Safeway, Costco (left out, parakeet-app's docs/PRICES.md), two near misses of the ids, and
  // Publix, which Albertsons replaced (SITE-07)
  const others = ['safeway', 'costco', 'HEB', 'whole_foods', 'publix'];
  const withChain = (chain) => [
    note('onboarding_done', { ...GOOD.onboarding_done, chain }, AT),
    note('week_built', { ...GOOD.week_built, chain }, AT),
    note('price_typed', { ...GOOD.price_typed, chain }, AT)
  ];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [...added.flatMap(withChain), ...others.flatMap(withChain)]));
  const rows = noteRows(t.blobs);
  assert.equal(rows.length, added.length * 3);
  for (const name of ['onboarding_done', 'week_built', 'price_typed']) {
    assert.deepEqual(rows.filter((r) => r.name === name).map((r) => r.props.chain).sort(), [...added].sort(), name);
  }
  assert.deepEqual(t.logs, [['log', 'beacon: kept 27 of 42 (release); dropped {"value:onboarding_done:chain":5,"value:price_typed:chain":5,"value:week_built:chain":5}']]);
});

test('open may leave first out; budget and zip3 may be null; nothing else is optional', async () => {
  const { rows } = await stored(batch(I, [
    note('open', {}, AT),
    note('open', null, AT),
    note('open', { first: false }, AT),
    note('onboarding_done', { ...GOOD.onboarding_done, budget: null, zip3: null }, AT),
    note('week_built', { ...GOOD.week_built, budget: null }, AT)
  ]));
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.filter((r) => r.name === 'open').map((r) => JSON.stringify(r.props)), ['{}', '{}', '{"first":false}']);
});

test('at: ISO 8601 within 90 days back and 1 day ahead of the batch, else the note is dropped', async () => {
  const t0 = Date.parse(T0);
  const iso = (ms) => new Date(ms).toISOString();
  const keep = [iso(t0 - 90 * DAY), iso(t0 + DAY), '2026-10-25T07:00:00-05:00', '2026-10-25T12:00Z', '2026-10-25T11:00:00.123456Z'];
  const drop = [iso(t0 - 90 * DAY - 1), iso(t0 + DAY + 1), 'Oct 25 2026', '2026-10-25', '2026-10-25 11:00:00Z', '2026-02-30T00:00:00Z', 1793102400000, null, undefined];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [...keep, ...drop].map((at) => note('list_tick', { week: '2026-10-25' }, at))));
  const ats = noteRows(t.blobs).map((r) => r.at).sort();
  assert.deepEqual(ats, [iso(t0 - 90 * DAY), '2026-10-25T11:00:00.123Z', '2026-10-25T12:00:00.000Z', '2026-10-25T12:00:00.000Z', iso(t0 + DAY)].sort());
  const dropped = JSON.parse(t.logs[0][1].replace(/^[^{]*/, ''));
  assert.deepEqual(dropped, { 'at:list_tick': 7, 'when:list_tick': 2 });
});

test('no stored row holds an IP address or a user agent, whatever the request carries', async () => {
  const IP = '203.0.113.77';
  const UA = 'Parakeet/1.0 CFNetwork/1568.100.1 Darwin/24.0.0';
  const t = createBeaconTest();
  const res = await send(t.handler, batch(I, Object.entries(GOOD).map(([name, props]) => note(name, props, AT))), {
    headers: {
      'user-agent': UA, 'x-forwarded-for': `${IP}, 10.0.0.1`, 'x-nf-client-connection-ip': IP, 'client-ip': IP,
      'x-real-ip': IP, 'x-nf-geo': 'eyJjaXR5IjoiRGFsbGFzIn0=', 'x-country': 'US', referer: 'https://example.com/'
    }
  });
  assert.equal(res.status, 204);
  for (const store of ['app-events', 'app-caps', 'app-summaries']) {
    const text = JSON.stringify(t.blobs.dump(store));
    for (const s of [IP, UA, 'CFNetwork', 'Dallas', 'eyJjaXR5', 'example.com']) assert.ok(!text.includes(s), `${store} holds ${s}`);
  }
  for (const row of noteRows(t.blobs)) assert.deepEqual(Object.keys(row).sort(), ROW_KEYS);
  // and after a read, the summaries hold none either
  t.clock.advance(2 * DAY);
  assert.equal((await readApp(t.handler)).status, 200);
  const summaries = JSON.stringify(t.blobs.dump('app-summaries'));
  assert.ok(summaries.length > 2, 'the read kept its summaries');
  for (const s of [IP, UA, 'CFNetwork']) assert.ok(!summaries.includes(s), `app-summaries holds ${s}`);
});

// n ticks no other call gave: each its own at, a second apart, going back from `from`.
function ticker(from) {
  let t = Date.parse(from);
  return (n) => Array.from({ length: n }, () => note('list_tick', { week: '2026-10-25' }, new Date(t -= 1000).toISOString()));
}

test('the daily cap: 2,000 notes per install per UTC day are kept, the rest dropped with a 204; other installs and the next day are not touched', async () => {
  const t = createBeaconTest({ t0: '2026-10-25T08:00:00.000Z' });
  const ticks = ticker('2026-10-25T07:00:00.000Z');
  for (let i = 0; i < 9; i++) await sendOk(t.handler, batch(I, ticks(200)));
  await sendOk(t.handler, batch(I, ticks(150)));
  assert.equal(noteRows(t.blobs).length, 1950);
  const across = [note('open', { first: false }, '2026-10-25T07:00:00.000Z'), ...ticks(99)];
  await sendOk(t.handler, batch(I, across));
  const rows = noteRows(t.blobs);
  assert.equal(rows.length, DAILY_CAP, 'the first 50 of the batch were kept');
  assert.equal(rows.filter((r) => r.name === 'open').length, 1, 'in the batch\'s order');
  assert.match(t.logs.at(-1)[1], /^beacon: kept 50 of 100 \(release\); dropped \{"cap":50\}$/);
  await sendOk(t.handler, batch(I, ticks(10)));
  assert.equal(noteRows(t.blobs).length, DAILY_CAP);
  const other = installId('another');
  const others = ticks(10);
  await sendOk(t.handler, batch(other, others));
  assert.equal(noteRows(t.blobs).filter((r) => r.install === other).length, 10);
  t.clock.set('2026-10-26T00:00:00.000Z');
  const next = ticks(10);
  await sendOk(t.handler, batch(I, next));
  assert.equal(noteRows(t.blobs).filter((r) => r.install === I).length, DAILY_CAP + 10, 'a new UTC day, a new count');
  assert.deepEqual(t.blobs.dump('app-caps'), {
    [`2026-10-25/${I}`]: { n: DAILY_CAP, last: across.slice(0, 50).map(hashOf) },
    [`2026-10-25/${other}`]: { n: 10, last: others.map(hashOf) },
    [`2026-10-26/${I}`]: { n: 10, last: next.map(hashOf) }
  }, 'no hash of a note the cap turned away');
});

// The writes to the notes' and the counters' stores, and the reads, since the log was last emptied.
function storeCalls(t) {
  const n = (op, store) => t.blobs.log.filter((l) => l.op === op && l.store === store).length;
  const out = { events: n('setJSON', 'app-events'), caps: n('setJSON', 'app-caps'), reads: n('get', 'app-caps'), all: t.blobs.log.length };
  t.blobs.log.length = 0;
  return out;
}

test('a batch of 200 is one write, whatever it holds: 4 store calls for the day\'s first, 3 after, and 1 for a copy', async () => {
  const t = createBeaconTest();
  const ticks = ticker(AT);
  await sendOk(t.handler, batch(I, ticks(200)));
  assert.deepEqual(storeCalls(t), { events: 1, caps: 1, reads: 2, all: 4 }, 'the day\'s first looks at yesterday\'s counter too');
  const second = batch(I, ticks(200));
  await sendOk(t.handler, second);
  assert.deepEqual(storeCalls(t), { events: 1, caps: 1, reads: 1, all: 3 });
  await sendOk(t.handler, second);
  assert.deepEqual(storeCalls(t), { events: 0, caps: 0, reads: 1, all: 1 }, 'a copy writes nothing');
  assert.equal(noteRows(t.blobs).length, 400);
});

test('the same batch sent twice is stored once, then again with new notes behind it only the new ones are; each answer a 204, and nothing logged', async () => {
  const t = createBeaconTest();
  const ticks = ticker(AT);
  const first = [note('open', { first: true }, AT), note('week_built', GOOD.week_built, AT), ...ticks(3)];
  const more = [...first, ...ticks(2)];
  const most = [...more, note('list_opened', { week: '2026-10-25' }, AT)];
  const res = [];
  for (const events of [first, first, more, more, most]) {
    res.push((await send(t.handler, batch(I, events))).status);
    t.clock.advance(20 * 1000);
  }
  assert.deepEqual(res, [204, 204, 204, 204, 204]);
  assert.deepEqual(t.blobs.rows('app-events').map((b) => b.notes.length), [5, 2, 1], 'the first, then the new notes alone');
  assert.deepEqual(noteRows(t.blobs).map(({ name, at, props }) => ({ name, at, props })), most, 'every note, once');
  assert.deepEqual(t.blobs.dump('app-caps'), { [`2026-10-25/${I}`]: { n: most.length, last: most.map(hashOf) } }, 'the count holds no copy; the hashes are the last batch\'s, its copies among them');
  assert.deepEqual(t.logs, []);
});

test('a note is a copy only when its name, at and props are all the same, for the same install', async () => {
  const t = createBeaconTest();
  const thumb = (dinner, mark, at) => note('thumb', { dinner, mark }, at);
  await sendOk(t.handler, batch(I, [thumb('bean_chili', 'up', AT)]));
  const near = [thumb('bean_chili', 'none', AT), thumb('chicken_tacos', 'up', AT), thumb('bean_chili', 'up', '2026-10-25T11:59:00.001Z'), note('hide', { dinner: 'bean_chili', on: true }, AT)];
  await sendOk(t.handler, batch(I, [thumb('bean_chili', 'up', AT), ...near]));
  assert.equal(noteRows(t.blobs).length, 1 + near.length);
  await sendOk(t.handler, batch(installId('another'), [thumb('bean_chili', 'up', AT)]));
  assert.equal(noteRows(t.blobs).length, 2 + near.length, 'another install\'s is its own');
  // the same instant written another way, and its props in another order, are the same note
  await sendOk(t.handler, batch(installId('another'), [note('thumb', { mark: 'up', dinner: 'bean_chili' }, '2026-10-25T06:59:00-05:00')]));
  assert.equal(noteRows(t.blobs).length, 2 + near.length);
});

test('a release build\'s note is no copy of the same one a dev build on that phone sent: it is stored, once', async () => {
  const t = createBeaconTest();
  const events = [note('open', { first: true }, AT), note('trial_started', { plan: 'yearly', offer: 'free_week' }, AT)];
  for (const build of ['dev', 'dev', 'release', 'release']) {
    await sendOk(t.handler, batch(I, events, { build }));
    t.clock.advance(1000); // the key begins with the time, so the batches read back in order
  }
  assert.deepEqual(noteRows(t.blobs).map((r) => `${r.build} ${r.name}`), ['dev open', 'dev trial_started', 'release open', 'release trial_started']);
});

test('a copy sent across midnight UTC is known by yesterday\'s counter; the new notes behind it start the new day\'s; a copy that comes days later is stored again', async () => {
  const t = createBeaconTest({ t0: '2026-10-25T23:59:58.000Z' });
  const ticks = ticker(AT);
  const first = ticks(4);
  await sendOk(t.handler, batch(I, first));
  t.clock.set('2026-10-26T00:00:03.000Z');
  await sendOk(t.handler, batch(I, first));
  assert.equal(noteRows(t.blobs).length, 4, 'a copy, whole');
  assert.deepEqual(Object.keys(t.blobs.dump('app-caps')), [`2026-10-25/${I}`], 'nothing kept, so no counter for the new day');
  const more = [...first, ...ticks(2)];
  await sendOk(t.handler, batch(I, more));
  assert.equal(noteRows(t.blobs).length, 6);
  assert.deepEqual(t.blobs.dump('app-caps')[`2026-10-26/${I}`], { n: 2, last: more.map(hashOf) }, 'only the new ones count toward the new day');
  await sendOk(t.handler, batch(I, more));
  assert.equal(noteRows(t.blobs).length, 6, 'and now by today\'s own');
  t.clock.set('2026-10-28T00:00:00.000Z');
  await sendOk(t.handler, batch(I, more));
  assert.equal(noteRows(t.blobs).length, 12, 'two days on, no counter is looked at: stored again');
});

test('the cap with copies in the batch: a copy takes no room, and a note the cap turned away is no copy the next day', async () => {
  const t = createBeaconTest({ t0: '2026-10-25T23:00:00.000Z' });
  const ticks = ticker('2026-10-25T07:00:00.000Z');
  for (let i = 0; i < 9; i++) await sendOk(t.handler, batch(I, ticks(200)));
  const last = ticks(100);
  await sendOk(t.handler, batch(I, last)); // 1,900
  const news = ticks(100);
  await sendOk(t.handler, batch(I, [...last, ...news])); // the 100 copies take no room: 2,000
  assert.equal(noteRows(t.blobs).length, DAILY_CAP);
  assert.equal(t.blobs.dump('app-caps')[`2026-10-25/${I}`].n, DAILY_CAP);
  assert.deepEqual(t.logs, [], 'nothing was turned away');

  const u = createBeaconTest({ t0: '2026-10-25T23:00:00.000Z' });
  const base = ticks(195);
  await u.blobs.getStore({ name: 'app-caps' }).setJSON(`2026-10-25/${I}`, { n: DAILY_CAP - 197 }); // a counter from before SITE-18
  await sendOk(u.handler, batch(I, base)); // 1,998
  const five = ticks(5);
  await sendOk(u.handler, batch(I, [...base, ...five]));
  assert.equal(noteRows(u.blobs).length, 197, 'two of the five fit');
  assert.deepEqual(u.logs.at(-1), ['log', 'beacon: kept 2 of 200 (release), 195 stored before; dropped {"cap":3}']);
  u.clock.set('2026-10-26T00:00:01.000Z');
  await sendOk(u.handler, batch(I, [...base, ...five]));
  assert.equal(noteRows(u.blobs).length, 200, 'the other three, on the new day');
  assert.deepEqual(noteRows(u.blobs).slice(-3).map((r) => r.at), five.slice(2).map((n) => n.at));
});

test('a write that fails is a 500 and the day\'s count is not raised, so the app sends the batch again, and then it is stored whole', async () => {
  const blobs = createMemoryBlobs();
  let down = true;
  const getStore = (opts) => {
    const store = blobs.getStore(opts);
    if (opts.name !== 'app-events') return store;
    return { ...store, setJSON: async (...args) => { if (down) throw new Error('blobs down'); return store.setJSON(...args); } };
  };
  const t = createBeaconTest({ blobs: { ...blobs, getStore } });
  const events = [note('open', { first: true }, AT), note('list_opened', { week: '2026-10-25' }, AT)];
  const { context, waiting } = netlifyContext();
  for (const opts of [{}, { context }]) {
    const res = await send(t.handler, batch(I, events), opts);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'internal error' });
    assert.equal(blobs.rows('app-caps').length, 0);
    assert.equal(t.logs.at(-1)[0], 'error');
  }
  assert.equal(waiting.length, 0, 'nothing left for after a 500');
  down = false;
  await sendOk(t.handler, batch(I, events));
  assert.equal(noteRows(t.blobs).length, 2, 'none was taken for a copy');
});

test('a counter that can\'t be read counts as none: the batch is stored, a note at worst twice, never lost', async () => {
  const t = createBeaconTest();
  const events = ticker(AT)(3);
  await sendOk(t.handler, batch(I, events));
  t.blobs.failing.add(`app-caps:2026-10-25/${I}`);
  t.blobs.failing.add(`app-caps:2026-10-24/${I}`);
  await sendOk(t.handler, batch(I, events));
  assert.equal(noteRows(t.blobs).length, 6);
  t.blobs.failing.clear();
  for (const broken of [{ n: 3, last: 'x' }, { n: 'x' }, [], 7]) {
    await t.blobs.getStore({ name: 'app-caps' }).setJSON(`2026-10-25/${I}`, broken);
    const before = noteRows(t.blobs).length;
    await sendOk(t.handler, batch(I, events));
    assert.equal(noteRows(t.blobs).length, before + 3, JSON.stringify(broken));
  }
});

test('with Netlify\'s waitUntil the answer comes once the batch is stored, before the counter is written; a counter that isn\'t written is logged and loses nothing', async () => {
  const blobs = createMemoryBlobs();
  let release;
  let fail = false;
  const getStore = (opts) => {
    const store = blobs.getStore(opts);
    if (opts.name !== 'app-caps') return store;
    return { ...store, setJSON: async (...args) => {
      await new Promise((r) => { release = r; });
      if (fail) throw new Error('caps down');
      return store.setJSON(...args);
    } };
  };
  const t = createBeaconTest({ blobs: { ...blobs, getStore } });
  const ticks = ticker(AT);
  const first = ticks(3);
  const one = netlifyContext();
  assert.equal((await send(t.handler, batch(I, first), { context: one.context })).status, 204);
  assert.equal(noteRows(blobs).length, 3, 'stored before the answer');
  assert.equal(blobs.rows('app-caps').length, 0, 'the counter is still to come');
  assert.equal(one.waiting.length, 1);
  release();
  await Promise.all(one.waiting);
  assert.deepEqual(blobs.dump('app-caps'), { [`2026-10-25/${I}`]: { n: 3, last: first.map(hashOf) } });

  fail = true;
  const two = netlifyContext();
  const more = [...first, ...ticks(1)];
  assert.equal((await send(t.handler, batch(I, more), { context: two.context })).status, 204);
  release();
  await Promise.all(two.waiting); // settled, never thrown after the answer
  assert.match(t.logs.at(-1).join(' '), /^error beacon: the counter was not written Error: caps down$/);
  assert.equal(noteRows(blobs).length, 4);
  fail = false;
  const three = netlifyContext();
  assert.equal((await send(t.handler, batch(I, more), { context: three.context })).status, 204);
  release();
  await Promise.all(three.waiting);
  assert.equal(noteRows(blobs).length, 5, 'the note its counter missed is stored twice; it counts once in the read');
});

test('methods: OPTIONS 204; PUT and DELETE 405 with Allow: POST; a GET is the read and needs the admin key', async () => {
  const t = createBeaconTest();
  assert.equal((await send(t.handler, null, { method: 'OPTIONS', raw: '' })).status, 204);
  for (const method of ['PUT', 'DELETE', 'PATCH']) {
    const res = await send(t.handler, batch(I, []), { method });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get('allow'), 'POST');
  }
  const get = await send(t.handler, null, { method: 'GET' });
  assert.equal(get.status, 401);
  assert.equal(t.blobs.rows('app-events').length, 0);
});
