// The limit on /beacon as the app meets it (parakeet-app's docs/SITE-22-THE-HUNTS-FIXES.md §7). Over 120 requests a minute
// from one address, Netlify answers 429 itself, before the function. The app keeps its notes at that answer and sends them
// at a later chance: none is lost, and none counts twice.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../../netlify/functions/beacon.mjs';
import { createBeaconTest, BEACON_KEY, installId, noteRows, readJson } from '../helpers/beacon.mjs';
import { ORIGIN } from '../helpers/http.mjs';
import { createOutbox, sendOnce } from '../fixtures/app-sender.mjs';

const URL_ = ORIGIN + config.path;

// Netlify's part, by the function's own config: the requests of the last `windowSize` seconds from each address.
function limited(t) {
  const { windowLimit, windowSize } = config.rateLimit;
  const seen = new Map();
  return (address) => async (url, init) => {
    const now = t.clock.now();
    const times = [...(seen.get(address) || []), now].filter((at) => at > now - windowSize * 1000);
    seen.set(address, times);
    return times.length > windowLimit ? new Response('Too many requests', { status: 429 }) : t.handler(new Request(url, init));
  };
}

function phone(t, label, post) {
  const outbox = createOutbox();
  const deps = { config: { url: URL_, key: BEACON_KEY, build: 'release', version: '1.2.0', phone: 'iphone' }, install: async () => ({ id: installId(label) }), appstore: () => true, post, now: () => new Date(t.clock.now()), outbox };
  return { note: (name, props) => outbox.write(name, props, new Date(t.clock.now()).toISOString()), chance: () => sendOnce(deps), waiting: outbox.waiting };
}

test('at Netlify\'s "too many" the app keeps its notes, and sends them later: each is stored once, with its own time', async () => {
  const t = createBeaconTest();
  const from = limited(t);
  const app = phone(t, 'cafe', from('the cafe'));
  app.note('open', { first: true });
  t.clock.advance(2000);
  app.note('onboarding_page', { page: 'store' });
  const written = app.waiting();

  // somebody floods the receiver from the same address
  const flood = from('the cafe');
  const answers = [];
  for (let i = 0; i < 200; i++) answers.push((await flood(URL_, { method: 'POST', body: '{}' })).status);
  assert.deepEqual([answers.filter((s) => s === 401).length, answers.filter((s) => s === 429).length], [120, 80]);

  for (const wait of [0, 10000, 10000]) {
    t.clock.advance(wait);
    assert.equal(await app.chance(), 'kept');
    assert.deepEqual(app.waiting(), written, 'every note is still on the phone');
  }
  assert.equal(noteRows(t.blobs).length, 0);

  // a phone at another address is let in all the while
  const other = phone(t, 'home', from('home'));
  other.note('open', { first: true });
  assert.equal(await other.chance(), 'sent');

  // the flood is over, and the app has another chance an hour later
  t.clock.advance(3600 * 1000);
  app.note('open', { first: false });
  const all = app.waiting();
  assert.equal(all.length, 3);
  assert.equal(await app.chance(), 'sent');
  assert.deepEqual(app.waiting(), []);
  assert.equal(await app.chance(), 'nothing');

  const stored = noteRows(t.blobs).filter((r) => r.install === installId('cafe'));
  assert.deepEqual(stored.map(({ name, at, props }) => ({ name, at, props })), all, 'all three, once each, in order, at the times they happened');
  const { installs, rows, by_name } = (await readJson(t.handler)).before_launch.iphone;
  assert.deepEqual({ installs, rows, by_name }, { installs: 2, rows: 4, by_name: { onboarding_page: 1, open: 3 } });
});
