// /admin/app/ours through beacon-ours.mjs's createHandler() (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §3.4):
// opening it changes nothing; the key; who is on the short list, with the day, the time and nothing else; adding one and
// taking one away, in the read at once; an App ID that isn't one; days that couldn't be read; a store that fails; the log.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../../netlify/functions/beacon-ours.mjs';
import { createHandler as createBeacon } from '../../netlify/functions/beacon.mjs';
import { createBeaconTest, sendOk, readApp, readJson, batch, note, installId, ADMIN_KEY, BEACON_KEY } from '../helpers/beacon.mjs';
import { ORIGIN } from '../helpers/http.mjs';

const LAUNCH_AT = '2026-12-19T18:00:00Z';
const NOW = '2027-01-05T18:30:00.000Z';
const [OLD_CODE, OLDER_CODE, NEW_CODE, FREE_WEEK, TESTER, BEFORE] = ['old code', 'older code', 'new code', 'free week', 'tester', 'before launch'].map(installId);

const code = ['trial_started', { plan: 'yearly', offer: 'code' }];
const free = ['trial_started', { plan: 'yearly', offer: 'free_week' }];

async function site({ env = { LAUNCH_AT } } = {}) {
  const t = createBeaconTest({ env });
  const say = async (id, iso, notes, opts) => {
    t.clock.set(Date.parse(iso) + 60 * 1000);
    await sendOk(t.handler, batch(id, notes.map(([name, props]) => note(name, props, iso)), opts));
  };
  const open = ['open', { first: true }];
  await say(OLD_CODE, '2026-12-28T04:10:00.000Z', [open], { version: '1.1.2' });
  await say(OLD_CODE, '2026-12-29T01:42:00.000Z', [code], { version: '1.1.2' });
  await say(OLDER_CODE, '2026-12-22T17:00:00.000Z', [open, code], { version: '1.1.0' });
  await say(NEW_CODE, '2027-01-02T17:00:00.000Z', [open, code], { version: '1.2.0' });
  await say(FREE_WEEK, '2027-01-02T18:00:00.000Z', [open, free], { version: '1.1.2' });
  await say(TESTER, '2027-01-03T18:00:00.000Z', [open, code], { version: '1.1.2', appstore: false });
  await say(BEFORE, '2026-12-18T18:00:00.000Z', [open, code], { version: '1.1.0' });
  t.clock.set(NOW);
  const logs = [];
  const keep = (...args) => logs.push(args.map(String).join(' '));
  const page = createHandler({ getStore: t.blobs.getStore, env: t.env, now: t.clock.now, logger: { log: keep, error: keep } });
  return { t, page, logs };
}

function address({ key = ADMIN_KEY, ...more } = {}) {
  const url = new URL(`${ORIGIN}/admin/app/ours`);
  if (key !== null) url.searchParams.set('key', key);
  for (const [k, v] of Object.entries(more)) url.searchParams.set(k, v);
  return url;
}
const open = (page, params) => page(new Request(address(params)));
const press = (page, fields, params) => page(new Request(address(params), { method: 'POST', body: new URLSearchParams(fields) }));

// The page's words, part by part: its headings with the lines and buttons under each.
async function parse(res) {
  const html = await res.text();
  const plain = (s) => s.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  const parts = html.slice(html.indexOf('</h1>')).split(/<h2>/);
  const lines = (part) => [...part.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => plain(m[1]));
  const entries = (part) => [...part.matchAll(/<input type="hidden" name="id" value="([^"]*)">\s*<button class="btn" name="do" value="(\w+)">([^<]*)<\/button>/g)].map((m) => m.slice(1));
  return {
    status: res.status, html, said: lines(parts[0]), headings: parts.slice(1).map((p) => plain(p.split('</h2>')[0])),
    maybe: lines(parts[1]).slice(1), ours: lines(parts[2]).slice(1), buttons: { maybe: entries(parts[1]), ours: entries(parts[2]) },
    typed: plain(/<input id="id"[^>]* value="([^"]*)"/.exec(html)[1])
  };
}
const list = (t) => Object.keys(t.blobs.dump('app-ours'));

