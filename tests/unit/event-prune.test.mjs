// The website's daily clean-up, cleanUp() in netlify/functions/event-prune.mjs (parakeet-app's
// docs/SITE-22-THE-HUNTS-FIXES.md §3): visits go once they are 90 days old and never before, each day's totals stay as
// plain numbers and /admin goes on showing them, and the Android list is the same before and after, however a run ends.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { getStore as libraryStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import * as mod from '../../netlify/functions/event.mjs';
import { cleanUp } from '../../netlify/functions/event-prune.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { deleter, erase } from '../helpers/delete-page.mjs';
import { createTestHandler, post, adminGet, MINUTE, HOUR, DAY } from '../helpers/http.mjs';
import { run, vid } from '../helpers/rows.mjs';
import { installId } from '../helpers/beacon.mjs';
import { BOT_UAS, REAL_UAS } from '../fixtures/user-agents.mjs';

const { ADDRESSES_STORE, TOTALS_STORE, REPORT_KEY, visitsKeptFrom } = mod;
const quiet = { log() {}, error() {} };
const START = Date.parse('2026-10-20T00:00:00.000Z');
const dayOf = (i) => new Date(START + i * DAY).toISOString().slice(0, 10);
const TT = (content) => ({ utm_source: 'tiktok', utm_medium: 'paid', utm_campaign: 'c', utm_content: content });

// One day's visits: someone new each day; two who come back, one of them since before the start, three days of four; a
// bot, a test of our own and a visit with no tags; an Android address every third day; one that comes again every tenth,
// twice that day, in other capitals and from another visitor and link; a reservation until the 30th day.
async function visits(t, i) {
  const send = async (who, body) => { t.clock.advance(7 * MINUTE); assert.equal((await post(t.handler, { vid: vid(who), ...body })).status, 204); };
  const [a, b] = [TT(`c${i % 3}`), { utm_source: i % 2 ? 'instagram' : 'typed' }];
  t.clock.set(START + i * DAY);
  await send(`new ${i}`, { event: 'pageview', ...a, device: 'ios', inapp: 'tiktok', ua: REAL_UAS.tiktok_ios, scr: '390x844' });
  await send(`new ${i}`, { event: 'tap', ...a, button: 'app_store' });
  await send(`new ${i}`, { event: 'leave', ...a, seconds: 10 + i });
  t.clock.advance(5 * HOUR);
  if (i % 4) await send('back since before the start', { event: 'pageview', ...a, ua: REAL_UAS.safari_ios });
  if (i % 3 === 0) {
    await send(`new ${i}`, { event: 'tap', ...a, button: 'android' });
    await send(`new ${i}`, { event: 'email', ...a, email: `a${i}@example.com`, plan: 'android' });
  }
  if (i % 10 === 5) {
    await send(`again ${i}`, { event: 'email', ...b, email: 'Again@example.com', plan: 'android' });
    await send(`new ${i}`, { event: 'email', ...a, email: 'again@example.com', plan: 'android' });
  }
  if (i < 30) await send(`new ${i}`, { event: 'email', ...a, email: `r${i}@example.com`, plan: 'yearly' });
  t.clock.set(START + i * DAY + 23 * HOUR + 10 * MINUTE);
  if (i > 6) await send('back each evening', { event: 'pageview', ...b, ua: REAL_UAS.safari_ios });
  await send(`bot ${i}`, { event: 'pageview', ...a, ua: BOT_UAS.headless_chrome });
  await send('ours', { event: 'pageview', utm_source: 'own', utm_campaign: 'smoke', ua: REAL_UAS.safari_ios });
  await send(`plain ${i}`, { event: 'pageview', ua: REAL_UAS.safari_ios });
  t.clock.set(START + (i + 1) * DAY - 1);
  assert.equal((await post(t.handler, { vid: vid(`last ${i}`), event: 'pageview', ...b })).status, 204, 'in the day\'s last millisecond');
}

const night = (i, ms = 5000) => START + i * DAY + ms; // the midnight a day starts with, and the seconds a run is late
const runAt = (blobs, ms, more) => cleanUp({ getStore: blobs.getStore, now: () => ms, logger: quiet, ...more });
const keysOf = (blobs, store) => Object.keys(blobs.dump(store));
// The stores with a clock of their own, where a call takes `ms`, and calls made together take it together.
function slowly(blobs, t0, ms) {
  const slow = { time: t0, now: () => slow.time };
  slow.getStore = (options) => Object.fromEntries(Object.entries(blobs.getStore(options)).map(([op, fn]) => [op, async (...args) => {
    const until = slow.time + ms;
    const out = await fn(...args);
    await new Promise((done) => { setImmediate(done); });
    slow.time = Math.max(slow.time, until);
    return out;
  }]));
  return slow;
}
const text = (blobs, ...stores) => JSON.stringify(stores.map((s) => blobs.dump(s)));
const last = (blobs) => blobs.dump(TOTALS_STORE)[REPORT_KEY];

async function admin(blobs, ms, params) {
  const { handler } = createTestHandler({ t0: ms, blobs });
  const res = await adminGet(handler, params);
  assert.equal(res.status, 200);
  return res.json();
}
const androidList = async (blobs, ms) => (await admin(blobs, ms, { table: 'emails' })).emails.filter((e) => e.plan === 'android');

