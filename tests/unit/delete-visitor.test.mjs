// /admin/app/delete with an email address or a visitor's id (SITE-22 §2), through beacon-delete.mjs's createHandler():
// the address goes off the Android list, with its visitor's rows and their id in the summaries, and nobody else's do;
// a press that is cut short, wherever that is, is finished by the next; a key or an id is never in the log.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ADDRESSES_STORE, addressKey } from '../../netlify/functions/event.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { createTestHandler, post as send, adminGet, ADMIN_KEY, HOUR, MINUTE } from '../helpers/http.mjs';
import { deleter, post, parse, find, press, erase, AGAIN } from '../helpers/delete-page.mjs';
import { vid } from '../helpers/rows.mjs';

const ANA = vid('ana'), ANA2 = vid('ana on a computer'), BEA = vid('bea'), CY = vid('cy');
const TT = { utm_source: 'tiktok', utm_campaign: 'c', device: 'android' };

// Three people over two days: ANA leaves ana@ on the 28th and comes back on the 29th; ANA2 leaves ana@ too, from
// another browser and in capitals; BEA leaves bea@; CY only looks around. Each hour has every one of them.
async function people({ blobs = createMemoryBlobs(), read = true } = {}) {
  const t = createTestHandler({ t0: '2026-12-28T15:00:00.000Z', blobs });
  const visit = async (who, more = []) => {
    for (const body of [{ event: 'pageview', ua: 'Mozilla/5.0 (Linux; Android 14)', scr: '412x915' }, ...more, { event: 'leave', seconds: 12 }]) {
      t.clock.advance(1000);
      assert.equal((await send(t.handler, { vid: who, ...TT, ...body })).status, 204);
    }
  };
  const leaves = (email) => [{ event: 'tap', button: 'android' }, { event: 'email', email, plan: 'android' }];
  await visit(ANA, leaves('ana@example.com'));
  await visit(BEA, leaves('bea@example.com'));
  await visit(CY);
  t.clock.advance(20 * HOUR);
  await visit(ANA);
  await visit(ANA2, leaves('Ana@Example.com'));
  await visit(BEA);
  await visit(CY);
  t.clock.advance(3 * HOUR);
  if (read) await summary(t); // so the closed hours have their summaries, with everyone's id
  return t;
}

async function summary(t) {
  const res = await adminGet(t.handler);
  assert.equal(res.status, 200);
  return res.json();
}
const list = async (t) => (await (await adminGet(t.handler, { table: 'emails' })).json()).emails.map((e) => e.email);
const UNTIED = 'An address they left more than 90 days ago isn’t tied to their id any more: delete that one by the address.';
const rowsOf = (t, ...who) => t.blobs.rows('events').filter((r) => who.includes(r.vid));
const everything = (t) => JSON.stringify(['events', 'summaries', ADDRESSES_STORE].map((s) => t.blobs.dump(s)));
const holds = (t, ...what) => what.filter((w) => everything(t).toLowerCase().includes(w));

test('by address: Find says what there is and changes nothing; Delete takes the address, its visitors\' rows and their ids in the sums; the others stay', async () => {
  const t = await people();
  const before = everything(t);
  const d = deleter(t);
  let page = await find(d, ' Ana@example.COM ');
  assert.equal(page.status, 200);
  assert.deepEqual(page.words, [
    'ana@example.com', 'This address is on the Android list.', 'The 2 visitors who left it have 10 rows, from Dec 28 to Dec 29, 2026.', 'Delete them? This can’t be undone.'
  ]);
  assert.match(page.html, /<h2>Email address<\/h2>/);
  assert.equal(page.button, 'Delete');
  assert.deepEqual(page.fields, { id: 'ana@example.com', do: 'delete' });
  assert.equal(everything(t), before, 'Find changes nothing');
  assert.deepEqual(await list(t), ['ana@example.com', 'bea@example.com']);

  const [bea, cy] = [rowsOf(t, BEA).length, rowsOf(t, CY).length];
  page = await press(d, page);
  assert.deepEqual(page.words, ['Deleted: the address and 10 rows. If they open the website again, it counts them from then on.']);
  assert.deepEqual(holds(t, 'ana@example.com', addressKey('ana@example.com'), ANA, ANA2), [], 'nothing of them is left in any store');
  assert.deepEqual([rowsOf(t, BEA).length, rowsOf(t, CY).length], [bea, cy]);
  assert.deepEqual(await list(t), ['bea@example.com']);
  const out = await summary(t);
  assert.equal(out.total.blended.uniques, 2, 'BEA and CY');
  assert.equal(out.total.blended.android_emails, 1);
  assert.deepEqual(holds(t, ANA, ANA2), [], 'nor after /admin summed the hours again');

  for (const page of [await find(d, 'ana@example.com'), await erase(d, 'ana@example.com')]) {
    assert.deepEqual(page.words, ['Nothing is kept for this address.']);
    assert.equal(page.button, 'Find');
  }
});