test('the page: the installs whose code an older version noted, newest first, with the day of the first open and when the free time began, in Dallas, and nothing else', async () => {
  const { t, page, logs } = await site();
  const res = await open(page);
  for (const [name, value] of Object.entries({
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'
  })) assert.equal(res.headers.get(name), value, name);
  assert.match(res.headers.get('content-security-policy'), /^default-src 'none'; style-src 'self'; form-action 'self';.*frame-ancestors 'none'$/);
  const p = await parse(res);
  assert.equal(p.status, 200);
  assert.deepEqual(p.said, []);
  assert.deepEqual(p.headings, ['May be ours', 'Ours', 'Add an App ID']);
  // not the code January's version noted, the free week, the test build, or somebody from before the launch
  assert.deepEqual(p.maybe, [
    `${OLD_CODE}\nFirst open: Dec 27, 2026.\nFree time began: Dec 28, 2026, 7:42 pm.`,
    `${OLDER_CODE}\nFirst open: Dec 22, 2026.\nFree time began: Dec 22, 2026, 11:00 am.`
  ]);
  assert.deepEqual(p.buttons.maybe, [[OLD_CODE, 'add', 'It’s ours'], [OLDER_CODE, 'add', 'It’s ours']]);
  assert.deepEqual([p.ours, p.buttons.ours, p.typed], [['None.'], [], '']);
  for (const id of [NEW_CODE, FREE_WEEK, TESTER, BEFORE, ADMIN_KEY]) assert.ok(!p.html.includes(id));
  assert.doesNotMatch(p.html, /<script|<img|\bstyle=|action=|752|walmart/i);
  assert.deepEqual(list(t), []);
  assert.deepEqual(logs, []);
});

test('an address opened changes nothing, whatever it carries; without the key or with a wrong one it answers as /admin/app does; other methods are a 405', async () => {
  const { t, page } = await site();
  for (const more of [{ id: OLD_CODE, do: 'add' }, { do: 'add' }, { id: OLD_CODE }]) assert.equal((await open(page, more)).status, 200);
  assert.deepEqual(list(t), []);
  t.blobs.log.length = 0;
  for (const key of [null, '', 'wrong', BEACON_KEY]) {
    const read = await readApp(t.handler, { key });
    for (const res of [await open(page, { key }), await press(page, { id: OLD_CODE, do: 'add', key: ADMIN_KEY }, { key })]) {
      assert.equal(res.status, 401);
      assert.equal(await res.text(), await read.clone().text());
      for (const [name, value] of read.headers) assert.equal(res.headers.get(name), value, name);
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    }
  }
  const none = createHandler({ getStore: t.blobs.getStore, env: {}, now: t.clock.now });
  assert.equal((await press(none, { id: OLD_CODE, do: 'add' })).status, 503);
  for (const method of ['PUT', 'DELETE', 'HEAD']) assert.equal((await page(new Request(address(), { method }))).status, 405, method);
  assert.equal((await page(new Request(`${ORIGIN}/ADMIN/app/ours?key=${ADMIN_KEY}`))).status, 404);
  assert.deepEqual(t.blobs.log, [], 'no store was asked');
});

test('one press marks an App ID and one takes it away: it moves on the page, and in the read at once, for every day', async () => {
  const { t, page, logs } = await site();
  const groups = async () => { const r = await readJson(t.handler); return [r.real_people.iphone.installs, r.ours.iphone.installs, r.goal.real_people.started_the_free_week, r.app_ids.that_may_be_ours, r.app_ids.that_are_ours]; };
  assert.deepEqual(await groups(), [3, 1, 3, 2, 0]);

  let p = await parse(await press(page, { id: OLD_CODE, do: 'add' }));
  assert.deepEqual([p.status, p.said], [200, ['It’s on the list. It counts as ours now.']]);
  assert.deepEqual(p.buttons, { maybe: [[OLDER_CODE, 'add', 'It’s ours']], ours: [[OLD_CODE, 'remove', 'Take it off']] });
  assert.deepEqual(p.ours, [`${OLD_CODE}\nFirst open: Dec 27, 2026.\nFree time began: Dec 28, 2026, 7:42 pm.`]);
  assert.deepEqual(await groups(), [2, 2, 2, 1, 1]);
  assert.deepEqual(list(t), [OLD_CODE]);
  assert.deepEqual(t.blobs.dump('app-ours')[OLD_CODE], {}, 'nothing beside the App ID is kept');

  // one of his own that no code gave away: pasted, with spaces and capitals
  p = await parse(await press(page, { id: `\n ${FREE_WEEK.toUpperCase()} `, do: 'add' }));
  assert.deepEqual(p.buttons.ours, [[FREE_WEEK, 'remove', 'Take it off'], [OLD_CODE, 'remove', 'Take it off']]);
  assert.deepEqual(await groups(), [1, 3, 1, 1, 2]);
  // twice is once, and one that nothing is counted for stands on the list too
  await press(page, { id: FREE_WEEK, do: 'add' });
  p = await parse(await press(page, { id: installId('not counted yet'), do: 'add' }));
  assert.deepEqual([p.ours.length, p.ours.at(-1)], [3, `${installId('not counted yet')}\nNothing is counted for it.`]);
  assert.deepEqual(await groups(), [1, 3, 1, 1, 3]);

  for (const id of [OLD_CODE, FREE_WEEK, installId('not counted yet')]) {
    p = await parse(await press(page, { id, do: 'remove' }));
    assert.deepEqual(p.said, ['It’s off the list.']);
  }
  assert.deepEqual([p.ours, p.buttons.maybe.map(([id]) => id)], [['None.'], [OLD_CODE, OLDER_CODE]]);
  assert.deepEqual(await groups(), [3, 1, 3, 2, 0]);
  assert.deepEqual([list(t), logs], [[], []]);
});

