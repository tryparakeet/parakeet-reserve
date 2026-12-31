// /admin/app/delete through beacon-delete.mjs's createHandler() (parakeet-app's docs/SITE-19-DELETE-ONE-APP-IDS-COUNTS.md):
// opening it deletes nothing; the key; an id that isn't one; one App ID's rows, facts and counters gone with every other
// install's numbers the same; an App ID on the list of ours, off it too; a read writing a summary back in the middle; a run
// cut by its budget, then finished; a store that fails; the count and the days it shows; and a log that holds counts only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler as createBeacon } from '../../netlify/functions/beacon.mjs';
import { createBeaconTest, sendOk, readApp, readJson, batch, note, noteRows, storeOld, installId, ADMIN_KEY, BEACON_KEY } from '../helpers/beacon.mjs';
import { deleter, address, open, post, parse, find, press, erase, AGAIN } from '../helpers/delete-page.mjs';
import { MINUTE } from '../helpers/http.mjs';

const LAUNCH_AT = '2026-12-01T00:00:00-06:00';
const NOW = '2026-12-23T18:30:00.000Z';
const ID = installId('the one');
const OTHERS = ['b', 'c', 'd'].map(installId);
const STORES = ['app-events', 'app-summaries', 'app-caps'];
const OURS = 'app-ours';

const DELETED = (n) => `Deleted: ${n}. If they still have the app, it keeps counting from now on.`;
const NOTHING = 'Nothing is kept for this App ID.';
const OFF_THE_LIST = 'It’s off the list of ours.';

const held = (blobs, id = ID) => [...STORES, OURS].filter((s) => [...blobs.stores.get(s) || []].some(([key, text]) => key.includes(id) || text.includes(id)));
const mark = (t, id) => t.blobs.getStore({ name: OURS }).setJSON(id, {});

// Every line the function logged is its name and counts: no id, no key, nothing else.
function onlyCounts(d) {
  for (const l of d.logs) {
    assert.match(l, /^beacon-delete: (find )?\{("[a-z]+":(\d+|true|false),?)+\}$/);
    assert.ok(!l.includes(ID) && !l.includes(ADMIN_KEY) && !l.includes(BEACON_KEY));
  }
}

async function sendAt(t, iso, install, notes, opts) {
  t.clock.set(Date.parse(iso) + 5 * MINUTE);
  await sendOk(t.handler, batch(install, notes.map(([name, props]) => note(name, props, iso)), opts));
}

const week = (chain, total) => ['week_built', { week: '2026-12-21', kind: 'first', nights: 5, total, budget: 100, chain, zip3: '752', dinners: ['bean_chili'] }];
const setup = (chain) => ['onboarding_done', { chain, zip3: '752', people: 2, nights: 5, diet: 'anything', budget: 100 }];
const open1 = ['open', { first: true }];
const tick = ['list_tick', { week: '2026-12-21' }];

// Four installs on Dec 21, 22 and 23 (today, its hour open): batches, rows stored the old way and dev rows. Without the
// one to delete when `the` is false, everything else the same.
async function scenario({ the = true, env = { LAUNCH_AT } } = {}) {
  const t = createBeaconTest({ env });
  const days = ['2026-12-21', '2026-12-22', '2026-12-23'];
  for (const [n, day] of days.entries()) {
    for (const [i, id] of [ID, ...OTHERS].entries()) {
      if (id === ID && !the) continue;
      if (id === OTHERS[2] && n !== 1) continue;
      await sendAt(t, `${day}T1${i}:00:00.000Z`, id, n ? [tick, ['cooked', { dinner: 'bean_chili', week: '2026-12-21', night: 'mon', on: true }]] : [open1, setup('aldi'), week('aldi', 60 + i)]);
      const received = `${day}T15:0${i}:00.000Z`;
      await storeOld(t.blobs, { install: id, build: 'release', version: '1.1.0', received, notes: [note('thumb', { dinner: 'salmon_rice', mark: 'up' }, received), note('paywall_seen', { from: 'week' }, received)] });
      await sendAt(t, `${day}T16:00:0${i}.000Z`, id, [tick], { build: 'dev' });
    }
  }
  for (const id of the ? [ID, OTHERS[0]] : [OTHERS[0]]) await sendAt(t, '2026-12-23T18:10:00.000Z', id, [['price_typed', { item: 'rice', chain: 'aldi' }]]);
  t.clock.set(NOW);
  return t;
}
const ITS_NOTES = 3 + 2 + 2 + 3 * 2 + 3 + 1; // its batches, its old rows, its dev rows, and the open hour's