test('by a visitor\'s id: their rows, the address they left, and whoever else left the same one; a visitor who left none has only rows', async () => {
  const t = await people();
  const d = deleter(t);
  let page = await find(d, ANA.toUpperCase());
  assert.deepEqual(page.words, [
    ANA, 'This visitor and 1 more who left the same address have 10 rows, from Dec 28 to Dec 29, 2026.', 'The address they left for Android goes too.', 'Delete them? This can’t be undone.'
  ]);
  assert.match(page.html, /<h2>Visitor’s id<\/h2>/);
  page = await press(d, page);
  assert.deepEqual(page.words, ['Deleted: 1 address and 10 rows. If they open the website again, it counts them from then on.', UNTIED]);
  assert.deepEqual(holds(t, 'ana@example.com', addressKey('ana@example.com'), ANA, ANA2), []);
  assert.deepEqual(await list(t), ['bea@example.com']);

  page = await find(d, CY);
  assert.deepEqual(page.words, [CY, 'This visitor has 4 rows, from Dec 28 to Dec 29, 2026.', 'Delete them? This can’t be undone.']);
  page = await press(d, page);
  assert.deepEqual(page.words, ['Deleted: 4 rows. If they open the website again, it counts them from then on.', UNTIED]);
  assert.deepEqual(holds(t, CY), []);
  assert.deepEqual((await find(d, CY)).words, ['Nothing is kept for this visitor’s id.', UNTIED]);
  assert.deepEqual((await erase(d, CY)).words, ['Nothing is kept for this visitor’s id.', UNTIED]);
  assert.equal((await summary(t)).total.blended.uniques, 1, 'BEA');
  // and one that was never here
  assert.deepEqual((await find(d, vid('nobody'))).words, ['Nothing is kept for this visitor’s id.', UNTIED]);
  assert.deepEqual((await erase(d, 'nobody@example.com')).words, ['Nothing is kept for this address.']);
});

test('hours without a summary and hours still open are gone through too, and an hour of others keeps its summary', async () => {
  for (const read of [false, true]) {
    const t = await people({ read });
    await send(t.handler, { event: 'tap', vid: ANA, ...TT, button: 'android' }); // in the hour that is open now
    t.clock.advance(MINUTE);
    const d = deleter(t);
    const before = t.blobs.dump('summaries');
    const page = await press(d, await find(d, 'bea@example.com'));
    assert.deepEqual(page.words, ['Deleted: the address and 6 rows. If they open the website again, it counts them from then on.']);
    assert.deepEqual(holds(t, BEA, 'bea@example.com'), []);
    assert.equal(rowsOf(t, ANA).length, 7);
    if (read) assert.equal(Object.keys(before).length, 2);
  }
  // CY alone in an hour of her own: ANA's Delete leaves that hour's summary where it is
  const t = await people();
  t.clock.advance(HOUR);
  await send(t.handler, { event: 'pageview', vid: CY, ...TT });
  t.clock.advance(2 * HOUR);
  await summary(t);
  const at = Object.keys(t.blobs.dump('summaries')).sort().pop();
  await erase(deleter(t), ANA);
  assert.deepEqual(Object.keys(t.blobs.dump('summaries')), [at]);
});