test('what isn\'t a whole App ID is turned away and stays in the field, as words; a press that says nothing we know changes nothing', async () => {
  const { t, page } = await site();
  for (const id of ['', ' ', OLD_CODE.slice(1), `${OLD_CODE}0`, OLD_CODE.replace(/-/g, ''), `${OLD_CODE} ${NEW_CODE}`, '"><script>', '../day']) {
    for (const what of ['add', 'remove']) {
      const p = await parse(await press(page, { id, do: what }));
      assert.deepEqual([p.status, p.said, p.typed], [400, ['That isn’t a whole App ID.'], id.trim()], id);
      assert.ok(!p.html.includes('<script'));
      assert.equal(p.maybe.length, 2, 'the list is there all the same');
    }
  }
  for (const what of [undefined, '', 'delete', 'ADD']) {
    const p = await parse(await press(page, { id: OLD_CODE, ...(what === undefined ? {} : { do: what }) }));
    assert.deepEqual([p.status, p.said], [200, []]);
  }
  assert.deepEqual(list(t), []);
});

test('days that couldn\'t be read are said; a store that fails is a 500, never a list that looks whole; the log holds no App ID, key or error', async () => {
  const { t, page, logs } = await site();
  t.blobs.failing.add(Object.keys(t.blobs.dump('app-events')).find((k) => k.startsWith('2026-12-22/')));
  let p = await parse(await open(page));
  assert.deepEqual(p.said, ['Not every day could be read. Open this page again.']);
  assert.deepEqual(p.buttons.maybe.map(([id]) => id), [OLD_CODE]);
  t.blobs.failing.clear();
  p = await parse(await open(page));
  assert.deepEqual([p.said, p.maybe.length], [[], 2]);

  for (const broken of [(c) => c.store === 'app-ours' && c.op === 'list', (c) => c.store === 'app-events' && c.op === 'list' && c.prefix === '', (c) => c.store === 'app-ours' && c.op === 'setJSON']) {
    t.blobs.breaks = broken;
    const res = await press(page, { id: OLD_CODE, do: 'add' });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'internal error' });
    t.blobs.breaks = null;
  }
  assert.deepEqual(logs, ['beacon-ours: failed', 'beacon-ours: failed', 'beacon-ours: failed']);
});

test('until LAUNCH_AT is set every install is a test one, as in the read, and one that isn\'t a time is the read\'s 503', async () => {
  const { page } = await site({ env: {} });
  assert.deepEqual((await parse(await open(page))).maybe, ['None.']);
  const wrong = await site();
  const env = { ...wrong.t.env, LAUNCH_AT: 'soon' };
  const [res, read] = [await open(createHandler({ getStore: wrong.t.blobs.getStore, env, now: wrong.t.clock.now })), await readApp(createBeacon({ getStore: wrong.t.blobs.getStore, env, now: wrong.t.clock.now }))];
  assert.deepEqual([res.status, await res.text()], [read.status, await read.text()]);
  assert.equal(res.status, 503);
});
