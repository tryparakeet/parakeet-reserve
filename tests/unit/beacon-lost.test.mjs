// What the app's receiver doesn't take is counted (SITE-30; parakeet-app's docs/BEACON.md §4, Dec 30): a dropped note is
// still answered 204, and the app never sends it again; and it throws away a batch that's refused whole (a 400). The counts
// are by the day in Dallas, the build, the version, the kind of phone and appstore, by the reason and the names, never with
// a value or an App ID. A name that isn't ours is kept only when it looks like one, and 20 of them a day.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BODY, MAX_NOTES, DAILY_CAP, MOST_NAMES } from '../../netlify/functions/beacon.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { createBeaconTest, send, sendOk, batch, note, noteRows, lostValues, netlifyContext, installId } from '../helpers/beacon.mjs';
import { DAY, HOUR } from '../helpers/http.mjs';

const I = installId('somebody');
const AT = '2026-10-25T11:59:00.000Z'; // a minute before the batches arrive
const FROM = { day: '2026-10-25', build: 'release', version: '1.2.0', phone: 'iphone' };
const V = { version: '1.2.0' };
const open = note('open', { first: true }, AT);

// Every text the stores hold.
const everything = (blobs) => [...blobs.stores.values()].flatMap((data) => [...data].map(([key, value]) => `${key} ${value}`)).join('\n');

test('a batch with dropped notes keeps one more value beside it: what they were dropped for, by reason and by name; no value, no App ID, and not the minute', async () => {
  const bad = [
    note('made_up', { a: 1 }, AT), // name
    note('heard', { where: 'my_neighbor' }, AT), note('heard', { where: 'the_radio' }, AT), // value, twice
    note('heard', {}, AT), // missing
    note('subscribed', { plan: 'yearly', coupon: 'WELCOME20' }, AT), // prop
    note('open', {}, 'yesterday'), // at
    note('open', {}, '2025-10-25T11:59:00.000Z'), // when
    note('open', 'first', AT), // props
    'a note' // shape
  ];
  for (const [opts, says] of [[{ ...V }, {}], [{ ...V, appstore: false }, { appstore: false }], [{ ...V, appstore: true }, { appstore: true }], [{ ...V, phone: 'android' }, { phone: 'android' }], [{ ...V, build: 'dev', appstore: false }, { build: 'dev', appstore: false }], [{ version: 'none of it' }, { version: '' }]]) {
    const t = createBeaconTest();
    await sendOk(t.handler, batch(I, [open, ...bad], opts));
    assert.equal(noteRows(t.blobs).length, 1, 'the good note is kept');
    assert.deepEqual(lostValues(t.blobs), [{
      ...FROM, ...says,
      dropped: { 'name:made_up': 1, 'value:heard:where': 2, 'missing:heard:where': 1, 'prop:subscribed:coupon': 1, 'at:open': 1, 'when:open': 1, 'props:open': 1, shape: 1 }
    }]);
    const [key, value] = [...t.blobs.stores.get('app-events')].find(([k]) => k.endsWith('-lost'));
    assert.match(key, /^2026-10-25\/12\/[0-9a-f]{16}-lost$/, 'in the hour it came, with no more of the time');
    for (const secret of [I, 'my_neighbor', 'the_radio', 'WELCOME20', 'yesterday', '2025-10-25', 'a note', '11:59', '12:00']) assert.ok(!value.includes(secret), `it holds ${secret}`);
  }
});

test('nothing is dropped, nothing more is kept: the same store calls as before', async () => {
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [open], V));
  assert.deepEqual(Object.keys(t.blobs.dump('app-events')).map((k) => k.replace(/^.*-/, '')), ['batch']);
  assert.deepEqual(Object.keys(t.blobs.dump('app-caps')), [`2026-10-25/${I}`]);
  assert.equal(t.blobs.log.length, 4);
  await sendOk(t.handler, batch(I, [], V));
  assert.equal(t.blobs.log.length, 4, 'an empty batch touches no store');
});

test('the day is the one in Dallas: a batch at 11 pm there is counted under that day, whatever the date in UTC', async () => {
  for (const [t0, day] of [['2026-12-31T05:59:59.000Z', '2026-12-30'], ['2026-12-31T06:00:00.000Z', '2026-12-31'], ['2026-07-02T04:59:59.000Z', '2026-07-01'], ['2026-07-02T05:00:00.000Z', '2026-07-02']]) {
    const t = createBeaconTest({ t0 });
    await sendOk(t.handler, batch(I, [note('made_up', {}, t0)], V));
    await send(t.handler, null, { raw: 'not json' });
    assert.deepEqual(lostValues(t.blobs).map((v) => v.day), [day, day], t0);
    assert.ok(Object.keys(t.blobs.dump('app-events')).every((k) => k.startsWith(`${t0.slice(0, 10)}/${t0.slice(11, 13)}/`)), 'the key is by UTC, as every key there');
  }
});