test('an address only in an old row, an entry whose rows are long gone, and a reservation: each is found and deleted', async () => {
  // before SITE-22: the row only
  const t = await people();
  await t.blobs.getStore({ name: ADDRESSES_STORE }).delete(addressKey('bea@example.com'));
  const d = deleter(t);
  let page = await find(d, 'bea@example.com');
  assert.equal(page.words[1], 'This address is on the Android list.');
  assert.deepEqual((await press(d, page)).words, ['Deleted: the address and 6 rows. If they open the website again, it counts them from then on.']);
  assert.deepEqual(await list(t), ['ana@example.com']);

  // after 90 days: the entry only
  await t.blobs.getStore({ name: ADDRESSES_STORE }).setJSON(addressKey('old@example.com'), { email: 'old@example.com', day: '2026-09-01', utm_source: 'tiktok' });
  page = await find(d, 'old@example.com');
  assert.deepEqual(page.words, ['old@example.com', 'This address is on the Android list.', 'Delete it? This can’t be undone.']);
  assert.deepEqual((await press(d, page)).words, ['Deleted: the address. If they open the website again, it counts them from then on.']);
  assert.deepEqual(await list(t), ['ana@example.com']);

  // a reservation from before launch: not on the Android list, but kept
  await send(t.handler, { event: 'email', vid: CY, ...TT, email: 'cy@example.com', plan: 'yearly' });
  page = await find(d, 'cy@example.com');
  assert.deepEqual(page.words, ['cy@example.com', 'The visitor who left it has 5 rows, from Dec 28 to Dec 29, 2026.', 'Delete them? This can’t be undone.']);
  assert.deepEqual((await press(d, page)).words, ['Deleted: 5 rows. If they open the website again, it counts them from then on.']);
  assert.deepEqual(holds(t, 'cy@example.com', CY), []);
});

test('another address of the same visitor stays on the list, even when only a row knew it', async () => {
  const t = await people();
  await send(t.handler, { event: 'email', vid: BEA, ...TT, email: 'Bea.Two@example.com', plan: 'android' });
  await t.blobs.getStore({ name: ADDRESSES_STORE }).delete(addressKey('bea.two@example.com')); // as an old row's
  const d = deleter(t);
  assert.match((await erase(d, 'bea@example.com')).words[0], /^Deleted: the address and 7 rows\./);
  assert.deepEqual(holds(t, BEA, 'bea@example.com'), []);
  assert.deepEqual(await list(t), ['ana@example.com', 'Bea.Two@example.com']);
  assert.deepEqual(t.blobs.dump(ADDRESSES_STORE)[addressKey('bea.two@example.com')], { email: 'Bea.Two@example.com', day: '2026-12-29', utm_source: 'tiktok' });
});

// The store stops answering at the n-th call of a press, for every n: whatever was done by then, pressing Delete again,
// with the page's own form or from an empty one, ends with nothing of them left, and the others' data whole.
test('a Delete cut short at any call is finished by the next press', async () => {
  for (const id of ['ana@example.com', ANA]) {
    const whole = await people();
    await erase(deleter(whole), id);
    await summary(whole);
    let cuts = 0;
    for (let n = 1; ; n++) {
      const t = await people();
      const d = deleter(t);
      let calls = 0;
      t.blobs.breaks = () => ++calls >= n;
      let page = await erase(d, id);
      t.blobs.breaks = null;
      if (/^Deleted/.test(page.words[0])) break;
      cuts += 1;
      assert.deepEqual(page.words, [id, AGAIN('Delete')], `call ${n}`);
      // half of them with the page's button, half from a new page: Find, then Delete
      if (n % 2) page = await press(d, page);
      else {
        page = await find(d, id);
        if (page.button === 'Delete') page = await press(d, page);
      }
      assert.match(page.words[0], /^(Deleted|Nothing is kept)/, `call ${n}: ${page.words}`);
      assert.deepEqual(holds(t, 'ana@example.com', addressKey('ana@example.com'), ANA, ANA2), [], `call ${n}`);
      await summary(t);
      assert.equal(everything(t).length, everything(whole).length, `call ${n}: the others' data`);
      assert.deepEqual(await list(t), ['bea@example.com'], `call ${n}`);
    }
    assert.ok(cuts > 20, `${cuts} cuts`);
  }
});