test('opening the address deletes nothing and reads no store, whatever it carries: the page with an empty field', async () => {
  const t = await scenario();
  const d = deleter(t);
  assert.equal((await parse(await post(d, { id: ID }))).button, 'Delete', 'a POST that doesn\'t say which button is a Find');
  assert.equal(t.blobs.log.filter((l) => l.op === 'delete').length, 0);
  assert.deepEqual(noteRows(t.blobs).filter((n) => n.install === ID).length, ITS_NOTES);
  t.blobs.log.length = 0;
  const before = JSON.stringify(STORES.map((s) => t.blobs.dump(s)));
  for (const more of [{}, { id: ID }, { id: ID, do: 'delete' }, { id: ID, do: 'find', progress: '{}' }]) {
    const res = await open(d, more);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.match(res.headers.get('content-security-policy'), /^default-src 'none'; style-src 'self'; form-action 'self';.*frame-ancestors 'none'$/);
    const page = await parse(res);
    assert.match(page.html, /<h1>Delete one person’s counts<\/h1>/);
    assert.match(page.html, /<label for="id">App ID, email address or visitor’s id<\/label>/);
    assert.equal(page.button, 'Find');
    assert.deepEqual(page.fields, { id: '', do: 'find' });
    assert.deepEqual(page.words, []);
    assert.ok(!page.html.includes(ID) && !page.html.includes(ADMIN_KEY), 'neither the id nor the key is in the page');
    assert.doesNotMatch(page.html, /<script|<img|action=/);
  }
  assert.deepEqual(t.blobs.log, []);
  assert.equal(JSON.stringify(STORES.map((s) => t.blobs.dump(s))), before);
  assert.deepEqual(d.logs, []);
});

