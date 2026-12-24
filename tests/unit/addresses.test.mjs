// The addresses left for Android have a store of their own (SITE-22 §2): one entry an address, there before the yes; the
// email table read from it and from the old rows, each address once; and a file that says when it isn't whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { getStore as realStore } from '@netlify/blobs';
import { createHandler, keepAddress, addressKey, ADDRESSES_STORE, EMAIL_COLUMNS } from '../../netlify/functions/event.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { createTestHandler, post, adminGet, clock as makeClock, ADMIN_KEY, HOUR, DAY } from '../helpers/http.mjs';
import { vid } from '../helpers/rows.mjs';

const T = '2026-12-28T15:00:00.000Z';
const left = (who, email, more = {}) => ({ event: 'email', vid: vid(who), utm_source: 'tiktok', utm_campaign: 'c', device: 'android', email, plan: 'android', ...more });
const entries = (blobs) => Object.values(blobs.dump(ADDRESSES_STORE)).sort((a, b) => (a.email.toLowerCase() < b.email.toLowerCase() ? -1 : 1));
const quiet = async (fn) => { const { error } = console; console.error = () => {}; try { return await fn(); } finally { console.error = error; } };

async function table(handler, params = {}) {
  const res = await adminGet(handler, { table: 'emails', ...params });
  assert.equal(res.status, 200);
  return res.json();
}

// A row as it was stored before SITE-22: in "events" only.
async function oldRow(blobs, iso, body) {
  const at = Date.parse(iso);
  const key = `${iso.slice(0, 10)}/${iso.slice(11, 13)}/${at}-${createHash('sha256').update(iso + body.email + body.vid).digest('hex').slice(0, 8)}-${body.event}`;
  await blobs.getStore({ name: 'events' }).setJSON(key, { ts: iso, received: iso, utm_medium: '', utm_content: '', inapp: 'none', ref: '', flag: 'gate', ...body });
  return key;
}

test('an address left for Android is one entry in its own store: the address, the day and the source, and nothing else; no address in a key', async () => {
  const { handler, blobs, clock } = createTestHandler({ t0: T });
  assert.equal((await post(handler, left('one', 'Ana@Example.com'))).status, 204);
  assert.deepEqual(blobs.dump(ADDRESSES_STORE), { [createHash('sha256').update('ana@example.com').digest('hex')]: { email: 'Ana@Example.com', day: '2026-12-28', utm_source: 'tiktok' } });
  assert.equal(blobs.rows('events').length, 1, 'and its row, as before');
  // again, a day later, from another visitor and another link, in other capitals: the first stays
  clock.advance(DAY);
  assert.equal((await post(handler, left('two', 'ANA@example.com', { utm_source: 'instagram' }))).status, 204);
  assert.deepEqual(entries(blobs), [{ email: 'Ana@Example.com', day: '2026-12-28', utm_source: 'tiktok' }]);
  assert.equal(blobs.rows('events').length, 2);
  // a reservation, and every other event, has no entry
  for (const body of [left('three', 'res@example.com', { plan: 'yearly' }), left('three', 'res2@example.com', { plan: '' }), { event: 'tap', vid: vid('three'), button: 'android' }]) {
    assert.equal((await post(handler, body)).status, 204);
  }
  assert.equal(entries(blobs).length, 1);
});

test('the yes comes only once the entry is there: a store that fails, or a row that can\'t be written, is a 500', async () => {
  for (const [name, breaks] of [
    ['the entry can\'t be written', (c) => c.store === ADDRESSES_STORE && c.op === 'setJSON'],
    ['the store can\'t be read', (c) => c.store === ADDRESSES_STORE && c.op === 'get'],
    ['the row can\'t be written', (c) => c.store === 'events' && c.op === 'setJSON']
  ]) {
    const { handler, blobs } = createTestHandler({ t0: T });
    blobs.breaks = breaks;
    assert.equal((await quiet(() => post(handler, left('one', 'ana@example.com')))).status, 500, name);
    blobs.breaks = null;
    assert.equal((await post(handler, left('one', 'ana@example.com'))).status, 204, `${name}: sent again`);
    assert.equal(entries(blobs).length, 1);
    assert.deepEqual((await table(handler)).emails.map((e) => e.email), ['ana@example.com']);
  }
  // and with a slow store the answer waits for it
  const blobs = createMemoryBlobs();
  let written = false;
  const slow = (opts) => {
    const store = blobs.getStore(opts);
    if (opts.name !== ADDRESSES_STORE) return store;
    return { ...store, async setJSON(...a) { await new Promise((r) => setTimeout(r, 60)); await store.setJSON(...a); written = true; } };
  };
  const handler = createHandler({ getStore: slow, env: { ADMIN_KEY }, now: makeClock(T).now });
  assert.equal((await post(handler, left('one', 'ana@example.com'))).status, 204);
  assert.equal(written, true);
});