// The days before `merged` as they were stored before SITE-22: no clean-up, and no entry in the addresses' store.
async function world(days, { merged = 0, blobs, read = () => false, each = async () => {} } = {}) {
  const t = createTestHandler({ t0: START, blobs });
  const sent = new Map();
  for (let i = 0; i < days; i++) {
    await visits(t, i);
    if (i < merged) t.blobs.stores.delete(ADDRESSES_STORE);
    for (const [key, row] of Object.entries(t.blobs.dump('events'))) sent.set(key, row);
    if (read(i)) await admin(t.blobs, night(i + 1));
    if (i + 1 >= merged) await each(i + 1, t.blobs, sent);
  }
  return { blobs: t.blobs, sent };
}

/* ---------------- the brief's list ---------------- */

for (const [name, merged, blobs] of [
  ['from the first day on', 0, createMemoryBlobs()],
  ['from Dec 27 on, with the days before stored as they are now, in a store that still lists the folder of what was deleted', 68, createMemoryBlobs({ dirSlash: true, emptyDirs: true })]
]) {
  test(`a hundred days, one run a day, ${name}: only what is over 90 days old goes, and /admin's days, its total and the Android list are right every night`, async () => {
    const want = new Map(); // each day's numbers, counted apart from the stores
    let gone = 0;
    const { sent } = await world(100, {
      merged,
      blobs,
      read: (i) => i % 4 === 0, // so some hours are summed by /admin and the others by the clean-up
      async each(i, blobs, sent) {
        const first = visitsKeptFrom(night(i));
        const list = await androidList(blobs, night(i));
        const before = keysOf(blobs, 'events').length;
        const calls = blobs.log.length;
        const out = await runAt(blobs, night(i));
        const writes = blobs.log.slice(calls).filter((c) => c.op === 'setJSON' && c.store === TOTALS_STORE).length;
        if (i > merged) assert.ok(writes <= 5, `${dayOf(i)}: ${writes} writes: the report twice, the day saved, the day that goes twice, and no other`);

        const kept = [...sent].filter(([key]) => key.slice(0, 10) >= first);
        assert.deepEqual(keysOf(blobs, 'events'), kept.map(([key]) => key).sort(), `${dayOf(i)}: the rows`);
        assert.ok(keysOf(blobs, 'summaries').every((at) => at.slice(0, 10) >= first), `${dayOf(i)}: the summaries`);
        assert.deepEqual([out.finished, out.days_waiting, out.rows_deleted], [true, [], before - kept.length], dayOf(i));
        gone += out.rows_deleted;
        assert.deepEqual(await androidList(blobs, night(i)), list, `${dayOf(i)}: the Android list`);
        const entries = Object.values(blobs.dump(ADDRESSES_STORE)).map((e) => ({ ...e, plan: 'android' }));
        for (const e of list) if (e.day < dayOf(i - 1)) assert.ok(entries.some((there) => isDeepStrictEqual({ ...there }, e)), `${dayOf(i)}: ${e.email} has its entry`);

        // a day is as its rows count it until the night after it is over, when it is saved; then it stays so
        const counted = run(mod, kept.map(([, row]) => row));
        for (const d of counted.days) if (!want.has(d.day) || d.day >= dayOf(i - 2)) want.set(d.day, d);
        const read = await admin(blobs, night(i));
        assert.equal(read.partial, false);
        assert.deepEqual(read.days, [...want.values()], `${dayOf(i)}: every day since the first`);
        const { from, ...total } = read.total;
        assert.equal(from, first > dayOf(0) ? first : dayOf(0));
        assert.deepEqual(total, counted.total);
        assert.deepEqual(read.clean_up, {
          last_run: new Date(night(i)).toISOString(), last_run_finished: true, last_run_rows_deleted: out.rows_deleted,
          first_day_kept: from, days_deleted: [...want.keys()].filter((day) => day < first).length, rows_deleted: gone, days_saved: i - 1, days_waiting: []
        });
      }
    });
    assert.equal(visitsKeptFrom(night(100)), '2026-10-30');
    assert.ok(gone > 80, `${gone} rows of 10 days`);
    // who came before the start is left out until those days have gone, on Jan 22; then no one knows them any more
    const early = (i) => want.get(dayOf(i)).excluded.prestart.uniques;
    assert.deepEqual([early(5), early(90), early(91), early(93), early(99)], [1, 1, 1, 0, 0]);
    // no one whose visits are all gone is known any more
    const left = text(blobs, 'events', 'summaries', TOTALS_STORE, ADDRESSES_STORE);
    const seen = new Map();
    for (const row of sent.values()) seen.set(row.vid, row.received.slice(0, 10));
    const over = [...seen].filter(([, day]) => day < '2026-10-30').map(([who]) => who);
    assert.ok(over.length > 30);
    for (const who of over) assert.ok(!left.includes(who));
  });
}

