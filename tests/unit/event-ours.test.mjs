// A browser that ever opened the test link (utm_campaign=smoke) is ours on every day (parakeet-app's
// docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §4.5): in the days it came before too, whose totals the clean-up has saved by
// then, in /admin at once and in what is saved the next night; and in nobody's numbers when its mark has gone. Nobody who is
// deleted while the clean-up does that comes back by it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../../netlify/functions/event.mjs';
import { cleanUp } from '../../netlify/functions/event-prune.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { createTestHandler, post, adminGet, SECOND, HOUR, DAY } from '../helpers/http.mjs';
import { deleter, erase } from '../helpers/delete-page.mjs';
import { vid } from '../helpers/rows.mjs';
import { REAL_UAS } from '../fixtures/user-agents.mjs';

const START = Date.parse('2027-01-04T00:00:00.000Z');
const SMOKE = { utm_source: 'own', utm_campaign: 'smoke' };
const PRINT = { utm_source: 'print', utm_campaign: 'no-meat' };
const WEEK = '/weeks/no-meat';
const GOOGLE = 'https://www.google.com/';
const quiet = { log() {}, error() {} };
const dayOf = (i) => new Date(START + i * DAY).toISOString().slice(0, 10);
const night = (i, ms = 5000) => START + i * DAY + ms; // the midnight that day i starts with, and the seconds a run is late
const runAt = (blobs, i, ms) => cleanUp({ getStore: blobs.getStore, now: () => night(i, ms), logger: quiet });
const saved = (blobs, i) => { const { v, gs, state, ...totals } = blobs.dump(mod.TOTALS_STORE)[dayOf(i)]; return totals; };

// visit(i, hour, who, more): a page opened on that day at that hour; `taps` are pressed on it.
function world(blobs = createMemoryBlobs()) {
  const t = createTestHandler({ t0: START, blobs });
  t.visit = async (i, hour, who, { taps = [], ...more } = {}) => {
    t.clock.set(Math.max(START + i * DAY + hour * HOUR, t.clock.now()));
    for (const body of [{ event: 'pageview', ua: REAL_UAS.safari_ios, scr: '390x844' }, ...taps.map((button) => ({ event: 'tap', button })), { event: 'leave', seconds: 20 }]) {
      t.clock.advance(SECOND);
      assert.equal((await post(t.handler, { vid: vid(who), page: WEEK, ...more, ...body })).status, 204);
    }
  };
  return t;
}

async function admin(blobs, ms, params) {
  const out = await (await adminGet(createTestHandler({ t0: ms, blobs }).handler, params)).json();
  assert.equal(out.partial, false);
  return out;
}

// Who a day counts: [by a link, with no tag, ours], and on the week's page and by the new names.
const who = (d) => [d.blended.uniques, d.no_tag.uniques, d.excluded.ours.uniques];
const named = (d) => [d.pages[WEEK].uniques, d.campaigns['no-meat'] || 0, d.no_tag.sites['google.com'] || 0, d.no_tag.no_site.uniques];

test('the test link in a browser that came the day before yesterday, with that day\'s totals saved already: it is ours on that day too, on the page at once and in what is saved that night', async () => {
  const t = world();
  await t.visit(0, 10, 'mine', { ...PRINT, taps: ['print', 'send', 'app_store'] });
  await t.visit(0, 11, 'mine too', { ref: GOOGLE });
  await t.visit(0, 12, 'somebody', PRINT);
  await t.visit(0, 13, 'somebody else', { ref: GOOGLE });
  await t.visit(1, 9, 'somebody', PRINT);
  await runAt(t.blobs, 2);
  const then = saved(t.blobs, 0);
  assert.deepEqual([who(then), named(then)], [[2, 2, 0], [4, 2, 2, 0]]);
  assert.deepEqual((await admin(t.blobs, night(2, HOUR))).days[0], then);

  await t.visit(2, 20, 'mine', SMOKE);
  await t.visit(2, 20, 'mine too', SMOKE);
  for (const [ms, why] of [[START + 2 * DAY + 20.5 * HOUR, 'while that hour is open'], [START + 2 * DAY + 22 * HOUR, 'and once it is closed']]) {
    for (const params of [{}, { day: dayOf(0) }, { to: dayOf(0) }]) {
      const [day] = (await admin(t.blobs, ms, params)).days;
      assert.deepEqual([who(day), named(day)], [[1, 1, 2], [2, 1, 1, 0]], why);
      const { ours } = day.excluded;
      assert.deepEqual([ours.print_taps, ours.send_taps, ours.app_store_taps], [1, 1, 1], 'what we do ourselves can be read there');
      assert.deepEqual([day.rows, day.blended.app_store_taps, day.blended.print_taps, day.blended.send_taps], [then.rows, 0, 0, 0]);
    }
  }
  assert.deepEqual(saved(t.blobs, 0), then, 'a look changes nothing that is saved');

  const { total, days } = await admin(t.blobs, night(3));
  assert.deepEqual(await runAt(t.blobs, 3), { last_run: new Date(night(3)).toISOString(), finished: true, rows_deleted: 0, days_waiting: [] });
  assert.deepEqual(saved(t.blobs, 0), days[0], 'the night after, what is saved says what the page said');
  assert.deepEqual((await admin(t.blobs, night(3, HOUR))).days, days);
  assert.deepEqual(who(total), [1, 1, 2]);
  const text = JSON.stringify(t.blobs.dump(mod.TOTALS_STORE));
  for (const id of ['mine', 'mine too', 'somebody'].map(vid)) assert.ok(!text.includes(id), 'and holds no id');

  // it is counted again once, and not every night
  t.blobs.log.length = 0;
  await runAt(t.blobs, 4);
  const written = (store) => t.blobs.log.filter((c) => c.store === store && c.op === 'setJSON').map((c) => c.key);
  assert.deepEqual(written(mod.TOTALS_STORE), [mod.REPORT_KEY, dayOf(2), mod.REPORT_KEY]);
  await t.visit(4, 9, 'mine', SMOKE);
  t.blobs.log.length = 0;
  await runAt(t.blobs, 5);
  assert.deepEqual(written(mod.TOTALS_STORE), [mod.REPORT_KEY, mod.REPORT_KEY], 'nor when it opens the link again');
});