// @netlify/blobs 11.1.4 answers { modified: true } to a setJSON with onlyIfNew even when the store refuses it, so the
// real library is asked here, over a store on this machine that says no.
test('with the real store library, a store that refuses the write is a 500 and never a yes', async () => {
  const answers = { get: 404, put: 403 };
  const server = createServer((req, res) => { req.resume(); res.statusCode = answers[req.method.toLowerCase()] || 200; res.end(); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  const getStore = (opts) => (opts.name === ADDRESSES_STORE ? realStore({ ...opts, siteID: 'site', token: 'token', edgeURL: url, uncachedEdgeURL: url }) : createMemoryBlobs().getStore(opts));
  try {
    const handler = createHandler({ getStore, env: { ADMIN_KEY }, now: makeClock(T).now });
    assert.equal((await quiet(() => post(handler, left('one', 'ana@example.com')))).status, 500);
    answers.put = 200;
    assert.equal((await post(handler, left('one', 'ana@example.com'))).status, 204, 'and a store that takes it is a yes');
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('the table shows the store and the old rows together, each address once, as the first of its days had it; copying an old row changes nothing in it', async () => {
  const { handler, blobs, clock } = createTestHandler({ t0: '2026-12-20T10:00:00.000Z' });
  const old = [
    ['2026-12-19T09:00:00.000Z', { event: 'email', vid: vid('a'), utm_source: 'tiktok', email: 'Only.Old@example.com', plan: 'android' }],
    ['2026-12-19T21:00:00.000Z', { event: 'email', vid: vid('b'), utm_source: 'typed', email: 'only.old@example.com', plan: 'android' }],
    ['2026-12-20T09:00:00.000Z', { event: 'email', vid: vid('c'), utm_source: 'instagram', email: 'both@example.com', plan: 'android' }],
    ['2026-12-21T09:00:00.000Z', { event: 'email', vid: vid('d'), utm_source: 'typed', email: 'reserved@example.com', plan: 'yearly' }]
  ];
  for (const [iso, body] of old) await oldRow(blobs, iso, body);
  clock.set(T);
  assert.equal((await post(handler, left('e', 'Both@example.com'))).status, 204);
  assert.equal((await post(handler, left('f', 'new@example.com'))).status, 204);
  const want = [
    { day: '2026-12-19', email: 'Only.Old@example.com', utm_source: 'tiktok', plan: 'android' },
    { day: '2026-12-20', email: 'both@example.com', utm_source: 'instagram', plan: 'android' },
    { day: '2026-12-21', email: 'reserved@example.com', utm_source: 'typed', plan: 'yearly' },
    { day: '2026-12-28', email: 'new@example.com', utm_source: 'tiktok', plan: 'android' }
  ];
  assert.deepEqual((await table(handler)).emails, want);
  assert.deepEqual((await (await adminGet(handler)).json()).emails, want, 'the summary\'s emails[] is the same table');

  // what the clean-up does with an old row, in any order and however often: the table stays the same
  for (const [iso, body] of [...old, ...old].reverse()) if (body.plan === 'android') await keepAddress(blobs.getStore, { email: body.email, day: iso.slice(0, 10), utm_source: body.utm_source });
  assert.deepEqual((await table(handler)).emails.map((e) => [e.day, e.email.toLowerCase()]), want.map((e) => [e.day, e.email.toLowerCase()]));
  assert.equal(entries(blobs).length, 3);
  assert.equal(blobs.dump(ADDRESSES_STORE)[addressKey('BOTH@example.com')].day, '2026-12-20', 'an earlier day wins');

  // day, from and to go by the day an address first came
  assert.deepEqual((await table(handler, { day: '2026-12-28' })).emails.map((e) => e.email), ['new@example.com'], 'both@ came first on the 20th');
  assert.deepEqual((await table(handler, { from: '2026-12-20', to: '2026-12-21' })).emails.map((e) => e.email), ['both@example.com', 'reserved@example.com']);
});

test('the list\'s file: four columns, its name, and no word of "partial" when it is whole', async () => {
  const { handler } = createTestHandler({ t0: T });
  await post(handler, left('one', 'ana@example.com'));
  await post(handler, left('two', '=cmd@example.com', { utm_source: 'a,b' }));
  const res = await adminGet(handler, { table: 'emails', format: 'csv' });
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="parakeet-emails.csv"');
  assert.equal(res.headers.get('x-partial'), 'false');
  assert.equal(await res.text(), 'day,email,utm_source,plan\r\n2026-12-28,\'=cmd@example.com,"a,b",android\r\n2026-12-28,ana@example.com,tiktok,android\r\n');
});

test('a list that can\'t be read whole says "partial" in its file\'s name and in its last line, whatever it was that failed', async () => {
  for (const [name, breaks] of [
    ['an entry whose row is long gone', (c) => c.op === 'get' && c.key === addressKey('gone@example.com')],
    ['an old row', (c) => c.op === 'get' && c.key.startsWith('2026-12-20/')]
  ]) {
    const { handler, blobs } = createTestHandler({ t0: T });
    await oldRow(blobs, '2026-12-20T09:00:00.000Z', { event: 'email', vid: vid('c'), utm_source: 'instagram', email: 'old@example.com', plan: 'android' });
    await keepAddress(blobs.getStore, { email: 'gone@example.com', day: '2026-09-01', utm_source: 'tiktok' });
    await post(handler, left('ana', 'ana@example.com'));
    assert.equal((await table(handler)).emails.length, 3);
    blobs.breaks = breaks;
    const said = [];
    const { error } = console;
    console.error = (...a) => said.push(a.map((x) => (x instanceof Error ? 'an error' : x)).join(' '));
    try {
      const out = await table(handler);
      assert.equal(out.partial, true, name);
      assert.equal(out.emails.length, 2);
      const res = await adminGet(handler, { table: 'emails', format: 'csv' });
      assert.equal(res.headers.get('content-disposition'), 'attachment; filename="parakeet-emails-partial.csv"');
      const lines = (await res.text()).split('\r\n');
      assert.equal(lines.length, 5, 'the columns, two addresses, the last line and the end');
      assert.match(lines[3], /^partial: /);
      assert.equal(lines[3].split(',').length, EMAIL_COLUMNS.length, 'a row like the others');
    } finally { console.error = error; }
    assert.equal(said.length, 2);
    for (const line of said) assert.match(line, /^read failed (an address|2026-12-20\/09\/\d{13}-[0-9a-f]{8}-email) an error$/, 'no address in the log, nor its hash');
  }
  // a store that can't even be listed is an error, not a short list
  const { handler, blobs } = createTestHandler({ t0: T });
  await post(handler, left('ana', 'ana@example.com'));
  blobs.breaks = (c) => c.store === ADDRESSES_STORE && c.op === 'list';
  assert.equal((await quiet(() => adminGet(handler, { table: 'emails', format: 'csv' }))).status, 500);
});

test('out of time, the list says it is partial, and never that it is whole', async () => {
  const blobs = createMemoryBlobs();
  const clock = makeClock(T);
  const handler = createHandler({ getStore: blobs.getStore, env: { ADMIN_KEY }, now: clock.now });
  for (let i = 0; i < 80; i++) await post(handler, left(`v${i}`, `a${i}@example.com`));
  // every read of a store takes 300 ms of the read's 8 seconds
  blobs.breaks = (c) => { if (c.op !== 'setJSON') clock.advance(300); return false; };
  const out = await table(handler);
  assert.equal(out.partial, true);
  assert.ok(out.emails.length < 80);
  blobs.breaks = null;
  const whole = await table(handler);
  assert.equal(whole.partial, false);
  assert.equal(whole.emails.length, 80);

  // an hour there was no time to look into counts too, though no address was seen and left out
  const quiet40 = createMemoryBlobs();
  for (let h = 0; h < 40; h++) await oldRow(quiet40, new Date(Date.parse('2026-12-20T00:10:00.000Z') + h * HOUR).toISOString(), { event: 'tap', vid: vid(`q${h}`), button: 'android' });
  const later = createHandler({ getStore: quiet40.getStore, env: { ADMIN_KEY }, now: clock.now });
  quiet40.breaks = (c) => { if (c.op === 'list') clock.advance(300); return false; };
  assert.deepEqual([(await table(later)).partial, (await table(later)).emails], [true, []]);
});

test('ninety days of hours are read side by side, with their summaries or without: the whole list comes in time', async () => {
  const blobs = createMemoryBlobs();
  const first = Date.parse('2026-09-30T00:30:00.000Z');
  for (let h = 0; h < 90 * 24; h++) {
    const iso = new Date(first + h * HOUR).toISOString();
    await oldRow(blobs, iso, { event: 'tap', vid: vid(`t${h}`), button: 'android' });
    if (h % 24 === 0) await oldRow(blobs, iso, { event: 'email', vid: vid(`t${h}`), utm_source: 'tiktok', email: `a${h}@example.com`, plan: 'android' });
  }
  const wait = (fn) => async (...a) => { await new Promise((r) => setTimeout(r, 4)); return fn(...a); };
  const slow = (opts) => { const s = blobs.getStore(opts); return { ...s, get: wait(s.get), list: wait(s.list) }; };
  let started = Date.now();
  const handler = createHandler({ getStore: slow, env: { ADMIN_KEY }, now: () => Date.now() - started + Date.parse(T) });
  for (const how of ['no summary is kept', 'every closed hour\'s is']) {
    const out = await table(handler);
    assert.equal(out.partial, false, how);
    assert.equal(out.emails.length, 90, how);
    assert.ok(Date.now() - started < 4000, `${how}: ${Date.now() - started} ms`);
    await adminGet(createHandler({ getStore: blobs.getStore, env: { ADMIN_KEY }, now: () => Date.parse(T) }));
    assert.ok(Object.keys(blobs.dump('summaries')).length > 89 * 24, 'the closed hours are summed for the second time round');
    started = Date.now();
    blobs.log.length = 0;
  }
});