// The night of Jan 22: Oct 22 and 23 go, and Jan 20's totals are saved. Few days, so each call can be tried; and none of
// them changes when no one knows any more who came before the start.
const N = 94;
const dueNight = (() => {
  let made = null;
  return async () => {
    made ||= (async () => {
      const t = createTestHandler({ t0: START });
      for (const i of [2, 3, 4, 5, 90, 91]) await visits(t, i);
      await runAt(t.blobs, night(93));
      await visits(t, 92);
      assert.deepEqual([visitsKeptFrom(night(N)), keysOf(t.blobs, TOTALS_STORE).length], ['2026-10-24', 7]);
      return t.blobs;
    })();
    return (await made).copy();
  };
})();
const ran = (blobs) => { const { [REPORT_KEY]: _, ...totals } = blobs.dump(TOTALS_STORE); return [blobs.dump('events'), blobs.dump('summaries'), blobs.dump(ADDRESSES_STORE), totals]; };

test('a run cut off in the middle, wherever that is, or with one call that fails: nothing newer is touched, /admin and the list are right in between, and the next runs finish it', async () => {
  const whole = await dueNight();
  const start = whole.copy();
  let calls = 0;
  whole.breaks = () => { calls += 1; return false; };
  assert.equal((await runAt(whole, night(N))).finished, true);
  whole.breaks = null;
  const total = calls;
  assert.ok(total > 60, `${total} calls`);
  const read = async (blobs) => { const { days, emails, partial } = await admin(blobs, night(N, HOUR)); return { days, emails: emails.filter((e) => e.plan === 'android'), partial }; };
  const right = await read(whole);
  assert.deepEqual(right.days, (await read(start)).days);
  const kept = keysOf(start, 'events').filter((key) => key >= '2026-10-24');
  await runAt(whole, night(N + 1));
  await runAt(whole, night(N + 2));

  for (let n = 1; n <= total; n++) {
    for (const [how, breaks] of [['cut off', (c) => c >= n], ['one fails', (c) => c === n], ['one fails, though it was done', (c) => c === n && 'after']]) {
      const blobs = start.copy();
      let c = 0;
      blobs.breaks = () => breaks(++c);
      await runAt(blobs, night(N)).catch(() => {});
      blobs.breaks = null;
      const at = `call ${n}, ${how}`;
      assert.deepEqual(keysOf(blobs, 'events').filter((key) => key >= '2026-10-24'), kept, at);
      const between = blobs.copy(); // /admin puts summaries back, so it reads a copy
      assert.deepEqual(await read(between), right, at);
      for (const after of [blobs, between]) {
        // a third night: a day that lost its totals, or whose count was off, is counted again first
        for (const i of [N + 1, N + 2]) await runAt(after, night(i));
        assert.deepEqual(ran(after), ran(whole), at);
        assert.equal(last(after).finished, true, at);
      }
    }
  }
});

test('a run twice in a day: the second changes nothing', async () => {
  const blobs = await dueNight();
  const first = await runAt(blobs, night(N));
  assert.ok(first.rows_deleted > 10);
  const after = ran(blobs);
  const second = await runAt(blobs, night(N, 9 * HOUR));
  assert.deepEqual([second.finished, second.rows_deleted], [true, 0]);
  assert.deepEqual(ran(blobs), after);
});

test('two runs at the same moment end as one does, and a run that finds another at work leaves it to it', async () => {
  const alone = await dueNight();
  await runAt(alone, night(N));
  const blobs = await dueNight();
  await Promise.all([runAt(blobs, night(N)), runAt(blobs, night(N))]);
  await runAt(blobs, night(N, HOUR));
  assert.deepEqual(ran(blobs), ran(alone));

  // a run that saw the day whole, and looks at its rows only when another has deleted them
  const late = await dueNight();
  let other = null;
  const slow = (options) => {
    const s = late.getStore(options);
    return { ...s, async list(o) { if (options.name === 'events' && o.prefix === `${dayOf(2)}/`) await (other ||= runAt(late, night(N, MINUTE))); return s.list(o); } };
  };
  await cleanUp({ getStore: slow, now: () => night(N), logger: quiet });
  assert.equal((await other).finished, true);
  assert.deepEqual(ran(late), ran(alone), 'its totals are all that is left of it, and stay');

  const busy = await dueNight();
  await busy.getStore({ name: TOTALS_STORE }).setJSON(REPORT_KEY, { last_run: new Date(night(N)).toISOString(), finished: false, rows_deleted: 7, days_waiting: [] });
  const before = ran(busy);
  assert.equal((await runAt(busy, night(N, 20 * 1000))).rows_deleted, 7, 'the other run\'s report');
  assert.deepEqual(ran(busy), before);
  assert.equal((await runAt(busy, night(N, MINUTE))).finished, true, 'a minute later the other can only have been cut off');
  assert.deepEqual(ran(busy), ran(alone));
});