test('without the key, with a wrong one or with none set it answers as /admin/app does, to a GET and a POST; other methods are a 405; nothing is touched', async () => {
  const t = await scenario();
  t.blobs.log.length = 0;
  const d = deleter(t);
  for (const key of [null, '', 'wrong', BEACON_KEY]) {
    const read = await readApp(t.handler, { key });
    for (const res of [await open(d, { key }), await post(d, { id: ID, do: 'delete' }, { key }), await post(d, { id: ID, do: 'delete', key: ADMIN_KEY }, { key })]) {
      assert.equal(res.status, 401);
      assert.equal(await res.text(), await read.clone().text());
      for (const [name, value] of read.headers) assert.equal(res.headers.get(name), value, name);
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    }
  }
  const none = deleter(t, { env: {} });
  const bare = await readApp(createBeacon({ getStore: t.blobs.getStore, env: {}, now: t.clock.now }));
  for (const res of [await open(none), await post(none, { id: ID, do: 'delete' })]) {
    assert.equal(res.status, 503);
    assert.equal(await res.text(), await bare.clone().text());
  }
  for (const method of ['PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
    const res = await d.handler(new Request(address(), { method }));
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, POST');
  }
  assert.deepEqual(t.blobs.log, []);
});

test('an id that isn\'t a whole UUID is turned away, for Find and Delete, and the stores aren\'t asked; spaces and capitals are put right', async () => {
  const t = await scenario();
  t.blobs.log.length = 0;
  const d = deleter(t);
  for (const id of ['', ' ', ID.slice(1), `${ID}0`, ID.replace(/-/g, ''), `${ID} ${OTHERS[0]}`, `x${ID.slice(1)}`, '"><script>', '../day', '%']) {
    for (const what of ['find', 'delete']) {
      const res = await post(d, { id, do: what });
      assert.equal(res.status, 400, id);
      const page = await parse(res);
      assert.deepEqual(page.words, ['That isn’t a whole App ID, an email address or a visitor’s id.']);
      assert.equal(page.button, 'Find');
      assert.equal(page.fields.id, id.trim(), 'what was typed stays in the field');
      assert.ok(!page.html.includes('<script'), 'as words, never as HTML');
    }
  }
  assert.equal((await parse(await post(d, { do: 'delete' }))).status, 400);
  assert.deepEqual(t.blobs.log, []);
  const page = await find(d, `\n  ${ID.toUpperCase()}\u00a0 `);
  assert.equal(page.fields.id, ID);
  assert.equal(page.button, 'Delete');
});

for (const summed of [false, true]) {
  test(`one App ID over three days, one of them open: batches, older rows and dev rows, all gone, and the read is as if it never was (${summed ? 'summaries kept before' : 'no summaries yet'})`, async () => {
    const t = await scenario();
    const without = await scenario({ the: false });
    const d = deleter(t);
    const before = await readJson(t.handler);
    assert.equal(before.real_people.iphone.installs, 4);
    assert.equal(before.dev.installs, 4);
    if (!summed) t.blobs.stores.get('app-summaries').clear();
    const deletedBefore = t.blobs.log.filter((l) => l.op === 'delete').length;

    const found = await find(d, ID);
    assert.deepEqual(found.words, [ID, `This App ID has ${ITS_NOTES} notes, from Dec 21 to Dec 23, 2026.`, 'Delete them? This can’t be undone.']);
    assert.equal(found.button, 'Delete');
    assert.equal(t.blobs.log.filter((l) => l.op === 'delete').length, deletedBefore, 'Find deletes nothing');
    assert.deepEqual(held(t.blobs), STORES);

    const others = noteRows(t.blobs).filter((r) => r.install !== ID);
    const counters = Object.keys(t.blobs.dump('app-caps')).filter((k) => !k.includes(ID));
    const done = await press(d, found);
    assert.deepEqual(done.words, [DELETED(`${ITS_NOTES} notes`)]);
    assert.equal(done.button, null);
    assert.deepEqual(held(t.blobs), [], 'no row, summary or counter holds the id');
    assert.deepEqual(noteRows(t.blobs), others, 'every other row is there');
    assert.deepEqual(Object.keys(t.blobs.dump('app-caps')), counters);

    const after = await readJson(t.handler);
    assert.equal(after.real_people.iphone.installs, 3);
    assert.deepEqual(after, await readJson(without.handler), 'the whole read is the one of a store it was never in');
    assert.deepEqual((await find(d, ID)).words, [NOTHING]);
    assert.deepEqual((await erase(d, ID)).words, [NOTHING]);
    onlyCounts(d);
  });
}

test('a copy stored twice counts once; one note is "1 note" and one day "on"; the days are in Dallas, each with its year when they differ', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const d = deleter(t);
  // 5:30 am UTC on Jan 1 is still Dec 31 in Dallas; the same note arrives again days later
  await sendAt(t, '2027-01-01T05:30:00.000Z', ID, [tick]);
  t.clock.set('2027-01-05T12:00:00.000Z');
  await sendOk(t.handler, batch(ID, [note(...tick, '2027-01-01T05:30:00.000Z')]));
  assert.equal(noteRows(t.blobs).length, 2);
  assert.deepEqual((await find(d, ID)).words.slice(1), ['This App ID has 1 note, on Dec 31, 2026.', 'Delete them? This can’t be undone.']);
  await sendAt(t, '2027-01-05T13:00:00.000Z', ID, [tick]);
  assert.equal((await find(d, ID)).words[1], 'This App ID has 2 notes, from Dec 31, 2026 to Jan 5, 2027.');
  assert.deepEqual((await erase(d, ID)).words, [DELETED('2 notes')]);
  assert.deepEqual(held(t.blobs), []);
});

test('an App ID that is all a day holds: the day\'s summaries go too, though no row is left to find them by', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await sendAt(t, '2026-12-20T10:00:00.000Z', ID, [open1]);
  t.clock.set(NOW);
  await readJson(t.handler);
  // a Delete cut right after the rows: the summaries still hold it
  t.blobs.stores.get('app-events').clear();
  assert.deepEqual(held(t.blobs), ['app-summaries', 'app-caps']);
  const d = deleter(t);
  const page = await find(d, ID);
  assert.deepEqual(page.words, [ID, AGAIN('Delete')], 'Find doesn\'t say that nothing is kept');
  await press(d, page);
  assert.deepEqual(held(t.blobs), []);
});