test('one call that fails, any one of them, is never "Deleted"', async () => {
  for (let n = 1; ; n++) {
    const t = await people();
    const d = deleter(t);
    let calls = 0;
    t.blobs.breaks = () => ++calls === n;
    const page = await erase(d, ANA);
    const last = calls < n;
    t.blobs.breaks = null;
    if (last) break;
    assert.deepEqual(page.words, [ANA, AGAIN('Delete')], `call ${n}`);
    assert.match((await press(d, page)).words[0], /^Deleted: 1 address and 10 rows\./, `call ${n}: the count is of both presses`);
    assert.deepEqual(holds(t, 'ana@example.com', ANA, ANA2), [], `call ${n}`);
  }
});

test('an hour too big for one press is gone on with by the next, and the count is right at the end', async () => {
  const t = await people({ read: false });
  const events = t.blobs.getStore({ name: 'events' });
  // 6,000 rows of one closed hour, every fifth of them BEA's
  for (let i = 0; i < 6000; i++) {
    const at = Date.parse('2026-12-28T16:00:00.000Z') + i * 100;
    const received = new Date(at).toISOString();
    await events.setJSON(`2026-12-28/16/${at}-${createHash('sha256').update(String(i)).digest('hex').slice(0, 8)}-tap`, {
      event: 'tap', vid: i % 5 ? vid(`other ${i}`) : BEA, ts: received, received, ...TT, utm_medium: '', utm_content: '', inapp: 'none', ref: '', flag: 'gate', button: 'android'
    });
  }
  const d = deleter(t);
  // every read takes 5 ms of the press's 8 seconds
  t.blobs.breaks = (c) => { if (c.op === 'get') t.clock.advance(5); return false; };
  const through = async (page) => { let n = 1; while (page.words.at(-1) === AGAIN(page.button) && n < 20) { page = await press(d, page); n += 1; } return [page, n]; };
  const [seen, finds] = await through(await find(d, BEA));
  assert.ok(finds > 2, `${finds} presses of Find`);
  assert.equal(seen.words[1], 'This visitor has 1,206 rows, from Dec 28 to Dec 29, 2026.');
  const [gone, presses] = await through(await press(d, seen));
  assert.ok(presses > 2, `${presses} presses of Delete`);
  assert.equal(gone.words[0], 'Deleted: 1 address and 1,206 rows. If they open the website again, it counts them from then on.');
  t.blobs.breaks = null;
  assert.equal(rowsOf(t, BEA).length, 0);
  assert.equal(t.blobs.rows('events').length, 4800 + 14);
});

test('a read running behind the Delete puts a summary back: it is found and deleted too', async () => {
  const t = await people();
  const old = t.blobs.dump('summaries');
  const back = Object.keys(old)[0];
  let done = false;
  t.blobs.breaks = (c) => {
    // the read's write lands once the first row is deleted
    if (!done && c.store === 'events' && c.op === 'delete') { done = true; t.blobs.stores.get('summaries').set(back, JSON.stringify(old[back])); }
    return false;
  };
  const page = await erase(deleter(t), ANA);
  assert.equal(done, true);
  assert.match(page.words[0], /^Deleted: /);
  assert.deepEqual(holds(t, ANA, ANA2), []);

  // and when no hour had a summary to begin with
  const bare = await people({ read: false });
  let written = false;
  bare.blobs.breaks = (c) => {
    if (!written && c.store === 'events' && c.op === 'delete') { written = true; bare.blobs.getStore({ name: 'summaries' }).setJSON(back, old[back]); }
    return false;
  };
  assert.match((await erase(deleter(bare), CY)).words[0], /^Deleted: 4 rows\./);
  assert.deepEqual([written, holds(bare, CY)], [true, []]);
});