test('midnight in UTC: a day goes with the first run after its last moment is 90 days old, and is saved once its last hour is closed', async () => {
  const goes = async (ms) => { const blobs = await dueNight(); await runAt(blobs, ms); return [...new Set(keysOf(blobs, 'events').map((key) => key.slice(0, 10)))][0]; };
  assert.equal(await goes(night(N, -1)), '2026-10-23', 'Jan 21, 23:59:59.999: Oct 22 has gone, all of it 90 days old since the midnight before');
  assert.equal(await goes(night(N, 0)), '2026-10-24', 'Jan 22, 00:00:00.000: Oct 23\'s last millisecond is 90 days old');
  assert.equal(visitsKeptFrom(Date.parse('2027-01-22T00:00:00.000Z')), '2026-10-24');
  assert.equal(visitsKeptFrom(Date.parse('2027-01-21T23:59:59.999Z')), '2026-10-23');
  // the first real visits, from the start on Oct 24 at 05:00 UTC, go at 00:00 UTC on Jan 23, which is Jan 22 at 6 pm in Dallas
  assert.equal(visitsKeptFrom(Date.parse('2027-01-23T00:00:00.000Z')), '2026-10-25');

  const saved = async (ms) => { const blobs = await dueNight(); await runAt(blobs, ms); return keysOf(blobs, TOTALS_STORE).at(-2); };
  assert.equal(await saved(night(93, 2 * MINUTE)), dayOf(91), 'at 00:02 the day before may still be getting a row');
  assert.equal(await saved(night(93, 2 * MINUTE + 1)), dayOf(92));
});

test('a day whose totals can\'t be saved keeps its rows, however often it is tried; the others go on, and it goes once they can', async () => {
  const blobs = await dueNight();
  // Oct 22's totals are lost, and can't be written again
  await blobs.getStore({ name: TOTALS_STORE }).delete(dayOf(2));
  const its = (b) => keysOf(b, 'events').filter((key) => key.startsWith(dayOf(2)));
  const rows = its(blobs);
  assert.ok(rows.length > 5);
  for (const broken of [(c) => c.op === 'setJSON', (c) => c.op === 'setJSON' && 'after']) {
    blobs.breaks = (c) => c.store === TOTALS_STORE && c.key === dayOf(2) && broken(c);
    for (let i = N; i < N + 5; i++) {
      await blobs.getStore({ name: TOTALS_STORE }).delete(dayOf(2)).catch(() => {});
      const out = await runAt(blobs, night(i));
      assert.deepEqual([out.finished, out.days_waiting], [false, [dayOf(2)]]);
      assert.deepEqual(its(blobs), rows);
      assert.ok(!blobs.log.some((c) => c.store === 'summaries' && c.op === 'delete' && c.key.startsWith(dayOf(2))), 'and its summaries: a big day\'s take more than a night');
      assert.equal(keysOf(blobs, 'events').some((key) => key.startsWith(dayOf(3))), false, 'the day after it went');
      const read = await admin(blobs, night(i));
      assert.equal(read.clean_up.last_run_finished, false);
      assert.deepEqual(read.clean_up.days_waiting, [dayOf(2)]);
      assert.equal(read.days[0].rows, rows.length, '/admin counts it from its rows');
      const since = blobs.rows('events').filter((row) => !row.received.startsWith(dayOf(2)));
      assert.deepEqual([read.total.from, read.total.rows], [since[0].received.slice(0, 10), since.length], 'and not in the all-days total: later days have gone');
    }
  }
  blobs.breaks = null;
  assert.deepEqual((await runAt(blobs, night(N + 5))).days_waiting, [dayOf(2)], 'saved tonight');
  assert.deepEqual((await runAt(blobs, night(N + 6))).days_waiting, [], 'gone the next');
  assert.deepEqual(its(blobs), []);
  assert.equal((await admin(blobs, night(N + 6))).days[0].rows, rows.length);

  // and when the store says a write is done, and it isn't
  const deaf = await dueNight();
  const before = deaf.dump('events');
  const lost = (opts) => { const s = deaf.getStore(opts); return opts.name !== TOTALS_STORE ? s : { ...s, async setJSON() {} }; };
  assert.deepEqual((await cleanUp({ getStore: lost, now: () => night(N), logger: quiet })).days_waiting, [dayOf(2), dayOf(3), dayOf(92)]);
  assert.deepEqual(deaf.dump('events'), before);
});

test('one row that never answers, read or deleted, costs its own day the night, and no other day', async () => {
  // the library tries a call that fails for 25 seconds, so to a run of 30 it is one that never answers
  const never = (blobs, op, key) => (options) => {
    const s = blobs.getStore(options);
    return { ...s, [op]: (k, ...more) => (k === key ? new Promise(() => {}) : s[op](k, ...more)) };
  };
  const night94 = (blobs, op, key) => cleanUp({ getStore: never(blobs, op, key), now: () => night(N), callMs: 20, logger: quiet });

  const unread = await dueNight();
  for (const i of [90, 91]) await unread.getStore({ name: TOTALS_STORE }).delete(dayOf(i));
  unread.stores.get('summaries').clear();
  let out = await night94(unread, 'get', keysOf(unread, 'events').find((key) => key.startsWith(dayOf(90))));
  assert.deepEqual([out.finished, out.days_waiting], [false, [dayOf(90)]]);
  assert.deepEqual(keysOf(unread, TOTALS_STORE), [...[2, 3, 4, 5, 91, 92].map(dayOf), REPORT_KEY], 'the days after it are saved');
  assert.equal(keysOf(unread, 'events')[0].slice(0, 10), dayOf(4), 'and the days that were due have gone');

  const undeleted = await dueNight();
  const [first] = keysOf(undeleted, 'events');
  out = await night94(undeleted, 'delete', first);
  assert.deepEqual([out.finished, out.days_waiting], [false, [dayOf(2)]]);
  assert.deepEqual(keysOf(undeleted, 'events').filter((key) => key < dayOf(4)), [first], 'every other row of the two days went');
  assert.ok(undeleted.dump(TOTALS_STORE)[dayOf(92)], 'and yesterday is saved');
  assert.equal((await runAt(undeleted, night(N, HOUR))).finished, true);
});