test('a read that runs at the same moment writes the old facts back in the middle: the second look finds them, and they go', async () => {
  const t = await scenario();
  const without = await scenario({ the: false });
  // the read has read every row of Dec 21 and waits to keep its sums until Delete has deleted that day's
  let release;
  const released = new Promise((r) => { release = r; });
  let waiting;
  const ready = new Promise((r) => { waiting = r; });
  const slow = (opts) => {
    const s = t.blobs.getStore(opts);
    return { ...s, setJSON: async (key, value) => { waiting(); await released; return s.setJSON(key, value); } };
  };
  const reading = readJson(createBeacon({ getStore: slow, env: t.env, now: t.clock.now, logger: { log() {}, error() {} } }));
  await ready;
  await new Promise((r) => setTimeout(r, 20));
  let wroteBack = 0;
  const getStore = (opts) => {
    const s = t.blobs.getStore(opts);
    if (opts.name !== 'app-summaries') return s;
    return {
      ...s,
      delete: async (key) => {
        await s.delete(key);
        if (wroteBack || Object.keys(t.blobs.dump('app-summaries')).some((k) => k.startsWith('2026-12-21/'))) return;
        release();
        await reading;
        wroteBack = Object.entries(t.blobs.dump('app-summaries')).filter(([k, v]) => k.startsWith('2026-12-21/') && v.installs[ID]).length;
      }
    };
  };
  const d = deleter(t, { getStore });
  const done = await erase(d, ID);
  assert.ok(wroteBack >= 2, 'the read did write the day and its hours back with the id in them');
  assert.deepEqual(done.words, [DELETED(`${ITS_NOTES} notes`)]);
  assert.deepEqual(held(t.blobs), []);
  assert.deepEqual(await readJson(t.handler), await readJson(without.handler));
  onlyCounts(d);
});

test('an hour\'s old facts written back under a day summary that is right are found too', async () => {
  const t = await scenario();
  await readJson(t.handler);
  const old = t.blobs.dump('app-summaries')['2026-12-21/10'];
  assert.ok(old.installs[ID]);
  let once = false;
  const getStore = (opts) => {
    const s = t.blobs.getStore(opts);
    if (opts.name !== 'app-summaries') return s;
    return { ...s, setJSON: async (key, value) => {
      await s.setJSON(key, value);
      if (key !== '2026-12-21/day' || once) return;
      once = true;
      await s.setJSON('2026-12-21/10', old);
    } };
  };
  const d = deleter(t, { getStore });
  assert.deepEqual((await erase(d, ID)).words, [DELETED(`${ITS_NOTES} notes`)]);
  assert.ok(once);
  assert.deepEqual(held(t.blobs), []);
});

test('notes the app sends while Delete runs go too, and are in the count', async () => {
  const t = await scenario();
  let once = false;
  const getStore = (opts) => {
    const s = t.blobs.getStore(opts);
    return { ...s, delete: async (key) => {
      await s.delete(key);
      if (opts.name !== 'app-caps' || once) return;
      once = true;
      await sendOk(t.handler, batch(ID, [note(...tick, '2026-12-23T18:29:00.000Z')]));
    } };
  };
  const d = deleter(t, { getStore });
  assert.deepEqual((await erase(d, ID)).words, [DELETED(`${ITS_NOTES + 1} notes`)]);
  assert.deepEqual(held(t.blobs), []);
});