test('a batch refused whole is counted by its reason and by what it says of itself in our own words; a wrong key and a missing setting are not', async () => {
  const none = { day: '2026-10-25', build: '', version: '', phone: '' };
  const wide = JSON.stringify(batch(I, [open], V)).slice(0, -1) + `,"pad":"${'x'.repeat(MAX_BODY)}"}`;
  const many = Array.from({ length: MAX_NOTES + 1 }, () => open);
  for (const [error, body, says, opts] of [
    ['too large', null, none, { raw: wide }],
    ['too large', null, none, { raw: '{}', headers: { 'content-length': String(MAX_BODY + 1) } }],
    ['bad json', null, none, { raw: 'not json' }],
    ['bad json', null, none, { raw: '[]' }],
    ['bad install', batch('me@example.com', [open], { ...V, appstore: false }), { ...FROM, appstore: false }],
    ['bad install', { events: [] }, { ...none, phone: 'iphone' }],
    ['bad build', batch(I, [open], { ...V, build: 'beta', phone: 'android' }), { ...FROM, build: '', phone: 'android' }],
    ['bad phone', batch(I, [open], { ...V, phone: 'Pixel 9', appstore: 'yes' }), { ...FROM, phone: '' }],
    ['bad phone', batch(I, [open], { version: '<b>1</b>', phone: null, build: 'dev' }), { ...none, build: 'dev' }],
    ['bad events', batch(I, 'open', { ...V, phone: 'iphone', appstore: true }), { ...FROM, appstore: true }],
    ['too many notes', batch(I, many, V), FROM]
  ]) {
    const t = createBeaconTest();
    const res = await send(t.handler, body, opts);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error });
    assert.deepEqual(lostValues(t.blobs), [{ ...says, refused: error }], error);
    assert.equal(t.blobs.log.length, 1, 'one write, and nothing read');
    for (const secret of [I, 'me@example.com', 'beta', 'Pixel', '<b>', '"yes"']) assert.ok(!everything(t.blobs).includes(secret), `it holds ${secret}`);
  }
  const t = createBeaconTest();
  assert.equal((await send(t.handler, batch(I, 'open'), { key: 'wrong' })).status, 401);
  assert.equal((await send(createBeaconTest({ blobs: t.blobs, env: { BEACON_KEY: undefined } }).handler, batch(I, 'open'))).status, 503);
  assert.equal(t.blobs.log.length, 0);
});

test('of 21 made-up names 20 are kept and the last is the one line "?": in one batch, over many, and on each day in Dallas; a name of ours is never counted among them', async () => {
  const letters = 'abcdefghijklmnopqrstu';
  const made = [...letters].map((c) => `made_up_${c}`);
  assert.equal(made.length, MOST_NAMES + 1);
  const twenty = Object.fromEntries(made.slice(0, 20).map((name) => [`name:${name}`, 1]));
  const summed = (blobs, day) => {
    const out = {};
    for (const v of lostValues(blobs).filter((x) => x.day === day)) for (const [k, n] of Object.entries(v.dropped)) out[k] = (out[k] || 0) + n;
    return out;
  };

  const one = createBeaconTest();
  await sendOk(one.handler, batch(I, made.map((name) => note(name, {}, AT)), V));
  assert.deepEqual(summed(one.blobs, FROM.day), { ...twenty, 'name:?': 1 });
  assert.ok(!everything(one.blobs).includes(made[20]), 'the 21st is nowhere');

  const many = createBeaconTest();
  for (const [i, name] of made.entries()) await sendOk(many.handler, batch(installId(`phone ${i}`), [note(name, {}, AT)], V));
  await sendOk(many.handler, batch(installId('one more'), [note(made[3], {}, AT), note('another_one', {}, AT), note('heard', { made_up_prop: 1 }, AT), note('heard', { how: 1 }, AT), note('open', { zip3: '752' }, AT)], V));
  assert.deepEqual(summed(many.blobs, FROM.day), {
    ...twenty, [`name:${made[3]}`]: 2, 'name:?': 2,
    'prop:heard:?': 1, // the day is full, of the notes' names and the props' together
    'prop:heard:how': 1, 'prop:open:zip3': 1 // two props of other notes: ours, so they're always kept
  });
  assert.equal(many.blobs.dump('app-caps')[`${FROM.day}/names`].length, 20);

  // midnight UTC is still the same day in Dallas; its own midnight begins the next twenty
  many.clock.set('2026-10-26T00:30:00.000Z');
  await sendOk(many.handler, batch(installId('late'), [note('late_one', {}, AT)], V));
  assert.equal(summed(many.blobs, FROM.day)['name:?'], 3);
  many.clock.set('2026-10-26T05:00:00.000Z');
  await sendOk(many.handler, batch(installId('next day'), [note('late_one', {}, AT)], V));
  assert.deepEqual(summed(many.blobs, '2026-10-26'), { 'name:late_one': 1 });
});