test('a run that was stopped says so, and not that it deleted nothing and nothing waits', async () => {
  const blobs = await dueNight();
  let deleted = 0;
  blobs.breaks = (c) => { deleted += c.op === 'delete'; return deleted > 3; };
  await assert.rejects(runAt(blobs, night(N)));
  blobs.breaks = null;
  const { clean_up: said } = await admin(blobs, night(N, MINUTE));
  assert.deepEqual([said.last_run, said.last_run_finished, said.last_run_rows_deleted, said.days_waiting], [new Date(night(N)).toISOString(), false, null, null]);
});

test('a day with an email row that can\'t be read isn\'t saved: its address may be nowhere else', async () => {
  const blobs = await dueNight();
  await admin(blobs, night(N)); // every hour is summed, so this row is read for its address alone
  await blobs.getStore({ name: TOTALS_STORE }).delete(dayOf(90));
  const [key] = Object.entries(blobs.dump('events')).find(([k, row]) => k.startsWith(dayOf(90)) && row.plan === 'android');
  blobs.breaks = (c) => c.op === 'get' && c.key === key;
  assert.deepEqual((await runAt(blobs, night(N))).days_waiting, [dayOf(90)]);
  blobs.breaks = null;
  assert.deepEqual((await runAt(blobs, night(N, HOUR))).days_waiting, []);
});

/* ---------------- and what else could go wrong ---------------- */

test('what stays has no id, no address and no browser\'s name, whatever a link says', async () => {
  const { handler, blobs, clock } = createTestHandler({ t0: '2026-11-02T10:00:00.000Z' });
  const who = ['a', 'b', 'c', 'd', 'e'].map(vid);
  const odd = [
    { utm_source: 'someone@example.com', utm_content: 'c1' }, { utm_source: 'tiktok', utm_content: 'me@example.com' },
    { utm_source: 'tiktok', utm_content: vid('x') }, { utm_source: installId('y'), utm_content: 'c1' }, { utm_source: 'tiktok', utm_content: 'c1' }
  ];
  for (const [i, tags] of odd.entries()) {
    assert.equal((await post(handler, { event: 'pageview', vid: who[i], ...tags, ua: REAL_UAS.tiktok_ios, scr: '390x844', ref: 'https://www.tiktok.com' })).status, 204);
    assert.equal((await post(handler, { event: 'email', vid: who[i], ...tags, email: `odd${i}@example.com`, plan: 'android' })).status, 204);
  }
  clock.advance(2 * DAY);
  const live = (await admin(blobs, clock.now())).days[0];
  await runAt(blobs, clock.now());
  const stays = text(blobs, TOTALS_STORE);
  assert.doesNotMatch(stays, /@|%40|example|Mozilla|iPhone|BytedanceWebview|https?:/i);
  for (const id of [...who, vid('x'), installId('y')]) assert.ok(!stays.includes(id));
  assert.doesNotMatch(stays, /[a-z0-9]{24}/);
  const day = (await admin(blobs, clock.now())).days[0];
  assert.deepEqual(Object.keys(day.sources).sort(), ['other', 'tiktok']);
  assert.deepEqual([day.sources.other.uniques, day.sources.tiktok.uniques], [2, 3]);
  assert.deepEqual(Object.keys(day.sources.tiktok.content).sort(), ['c1', 'other']);
  assert.deepEqual([day.rows, day.blended, day.excluded], [live.rows, live.blended, live.excluded], 'only the names changed');
});

test('a day whose totals don\'t count the rows it has waits, is counted again, and then goes', async () => {
  for (const change of [
    async (blobs) => { for (const key of keysOf(blobs, 'events').filter((k) => k.startsWith(dayOf(2))).slice(0, 2)) await blobs.getStore({ name: 'events' }).delete(key); },
    async (blobs) => { const [key, row] = Object.entries(blobs.dump('events'))[0]; await blobs.getStore({ name: 'events' }).setJSON(key.replace(/.{8}-pageview$/, '00000000-pageview'), row); }
  ]) {
    const blobs = await dueNight();
    await change(blobs);
    const its = keysOf(blobs, 'events').filter((key) => key.startsWith(dayOf(2)));
    const left = () => keysOf(blobs, 'events').filter((key) => key.startsWith(dayOf(2)));
    assert.deepEqual((await runAt(blobs, night(N))).days_waiting, [dayOf(2)]);
    assert.deepEqual(left(), its, 'not a row went');
    for (let i = N + 1; i < N + 3; i++) await runAt(blobs, night(i));
    assert.deepEqual([left(), last(blobs).finished], [[], true]);
    assert.equal((await admin(blobs, night(N + 3))).days[0].rows, its.length);
  }
});