test('Find and Delete stop at their budget and say so; each next press goes on, and the count is whole at the end', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  // six closed days of 24 stored values, half of them the id's; each day's first note arrives again at its end
  for (let day = 10; day < 16; day++) {
    for (let i = 0; i < 24; i++) {
      const at = `2026-12-${day}T${String(8 + (i % 4)).padStart(2, '0')}:${String(i).padStart(2, '0')}:00.000Z`;
      await storeOld(t.blobs, { install: i % 2 ? OTHERS[0] : ID, build: 'release', version: '1.1.0', received: at, notes: [note(...tick, i === 22 ? `2026-12-${day}T08:00:00.000Z` : at)] });
    }
  }
  t.clock.set(NOW);
  // every get and delete takes 150 ms of the clock, so a press is about 53 of them
  const getStore = (opts) => {
    const s = t.blobs.getStore(opts);
    const slow = (fn) => async (...args) => { t.clock.advance(150); return fn(...args); };
    return { ...s, get: slow(s.get), delete: slow(s.delete) };
  };
  const d = deleter(t, { getStore });
  // a press starts nothing more once its 8 seconds are over: what was running ends, at most 32 calls
  const timed = async (fn) => {
    const from = t.clock.now();
    const out = await fn();
    assert.ok(t.clock.now() - from <= 8000 + 64 * 150, `a press took ${t.clock.now() - from} ms`);
    return out;
  };
  let page = await timed(() => find(d, ID));
  let presses = 1;
  for (; page.button === 'Find'; presses++) {
    assert.deepEqual(page.words, [ID, AGAIN('Find')]);
    assert.ok(presses < 20, 'each press gets further');
    page = await timed(() => press(d, page));
  }
  assert.ok(presses > 2);
  assert.deepEqual(page.words, [ID, 'This App ID has 66 notes, from Dec 10 to Dec 15, 2026.', 'Delete them? This can’t be undone.']);
  presses = 0;
  do {
    page = await timed(() => press(d, page));
    presses += 1;
    assert.ok(presses < 30, 'each press gets further');
    if (page.button) {
      assert.deepEqual(page.words, [ID, AGAIN('Delete')]);
      assert.equal(page.button, 'Delete');
    }
  } while (page.button);
  assert.ok(presses > 2);
  assert.deepEqual(page.words, [DELETED('66 notes')]);
  assert.deepEqual(held(t.blobs), []);
  assert.equal(noteRows(t.blobs).length, 72, 'the other install\'s rows');
  onlyCounts(d);
  assert.match(d.logs[0], /"done":false/);
  assert.match(d.logs.at(-1), /"done":true/);
});

test('an hour whose rows one press went through is not gone through again by the next one', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  for (const hour of ['08', '09', '10']) {
    for (let i = 0; i < 17; i++) await storeOld(t.blobs, { install: i ? OTHERS[0] : ID, build: 'release', version: '1.1.0', received: `2026-12-10T${hour}:00:00.000Z`, notes: [note(...tick, `2026-12-10T${hour}:00:${String(i).padStart(2, '0')}.000Z`)] });
  }
  t.clock.set(NOW);
  await readJson(t.handler);
  const getStore = (opts) => {
    const s = t.blobs.getStore(opts);
    return { ...s, get: async (...args) => { t.clock.advance(150); return s.get(...args); } };
  };
  const d = deleter(t, { getStore });
  const from = t.blobs.log.length;
  let page = await erase(d, ID);
  for (let n = 0; page.button; n++) {
    assert.ok(n < 12, 'each press gets further');
    page = await press(d, page);
  }
  assert.ok(d.logs.length > 1, 'it took more than one press');
  assert.deepEqual(page.words, [DELETED('3 notes')]);
  assert.deepEqual(held(t.blobs), []);
  const reads = t.blobs.log.slice(from).filter((l) => l.op === 'get' && l.key.startsWith('2026-12-10/08/'));
  assert.equal(reads.length, 17 + 16, 'once to delete, and once to sum the hour again from what is left');
});

test('an App ID on the list of ours comes off it with its counts, and the others\' marks stay; one that is only on the list is found too', async () => {
  const t = await scenario();
  await mark(t, ID);
  await mark(t, OTHERS[1]);
  const read = await readJson(t.handler);
  assert.deepEqual([read.real_people.iphone.installs, read.ours.iphone.installs, read.app_ids.that_are_ours], [2, 2, 2]);
  const d = deleter(t);
  const found = await find(d, ID);
  assert.deepEqual(found.words, [ID, `This App ID has ${ITS_NOTES} notes, from Dec 21 to Dec 23, 2026.`, 'It’s on the list of ours too.', 'Delete them? This can’t be undone.']);
  assert.deepEqual(held(t.blobs), [...STORES, OURS], 'Find takes nothing away');
  assert.deepEqual((await press(d, found)).words, [DELETED(`${ITS_NOTES} notes`), OFF_THE_LIST]);
  assert.deepEqual(held(t.blobs), []);
  assert.deepEqual(Object.keys(t.blobs.dump(OURS)), [OTHERS[1]]);
  assert.deepEqual((await find(d, ID)).words, [NOTHING]);
  assert.equal(d.logs.filter((l) => /"ours":1,/.test(l)).length, 1);

  await mark(t, installId('never counted'));
  const only = await find(d, installId('never counted'));
  assert.deepEqual(only.words, [installId('never counted'), 'It’s on the list of ours, and nothing is counted for it.', 'Take it off the list?']);
  assert.deepEqual((await press(d, only)).words, [OFF_THE_LIST]);
  assert.deepEqual(Object.keys(t.blobs.dump(OURS)), [OTHERS[1]]);
  onlyCounts(d);
});

