// /admin after a big day (parakeet-app's docs/SITE-22-THE-HUNTS-FIXES.md §4): 50,000 visitors, who all come back the next
// day by typing the address. Looking for each visitor by walking the lists took longer than the minute Netlify gives a function.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSummary, addRow } from '../../netlify/functions/event.mjs';
import { createTestHandler, adminGet, HOUR } from '../helpers/http.mjs';
import { pageview, tap, leave, SMOKE, NO_UTM } from '../helpers/rows.mjs';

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
  const { blended, excluded } = out.total;
  assert.deepEqual([blended.uniques, excluded.bot.uniques, excluded.smoke.uniques, excluded.no_utm.uniques], [49000, 500, 500, 0]);
  assert.equal(blended.app_store_taps, 5000);
  assert.deepEqual(Object.values(out.total.sources.tiktok.content).map((c) => c.uniques), [10000, 9500, 9500, 10000, 10000]);
  assert.equal(out.days[1].excluded.no_utm.uniques, VISITORS);
  assert.ok(seconds < 6, `${seconds.toFixed(1)} s`);
});