test('any row by the test link says so, in capitals too, and a look at the page is enough; nobody else becomes ours by it', async () => {
  const t = world();
  for (const name of ['a tap alone', 'capitals', 'a stay alone', 'somebody']) await t.visit(0, 10, name);
  await runAt(t.blobs, 2);
  for (const [name, body] of [
    ['a tap alone', { event: 'tap', button: 'print', ...SMOKE }], ['capitals', { event: 'pageview', utm_campaign: 'Smoke' }], ['a stay alone', { event: 'leave', seconds: 3, ...SMOKE }],
    ['somebody', { event: 'pageview', utm_source: 'smoke', utm_campaign: 'smoked', utm_content: 'smoke' }]
  ]) assert.equal((await post(t.handler, { vid: vid(name), ...body })).status, 204);
  assert.deepEqual(who((await admin(t.blobs, t.clock.now())).days[0]), [1, 0, 3], 'and somebody came by a link');
});

test('a mark goes 90 days after its test link; the days saved with it stay as they are, also when a new mark has one of them counted again', async () => {
  const t = world();
  await t.visit(0, 10, 'old phone', SMOKE);
  for (const name of ['old phone', 'new phone', 'somebody']) await t.visit(50, 10, name, PRINT);
  for (const name of ['old phone', 'somebody']) await t.visit(88, 10, name, PRINT);
  await runAt(t.blobs, 90);
  assert.deepEqual([50, 88].map((i) => who(saved(t.blobs, i))), [[2, 0, 1], [1, 0, 1]]);
  await runAt(t.blobs, 91);
  assert.equal(t.blobs.dump(mod.TOTALS_STORE)[dayOf(0)].state, 'gone');
  const marks = () => Object.values(t.blobs.dump('summaries')).flatMap((s) => s.own);
  assert.deepEqual(marks(), [], 'its mark has gone with that day');
  const before = [50, 88].map((i) => saved(t.blobs, i));
  assert.deepEqual((await admin(t.blobs, night(91, HOUR))).days.slice(1), before);

  // that it is ours is known of the days it was left out of, and of no other
  await t.visit(92, 9, 'old phone', PRINT);
  await t.visit(92, 10, 'new phone', SMOKE);
  const { days, total } = await admin(t.blobs, night(93));
  assert.deepEqual(days.slice(1).map(who), [[1, 0, 2], [1, 0, 1], [1, 0, 1]]);
  await runAt(t.blobs, 93);
  assert.deepEqual([50, 88].map((i) => saved(t.blobs, i)), days.slice(1, 3));
  assert.deepEqual(saved(t.blobs, 88), before[1]);
  assert.deepEqual(who(total), [2, 0, 1], 'the all-days line goes by the marks there are');
  // the ids of a day are with that day's hours alone, and go with them
  for (const i of [141, 142, 179, 180, 183]) await runAt(t.blobs, i);
  assert.deepEqual([Object.keys(t.blobs.dump('summaries')), t.blobs.rows('events')], [[], []]);
});

