// January's app against the receiver and the read (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §6.1): what a
// phone writes down goes out through the app's own sender (../fixtures/app-sender.mjs), is stored, and is in the read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../../netlify/functions/beacon.mjs';
import * as before from '../previous/beacon-v4.mjs';
import { createOutbox, sendOnce } from '../fixtures/app-sender.mjs';
import { createBeaconTest, installId, readJson, BEACON_KEY } from '../helpers/beacon.mjs';
import { ORIGIN, MINUTE } from '../helpers/http.mjs';

const LAUNCH_AT = '2026-12-19T18:00:00Z';

// A phone with January's version: say() writes a note down a minute after the last one, send() sends what waits.
// `appstore` is what the app can say of itself: true, false, or null when it can't.
function phone(t, label, { appstore = null, kind = 'iphone', build = 'release', version = '1.2.0' } = {}) {
  const outbox = createOutbox();
  const deps = {
    outbox, now: () => t.clock.now(), appstore: () => appstore, install: async () => ({ id: installId(label) }),
    config: { url: `${ORIGIN}/beacon`, key: BEACON_KEY, build, version, phone: kind },
    post: (url, init) => t.handler(new Request(url, init))
  };
  return {
    outbox,
    say(...notes) { for (const [name, props] of notes) outbox.write(name, props, new Date(t.clock.advance(MINUTE)).toISOString()); },
    send: () => sendOnce(deps)
  };
}

const PAGES = ['welcome', 'zip', 'scan', 'store', 'people', 'nights', 'diet', 'allergies', 'heard', 'budget', 'building'].map((page) => ['onboarding_page', { page }]);
const SETUP = [
  ['open', { first: true }], ...PAGES.slice(0, 9), ['heard', { where: 'reddit' }], ...PAGES.slice(9),
  ['onboarding_done', { chain: 'aldi', zip3: '752', people: 2, nights: 5, diet: 'anything', budget: 100 }],
  ['week_built', { week: '2027-01-11', kind: 'first', nights: 5, total: 84.2, budget: 100, chain: 'aldi', zip3: '752', dinners: ['bean_chili'] }]
];
const CLOSED_THE_SHEET = [['paywall_seen', { from: 'week' }], ['no_prices', {}], ['plans_seen', { from: 'paywall' }], ['buy_pressed', { plan: 'monthly' }], ['buy_stopped', { plan: 'monthly', how: 'cancelled' }]];

test('the four new notes and an appstore, sent by the app\'s own sender: none is dropped, each is stored, and the read has them', async () => {
  const t = createBeaconTest({ t0: '2027-01-12T15:00:00.000Z', env: { LAUNCH_AT } });
  const people = [phone(t, 'from the App Store', { appstore: true }), phone(t, 'a test build', { appstore: false }), phone(t, 'an Android phone', { kind: 'android' })];
  for (const p of people) {
    p.say(...SETUP, ...CLOSED_THE_SHEET);
    assert.equal(await p.send(), 'sent');
    p.say(['buy_pressed', { plan: 'yearly' }], ['trial_started', { plan: 'yearly', offer: 'free_week' }]);
    assert.equal(await p.send(), 'sent');
    assert.deepEqual(p.outbox.waiting(), []);
  }
  const stored = t.blobs.rows('app-events');
  assert.deepEqual(stored.map((b) => `${b.phone} ${b.appstore}: ${b.notes.length}`).sort(), ['android undefined: 2', 'android undefined: 20', 'iphone false: 2', 'iphone false: 20', 'iphone true: 2', 'iphone true: 20']);

  const read = await readJson(t.handler);
  assert.deepEqual(read.goal, {
    real_people: { installs: 2, reached_the_plans_screen: 2, started_the_free_week: 2, paid: 0 },
    people_with_a_code: { installs: 0, reached_the_plans_screen: 0, started_the_free_week: 0, paid: 0 },
    ours: { installs: 1, reached_the_plans_screen: 1, started_the_free_week: 1, paid: 0 }
  });
  assert.deepEqual(read.dropped.builds, {
    '1.2.0, iPhone, from the App Store (appstore true)': { last_day: '2027-01-12', notes_taken: 22, notes_dropped: 0, batches_refused: 0 },
    '1.2.0, iPhone, a test build (appstore false)': { last_day: '2027-01-12', notes_taken: 22, notes_dropped: 0, batches_refused: 0 },
    '1.2.0, Android': { last_day: '2027-01-12', notes_taken: 22, notes_dropped: 0, batches_refused: 0 }
  });
  for (const group of [read.real_people.iphone, read.real_people.android, read.ours.iphone]) {
    assert.equal(group.installs, 1);
    for (const [name, times] of [['buy_pressed', 2], ['buy_stopped', 1], ['no_prices', 1], ['heard', 1]]) assert.equal(group.by_name[name], times, name);
    assert.equal(group.first_heard.reddit.people, 1);
    assert.deepEqual(Object.keys(group.funnel['2027-01-11'].onboarding_pages), PAGES.map(([, { page }]) => page));
  }
  // the one who closed the store's sheet and pressed again has a plan in the end
  assert.deepEqual(read.real_people.iphone.purchases.their_last_press_came_to, { a_plan: 1, cancelled: 0, waiting: 0, failed: 0, no_end_known: 0 });
});

test('the same batch without appstore is stored and read as before, by the receiver there was and by this one', async () => {
  const known = SETUP.filter(([name, props]) => name !== 'heard' && props.page !== 'heard');
  const run = async (create, appstore) => {
    const t = createBeaconTest({ t0: '2027-01-12T15:00:00.000Z', env: { LAUNCH_AT }, create });
    const p = phone(t, 'somebody', { appstore, version: '1.1.2' });
    p.say(...known, ['paywall_seen', { from: 'week' }]);
    assert.equal(await p.send(), 'sent');
    return { stored: t.blobs.rows('app-events'), read: await readJson(t.handler) };
  };
  const [was, is, withIt] = [await run(before.createHandler, null), await run(createHandler, null), await run(createHandler, true)];
  assert.deepEqual(is.stored, was.stored);
  assert.deepEqual(withIt.stored.map(({ appstore, ...rest }) => [appstore, rest]), was.stored.map((b) => [true, b]), 'and it is all that is new on a batch that says it');
  assert.equal(is.read.real_people.iphone.installs, was.read.launch.installs);
  assert.deepEqual(is.read.real_people.iphone.by_name, was.read.launch.by_name);
  assert.deepEqual(Object.keys(is.read.dropped.builds), ['1.1.2, iPhone']);
});