test('no day is saved while an hour from before the start can\'t be read: who came then would be counted', async () => {
  const blobs = await dueNight();
  for (const key of keysOf(blobs, TOTALS_STORE)) await blobs.getStore({ name: TOTALS_STORE }).delete(key);
  for (const at of keysOf(blobs, 'summaries')) await blobs.getStore({ name: 'summaries' }).delete(at);
  const early = keysOf(blobs, 'events').find((key) => key.startsWith(`${dayOf(3)}/05`) && key.endsWith('-pageview'));
  blobs.breaks = (c) => c.op === 'get' && c.key === early;
  assert.equal((await runAt(blobs, night(N))).days_waiting.length, 7);
  assert.deepEqual(keysOf(blobs, TOTALS_STORE), [REPORT_KEY]);
  blobs.breaks = null;
  assert.deepEqual((await runAt(blobs, night(N, HOUR))).days_waiting, [dayOf(2), dayOf(3)], 'saved now, and gone the next time');
  assert.equal(blobs.dump(TOTALS_STORE)[dayOf(91)].excluded.prestart.uniques, 1);
});

test('after nights that were missed, three days go a night, the oldest first', async () => {
  const t = createTestHandler({ t0: START });
  for (let i = 0; i < 12; i++) await visits(t, i);
  await runAt(t.blobs, night(14));
  const left = (blobs) => [...new Set(keysOf(blobs, 'events').map((key) => key.slice(0, 10)))];
  const stuck = t.blobs.copy();
  const firsts = [];
  for (let i = 0; i < 5; i++) {
    const out = await runAt(t.blobs, night(102 + i));
    firsts.push(left(t.blobs)[0]);
    assert.deepEqual([out.finished, out.days_waiting], [i > 2, left(t.blobs)], 'days are waiting until the fourth night');
  }
  assert.deepEqual(firsts, [dayOf(3), dayOf(6), dayOf(9), undefined, undefined]);

  // one that can't go doesn't hold up the others, and no more go for it
  const [key] = keysOf(stuck, 'events');
  stuck.breaks = (c) => c.op === 'delete' && c.key === key;
  const days = [];
  for (let i = 0; i < 4; i++) { await runAt(stuck, night(102 + i)); days.push(left(stuck).length); }
  assert.deepEqual(days, [10, 7, 4, 1]);
  assert.deepEqual(keysOf(stuck, 'events'), [key]);
  assert.deepEqual(last(stuck).days_waiting, [dayOf(0)]);
});

test('a row that a list missed when its day went goes the next night, its address copied first', async () => {
  const blobs = await dueNight();
  const [key, row] = Object.entries(blobs.dump('events')).find(([k, r]) => k.startsWith(dayOf(3)) && r.plan === 'android');
  await runAt(blobs, night(N));
  const missed = { ...row, email: 'missed@example.com' };
  await blobs.getStore({ name: 'events' }).setJSON(key, missed);
  blobs.breaks = (c) => c.store === ADDRESSES_STORE && c.op === 'setJSON';
  assert.deepEqual([(await runAt(blobs, night(N + 1))).finished, blobs.dump('events')[key]], [false, missed]);
  blobs.breaks = null;
  assert.equal((await runAt(blobs, night(N + 1, HOUR))).finished, true);
  assert.equal(keysOf(blobs, 'events')[0].slice(0, 10), dayOf(5));
  assert.ok((await androidList(blobs, night(N + 1))).some((e) => e.email === missed.email && e.day === dayOf(3)));
});

test('the summaries of a day go after its rows; while they can\'t, the run isn\'t finished; and no newer day\'s ever go', async () => {
  const blobs = await dueNight();
  await admin(blobs, night(N));
  await blobs.getStore({ name: 'summaries' }).setJSON(`${dayOf(89)}/12`, mod.newSummary(dayOf(89), '12')); // a day with no rows at all
  const before = keysOf(blobs, 'summaries');
  blobs.breaks = (c) => c.store === 'summaries' && c.op === 'delete';
  assert.deepEqual([(await runAt(blobs, night(N))).days_waiting, last(blobs).finished], [[], false]);
  assert.deepEqual(keysOf(blobs, 'summaries'), before);
  blobs.breaks = null;
  assert.equal((await runAt(blobs, night(N, HOUR))).finished, true);
  assert.deepEqual(keysOf(blobs, 'summaries'), before.filter((at) => at >= '2026-10-24'));
});

test('totals saved by other code are counted again while the rows are there, and stay as they are once those are gone', async () => {
  const blobs = await dueNight();
  const store = blobs.getStore({ name: TOTALS_STORE });
  const old = async (i) => store.setJSON(dayOf(i), { ...await store.get(dayOf(i), { type: 'json' }), v: mod.SUMMARY_VERSION - 1, sources: {} });
  const want = (await admin(blobs, night(N))).days;
  await old(2);
  await old(90);
  assert.deepEqual((await admin(blobs, night(N))).days, want, '/admin counts the rows');
  assert.deepEqual((await runAt(blobs, night(N))).days_waiting, [dayOf(2)], 'saved again tonight');
  assert.deepEqual(blobs.dump(TOTALS_STORE)[dayOf(90)].sources, want[4].sources);
  await runAt(blobs, night(N + 1));
  await old(2);
  assert.deepEqual((await admin(blobs, night(N + 1))).days[0], { ...want[0], sources: {} });
  assert.equal((await runAt(blobs, night(N + 2))).finished, true);
  assert.equal(blobs.dump(TOTALS_STORE)[dayOf(2)].v, mod.SUMMARY_VERSION - 1);
});

