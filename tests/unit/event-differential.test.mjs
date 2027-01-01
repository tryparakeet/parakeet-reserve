// The website's counter against the one main had before SITE-30 (tests/previous/event-v10.mjs, summary version 10): the same
// made-up visits through both, and the same stores read by both, give the same numbers where nothing was meant to change.
// What was meant to: a row says its page, a browser that opened the test link is ours on every day, two names, and new parts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as before from '../previous/event-v10.mjs';
import * as live from '../../netlify/functions/event.mjs';
import { cleanUp } from '../../netlify/functions/event-prune.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { clock, post, adminGet, ADMIN_KEY, MINUTE, HOUR, DAY } from '../helpers/http.mjs';
import { vid } from '../helpers/rows.mjs';
import { BOT_UAS, REAL_UAS } from '../fixtures/user-agents.mjs';

const START = Date.parse('2026-10-22T00:00:00.000Z'); // two days before the start, so some came before it
const DAYS = 14;
const NOW = START + (DAYS + 1) * DAY + 5000; // the night after the last day is over and closed
const quiet = { log() {}, error() {} };

// The same numbers from 0 to 1 every run.
function randomFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Visits of 150 people over two weeks: [when, the row's body]. Some come by a link, some with no tag, some both ways; some
// are bots, and some open the test link. `oursAlways`: whether such a browser opens it on each day it comes, as v10 needs it;
// v10 also knows it by the pageview alone, so that one is always there.
function madeUp(seed, oursAlways) {
  const random = randomFrom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const whole = (least, most) => least + Math.floor(random() * (most - least + 1));
  const link = () => ({ utm_source: pick(['tiktok', 'instagram', 'print', 'sent']), utm_medium: 'organic', utm_campaign: pick(['c1', 'no-meat', 'lent', '']), utm_content: pick(['a', 'b', '']) });
  const sends = [];
  for (let i = 0; i < 150; i++) {
    const who = { vid: vid(`${seed} ${i}`), device: pick(['ios', 'android', 'other']), inapp: pick(['tiktok', 'instagram', 'none']) };
    const [bot, ours] = [random() < 0.08, random() < 0.1];
    for (let v = 0, visits = whole(1, 4); v < visits; v++) {
      let at = START + whole(0, DAYS - 1) * DAY + whole(0, 23) * HOUR + whole(0, 50) * MINUTE;
      const tags = ours && (oursAlways || v === 0) ? { utm_source: 'own', utm_campaign: 'smoke' } : random() < 0.6 ? link() : {};
      const page = pick([...live.PAGES, undefined, '/privacy', 7]);
      const say = (event, more) => { sends.push([at += whole(1, 40) * 1000, { event, ...who, ...tags, ref: pick(['', 'https://www.google.com/', 'https://tryparakeet.app/weeks']), page, ...more }]); };
      if (random() < 0.95 || tags.utm_campaign === 'smoke') say('pageview', { ua: bot ? pick(Object.values(BOT_UAS)) : pick(Object.values(REAL_UAS)), wd: false, scr: '390x844' });
      for (let t = 0, taps = whole(0, 2); t < taps; t++) say('tap', { button: pick([...before.BUTTONS]) });
      if (random() < 0.2) say('email', { email: `m${whole(1, 60)}@example.com`, plan: pick(['yearly', 'monthly', 'android', '']) });
      if (random() < 0.2) say('video', { video: pick(['playing', 'blocked']) });
      if (random() < 0.2) say('seen');
      if (random() < 0.7) say('leave', { seconds: whole(0, 300), video: pick([undefined, 'playing', 'blocked']) });
    }
  }
  return sends.sort((x, y) => x[0] - y[0]);
}

async function receivedBy(module, sends) {
  const blobs = createMemoryBlobs();
  const at = clock(START);
  const handler = module.createHandler({ getStore: blobs.getStore, env: { ADMIN_KEY }, now: at.now });
  for (const [when, body] of sends) {
    at.set(when);
    assert.equal((await post(handler, body)).status, 204, JSON.stringify(body));
  }
  return blobs;
}

async function readBy(module, blobs, params = {}, ms = NOW) {
  const out = await (await adminGet(module.createHandler({ getStore: blobs.getStore, env: { ADMIN_KEY }, now: () => ms }), params)).json();
  assert.equal(out.partial, false);
  return out;
}

// This read's day in v10's shape, and what is new in it apart.
function asV10({ campaigns, campaigns_beyond_50, no_tag, pages, excluded: { ours, ...excluded }, ...day }) {
  const { sites, sites_beyond_50, no_site, ...noTag } = no_tag;
  const drop = (o) => { for (const k of ['print_taps', 'send_taps', 'tap_events_print', 'tap_events_send']) { assert.equal(o[k], 0, k); delete o[k]; } };
  const old = structuredClone({ ...day, excluded: { smoke: ours, no_utm: noTag, ...excluded } });
  for (const s of Object.values(old.sources)) { drop(s); Object.values(s.content).forEach(drop); }
  [old.blended, ...Object.values(old.excluded)].forEach(drop);
  return old;
}
const inV10 = ({ version, ...out }) => ({ ...out, days: out.days.map(asV10), total: asV10(out.total) });
const text = (out) => JSON.stringify(out, null, 1); // so a key that moved is seen too

// The day's totals as v10's clean-up saved them.
function savedByV10(blobs) {
  const sums = Object.values(blobs.dump('summaries'));
  const prestart = new Set(sums.flatMap((s) => s.pre));
  const days = new Map();
  for (const s of sums) before.mergeSummary(days.get(s.day) || days.set(s.day, before.newSummary(s.day, '')).get(s.day), s);
  return [...days].map(([day, all]) => [day, { v: 10, gs: before.GATE_START, ...before.finalizeDay(before.plainNames(all), prestart) }]);
}

for (const seed of [1, 2, 3]) {
  test(`the same visits through both counters, seed ${seed}: the same rows but for the page, and every number as it was`, async () => {
    const sends = madeUp(seed, true);
    assert.ok(sends.length > 700, `${sends.length} rows`);
    const [then, now] = [await receivedBy(before, sends), await receivedBy(live, sends)];
    const rows = now.rows('events');
    assert.deepEqual(rows.map(({ page, ...row }) => row).sort((a, b) => (text(a) < text(b) ? -1 : 1)), then.rows('events').sort((a, b) => (text(a) < text(b) ? -1 : 1)));
    assert.ok(rows.some((r) => r.page === '/weeks/no-meat') && rows.some((r) => r.page === ''));
    for (const params of [{}, { from: '2026-10-25', to: '2026-10-30' }, { day: '2026-10-27' }]) {
      const [was, is] = [await readBy(before, then, params), await readBy(live, now, params)];
      assert.deepEqual([was.version, is.version], [10, 11]);
      const { version, ...rest } = was;
      assert.equal(text(inV10(is)), text(rest));
    }
    const { blended, no_tag, excluded } = (await readBy(live, now)).total;
    for (const [who, b] of Object.entries({ blended, no_tag, ...excluded })) assert.ok(b.uniques, `some of each: ${who}`);
  });
}

test('a browser that opened the test link once: out of the total as before, and out of every day it came now', async () => {
  const sends = madeUp(4, false);
  const [then, now] = [await receivedBy(before, sends), await receivedBy(live, sends)];
  const [was, is] = [await readBy(before, then), await readBy(live, now)];
  assert.equal(text(asV10(is.total)), text(was.total));

  const ours = new Set(sends.filter(([, body]) => body.utm_campaign === 'smoke').map(([, body]) => body.vid));
  const others = await receivedBy(before, sends.filter(([, body]) => !ours.has(body.vid)));
  const alone = await readBy(before, others);
  const people = (d) => [d.day, d.blended.uniques, d.excluded.no_utm.uniques, d.blended.app_store_taps, Object.fromEntries(Object.entries(d.sources).map(([s, f]) => [s, f.uniques]).filter(([, n]) => n))];
  assert.deepEqual(is.days.map(asV10).map(people), alone.days.map(people), 'each day is as if they never came');
  assert.notDeepEqual(was.days.map(people), alone.days.map(people), 'which it wasn\'t');
});

test('what version 10 kept is made again: the hours\' summaries and the days\' totals, in /admin and by the clean-up, with every number as it was', async () => {
  const sends = madeUp(5, true);
  const blobs = await receivedBy(before, sends); // rows with no page
  const { version, clean_up, ...was } = await readBy(before, blobs);
  for (const [day, totals] of savedByV10(blobs)) await blobs.getStore({ name: 'day-totals' }).setJSON(day, totals);
  const kept = () => [...new Set([...Object.values(blobs.dump('summaries')), ...Object.entries(blobs.dump('day-totals')).filter(([k]) => k !== 'clean-up').map(([, t]) => t)].map((s) => s.v))];
  assert.deepEqual(kept(), [10]);

  const { clean_up: _, ...is } = await readBy(live, blobs);
  assert.equal(text(inV10(is)), text(was));
  assert.deepEqual(kept(), [11, 10], 'the summaries are made again; /admin saves no totals');
  assert.equal((await cleanUp({ getStore: blobs.getStore, now: () => NOW, logger: quiet })).finished, true);
  assert.deepEqual(kept(), [11]);
  const { clean_up: done, ...after } = await readBy(live, blobs);
  assert.equal(text(after), text(is), 'and what is saved says the same');
  assert.equal(done.days_saved, DAYS);
  assert.deepEqual(after.total.pages, { 'no page': after.total.pages['no page'] }, 'they were from before the pages were said');
});

test('a day that has gone with version 10\'s totals is shown as it was saved, on the page and in the file', async () => {
  const blobs = await receivedBy(before, madeUp(6, true));
  await readBy(before, blobs); // so every hour has its summary
  const [[day, totals]] = savedByV10(blobs);
  await blobs.getStore({ name: 'day-totals' }).setJSON(day, { ...totals, state: 'gone' });
  for (const name of ['events', 'summaries']) for (const key of Object.keys(blobs.dump(name))) if (key.startsWith(day)) await blobs.getStore({ name }).delete(key);
  const { v, gs, ...was } = totals;
  assert.equal(text((await readBy(live, blobs)).days[0]), text(was));
  const res = await adminGet(live.createHandler({ getStore: blobs.getStore, env: { ADMIN_KEY }, now: () => NOW }), { format: 'csv' });
  const lines = (await res.text()).split('\r\n').filter((line) => line.startsWith(day)).map((line) => line.split(',').slice(1, 3).join(' '));
  assert.deepEqual(lines.slice(-5), ['gate blended', 'excluded smoke', 'excluded no_utm', 'excluded bot', 'excluded prestart']);
});
