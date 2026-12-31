// /admin after a big day (parakeet-app's docs/SITE-22-THE-HUNTS-FIXES.md §4): 50,000 visitors, who all come back the next
// day by typing the address. Looking for each visitor by walking the lists took longer than the minute Netlify gives a function.
// And after a new SUMMARY_VERSION, which has every hour there is summed again: most have a few rows, so many go side by side.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSummary, addRow } from '../../netlify/functions/event.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { createTestHandler, adminGet, HOUR } from '../helpers/http.mjs';
import { pageview, tap, leave, vid, SMOKE, NO_UTM } from '../helpers/rows.mjs';

const VISITORS = 50000;
const START = Date.parse('2026-12-28T00:00:00.000Z');
const link = (i) => ({ tags: { utm_source: 'tiktok', utm_medium: 'organic', utm_campaign: 'jan', utm_content: `v${i % 5}` } });

test('/admin counts 50,000 visitors in seconds, with who comes back untagged, the bots and our own tests apart', async () => {
  const { handler, blobs } = createTestHandler({ t0: START + 72 * HOUR });
  const who = (i) => i.toString(36).padStart(24, '0');
  const at = (hour) => new Date(START + hour * HOUR + 1000).toISOString();
  const hours = Array.from({ length: 48 }, () => []);
  for (let i = 0; i < VISITORS; i++) {
    const h = i % 24;
    if (i % 100 === 1) hours[h].push(pageview(who(i), at(h), { ...link(i), wd: true }));
    else if (i % 100 === 2) hours[h].push(pageview(who(i), at(h), { tags: SMOKE }));
    else hours[h].push(pageview(who(i), at(h), link(i)), leave(who(i), 20, at(h), link(i)));
    if (i % 10 === 0) hours[h].push(tap(who(i), 'app_store', at(h), link(i)));
    hours[h + 24].push(pageview(who(i), at(h + 24), { tags: NO_UTM }));
  }
  const events = blobs.getStore({ name: 'events' });
  for (const [h, rows] of hours.entries()) await events.setJSON(`${at(h).slice(0, 10)}/${at(h).slice(11, 13)}/${START + h * HOUR + 1000}-00000000-pageview`, rows[0]);

  const before = process.cpuUsage();
  for (const [h, rows] of hours.entries()) {
    const s = newSummary(at(h).slice(0, 10), at(h).slice(11, 13));
    for (const row of rows) addRow(s, row);
    await blobs.getStore({ name: 'summaries' }).setJSON(`${s.day}/${s.hour}`, s);
  }
  const out = await (await adminGet(handler)).json();
  const { user, system } = process.cpuUsage(before);
  const seconds = (user + system) / 1e6;

  assert.equal(out.partial, false);
  const { blended, no_tag, excluded } = out.total;
  assert.deepEqual([blended.uniques, excluded.bot.uniques, excluded.ours.uniques, no_tag.uniques], [49000, 500, 500, 0]);
  assert.equal(blended.app_store_taps, 5000);
  assert.deepEqual(Object.values(out.total.sources.tiktok.content).map((c) => c.uniques), [10000, 9500, 9500, 10000, 10000]);
  const [, second] = out.days; // a test of our own is ours on this day too, and a bot is one on the day it says so
  assert.deepEqual([second.no_tag.uniques, second.no_tag.no_site.uniques, second.excluded.ours.uniques], [49500, 49500, 500]);
  assert.deepEqual(out.days.map((d) => d.pages['no page'].uniques), [49000, 49500]);
  assert.ok(seconds < 6, `${seconds.toFixed(1)} s`);
});

// The read of `hours` hours with `rows` rows each, from a store whose calls take a moment: how many rows, and hours with
// rows being read, there were at once at most.
async function atOnce(hours, rows) {
  const memory = createMemoryBlobs();
  for (let h = 0; h < hours; h++) for (let i = 0; i < rows; i++) {
    const at = START + h * HOUR + i;
    const row = pageview(vid(`${h} ${i}`), new Date(at).toISOString(), link(i));
    await memory.getStore({ name: 'events' }).setJSON(`${row.received.slice(0, 10)}/${row.received.slice(11, 13)}/${at}-00000000-pageview`, row);
  }
  const under = new Map();
  const most = { rows: 0, hours: 0 };
  const getStore = (options) => {
    const store = memory.getStore(options);
    if (options.name !== 'events') return store;
    return { ...store, get: async (key, how) => {
      const hour = key.slice(0, 13);
      under.set(hour, (under.get(hour) || 0) + 1);
      most.rows = Math.max(most.rows, [...under.values()].reduce((a, b) => a + b));
      most.hours = Math.max(most.hours, under.size);
      await new Promise((r) => setTimeout(r, 1));
      if (under.get(hour) === 1) under.delete(hour); else under.set(hour, under.get(hour) - 1);
      return store.get(key, how);
    } };
  };
  const out = await (await adminGet(createTestHandler({ t0: START + (hours + 24) * HOUR, blobs: { getStore } }).handler)).json();
  assert.deepEqual([out.partial, out.total.blended.uniques], [false, hours * rows]);
  return most;
}

test('hours of a few rows are summed side by side, and big ones four at a time: never more than 128 rows at once', async () => {
  const [small, big] = [await atOnce(200, 3), await atOnce(12, 300)];
  assert.ok(small.hours > 20 && small.rows <= 128, JSON.stringify(small));
  assert.ok(big.hours <= 4 && big.rows > 64 && big.rows <= 128, JSON.stringify(big));
});