test('a day whose totals can\'t be read is left alone: they may say its rows are going', async () => {
  const whole = await dueNight();
  for (const i of [N, N + 1, N + 2]) await runAt(whole, night(i));
  const blobs = await dueNight();
  let deleted = 0;
  blobs.breaks = (c) => c.store === 'events' && c.op === 'delete' && ++deleted > 3; // Oct 22 is cut off after 3 rows
  await runAt(blobs, night(N));
  assert.equal(blobs.dump(TOTALS_STORE)[dayOf(2)].state, 'going');
  const read = await admin(blobs.copy(), night(N));
  assert.deepEqual([read.total.from, read.clean_up.first_day_kept, read.clean_up.days_deleted, read.clean_up.rows_deleted], ['2026-10-24', '2026-10-24', 0, 0]);
  assert.equal(read.total.rows, blobs.rows('events').filter((r) => r.received >= '2026-10-24').length, 'a day that is going isn\'t in the total by what is left of it');
  const left = blobs.dump('events');
  blobs.breaks = (c) => c.op === 'get' && c.store === TOTALS_STORE && c.key === dayOf(2);
  assert.ok((await runAt(blobs, night(N + 1))).days_waiting.includes(dayOf(2)));
  assert.equal((await admin(blobs, night(N + 1))).partial, true, 'and /admin says a day is missing');
  assert.deepEqual(keysOf(blobs, 'events').filter((k) => k.startsWith(dayOf(2))), Object.keys(left).filter((k) => k.startsWith(dayOf(2))));
  blobs.breaks = null;
  for (const i of [N + 2, N + 3]) await runAt(blobs, night(i));
  assert.deepEqual(ran(blobs), ran(whole));
});

test('an address that can\'t be copied keeps its row, and is copied and gone the next night; the list has it all along', async () => {
  const blobs = await dueNight();
  const list = await androidList(blobs, night(N));
  assert.ok(list.some((e) => e.email === 'a3@example.com' && e.day === dayOf(3)));
  await blobs.getStore({ name: ADDRESSES_STORE }).delete(mod.addressKey('a3@example.com')); // its row is all there is of it
  assert.deepEqual(await androidList(blobs, night(N)), list);
  blobs.breaks = (c) => c.store === ADDRESSES_STORE && c.op === 'setJSON';
  assert.deepEqual((await runAt(blobs, night(N))).days_waiting, [dayOf(3)]);
  blobs.breaks = null;
  assert.deepEqual(blobs.rows('events').filter((r) => r.received < dayOf(4)).map((r) => r.email), ['a3@example.com']);
  assert.deepEqual(await androidList(blobs, night(N)), list);
  assert.equal((await runAt(blobs, night(N, HOUR))).rows_deleted, 1);
  assert.deepEqual(await androidList(blobs, night(N)), list);
});

test('a run ends inside its 30 seconds, even when each call takes one and a half, and the next goes on from there', async () => {
  const whole = await dueNight();
  for (const i of [N, N + 1, N + 2]) await runAt(whole, night(i));
  const blobs = await dueNight();
  let runs = 0;
  for (let out = null; !out || !out.finished; runs++) {
    assert.ok(runs < 20, 'it gets there');
    const slow = slowly(blobs, night(N, runs * MINUTE), 1500); // the same day again and again: only what is due on it is wanted
    out = await cleanUp({ getStore: slow.getStore, now: slow.now, logger: quiet });
    assert.ok(slow.time - night(N, runs * MINUTE) < 30000, `${slow.time - night(N, runs * MINUTE)} ms`);
  }
  assert.ok(runs > 1, `${runs} runs`);
  for (const i of [N + 1, N + 2]) await runAt(blobs, night(i));
  assert.deepEqual(ran(blobs), ran(whole));
});

test('a read that fails when its time is over isn\'t tried again; before, once', async () => {
  for (const [ms, tries] of [[5500, 1], [100, 2]]) {
    let time = 0;
    let calls = 0;
    const store = { async get() { calls += 1; time += ms; throw new Error('no answer'); } };
    const { readRows } = mod.createReads({ getStore: () => store, now: () => time, logger: quiet });
    assert.deepEqual([await readRows(store, ['2026-12-01/10/1-aaaaaaaa-tap'], 5000), calls], [{ rows: [], failed: 1, skipped: 0 }, tries]);
  }
});

test('an hour with more rows than one read has time for is summed in steps, by /admin and the clean-up alike, and comes out as one sum would', async () => {
  const t = createTestHandler({ t0: '2026-11-02T10:00:00.000Z' });
  for (let i = 0; i < 4500; i++) {
    t.clock.advance(100);
    await post(t.handler, { event: i % 3 ? 'pageview' : 'tap', button: 'app_store', vid: vid(`big ${i % 1700}`), ...TT('c1'), ua: REAL_UAS.safari_ios });
  }
  const [rows, later] = [t.blobs.rows('events'), t.clock.now() + 2 * DAY];
  const want = run(mod, rows).days[0];
  const at = '2026-11-02/10';

  const [whole, half] = [t.blobs.copy(), t.blobs.copy()];
  await admin(whole, later);
  let reads = 0;
  for (let out = null; !out || out.partial; reads++) {
    assert.ok(reads < 9, 'it gets there');
    const slow = slowly(half, later + reads * MINUTE, 200); // 32 rows at once, 1,000 of them in 6.4 of the 8 seconds
    out = await (await adminGet(createTestHandler({ blobs: slow, now: slow.now }).handler)).json();
    assert.ok(slow.time - later - reads * MINUTE < 10000, `${slow.time - later - reads * MINUTE} ms: it answers`);
    const sum = half.dump('summaries')[at];
    if (out.partial) {
      assert.deepEqual([out.pending, out.days[0].rows], [[at], 0], 'not a part of an hour shown as if it were all');
      assert.ok(sum.v === 0 && !mod.isCurrent(sum), 'nor kept as if it were');
    } else {
      assert.deepEqual(out.days, [want]);
      assert.deepEqual(sum, whole.dump('summaries')[at]);
    }
  }
  assert.ok(reads > 2, `${reads} reads`);
  await runAt(half, later);
  assert.deepEqual((await admin(half, later)).days, [want]);
});