test('a store that fails halfway, whichever call it is: never "Deleted" while something of the id is left; the next press finishes', async () => {
  // how many calls of each kind a whole Delete makes, then one run for each of them failing, and one for all from there
  const kinds = ['get', 'delete', 'list'];
  const run = async (kind, nth, onwards) => {
    const t = await scenario();
    await mark(t, ID);
    await readJson(t.handler);
    let n = 0;
    let broken = true;
    const getStore = (opts) => {
      const s = t.blobs.getStore(opts);
      return { ...s, [kind]: async (...args) => {
        n += 1;
        if (broken && (onwards ? n >= nth : n === nth)) throw new Error(`${kind} of ${JSON.stringify(args)} failed for ${ID} with ${ADMIN_KEY}`);
        return s[kind](...args);
      } };
    };
    const d = deleter(t, { getStore });
    let page = await erase(d, ID);
    const said = page.words.join(' ');
    if (said.startsWith('Deleted') || said === NOTHING) assert.deepEqual(held(t.blobs), [], `${kind} ${nth}`);
    else assert.deepEqual(page.words, [ID, AGAIN('Delete')]);
    if (onwards) assert.ok(!said.startsWith('Deleted'), `${kind} from ${nth}`);
    onlyCounts(d);
    broken = false;
    if (page.button) page = await press(d, page);
    assert.deepEqual(page.words, [DELETED(`${ITS_NOTES} notes`), OFF_THE_LIST], `${kind} ${nth}: the next press, the count whole`);
    assert.deepEqual(held(t.blobs), []);
    onlyCounts(d);
    return n;
  };
  for (const kind of kinds) {
    const calls = await run(kind, Infinity, false);
    assert.ok(calls > 5, `${kind}: ${calls} calls`);
    for (let nth = 1; nth <= calls; nth++) {
      await run(kind, nth, false);
      await run(kind, nth, true);
    }
  }
});

test('Find on a store that fails says it isn\'t finished, never that nothing is kept', async () => {
  const t = await scenario();
  await readJson(t.handler);
  for (const kind of ['get', 'list']) {
    const getStore = (opts) => ({ ...t.blobs.getStore(opts), [kind]: async () => { throw new Error(`${ID} ${ADMIN_KEY}`); } });
    const d = deleter(t, { getStore });
    assert.deepEqual((await find(d, ID)).words, [ID, AGAIN('Find')]);
    assert.equal(d.logs.length, 1);
    onlyCounts(d);
  }
});

test('what the form carries back in another shape is left out, and the press still works', async () => {
  for (const progress of ['', 'null', '7', '[]', '{', '{"hours":7,"days":[1],"seen":["x"],"from":3,"to":"no"}']) {
    const t = await scenario();
    const d = deleter(t);
    assert.equal((await parse(await post(d, { id: ID, do: 'find', progress }))).words[1], `This App ID has ${ITS_NOTES} notes, from Dec 21 to Dec 23, 2026.`);
    assert.deepEqual((await parse(await post(d, { id: ID, do: 'delete', progress }))).words, [DELETED(`${ITS_NOTES} notes`)]);
  }
});