test('a name that doesn\'t look like ours is the one line "?" from the start, in the store and in the log, and takes no room', async () => {
  const odd = ['Open', 'open ', 'heard2', 'made-up', 'made.up', 'a'.repeat(33), 'someone@example.com', '2145550123', 'név', '', '__proto__!', 'constructor()', 'a b', 42, null, true, {}, ['open']];
  const t = createBeaconTest();
  await sendOk(t.handler, batch(I, [
    ...odd.map((name) => note(name, {}, AT)),
    note('open', { Zip: 1 }, AT), note('open', { 'someone@example.com': 1 }, AT), note('open', { first2: 1 }, AT),
    note('a'.repeat(32), {}, AT), note('__proto__', {}, AT), note('constructor', {}, AT), note('hasOwnProperty', {}, AT), note('undefined', {}, AT)
  ], V));
  const dropped = { 'name:?': odd.length + 1, 'prop:open:?': 3, [`name:${'a'.repeat(32)}`]: 1, 'name:__proto__': 1, 'name:constructor': 1, 'name:undefined': 1 };
  assert.deepEqual(lostValues(t.blobs), [{ ...FROM, dropped }]);
  assert.deepEqual(t.blobs.dump('app-caps')[`${FROM.day}/names`], ['a'.repeat(32), '__proto__', 'constructor', 'undefined']);
  assert.deepEqual(JSON.parse(t.logs[0][1].replace(/^[^{]*/, '')), dropped);
  for (const secret of ['someone@example.com', '2145550123', 'név']) assert.ok(!everything(t.blobs).includes(secret) && !JSON.stringify(t.logs).includes(secret), secret);
});

test('a batch that comes again, the 204 unheard, counts its dropped notes once, alone or with new notes behind them; a release build\'s and a dev build\'s are each their own', async () => {
  const bad = note('made_up', { a: 1 }, AT);
  const worse = note('heard', { where: 'x' }, AT);
  const t = createBeaconTest();
  for (const events of [[open, bad], [open, bad], [open, bad, worse], [open, bad, worse]]) await sendOk(t.handler, batch(I, events, V));
  assert.deepEqual(lostValues(t.blobs).map((v) => v.dropped).sort((a, b) => ('name:made_up' in b) - ('name:made_up' in a)), [{ 'name:made_up': 1 }, { 'value:heard:where': 1 }]);
  assert.equal(noteRows(t.blobs).length, 1);
  assert.deepEqual(t.logs.map((l) => l[1]), ['beacon: kept 1 of 2 (release); dropped {"name:made_up":1}', 'beacon: kept 0 of 3 (release), 1 stored before; dropped {"value:heard:where":1}']);
  // nothing but dropped notes, across midnight UTC
  const u = createBeaconTest({ t0: '2026-10-25T23:59:59.000Z' });
  await sendOk(u.handler, batch(I, [bad], V));
  u.clock.set('2026-10-26T00:00:09.000Z');
  await sendOk(u.handler, batch(I, [bad], V));
  assert.equal(lostValues(u.blobs).length, 1);
  await sendOk(u.handler, batch(I, [bad], { ...V, build: 'dev' }));
  await sendOk(u.handler, batch(installId('somebody else'), [bad], V));
  assert.deepEqual(lostValues(u.blobs).map((v) => v.build).sort(), ['dev', 'release', 'release']);
});

test('a note nested too deep to be written out again costs no other note: it is counted as dropped, and once when it comes again', async () => {
  const deep = '['.repeat(15000) + ']'.repeat(15000);
  const t = createBeaconTest();
  const raw = JSON.stringify(batch(I, [open, 'deep', note('heard', { where: 'deep' }, AT)], V)).replaceAll('"deep"', deep);
  for (let n = 1; n <= 2; n++) {
    assert.equal((await send(t.handler, null, { raw })).status, 204);
    assert.deepEqual([noteRows(t.blobs).length, lostValues(t.blobs).map((v) => v.dropped)], [1, [{ shape: 1, 'value:heard:where': 1 }]], `time ${n}`);
  }
});

test('the notes past the daily cap are counted as cap, and a write of the notes that fails counts nothing until they are stored', async () => {
  const t = createBeaconTest();
  await t.blobs.getStore({ name: 'app-caps' }).setJSON(`2026-10-25/${I}`, { n: DAILY_CAP - 1, last: [] });
  await sendOk(t.handler, batch(I, [open, note('list_opened', { week: '2026-10-25' }, AT), note('list_tick', { week: '2026-10-25' }, AT), note('made_up', {}, AT)], V));
  assert.deepEqual(lostValues(t.blobs), [{ ...FROM, dropped: { 'name:made_up': 1, cap: 2 } }]);

  const u = createBeaconTest();
  u.blobs.breaks = ({ op, key }) => op === 'setJSON' && key.endsWith('-batch');
  const body = batch(I, [open, note('made_up', {}, AT)], V);
  assert.equal((await send(u.handler, body)).status, 500);
  assert.deepEqual([u.blobs.rows('app-events'), u.blobs.rows('app-caps')], [[], []]);
  u.blobs.breaks = null;
  await sendOk(u.handler, body);
  assert.equal(lostValues(u.blobs).length, 1, 'the app sent it again, and it counts once');
});

test('the answer never waits for these counts and never changes with them: a write is tried twice under one key, and one that fails both times is only logged', async () => {
  for (const [body, status] of [[batch(I, [open, note('made_up', {}, AT)], V), 204], [batch(I, 'open', V), 400]]) {
    // held back until the test lets it go
    const blobs = createMemoryBlobs();
    const held = [];
    const getStore = (opts) => {
      const store = blobs.getStore(opts);
      return { ...store, setJSON: async (key, value) => { if (key.endsWith('-lost')) await new Promise((r) => held.push(r)); return store.setJSON(key, value); } };
    };
    const t = createBeaconTest({ blobs: { ...blobs, getStore } });
    const { context, waiting } = netlifyContext();
    assert.equal((await send(t.handler, body, { context })).status, status, 'answered while the count is still to come');
    assert.equal(lostValues(blobs).length, 0);
    for (let i = 0; i < 100 && !held.length; i++) await new Promise((r) => setImmediate(r));
    assert.equal(held.length, 1, 'the count is on its way');
    held.forEach((go) => go());
    await Promise.all(waiting);
    assert.equal(lostValues(blobs).length, 1);

    // the first try fails, before or after it was done
    for (const how of [true, 'after']) {
      const u = createBeaconTest();
      let tries = 0;
      u.blobs.breaks = ({ op, key }) => (op === 'setJSON' && key.endsWith('-lost') && ++tries === 1 ? how : false);
      assert.equal((await send(u.handler, body)).status, status);
      assert.deepEqual([tries, lostValues(u.blobs).length], [2, 1], 'one value, whether the first was written or not');
      assert.ok(!u.logs.some(([kind]) => kind === 'error'));
    }
    // both fail, or the day's list of names can't be read
    const v = createBeaconTest();
    v.blobs.breaks = ({ op, key }) => op === 'setJSON' && key.endsWith('-lost');
    assert.equal((await send(v.handler, body)).status, status);
    assert.equal(lostValues(v.blobs).length, 0);
    assert.match(v.logs.at(-1).join(' '), /^error beacon: what was not taken was not counted Error: /);
    assert.ok(!v.logs.at(-1).join(' ').includes(I), 'the error names the key, which holds no App ID');
    assert.equal(noteRows(v.blobs).length, status === 204 ? 1 : 0, 'the good note is stored all the same');
  }
});

test('two batches at the same moment can both find room for a name; the values stay as they are, and the list of the day is never more than 20', async () => {
  const t = createBeaconTest();
  await t.blobs.getStore({ name: 'app-caps' }).setJSON(`${FROM.day}/names`, Array.from({ length: 19 }, (_, i) => `name_${'abcdefghijklmnopqrs'[i]}`));
  await Promise.all(['one_more', 'and_one_more'].map((name, i) => sendOk(t.handler, batch(installId(`at once ${i}`), [note(name, {}, AT)], V))));
  assert.equal(t.blobs.dump('app-caps')[`${FROM.day}/names`].length, 20);
  assert.equal(lostValues(t.blobs).length, 2);
  // a list that isn't one counts as none
  t.clock.advance(DAY);
  await t.blobs.getStore({ name: 'app-caps' }).setJSON('2026-10-26/names', { not: 'a list' });
  await sendOk(t.handler, batch(installId('later'), [note('one_more', {}, AT)], V));
  assert.deepEqual(t.blobs.dump('app-caps')['2026-10-26/names'], ['one_more']);
  t.clock.advance(HOUR);
});