test('the same two nights through @netlify/blobs itself, against its own local server', async () => {
  const blobs = await dueNight();
  const directory = mkdtempSync(join(tmpdir(), 'parakeet-blobs-'));
  const server = new BlobsServer({ directory, port: 0, token: 'local' });
  // an hour's visitors are listed in the order their rows were read, and the server's answers come in any order
  const sorted = (data) => JSON.parse(JSON.stringify(data), (_, value) => (Array.isArray(value) ? value.sort() : value));
  try {
    const url = `http://localhost:${(await server.start()).port}`;
    const getStore = (options) => libraryStore({ ...options, siteID: 'local', token: 'local', edgeURL: url, uncachedEdgeURL: url });
    for (const [name, data] of blobs.stores) await Promise.all([...data].map(([key, text]) => getStore({ name }).set(key, text)));
    for (const i of [N, N + 1]) assert.deepEqual(await cleanUp({ getStore, now: () => night(i), logger: quiet }), await runAt(blobs, night(i)));
    for (const [name] of blobs.stores) {
      const there = getStore({ name });
      const left = await Promise.all((await there.list()).blobs.map(async ({ key }) => [key, await there.get(key, { type: 'json' })]));
      assert.deepEqual(sorted(Object.fromEntries(left)), sorted(blobs.dump(name)), name);
    }
  } finally {
    await server.stop();
    rmSync(directory, { recursive: true });
  }
});

/* ---------------- /admin, and the delete page ---------------- */

test('/admin\'s file says from which day its all-days rows count; a range whose rows are all gone has none', async () => {
  const blobs = await dueNight();
  const first = async (params) => [...new Set((await (await adminGet(createTestHandler({ t0: night(N), blobs }).handler, { format: 'csv', ...params })).text()).trim().split('\r\n').slice(1).map((l) => l.split(',')[0]))];
  const days = [2, 3, 4, 5, 90, 91, 92].map(dayOf);
  assert.deepEqual(await first({}), [...days, 'all']);
  await runAt(blobs, night(N));
  assert.deepEqual(await first({}), [...days, 'all from 2026-10-24']);
  assert.deepEqual(await first({ from: '2026-10-24' }), [...days.slice(2), 'all']);
  assert.deepEqual(await first({ to: '2026-10-23' }), days.slice(0, 2));
  assert.deepEqual((await admin(blobs, night(N), { day: '2026-10-23' })).total.from, null);
});

test('deleting someone takes their days\' saved totals too, to be counted again without them; a day that is going keeps its own', async () => {
  const blobs = await dueNight();
  const page = (blobs, ms) => deleter(createTestHandler({ t0: night(N, ms), blobs }));
  const before = await admin(blobs, night(N - 1, -1));
  assert.match((await erase(page(blobs, -DAY), vid('back each evening'))).words.join(' '), /Deleted: 3 rows\./); // of Jan 18, 19 and 20
  assert.deepEqual(keysOf(blobs, TOTALS_STORE), [...[2, 3, 4, 5].map(dayOf), REPORT_KEY]);
  const after = await admin(blobs, night(N - 1, -1));
  assert.deepEqual(after.days.map((d, i) => before.days[i].rows - d.rows), [0, 0, 0, 0, 1, 1, 1]);
  await runAt(blobs, night(N - 1, HOUR));
  assert.deepEqual(keysOf(blobs, TOTALS_STORE), [...[2, 3, 4, 5, 90, 91, 92].map(dayOf), REPORT_KEY]);
  assert.deepEqual((await admin(blobs, night(N - 1))).days, after.days);

  // a visitor of the day that goes tonight, an hour before and a minute before: its totals may be all that's left of it
  for (const [ms, left] of [[-HOUR, false], [-MINUTE, true]]) {
    const due = await dueNight();
    assert.match((await erase(page(due, ms), vid('new 3'))).words.join(' '), /Deleted: 1 address and 6 rows\./);
    assert.equal(keysOf(due, TOTALS_STORE).includes(dayOf(3)), left);
    for (let i = N; i < N + 3; i++) await runAt(due, night(i));
    assert.deepEqual([last(due).finished, keysOf(due, 'events')[0].slice(0, 10)], [true, dayOf(90)]);
    assert.equal((await admin(due, night(N + 3))).days[1].rows, 5, 'its 11 rows without those 6, either way');
  }
});