test('a press cut once an hour\'s rows are gone, the id alone in that hour: its summary is still found and goes, by the next press or a Find opened anew', async () => {
  for (const anew of [false, true]) {
    for (const day of ['2026-12-22', '2026-12-23']) {
      const t = createBeaconTest({ env: { LAUNCH_AT } });
      await storeOld(t.blobs, { install: ID, build: 'release', version: '1.1.0', received: `${day}T10:00:00.000Z`, notes: [note(...tick, `${day}T10:00:00.000Z`)] });
      await storeOld(t.blobs, { install: OTHERS[0], build: 'release', version: '1.1.0', received: `${day}T18:00:00.000Z`, notes: [note(...tick, `${day}T18:00:00.000Z`)] });
      t.clock.set(NOW);
      await readJson(t.handler);
      t.blobs.stores.get('app-summaries').delete(`${day}/day`); // a day no read has folded yet
      let gone = false;
      let failed = false;
      const getStore = (opts) => {
        const s = t.blobs.getStore(opts);
        return {
          ...s,
          delete: async (key) => { await s.delete(key); if (opts.name === 'app-events') gone = true; },
          list: async (o) => { if (gone && !failed) { failed = true; throw new Error('cut'); } return s.list(o); }
        };
      };
      const d = deleter(t, { getStore });
      let page = await erase(d, ID);
      assert.ok(failed);
      assert.deepEqual(page.words, [ID, AGAIN('Delete')]);
      // a read comes between, and folds the day from the hours that still have rows
      await readJson(t.handler);
      page = anew ? await find(d, ID) : await press(d, page);
      if (page.button === 'Delete') page = await press(d, page);
      assert.deepEqual(held(t.blobs), [], `${day}, ${anew ? 'opened anew' : 'the next press'}: ${page.words}`);
    }
  }
});

test('an hour\'s own summary goes before its rows: a press cut while the day\'s summaries go, then a read, leaves none that a Find opened anew can\'t see', async () => {
  const day = '2026-12-22';
  for (const failing of [`${day}/10`, `${day}/18`, `${day}/day`]) {
    const t = createBeaconTest({ env: { LAUNCH_AT } });
    await storeOld(t.blobs, { install: ID, build: 'release', version: '1.1.0', received: `${day}T10:00:00.000Z`, notes: [note(...tick, `${day}T10:00:00.000Z`)] });
    await storeOld(t.blobs, { install: OTHERS[0], build: 'release', version: '1.1.0', received: `${day}T18:00:00.000Z`, notes: [note(...tick, `${day}T18:00:00.000Z`)] });
    t.clock.set(NOW);
    await readJson(t.handler);
    // once its row is gone, one of the day's summaries can't be deleted
    let gone = false;
    const getStore = (opts) => {
      const s = t.blobs.getStore(opts);
      return { ...s, delete: async (key) => {
        if (gone && key === failing) throw new Error('cut');
        await s.delete(key);
        if (opts.name === 'app-events') gone = true;
      } };
    };
    await erase(deleter(t, { getStore }), ID);
    assert.ok(gone);
    await readJson(t.handler); // the day is summed anew, from the hours that still have rows
    const d = deleter(t);
    const page = await find(d, ID);
    if (page.button === 'Delete') await press(d, page);
    assert.deepEqual(held(t.blobs), [], `${failing}: ${page.words}`);
  }
});

test('an hour of today that a read kept with the old facts, and no rows left in it, is found', async () => {
  const t = await scenario();
  await sendAt(t, '2026-12-23T04:00:00.000Z', ID, [tick]);
  t.clock.set(NOW);
  await readJson(t.handler);
  const old = t.blobs.dump('app-summaries')['2026-12-23/04'];
  const d = deleter(t);
  await erase(d, ID);
  await t.blobs.getStore({ name: 'app-summaries' }).setJSON('2026-12-23/04', old);
  const page = await find(d, ID);
  assert.deepEqual(page.words, [ID, AGAIN('Delete')]);
  await press(d, page);
  assert.deepEqual(held(t.blobs), []);
});

test('a row whose delete did happen but answered with an error is in the count all the same', async () => {
  const t = await scenario();
  let once = false;
  const getStore = (opts) => {
    const s = t.blobs.getStore(opts);
    return { ...s, delete: async (key) => { await s.delete(key); if (opts.name === 'app-events' && !once) { once = true; throw new Error('late'); } } };
  };
  const d = deleter(t, { getStore });
  const page = await erase(d, ID);
  assert.deepEqual(page.words, [ID, AGAIN('Delete')]);
  assert.deepEqual((await press(d, page)).words, [DELETED(`${ITS_NOTES} notes`)]);
});