test('an address the clean-up copies from its old row behind the Delete goes too', async () => {
  const t = await people();
  t.blobs.stores.delete(ADDRESSES_STORE);
  let done = false;
  t.blobs.breaks = (c) => {
    if (!done && c.store === 'events' && c.op === 'delete') { done = true; t.blobs.getStore({ name: ADDRESSES_STORE }).setJSON(addressKey('ana@example.com'), { email: 'ana@example.com', day: '2026-12-28', utm_source: 'tiktok' }); }
    return false;
  };
  assert.match((await erase(deleter(t), ANA)).words[0], /^Deleted: 1 address and 10 rows\./);
  assert.deepEqual([done, holds(t, 'ana@example.com', addressKey('ana@example.com'), ANA, ANA2)], [true, []]);
});

test('what arrives between two presses goes too: a row in the hour that is open, and another visitor who left the address', async () => {
  for (const [name, rows, words] of [
    ['a row of hers', [{ vid: BEA, event: 'tap', button: 'android' }], 'the address and 8 rows'],
    ['another visitor with her address, and so their 4 older rows', [{ vid: CY, event: 'email', email: 'bea@example.com', plan: 'android' }], 'the address and 12 rows']
  ]) {
    const t = await people({ read: false });
    await send(t.handler, { vid: BEA, ...TT, event: 'tap', button: 'android' });
    const d = deleter(t);
    // the first press goes through every hour and stops at the entry
    t.blobs.breaks = (c) => c.store === ADDRESSES_STORE && c.op === 'delete';
    let page = await erase(d, 'bea@example.com');
    t.blobs.breaks = null;
    assert.deepEqual(page.words, ['bea@example.com', AGAIN('Delete')]);
    assert.equal(rowsOf(t, BEA).length, 1, 'the row with the address is the last to go');
    t.clock.advance(MINUTE);
    for (const row of rows) await send(t.handler, { ...TT, ...row });
    page = await press(d, page);
    assert.deepEqual(page.words, [`Deleted: ${words}. If they open the website again, it counts them from then on.`], name);
    assert.deepEqual(holds(t, 'bea@example.com', BEA), [], name);
  }
});

test('the log has counts only: no address, no id, no key, no error\'s words', async () => {
  const t = await people();
  const d = deleter(t);
  await find(d, 'ana@example.com');
  assert.deepEqual(d.logs, [], 'a Find that finishes says nothing');
  t.blobs.breaks = (c) => c.op === 'get' && c.store === 'events';
  await find(d, 'ana@example.com');
  await erase(d, ANA);
  t.blobs.breaks = null;
  await erase(d, ANA);
  assert.equal(d.logs.length, 3);
  assert.match(d.logs[0], /^beacon-delete: find \{"failed":\d+,"done":false\}$/);
  for (const l of d.logs.slice(1)) assert.match(l, /^beacon-delete: \{"rows":\d+,"summaries":\d+,"counters":0,"ours":0,"addresses":\d+,"failed":\d+,"done":(true|false)\}$/);
  for (const l of d.logs) for (const secret of ['ana', ANA, ANA2, ADMIN_KEY, addressKey('ana@example.com')]) assert.ok(!l.toLowerCase().includes(secret), l);
});

test('a form that isn\'t the page\'s own is read as a new one, and what isn\'t an id is turned away', async () => {
  const t = await people();
  const d = deleter(t);
  for (const progress of ['', '{', '[]', '{"vids":"x","upto":[["a"],[1,2],"x"],"addresses":[7]}', JSON.stringify({ vids: ['../..'], upto: [['2026-12-28/15', '~ ~']] })]) {
    const page = await parse(await post(d, { id: BEA, do: 'find', progress }));
    assert.equal(page.words[1], 'This visitor has 6 rows, from Dec 28 to Dec 29, 2026.', progress);
  }
  t.blobs.log.length = 0;
  for (const id of ['ana@', '@example.com', 'ana@example', 'ana example.com', ANA.slice(1), `${ANA}0`]) {
    const res = await post(d, { id, do: 'delete' });
    assert.equal(res.status, 400, id);
    assert.deepEqual((await parse(res)).words, ['That isn’t a whole App ID, an email address or a visitor’s id.']);
  }
  assert.deepEqual(t.blobs.log, [], 'no store was asked');
});