test('the day that is saved the night a mark goes is still counted with it, also when that night is cut off once the rows are gone; the next day isn\'t', async () => {
  const t = world();
  await t.visit(0, 10, 'mine', SMOKE);
  for (const i of [89, 90]) for (const name of ['mine', 'somebody']) await t.visit(i, 10, name, PRINT);
  const cut = t.blobs.copy();
  for (const i of [2, 91]) await runAt(t.blobs, i);
  assert.equal(t.blobs.dump(mod.TOTALS_STORE)[dayOf(0)].state, 'gone');
  assert.deepEqual(who(saved(t.blobs, 89)), [1, 0, 1]);
  await runAt(t.blobs, 92);
  assert.deepEqual([89, 90].map((i) => who(saved(t.blobs, i))), [[1, 0, 1], [2, 0, 0]]);

  await runAt(cut, 2);
  let going = false;
  cut.breaks = (c) => { going ||= c.op === 'setJSON' && c.key === dayOf(0) && !cut.rows('events').some((r) => r.received.startsWith(dayOf(0))); return going; };
  await runAt(cut, 91).catch(() => {});
  cut.breaks = null;
  assert.deepEqual([cut.dump(mod.TOTALS_STORE)[dayOf(0)].state, dayOf(89) in cut.dump(mod.TOTALS_STORE)], ['going', false]);
  await runAt(cut, 92);
  assert.deepEqual(who(saved(cut, 89)), [1, 0, 1]);
});

test('who came before the start stays left out of a day that is counted again after those days have gone', async () => {
  const t = world();
  const early = createTestHandler({ t0: '2026-10-23T12:00:00.000Z', blobs: t.blobs });
  assert.equal((await post(early.handler, { event: 'pageview', vid: vid('early'), ...PRINT })).status, 204);
  for (const name of ['early', 'mine', 'somebody']) await t.visit(3, 10, name, PRINT); // Jan 7
  await runAt(t.blobs, 5);
  await runAt(t.blobs, 19); // Jan 23: Oct 23 goes
  assert.equal(t.blobs.rows('events').some((r) => r.received < '2026-11'), false);
  await t.visit(19, 9, 'mine', SMOKE);
  await runAt(t.blobs, 20);
  const day = saved(t.blobs, 3);
  assert.deepEqual([who(day), day.excluded.prestart.uniques], [[1, 0, 1], 1]);
});

test('a day that is due goes that night as it was saved, whatever link was opened since: no mark keeps a visit longer than 90 days', async () => {
  const t = world();
  for (const i of [0, 1]) for (const name of ['mine', 'somebody']) await t.visit(i, 10, name, PRINT);
  await runAt(t.blobs, 3);
  const first = saved(t.blobs, 0);
  await t.visit(90, 12, 'mine', SMOKE);
  assert.deepEqual((await admin(t.blobs, night(90, 14 * HOUR))).days.map(who), [[1, 0, 1], [1, 0, 1], [0, 0, 1]]);
  const out = await runAt(t.blobs, 91);
  assert.deepEqual([out.finished, out.days_waiting, out.rows_deleted], [true, [], 4]);
  assert.deepEqual([saved(t.blobs, 0), who(saved(t.blobs, 1))], [first, [1, 0, 1]], 'the next one, a day younger, is counted again');
  assert.deepEqual((await admin(t.blobs, night(91, HOUR))).days.map(who), [[2, 0, 0], [1, 0, 1], [0, 0, 1]]);
});

test('a night cut off while it counts a day again, wherever that is, or with one call that fails: the page is right in between, and the next nights finish it', async () => {
  const t = world();
  for (const i of [0, 1, 2]) for (const name of ['mine', 'somebody', `new ${i}`]) await t.visit(i, 10, name, PRINT);
  await runAt(t.blobs, 4);
  await t.visit(4, 12, 'mine', SMOKE);
  const start = t.blobs.copy();
  const right = (await admin(start.copy(), night(5))).days;
  assert.deepEqual(right.map(who), [[2, 0, 1], [2, 0, 1], [2, 0, 1], [0, 0, 1]]);
  const whole = start.copy();
  let total = 0;
  whole.breaks = () => { total += 1; return false; };
  assert.equal((await runAt(whole, 5)).finished, true);
  whole.breaks = null;
  assert.ok(total > 25, `${total} calls`);
  await runAt(whole, 6);
  const left = (blobs) => { const { [mod.REPORT_KEY]: _, ...totals } = blobs.dump(mod.TOTALS_STORE); return [totals, blobs.dump('summaries'), blobs.dump('events')]; };
  for (let n = 1; n <= total; n++) {
    for (const [how, breaks] of [['cut off', (c) => c >= n], ['one fails', (c) => c === n], ['one fails, though it was done', (c) => c === n && 'after']]) {
      const blobs = start.copy();
      let c = 0;
      blobs.breaks = () => breaks(++c);
      await runAt(blobs, 5).catch(() => {});
      blobs.breaks = null;
      assert.deepEqual((await admin(blobs.copy(), night(5, HOUR))).days, right, `call ${n}, ${how}`);
      await runAt(blobs, 6);
      assert.deepEqual(left(blobs), left(whole), `call ${n}, ${how}`);
    }
  }
});