test('with no counter to give it away: out of time while summing, or one row that can\'t be read, is "Not finished yet", never "Nothing is kept"', async () => {
  const t = await scenario();
  t.blobs.stores.get('app-caps').clear();
  const slow = deleter(t, { getStore: (opts) => { const s = t.blobs.getStore(opts); return { ...s, list: async (o) => { const out = await s.list(o); t.clock.advance(9000); return out; } }; } });
  assert.deepEqual((await find(slow, ID)).words, [ID, AGAIN('Find')]);
  assert.deepEqual((await erase(slow, ID)).words, [ID, AGAIN('Delete')]);

  const one = createBeaconTest({ env: { LAUNCH_AT } });
  await sendAt(one, '2026-12-22T10:00:00.000Z', ID, [tick]);
  one.blobs.stores.get('app-caps').clear();
  one.clock.set(NOW);
  one.blobs.failing.add(Object.keys(one.blobs.dump('app-events'))[0]);
  const d = deleter(one);
  assert.deepEqual((await find(d, ID)).words, [ID, AGAIN('Find')]);
  assert.deepEqual((await erase(d, ID)).words, [ID, AGAIN('Delete')]);
  onlyCounts(d);
});

test('an id only a counter holds is found, and the counter goes', async () => {
  const t = await scenario();
  t.blobs.stores.get('app-events').clear();
  const d = deleter(t);
  const page = await find(d, ID);
  assert.deepEqual(page.words, [ID, AGAIN('Delete')]);
  await press(d, page);
  assert.deepEqual(held(t.blobs), []);
});

test('a release note and the same one from a dev build on that phone are two notes', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await sendAt(t, '2026-12-23T10:00:00.000Z', ID, [tick], { build: 'dev' });
  await sendAt(t, '2026-12-23T10:00:00.000Z', ID, [tick]);
  assert.deepEqual((await find(deleter(t), ID)).words[1], 'This App ID has 2 notes, on Dec 23, 2026.');
});

test('an App ID counted on both kinds of phone, with shares: after Delete it is in neither phone\'s numbers, and the other installs\' stay', async () => {
  const shared = (what, done) => ['shared', { what, done }];
  // the id says no phone, then iphone, then android; one other install on each phone
  const made = async (the) => {
    const t = createBeaconTest({ env: { LAUNCH_AT } });
    for (const [day, phone] of [['2026-12-20', undefined], ['2026-12-21', 'iphone'], ['2026-12-22', 'android'], ['2026-12-23', 'android']]) {
      if (the) await sendAt(t, `${day}T10:00:00.000Z`, ID, [open1, week('aldi', 60), shared('list', phone === 'android' ? null : true)], { phone });
      if (the) await sendAt(t, `${day}T10:30:00.000Z`, ID, [tick], { phone, build: 'dev' });
      await sendAt(t, `${day}T11:00:00.000Z`, OTHERS[0], [open1, shared('recipe', true)], { phone: 'iphone' });
      await sendAt(t, `${day}T12:00:00.000Z`, OTHERS[1], [open1, shared('recipe', null)], { phone: 'android' });
    }
    t.clock.set(NOW);
    return t;
  };
  const t = await made(true);
  const before = await readJson(t.handler);
  assert.deepEqual([before.real_people.iphone.installs, before.real_people.android.installs], [1, 2], 'its latest note is an Android phone\'s');
  assert.equal(before.real_people.android.shares.list.times, 4);
  const d = deleter(t);
  assert.equal((await find(d, ID)).words[1], 'This App ID has 16 notes, from Dec 20 to Dec 23, 2026.');
  assert.deepEqual((await erase(d, ID)).words, [DELETED('16 notes')]);
  assert.deepEqual(held(t.blobs), []);
  const after = await readJson(t.handler);
  assert.deepEqual([after.real_people.iphone.installs, after.real_people.android.installs, after.dev.installs], [1, 1, 0]);
  assert.deepEqual([after.real_people.iphone.shares.list.times, after.real_people.android.shares.list.times], [0, 0]);
  assert.deepEqual(after, await readJson((await made(false)).handler), 'the whole read is the one of a store it was never in');
  onlyCounts(d);
});