test('a day that couldn\'t be counted again says it waits', async () => {
  const t = world();
  for (const name of ['mine', 'somebody']) await t.visit(0, 10, name, PRINT);
  await runAt(t.blobs, 2);
  await t.visit(2, 9, 'mine', SMOKE);
  t.blobs.breaks = (c) => c.store === mod.TOTALS_STORE && c.op === 'setJSON' && c.key === dayOf(0);
  const out = await runAt(t.blobs, 3);
  assert.deepEqual([out.finished, out.days_waiting], [false, [dayOf(0)]]);
  t.blobs.breaks = null;
  assert.equal((await runAt(t.blobs, 4)).finished, true);
  assert.deepEqual(who(saved(t.blobs, 0)), [1, 0, 1]);
});

test('ours on the delete page: with its rows, its id goes from every list a summary has, and nobody else\'s', async () => {
  const t = world();
  await t.visit(0, 9, 'mine', { ref: GOOGLE });
  await t.visit(0, 20, 'somebody'); // the day's last hour, where the ids it was saved without are
  await runAt(t.blobs, 2);
  await t.visit(2, 9, 'mine', SMOKE);
  await runAt(t.blobs, 3);
  const at = (id) => Object.entries(t.blobs.dump('summaries')).filter(([, s]) => JSON.stringify(s).includes(id)).map(([key]) => key);
  assert.deepEqual(at(vid('mine')), [`${dayOf(0)}/09`, `${dayOf(0)}/20`, `${dayOf(2)}/09`]);
  t.clock.set(night(3, HOUR));
  const page = await erase(deleter(t), vid('mine'));
  assert.match(page.words[0], /^Deleted: 4 rows\./);
  assert.deepEqual([at(vid('mine')), t.blobs.rows('events').map((r) => r.vid)], [[], [vid('somebody'), vid('somebody')]]);
  assert.deepEqual(who((await admin(t.blobs, night(3, 2 * HOUR))).total), [0, 1, 0]);
});

test('somebody deleted while the clean-up counts a day again, whenever that is, is in nothing it keeps: one of ours, or a visitor of the day\'s last hour', async () => {
  const t = world();
  await t.visit(0, 9, 'mine', PRINT);
  await t.visit(0, 12, 'mine too', PRINT);
  await t.visit(0, 20, 'somebody', PRINT);
  await runAt(t.blobs, 2);
  for (const name of ['mine', 'mine too']) await t.visit(2, 9, name, SMOKE);
  await admin(t.blobs, night(3)); // every hour is summed
  t.clock.set(night(3));
  const start = t.blobs.copy();
  let total = 0;
  const run = (blobs, n, meanwhile, fails) => { // `fails`: the first list after it does too
    total = 0;
    const getStore = (options) => Object.fromEntries(Object.entries(blobs.getStore(options)).map(([op, fn]) => [op, async (...args) => {
      if (++total === n) await meanwhile();
      if (fails && total >= n && op === 'list') { fails = false; throw new Error('failed'); }
      return fn(...args);
    }]));
    return cleanUp({ getStore, now: () => night(3), logger: quiet });
  };
  assert.equal((await run(start.copy())).finished, true);
  const calls = total;
  assert.ok(calls > 15, `${calls} calls`);
  for (const [name, left] of [['mine', [1, 0, 1]], ['somebody', [0, 0, 2]]]) {
    for (let n = 1; n <= calls; n++) for (const fails of [false, true]) {
      const blobs = start.copy();
      let page;
      await run(blobs, n, async () => { page = await erase(deleter({ ...t, blobs }), vid(name)); }, fails).catch(() => {});
      assert.match(page.words[0], /^Deleted: /, `call ${n}`);
      const holds = () => ['events', 'summaries', mod.TOTALS_STORE].filter((store) => JSON.stringify(blobs.dump(store)).includes(vid(name)));
      assert.deepEqual(holds(), [], `${name}, call ${n}, ${fails}`);
      await runAt(blobs, 4);
      assert.deepEqual([holds(), who(saved(blobs, 0))], [[], left], `${name}, call ${n}, ${fails}`);
    }
  }
});
