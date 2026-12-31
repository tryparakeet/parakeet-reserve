// GET /admin/app through beacon.mjs's createHandler(): the key, LAUNCH_AT, the empty read, each of parakeet-app's
// docs/BEACON.md §5 numbers on small sets of rows, test installs kept apart for good, dev rows only counted, the hour
// and day summaries (kept once, never read again, summed again on a new version), partial reads, and the 2-year edge.
// Every install here is a real person's or a test install from before LAUNCH_AT; who else there is, and the read of
// SITE-30, are in beacon-people.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUMMARY_VERSION, newSummary, addRow, mergeSummary, finalizeRead } from '../../netlify/functions/beacon.mjs';
import { createBeaconTest, send, sendOk, readApp, readJson, batch, note, noteRows, storeOld, asOld, installId, ADMIN_KEY } from '../helpers/beacon.mjs';
import { countAtOnce } from '../helpers/at-once.mjs';
import { createMemoryBlobs } from '../helpers/memory-blobs.mjs';
import { MINUTE, HOUR, DAY } from '../helpers/http.mjs';

const LAUNCH_AT = '2026-11-02T00:00:00-06:00'; // Mon Nov 2, 06:00 UTC
const NOW = '2026-11-20T12:30:00.000Z';

// The app's twelve chains, in its order (parakeet-app's ENGINE-14 §1; SITE-02), Albertsons in Publix's place (SITE-07), and
// Lidl last (SITE-20 §3): installs_by_chain names each, 0 until an install has it. byChain() gives them all with the counts given.
const CHAINS = ['walmart', 'kroger', 'target', 'aldi', 'heb', 'sprouts', 'wholefoods', 'traderjoes', 'meijer', 'wegmans', 'hyvee', 'albertsons', 'lidl'];
const byChain = (counts = {}) => ({ ...Object.fromEntries(CHAINS.map((c) => [c, 0])), ...counts });

// The leftovers' read (SITE-05 §2): days_from_first_day holds the 21 days from -14 to 6, each 0 until a week's last
// grocery day is on it. groceryDays() gives the 21 with the counts given.
const LEFTOVERS_NOTE = "Items still showing aren't counted, and an install away longer than an item's keeping time sends no left_expired for it.";
const groceryDays = (counts = {}) => Array.from({ length: 21 }, (_, i) => ({ day: i - 14, weeks: counts[i - 14] || 0 }));
const EMPTY_LEFTOVERS = {
  weeks_with_a_tick: { ticked: 0, of: 0, rate: 0 },
  kitchen_opened_empty: { empty: 0, of: 0, rate: 0 },
  items: { ended: 0, gone: 0, gone_within_a_day: 0, expired: 0, rate_gone_within_a_day: 0, rate_expired: 0 },
  gone_within_a_day_by_item: {},
  expired_by_item: {},
  grocery_days: { moved_by_tick: 0, picked_by_tap: 0, days_from_first_day: groceryDays() },
  note: LEFTOVERS_NOTE
};

// What people don't see (SITE-09 §2): each screen's picks, and the stores' by state.
const EMPTY_NOT_LISTED = { store: { picks: {}, by_state: {} }, skip: { picks: {} }, appliance: { picks: {} } };

// The shares (SITE-20 §1): share sheets closed, a list's and a recipe's apart.
const NO_SHARES = { times: 0, done: 0, unknown: 0, installs: 0 };

// A group nobody is in (SITE-30): its count, and no page of zeros.
const EMPTY_GROUP = { installs: 0 };
const EMPTY_PHONES = { iphone: EMPTY_GROUP, android: EMPTY_GROUP };

// One batch whose notes all carry `iso` as their at, arriving 5 minutes later.
async function sendAt(t, iso, install, notes, opts) {
  t.clock.set(Date.parse(iso) + 5 * MINUTE);
  await sendOk(t.handler, batch(install, notes.map(([name, props]) => note(name, props, iso)), opts));
}

function week(w, kind, total, { chain = 'walmart', zip3 = '752', budget = 100 } = {}) {
  return ['week_built', { week: w, kind, nights: 5, total, budget, chain, zip3, dinners: ['bean_chili', 'chicken_tacos', 'salmon_rice', 'veggie_wraps', 'quesadillas'] }];
}

function setup({ chain = 'walmart', zip3 = '752' } = {}) {
  return ['onboarding_done', { chain, zip3, people: 2, nights: 5, diet: 'anything', budget: 100 }];
}

const openFirst = ['open', { first: true }];

test('the read needs ADMIN_KEY (503 without, 401 wrong or missing), answers GET only, and LAUNCH_AT must be a date', async () => {
  const none = createBeaconTest({ env: { ADMIN_KEY: undefined } });
  const r503 = await readApp(none.handler);
  assert.equal(r503.status, 503);
  assert.match((await r503.json()).error, /ADMIN_KEY is not set/);
  const t = createBeaconTest();
  assert.equal((await readApp(t.handler, { key: 'wrong' })).status, 401);
  assert.equal((await readApp(t.handler, { key: ADMIN_KEY + 'x' })).status, 401);
  assert.equal((await readApp(t.handler, { key: null })).status, 401);
  const post = await readApp(t.handler, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET');
  const bad = createBeaconTest({ env: { LAUNCH_AT: 'launch day' } });
  const r = await readApp(bad.handler);
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /^LAUNCH_AT is not a date/);
  for (const v of ['', '  ']) {
    const blank = createBeaconTest({ env: { LAUNCH_AT: v } });
    assert.equal((await readJson(blank.handler)).launch_at, null, `LAUNCH_AT ${JSON.stringify(v)} reads as empty`);
  }
});

test('the empty read, as Umyt sees it after the merge: every number zero, nothing partial, no-store', async () => {
  const t = createBeaconTest();
  const res = await readApp(t.handler);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  const out = await res.json();
  assert.deepEqual(Object.keys(out), ['version', 'generated', 'launch_at', 'partial', 'pending', 'goal', 'dropped', 'app_ids', 'real_people', 'people_with_a_code', 'ours', 'before_launch', 'dev']);
  assert.equal(out.version, SUMMARY_VERSION);
  assert.equal(out.launch_at, null);
  assert.equal(out.partial, false);
  assert.deepEqual(out.pending, []);
  const none = { installs: 0, reached_the_plans_screen: 0, started_the_free_week: 0, paid: 0 };
  assert.deepEqual(out.goal, { real_people: none, people_with_a_code: none, ours: none });
  assert.deepEqual(out.dropped, { counted_since: '2027-01-01', builds: {}, dev_builds: {} });
  assert.deepEqual(out.app_ids, { that_may_be_ours: 0, that_are_ours: 0, the_list: '/admin/app/ours' });
  for (const group of ['real_people', 'people_with_a_code', 'ours', 'before_launch']) assert.deepEqual(out[group], EMPTY_PHONES);
  assert.deepEqual(out.dev, { rows: 0, installs: 0, by_name: {} });
  const set = createBeaconTest({ env: { LAUNCH_AT } });
  assert.equal((await readJson(set.handler)).launch_at, '2026-11-02T06:00:00.000Z');
});

test('a rebuilt week counts once in weeks planned, with its last total in groceries planned', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const I = installId('rebuild');
  await sendAt(t, '2026-11-03T15:00:00.000Z', I, [openFirst, week('2026-11-03', 'first', 58.12)]);
  await sendAt(t, '2026-11-03T18:00:00.000Z', I, [week('2026-11-03', 'rebuild', 61.5)]);
  await sendAt(t, '2026-11-04T09:00:00.000Z', I, [week('2026-11-03', 'rebuild', 60.07)]);
  t.clock.set(NOW);
  const proof = (await readJson(t.handler)).real_people.iphone.social_proof;
  assert.equal(proof.weeks_planned, 1);
  assert.equal(proof.groceries_planned_dollars, 60.07);
  assert.equal(proof.people_who_built_a_week, 1);
});

test('a thumb taken back is not a like; a cooked mark taken back is not a dinner cooked; marking again counts once', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const I = installId('taken-back');
  const thumb = (dinner, mark) => ['thumb', { dinner, mark }];
  const cooked = (night, on) => ['cooked', { dinner: 'bean_chili', week: '2026-11-03', night, on }];
  await sendAt(t, '2026-11-03T15:00:00.000Z', I, [openFirst, thumb('bean_chili', 'up'), thumb('chicken_tacos', 'up'), cooked('mon', true), cooked('tue', true)]);
  await sendAt(t, '2026-11-03T16:00:00.000Z', I, [thumb('chicken_tacos', 'none'), cooked('tue', false)]);
  await sendAt(t, '2026-11-04T16:00:00.000Z', I, [cooked('mon', false)]);
  await sendAt(t, '2026-11-04T17:00:00.000Z', I, [cooked('mon', true)]);
  t.clock.set(NOW);
  const proof = (await readJson(t.handler)).real_people.iphone.social_proof;
  assert.deepEqual(proof.likes, { bean_chili: 1 });
  assert.equal(proof.dinners_cooked, 1);
});

test('rows of an install first seen before LAUNCH_AT stay under before_launch for good; dev rows are only counted', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const phone = installId('umyt-phone');
  const fresh = installId('first-day');
  const dev = installId('simulator');
  await sendAt(t, '2026-10-30T12:00:00.000Z', phone, [openFirst, setup(), week('2026-10-30', 'first', 50)]);
  await sendAt(t, '2026-11-05T12:00:00.000Z', phone, [week('2026-11-05', 'this', 55), ['cooked', { dinner: 'bean_chili', week: '2026-11-05', night: 'thu', on: true }]]);
  await sendAt(t, '2026-11-02T06:00:00.000Z', fresh, [openFirst, setup({ chain: 'aldi', zip3: '100' })]);
  await sendAt(t, '2026-11-05T13:00:00.000Z', dev, [openFirst, week('2026-11-05', 'first', 99)], { build: 'dev' });
  await sendAt(t, '2026-11-05T13:10:00.000Z', dev, [['list_opened', { week: '2026-11-05' }]], { build: 'dev' });
  t.clock.set(NOW);
  const out = await readJson(t.handler);
  assert.equal(out.before_launch.iphone.installs, 1);
  assert.equal(out.before_launch.iphone.social_proof.weeks_planned, 2, 'its week after launch stays with it');
  assert.equal(out.before_launch.iphone.social_proof.groceries_planned_dollars, 105);
  assert.equal(out.before_launch.iphone.social_proof.dinners_cooked, 1);
  assert.deepEqual(Object.keys(out.before_launch.iphone.funnel), ['2026-10-26']);
  assert.equal(out.real_people.iphone.installs, 1, 'the install whose first row arrived at LAUNCH_AT, 5 minutes after it');
  assert.equal(out.real_people.iphone.social_proof.weeks_planned, 0);
  assert.deepEqual(out.real_people.iphone.goals.installs_by_chain, byChain({ aldi: 1 }));
  assert.deepEqual(out.dev, { rows: 3, installs: 1, by_name: { list_opened: 1, open: 1, week_built: 1 } });
  for (const group of [out.real_people.iphone, out.before_launch.iphone]) assert.ok(!('dev' in group));
  assert.equal(out.real_people.iphone.social_proof.groceries_planned_dollars + out.before_launch.iphone.social_proof.groceries_planned_dollars, 105, 'the dev week is in neither');

  // while LAUNCH_AT is empty, every release install is under before_launch
  const empty = createBeaconTest({ blobs: t.blobs, t0: NOW });
  const all = await readJson(empty.handler);
  assert.equal(all.real_people.iphone.installs, 0);
  assert.equal(all.before_launch.iphone.installs, 2);
  assert.deepEqual(all.dev, out.dev);
});

// The scripted launch: five installs after LAUNCH_AT (A..E), each note at its time, read on Fri Nov 20.
async function launchScenario(t) {
  const A = installId('A'), B = installId('B'), C = installId('C'), D = installId('D'), E = installId('E');
  const page = (p) => ['onboarding_page', { page: p }];
  // A: the whole way, cohort Mon Nov 2
  await sendAt(t, '2026-11-02T15:00:00.000Z', A, [openFirst, page('welcome'), page('zip'), page('store'), page('budget'), setup(), week('2026-11-02', 'first', 58.12), ['list_opened', { week: '2026-11-02' }]]);
  await sendAt(t, '2026-11-02T15:20:00.000Z', A, [['price_typed', { item: 'black_beans', chain: 'walmart' }]]);
  await sendAt(t, '2026-11-02T15:30:00.000Z', A, [['thumb', { dinner: 'bean_chili', mark: 'up' }], ['thumb', { dinner: 'chicken_tacos', mark: 'up' }]]);
  await sendAt(t, '2026-11-03T01:00:00.000Z', A, [week('2026-11-02', 'rebuild', 61.5)]);
  await sendAt(t, '2026-11-03T01:10:00.000Z', A, [['cooked', { dinner: 'bean_chili', week: '2026-11-02', night: 'mon', on: true }], ['cooked', { dinner: 'chicken_tacos', week: '2026-11-02', night: 'tue', on: true }]]);
  await sendAt(t, '2026-11-03T01:30:00.000Z', A, [['cooked', { dinner: 'chicken_tacos', week: '2026-11-02', night: 'tue', on: false }], ['thumb', { dinner: 'chicken_tacos', mark: 'none' }]]);
  await sendAt(t, '2026-11-03T01:50:00.000Z', A, [['swap', { week: '2026-11-02', night: 'wed', from: 'salmon_rice', to: 'veggie_wraps' }], ['hide', { dinner: 'salmon_rice', on: true }]]);
  await sendAt(t, '2026-11-03T02:00:00.000Z', A, [['paywall_seen', { from: 'home' }], ['plans_seen', { from: 'paywall' }], ['trial_started', { plan: 'yearly', offer: 'free_week' }]]);
  const second = [week('2026-11-10', 'next', 70), ['price_typed', { item: 'rice', chain: 'walmart' }]];
  await sendAt(t, '2026-11-10T16:00:00.000Z', A, second);
  // the same batch again, after a timeout the app didn't see the end of, arriving two days later: past the counters the
  // receiver looks at (SITE-18 §4.2), so it is stored again
  t.clock.set('2026-11-12T09:00:00.000Z');
  await sendOk(t.handler, batch(A, second.map(([name, props]) => note(name, props, '2026-11-10T16:00:00.000Z'))));
  // B: two pages, then gone; cohort Mon Nov 2
  await sendAt(t, '2026-11-04T20:00:00.000Z', B, [openFirst, page('welcome'), page('zip')]);
  // C: cohort Mon Nov 9; moves from Kroger in New York to Aldi in Illinois
  await sendAt(t, '2026-11-09T12:00:00.000Z', C, [openFirst, setup({ chain: 'kroger', zip3: '100' }), week('2026-11-09', 'first', 80.25, { chain: 'kroger', zip3: '100' })]);
  await sendAt(t, '2026-11-09T12:30:00.000Z', C, [['thumb', { dinner: 'bean_chili', mark: 'down' }], ['hide', { dinner: 'salmon_rice', on: true }], ['swap', { week: '2026-11-09', night: 'mon', from: 'bean_chili', to: 'quesadillas' }]]);
  await sendAt(t, '2026-11-09T12:40:00.000Z', C, [['hide', { dinner: 'salmon_rice', on: false }]]);
  await sendAt(t, '2026-11-12T08:00:00.000Z', C, [week('2026-11-16', 'next', 40, { chain: 'aldi', zip3: '606' }), ['subscribed', { plan: 'monthly' }]]);
  // D: no open with first: true reached us; its earliest note counts as its first open (Tue Nov 10, cohort Nov 9)
  await sendAt(t, '2026-11-10T09:00:00.000Z', D, [['open', {}], week('2026-11-10', 'first', 30, { chain: 'target', zip3: '200' }), ['cooked', { dinner: 'quesadillas', week: '2026-11-10', night: 'tue', on: true }]]);
  // E: a ZIP3 no state has; cohort Mon Nov 16; and a row in the hour still open at the read
  await sendAt(t, '2026-11-16T10:00:00.000Z', E, [openFirst, setup({ chain: 'kroger', zip3: '000' })]);
  await sendAt(t, '2026-11-20T12:20:00.000Z', E, [['open', { first: false }]]);
  t.clock.set(NOW);
  return { A, B, C, D, E };
}

test('every number of BEACON.md §5 on the scripted launch', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await launchScenario(t);
  const out = await readJson(t.handler);
  assert.equal(out.partial, false);
  assert.deepEqual(out.before_launch.iphone, EMPTY_GROUP);
  const g = out.real_people.iphone;
  assert.equal(g.installs, 5);
  assert.deepEqual(g.social_proof, {
    weeks_planned: 5, // A 2 (its rebuilt week once), C 2, D 1
    dinners_cooked: 2, // A's Monday (its Tuesday was taken back), D's Tuesday
    shelf_prices_checked: 2, // A's two, the batch sent twice counted once
    groceries_planned_dollars: 281.75, // A 61.50 (the rebuild) + 70, C 80.25 + 40, D 30
    people_who_built_a_week: 3,
    states: { count: 2, by_state: { DC: 1, IL: 1, TX: 1 }, unmatched: 1 }, // C's latest ZIP3 is Illinois'; DC is listed, not a state
    likes: { bean_chili: 1 } // A's tacos thumb was taken back
  });
  assert.deepEqual(g.funnel, {
    '2026-11-02': {
      opened: 2, setup_done: 1, week_built: 1, list_opened: 1, dinner_cooked: 1, second_week_built: 1,
      with_a_plan: { people: 1, list_opened: 1, dinner_cooked: 1, second_week_built: 1 }, // A
      onboarding_pages: { welcome: 2, zip: 2, store: 1, budget: 1 }
    },
    '2026-11-09': {
      opened: 2, setup_done: 1, week_built: 2, list_opened: 0, dinner_cooked: 1, second_week_built: 1,
      with_a_plan: { people: 1, list_opened: 0, dinner_cooked: 0, second_week_built: 1 }, // C; the dinner was D's, who has none
      onboarding_pages: {}
    },
    '2026-11-16': {
      opened: 1, setup_done: 1, week_built: 0, list_opened: 0, dinner_cooked: 0, second_week_built: 0,
      with_a_plan: { people: 0, list_opened: 0, dinner_cooked: 0, second_week_built: 0 },
      onboarding_pages: {}
    }
  });
  assert.deepEqual(Object.keys(g.funnel['2026-11-02'].onboarding_pages), ['welcome', 'zip', 'store', 'budget'], 'in the setup\'s order');
  const day = (counts) => ({ opened: 1, store_page: 0, setup_done: 0, week_built: 0, paywall_seen: 0, free_week: 0, code: 0, subscribed: 0, ...counts });
  assert.deepEqual(g.by_day, {
    '2026-11-02': day({ store_page: 1, setup_done: 1, week_built: 1, paywall_seen: 1, free_week: 1 }), // A, its paywall that evening
    '2026-11-04': day(), // B
    '2026-11-09': day({ setup_done: 1, week_built: 1, subscribed: 1 }), // C, subscribed three days later
    '2026-11-10': day({ week_built: 1 }), // D, by its earliest note
    '2026-11-16': day({ setup_done: 1 }) // E
  });
  assert.deepEqual(g.installs_by_version, { '1.0.0': 5 });
  assert.deepEqual(g.goals.price_typed_within_14_days, { reached: 1, of: 1, rate: 1 }, 'A\'s plan is 14 days old, and A typed a price; C\'s is 8');
  assert.deepEqual(g.goals.dinner_cooked_within_7_days, { reached: 1, of: 2, rate: 0.5 }, 'A\'s and C\'s plans are 7 days old; A cooked, on the day it began');
  assert.deepEqual(g.goals.paywall, { seen: 1, free_week_started: 1, code_started: 0, subscribed: 1 });
  assert.deepEqual(g.goals.weeks_built_by_week.slice(0, 3), [
    { week: 1, of: 2, built: 2, weeks: 3 }, // A 1, C 2; B, D and E have no plan
    { week: 2, of: 1, built: 1, weeks: 1 }, // A's next week; C isn't 14 days in
    { week: 3, of: 0, built: 0, weeks: 0 }
  ]);
  assert.deepEqual(g.goals.weeks_built_by_week.slice(3).map((w) => [w.week, w.of]), [[4, 0], [5, 0], [6, 0], [7, 0], [8, 0]]);
  assert.deepEqual(g.goals.installs_by_chain, byChain({ walmart: 1, kroger: 1, target: 1, aldi: 1 }), 'each install\'s latest chain; B has none');
  assert.deepEqual(g.goals.dinners, {
    bean_chili: { swapped_away: 1, hidden: 0, thumbs_down: 1 },
    salmon_rice: { swapped_away: 1, hidden: 1, thumbs_down: 0 } // C showed it again
  });
  assert.equal(g.by_name.price_typed, 3, 'rows by name count the rows, the batch sent twice included');
  assert.equal(g.rows, Object.values(g.by_name).reduce((a, b) => a + b, 0));

  // SITE-30's
  assert.deepEqual(out.goal.real_people, { installs: 5, reached_the_plans_screen: 1, started_the_free_week: 1, paid: 1 });
  assert.deepEqual(g.purchases, { saw_a_price: 1, 'of_them_in_1.2.0_or_later': 0, pressed: 0, their_last_press_came_to: { a_plan: 0, cancelled: 0, waiting: 0, failed: 0, no_end_known: 0 } });
  assert.deepEqual(g.homes, {
    homes: 3, // A, C and E
    changed_none_of_the_four_answers_that_stood_there: 0,
    people: { '2 people': 3 }, nights: { '5 nights (stood there already)': 3 }, diet: { 'anything (stood there already)': 3 }, budget: { '$100 (stood there already)': 3 }
  });
  assert.deepEqual(g.first_week, {
    first_weeks: 3, at_or_under_the_budget: 3, over_by_up_to_5_dollars: 0, over_by_5_to_15_dollars: 0, over_by_more_than_15_dollars: 0, with_no_budget: 0,
    over_by_store: {}, over_by_number_of_people: {}
  });
  assert.deepEqual(g.reminders, { people_with_a_plan: 2, allowed: 0, not_allowed: 0, never_answered: 2 });
  assert.deepEqual(g.came_back, {
    on_a_later_day: { people: 1, with_a_plan_by_then: 0, without: 1 }, // E, on Friday
    in_the_last_7_days: { people: 1, on_a_later_day_than_their_first: 1 },
    saw_the_plans_and_started_nothing_that_day: { people: 0, opened_on_a_later_day: 0, then_started: 0 } // A started on the day it saw them
  });
  assert.deepEqual(g.plans_sheet, { opened_by: 1, free_weeks: { yearly: 1, monthly: 0 }, codes: { yearly: 0, monthly: 0 }, paid: { yearly: 0, monthly: 1 } });
});

test('installs by chain names the twelve in the app\'s order and Lidl last, each 0 until an install has it; an install at a new chain counts under it', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const H = installId('at-heb'), J = installId('walmart-then-trader-joes');
  await sendAt(t, '2026-11-03T15:00:00.000Z', H, [openFirst, setup({ chain: 'heb' })]);
  await sendAt(t, '2026-11-04T15:00:00.000Z', J, [openFirst, setup(), week('2026-11-04', 'first', 58.12)]);
  t.clock.set(NOW);
  const first = (await readJson(t.handler)).real_people.iphone.goals.installs_by_chain;
  assert.deepEqual(Object.keys(first), CHAINS);
  assert.deepEqual(first, byChain({ walmart: 1, heb: 1 }));
  // J's next week is at Trader Joe's, read with the days the first read kept: its latest chain counts, under the new one
  assert.ok(Object.keys(t.blobs.dump('app-summaries')).includes('2026-11-04/day'));
  await sendAt(t, '2026-11-21T09:00:00.000Z', J, [week('2026-11-16', 'next', 71.4, { chain: 'traderjoes' })]);
  t.clock.set('2026-11-21T12:30:00.000Z');
  const second = (await readJson(t.handler)).real_people.iphone.goals.installs_by_chain;
  assert.deepEqual(Object.keys(second), CHAINS);
  assert.deepEqual(second, byChain({ heb: 1, traderjoes: 1 }));
});

test('closed hours are summed once and kept, then folded into their closed day; the open hour is read each time', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await launchScenario(t);
  const first = await readJson(t.handler);
  const kept = Object.keys(t.blobs.dump('app-summaries'));
  const days = [...new Set(Object.keys(t.blobs.dump('app-events')).map((k) => k.slice(0, 10)))].sort();
  assert.ok(days.includes('2026-11-20'));
  for (const d of days.filter((x) => x < '2026-11-20')) assert.ok(kept.includes(`${d}/day`), `${d} kept as a day`);
  assert.ok(!kept.includes('2026-11-20/day'), 'today is not closed');
  assert.ok(!kept.some((k) => k.startsWith('2026-11-20/12')), 'the open hour is not kept');
  for (const s of Object.values(t.blobs.dump('app-summaries'))) assert.equal(s.v, SUMMARY_VERSION);

  // the second read: no row of a closed day is read again, and the numbers are the same
  t.blobs.log.length = 0;
  const second = await readJson(t.handler);
  const rowGets = t.blobs.log.filter((l) => l.store === 'app-events' && l.op === 'get').map((l) => l.key);
  assert.ok(rowGets.length > 0 && rowGets.every((k) => k.startsWith('2026-11-20/12/')), `rows read: ${rowGets.join(' ')}`);
  assert.deepEqual({ ...second, generated: null }, { ...first, generated: null });

  // a day kept by an older version of the summary is summed again from its rows
  const old = t.blobs.dump('app-summaries')['2026-11-03/day'];
  await t.blobs.getStore({ name: 'app-summaries' }).setJSON('2026-11-03/day', { ...old, v: SUMMARY_VERSION - 1 });
  await t.blobs.getStore({ name: 'app-summaries' }).setJSON('2026-11-03/01', { ...old, v: SUMMARY_VERSION - 1 });
  t.blobs.log.length = 0;
  const third = await readJson(t.handler);
  assert.ok(t.blobs.log.some((l) => l.store === 'app-events' && l.op === 'get' && l.key.startsWith('2026-11-03/01/')), 'the old hour is read again');
  assert.deepEqual({ ...third, generated: null }, { ...first, generated: null });
  assert.equal(t.blobs.dump('app-summaries')['2026-11-03/day'].v, SUMMARY_VERSION);
});

// The read without the time it was made.
const said = async (t) => ({ ...(await readJson(t.handler)), generated: null });

test('rows stored the old way, batches, and both in one hour give the same numbers as the same notes', async () => {
  for (const scenario of [launchScenario, leftoversScenario, notListedScenario]) {
    const made = async (which) => {
      const t = createBeaconTest({ env: { LAUNCH_AT } });
      await scenario(t);
      if (which) await asOld(t.blobs, which);
      return t;
    };
    const batches = await made();
    const old = await made(() => true);
    const mixed = await made((n) => n % 2 === 0);
    const keysOf = (t) => Object.keys(t.blobs.dump('app-events'));
    assert.ok(keysOf(batches).every((k) => k.endsWith('-batch')));
    assert.ok(keysOf(old).length > keysOf(batches).length && !keysOf(old).some((k) => k.endsWith('-batch')));
    assert.equal(noteRows(old.blobs).length, noteRows(batches.blobs).length);
    const hours = (keep) => new Set(keysOf(mixed).filter((k) => k.endsWith('-batch') === keep).map((k) => k.slice(0, 13)));
    if (scenario === launchScenario) assert.ok([...hours(true)].some((h) => hours(false).has(h)), 'an hour holds both kinds');
    const expected = await said(old);
    assert.equal(expected.partial, false);
    assert.deepEqual(await said(batches), expected, scenario.name);
    assert.deepEqual(await said(mixed), expected, scenario.name);
    // and once more, from the summaries kept
    assert.deepEqual(await said(mixed), expected, scenario.name);
  }
});

test('a batch the app sends again is one row by name when it comes soon, two when it comes days later, and counts once everywhere else', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const I = installId('sent-again');
  const events = [note(...openFirst, '2026-11-03T15:00:00.000Z'), note('price_typed', { item: 'rice', chain: 'aldi' }, '2026-11-03T15:00:01.000Z')];
  const again = async (iso) => {
    t.clock.set(iso);
    await sendOk(t.handler, batch(I, events));
    t.clock.set(NOW);
    const g = (await readJson(t.handler)).real_people.iphone;
    return [g.by_name.price_typed, g.social_proof.shelf_prices_checked];
  };
  assert.deepEqual(await again('2026-11-03T15:00:02.000Z'), [1, 1]);
  assert.deepEqual(await again('2026-11-03T15:00:09.000Z'), [1, 1]);
  assert.deepEqual(await again('2026-11-06T09:00:00.000Z'), [2, 1]);
});

test('a row that cannot be read makes the read partial and nothing of its day is kept; the next read finishes', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await launchScenario(t);
  const key = Object.keys(t.blobs.dump('app-events')).find((k) => k.startsWith('2026-11-04/'));
  t.blobs.failing.add(key);
  const out = await readJson(t.handler);
  assert.equal(out.partial, true);
  const kept = Object.keys(t.blobs.dump('app-summaries'));
  assert.ok(!kept.includes('2026-11-04/day'));
  assert.ok(!kept.includes(key.slice(0, 13)), 'nor its hour');
  assert.ok(kept.includes('2026-11-02/day'), 'other days are kept');
  t.blobs.failing.delete(key);
  const again = await readJson(t.handler);
  assert.equal(again.partial, false);
  assert.ok(Object.keys(t.blobs.dump('app-summaries')).includes('2026-11-04/day'));
  assert.equal(again.real_people.iphone.installs, 5);
});

test('a day whose hours can\'t be listed is an error, never a read that looks whole without it', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await launchScenario(t);
  t.blobs.breaks = ({ store, op, prefix }) => store === 'app-events' && op === 'list' && prefix === '2026-11-04/';
  assert.equal((await readApp(t.handler)).status, 500);
  t.blobs.breaks = null;
  const out = await readJson(t.handler);
  assert.deepEqual([out.partial, out.real_people.iphone.installs], [false, 5]);
});

test('a read out of time says partial and lists what it left; what it left is not kept; the next read finishes', async () => {
  const fast = createBeaconTest({ env: { LAUNCH_AT } });
  await launchScenario(fast);
  // a clock that runs a quarter second with every look at it: the read's 8 seconds go after a few days
  let t = Date.parse(NOW);
  const { createHandler } = await import('../../netlify/functions/beacon.mjs');
  const slow = createHandler({ getStore: fast.blobs.getStore, env: fast.env, now: () => (t += 250), logger: { log() {}, error() {} } });
  const res = await readApp(slow);
  const out = await res.json();
  assert.equal(out.partial, true);
  assert.ok(out.pending.length > 0);
  for (const p of out.pending) {
    assert.match(p, /^\d{4}-\d{2}-\d{2}(\/\d{2})?$/);
    assert.ok(!Object.keys(fast.blobs.dump('app-summaries')).includes(`${p.slice(0, 10)}/day`), `${p}: its day is not kept`);
  }
  const done = await readJson(fast.handler);
  assert.equal(done.partial, false);
  assert.deepEqual(done.pending, []);
  assert.equal(done.real_people.iphone.installs, 5);
});

test('a read leaves out any day more than 2 years old, deleted or not yet', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT: '2024-01-01T00:00:00Z' } });
  const I = installId('old'), J = installId('kept');
  await sendAt(t, '2024-11-19T12:00:00.000Z', I, [openFirst, week('2024-11-19', 'first', 10)]);
  await sendAt(t, '2024-11-20T00:10:00.000Z', J, [openFirst, week('2024-11-20', 'first', 20)]);
  t.clock.set('2026-11-20T12:00:00.000Z');
  const out = await readJson(t.handler);
  assert.equal(out.real_people.iphone.installs, 1);
  assert.equal(out.real_people.iphone.social_proof.groceries_planned_dollars, 20);
});

test('summaries merge in any order and the same rows twice change nothing', () => {
  const I = installId('merge');
  const row = (name, props, at, received = at) => ({ install: I, build: 'release', version: '1.0.0', name, at, props, received });
  const rows = [
    row('open', { first: true }, '2026-11-02T10:00:00.000Z'),
    row('week_built', { week: '2026-11-02', kind: 'first', nights: 5, total: 50, budget: null, chain: 'kroger', zip3: '303', dinners: [] }, '2026-11-02T10:01:00.000Z'),
    row('week_built', { week: '2026-11-02', kind: 'rebuild', nights: 5, total: 52.5, budget: null, chain: 'kroger', zip3: null, dinners: [] }, '2026-11-03T10:01:00.000Z'),
    row('thumb', { dinner: 'bean_chili', mark: 'up' }, '2026-11-02T11:00:00.000Z'),
    row('thumb', { dinner: 'bean_chili', mark: 'none' }, '2026-11-02T12:00:00.000Z'),
    row('price_typed', { item: 'rice', chain: 'kroger' }, '2026-11-02T13:00:00.000Z')
  ];
  const sum = (list) => { const s = newSummary(); for (const r of list) addRow(s, r); return s; };
  const forward = mergeSummary(mergeSummary(newSummary(), sum(rows.slice(0, 3))), sum(rows.slice(3)));
  const backward = mergeSummary(mergeSummary(newSummary(), sum(rows.slice(3))), sum(rows.slice(0, 3)));
  const twice = mergeSummary(mergeSummary(newSummary(), sum(rows)), JSON.parse(JSON.stringify(sum([...rows].reverse()))));
  const at = Date.parse('2026-11-20T00:00:00.000Z');
  const a = finalizeRead(forward, { launchAt: null, now: at });
  assert.deepEqual(finalizeRead(backward, { launchAt: null, now: at }), a);
  const b = finalizeRead(twice, { launchAt: null, now: at });
  assert.deepEqual(b.before_launch.iphone.social_proof, a.before_launch.iphone.social_proof);
  assert.deepEqual(a.before_launch.iphone.social_proof, {
    weeks_planned: 1, dinners_cooked: 0, shelf_prices_checked: 1, groceries_planned_dollars: 52.5, people_who_built_a_week: 1,
    states: { count: 1, by_state: { GA: 1 }, unmatched: 0 }, likes: {}
  }, 'a null zip3 keeps the one before it');
  assert.equal(b.before_launch.iphone.by_name.week_built, 4, 'rows by name do count the rows twice');
  // rows that aren't the beacon's are skipped
  const s = newSummary();
  for (const r of [null, 'x', { ...rows[0], install: 'nope' }, { ...rows[0], name: 'tap' }, { ...rows[0], build: 'beta' }]) addRow(s, r);
  assert.deepEqual([s.installs, s.dev.rows, s.builds], [{}, 0, {}]);
});

test('dinner ids that are words of JavaScript objects count like any other', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const I = installId('words');
  await sendAt(t, '2026-11-03T15:00:00.000Z', I, [openFirst, ['thumb', { dinner: 'constructor', mark: 'up' }], ['hide', { dinner: 'tostring', on: true }], ['swap', { week: '2026-11-03', night: 'mon', from: 'hasownproperty', to: 'constructor' }]]);
  t.clock.set(NOW);
  const g = (await readJson(t.handler)).real_people.iphone;
  assert.deepEqual(g.social_proof.likes, { constructor: 1 });
  assert.deepEqual(g.goals.dinners, { hasownproperty: { swapped_away: 1, hidden: 0, thumbs_down: 0 }, tostring: { swapped_away: 0, hidden: 1, thumbs_down: 0 } });
});

// The leftovers notes of two installs, L and M, from Mon Nov 9 to Thu Nov 12, and a simulator's, read on Fri Nov 20.
async function leftoversScenario(t) {
  const L = installId('leftovers-L'), M = installId('leftovers-M'), S = installId('leftovers-simulator');
  const gone = (item, week, daysIn) => ['left_gone', { item, week, days_left: 2, days_in: daysIn }];
  const expired = (item, week) => ['left_expired', { item, week }];
  const day = (week, how, d) => ['grocery_day', { week, how, day: d }];
  // L: this week's list opened and ticked; last week's list opened, never ticked; next week's ticked without being opened
  await sendAt(t, '2026-11-09T15:00:00.000Z', L, [openFirst, ['list_opened', { week: '2026-11-09' }], ['list_opened', { week: '2026-11-02' }], ['list_tick', { week: '2026-11-09' }], ['list_tick', { week: '2026-11-09' }], day('2026-11-09', 'tick', 0)]);
  await sendAt(t, '2026-11-09T16:00:00.000Z', L, [['list_tick', { week: '2026-11-16' }]]);
  // My Kitchen opened with 3 items, and that batch sent again two days later, so stored again; then opened empty
  const opened = [['kitchen_opened', { left: 3 }]];
  await sendAt(t, '2026-11-10T09:00:00.000Z', L, opened);
  t.clock.set('2026-11-12T08:00:00.000Z');
  await sendOk(t.handler, batch(L, opened.map(([name, props]) => note(name, props, '2026-11-10T09:00:00.000Z'))));
  await sendAt(t, '2026-11-12T20:00:00.000Z', L, [['kitchen_opened', { left: 0 }]]);
  // cilantro gone a day in, ground beef two days in; sour cream past its day, then swiped 'Gone'
  await sendAt(t, '2026-11-10T19:00:00.000Z', L, [gone('cilantro', '2026-11-09', 1), gone('ground_beef', '2026-11-09', 2)]);
  await sendAt(t, '2026-11-11T07:00:00.000Z', L, [expired('sour_cream', '2026-11-09')]);
  await sendAt(t, '2026-11-11T18:00:00.000Z', L, [gone('sour_cream', '2026-11-09', 0)]);
  // next week's grocery day picked twice: Sat before it, then Tue; its last day counts
  await sendAt(t, '2026-11-12T10:00:00.000Z', L, [day('2026-11-16', 'tap', -2)]);
  await sendAt(t, '2026-11-12T11:00:00.000Z', L, [day('2026-11-16', 'tap', 1)]);
  // M: next week's list opened and ticked, its grocery day moved to the Sunday before by the first tick
  await sendAt(t, '2026-11-10T12:00:00.000Z', M, [openFirst, ['list_opened', { week: '2026-11-16' }], ['list_tick', { week: '2026-11-16' }], day('2026-11-16', 'tick', -1), ['kitchen_opened', { left: 0 }]]);
  // cilantro gone the day it showed; sour cream, spinach and basil past their day, spinach's note sent again days later
  const past = [gone('cilantro', '2026-11-16', 0), expired('sour_cream', '2026-11-16'), expired('spinach', '2026-11-16'), expired('basil', '2026-11-16')];
  await sendAt(t, '2026-11-12T09:00:00.000Z', M, past);
  t.clock.set('2026-11-14T09:30:00.000Z');
  await sendOk(t.handler, batch(M, [note(...expired('spinach', '2026-11-16'), '2026-11-12T09:00:00.000Z')]));
  // a simulator's notes: only counted by name
  await sendAt(t, '2026-11-11T13:00:00.000Z', S, [openFirst, ['list_opened', { week: '2026-11-09' }], ['list_tick', { week: '2026-11-09' }], ['kitchen_opened', { left: 0 }], gone('cilantro', '2026-11-09', 0), expired('rice', '2026-11-09'), day('2026-11-09', 'tap', 3)], { build: 'dev' });
  t.clock.set(NOW);
  return { L, M, S };
}

const SCENARIO_LEFTOVERS = {
  weeks_with_a_tick: { ticked: 2, of: 3, rate: 0.6667 }, // L's this week and M's next week; L's last week opened, never ticked; L's ticked next week never opened
  kitchen_opened_empty: { empty: 2, of: 3, rate: 0.6667 }, // L's 3 once, though sent twice; L's and M's empty
  items: {
    ended: 7, // L: cilantro, ground beef, sour cream; M: cilantro, sour cream, spinach, basil
    gone: 3, // L's cilantro and ground beef, M's cilantro
    gone_within_a_day: 2, // the two cilantros, 1 and 0 days in; ground beef was 2
    expired: 4, // L's sour cream (gone after, still expired), M's sour cream, spinach (sent twice, once) and basil
    rate_gone_within_a_day: 0.2857,
    rate_expired: 0.5714
  },
  gone_within_a_day_by_item: { cilantro: 2 },
  expired_by_item: { sour_cream: 2, basil: 1, spinach: 1 }, // largest first, ties in name order
  grocery_days: {
    moved_by_tick: 2, // L's this week, M's next week
    picked_by_tap: 2, // L's next week, twice
    days_from_first_day: groceryDays({ '-1': 1, 0: 1, 1: 1 }) // L's next week by its last tap, Tue
  },
  note: LEFTOVERS_NOTE
};

test('the leftovers of BEACON.md §5 on a small set of rows; dev rows only counted by name', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await leftoversScenario(t);
  const out = await readJson(t.handler);
  assert.equal(out.partial, false);
  assert.equal(out.real_people.iphone.installs, 2);
  assert.deepEqual(out.real_people.iphone.leftovers, SCENARIO_LEFTOVERS);
  assert.deepEqual(Object.keys(out.real_people.iphone.leftovers.expired_by_item), ['sour_cream', 'basil', 'spinach']);
  assert.deepEqual(out.real_people.iphone.leftovers.grocery_days.days_from_first_day.map((d) => d.day), [-14, -13, -12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(out.before_launch.iphone, EMPTY_GROUP);
  assert.deepEqual(out.dev, { rows: 7, installs: 1, by_name: { grocery_day: 1, kitchen_opened: 1, left_expired: 1, left_gone: 1, list_opened: 1, list_tick: 1, open: 1 } });
  assert.equal(out.real_people.iphone.by_name.kitchen_opened, 4, 'rows by name count the batch sent twice: L 3 + 1, M 1');
  assert.equal(out.real_people.iphone.by_name.left_expired, 5);
});

test('the leftovers are in before_launch while LAUNCH_AT is empty, as testers come before launch', async () => {
  const t = createBeaconTest();
  await leftoversScenario(t);
  const out = await readJson(t.handler);
  assert.equal(out.launch_at, null);
  assert.deepEqual(out.real_people.iphone, EMPTY_GROUP);
  assert.equal(out.before_launch.iphone.installs, 2);
  assert.deepEqual(out.before_launch.iphone.leftovers, SCENARIO_LEFTOVERS);
});

test('a kept version-1 summary holds no leftovers facts, so its day is summed again from its rows', async () => {
  assert.equal(SUMMARY_VERSION, 5);
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await leftoversScenario(t);
  const first = await readJson(t.handler);
  // the summaries as version 1 kept them: no leftovers facts in any install
  const store = t.blobs.getStore({ name: 'app-summaries' });
  const v1 = (s) => {
    const installs = {};
    for (const [id, f] of Object.entries(s.installs)) {
      const { lists, ticks, kitchen, gone, expired, grocery, grocery_days, ...old } = f;
      installs[id] = old;
    }
    return { ...s, v: 1, installs };
  };
  const kept = t.blobs.dump('app-summaries');
  for (const [key, s] of Object.entries(kept)) await store.setJSON(key, v1(s));
  // read as they are, they would say the leftovers were zero
  const stale = newSummary();
  for (const key of Object.keys(kept).filter((k) => k.endsWith('/day'))) mergeSummary(stale, v1(kept[key]));
  assert.deepEqual(finalizeRead(stale, { launchAt: Date.parse(LAUNCH_AT), now: Date.parse(NOW) }).real_people.iphone.leftovers, EMPTY_LEFTOVERS);
  t.blobs.log.length = 0;
  const again = await readJson(t.handler);
  assert.ok(t.blobs.log.some((l) => l.store === 'app-events' && l.op === 'get'), 'the rows are read again');
  assert.deepEqual({ ...again, generated: null }, { ...first, generated: null });
  assert.deepEqual(again.real_people.iphone.leftovers, SCENARIO_LEFTOVERS);
  for (const s of Object.values(t.blobs.dump('app-summaries'))) assert.equal(s.v, 5, 'kept again as version 5');
});

test('leftovers facts merge in any order, and the same rows twice change nothing', () => {
  const I = installId('leftovers-merge');
  const row = (name, props, at) => ({ install: I, build: 'release', version: '1.0.0', name, at, props, received: at });
  const rows = [
    row('list_opened', { week: '2026-11-09' }, '2026-11-09T10:00:00.000Z'),
    row('list_tick', { week: '2026-11-09' }, '2026-11-09T10:05:00.000Z'),
    row('kitchen_opened', { left: 0 }, '2026-11-09T11:00:00.000Z'),
    row('left_gone', { item: 'cilantro', week: '2026-11-09', days_left: 1, days_in: 3 }, '2026-11-12T10:00:00.000Z'),
    row('left_gone', { item: 'cilantro', week: '2026-11-09', days_left: 3, days_in: 1 }, '2026-11-10T10:00:00.000Z'),
    row('left_expired', { item: 'rice', week: '2026-11-09' }, '2026-11-13T10:00:00.000Z'),
    row('grocery_day', { week: '2026-11-09', how: 'tap', day: 2 }, '2026-11-09T12:00:00.000Z'),
    row('grocery_day', { week: '2026-11-09', how: 'tap', day: -3 }, '2026-11-09T09:00:00.000Z')
  ];
  const sum = (list) => { const s = newSummary(); for (const r of list) addRow(s, r); return s; };
  const at = Date.parse('2026-11-20T00:00:00.000Z');
  const read = (s) => finalizeRead(s, { launchAt: null, now: at }).before_launch.iphone.leftovers;
  const forward = read(mergeSummary(mergeSummary(newSummary(), sum(rows.slice(0, 4))), sum(rows.slice(4))));
  assert.deepEqual(read(mergeSummary(mergeSummary(newSummary(), sum(rows.slice(4))), sum(rows.slice(0, 4)))), forward);
  assert.deepEqual(read(mergeSummary(mergeSummary(newSummary(), sum(rows)), JSON.parse(JSON.stringify(sum([...rows].reverse()))))), forward);
  assert.deepEqual(forward.items, { ended: 2, gone: 1, gone_within_a_day: 1, expired: 1, rate_gone_within_a_day: 0.5, rate_expired: 0.5 }, 'cilantro\'s first left_gone, a day in, counts');
  assert.deepEqual(forward.grocery_days.days_from_first_day, groceryDays({ 2: 1 }), 'the week\'s last grocery day, by its at');
  assert.equal(forward.grocery_days.picked_by_tap, 2);
});

test('GET /beacon is the read too: the admin key, never the beacon key', async () => {
  const t = createBeaconTest();
  assert.equal((await send(t.handler, null, { method: 'GET' })).status, 401);
  assert.equal((await readApp(t.handler, { path: '/beacon' })).status, 200);
  assert.equal((await readApp(t.handler, { path: '/admin/app/' })).status, 200);
});

// not_listed (SITE-09 §2): installs P, Q and R from Tue Nov 3 to Thu Nov 5, a simulator's, read on Fri Nov 20.
async function notListedScenario(t) {
  const P = installId('not-listed-P'), Q = installId('not-listed-Q'), R = installId('not-listed-R'), S = installId('not-listed-simulator');
  const pick = (screen, p, zip3) => ['not_listed', screen === 'store' ? { screen, pick: p, zip3 } : { screen, pick: p }];
  await sendAt(t, '2026-11-03T15:00:00.000Z', P, [openFirst, pick('store', 'ralphs', '900'), pick('skip', 'cilantro'), pick('appliance', 'grill')]);
  // P picks Ralphs again, and the batch is stored twice, the second days later: P still counts once
  await sendAt(t, '2026-11-04T09:00:00.000Z', P, [pick('store', 'ralphs', '900')]);
  t.clock.set('2026-11-06T09:05:00.000Z');
  await sendOk(t.handler, batch(P, [note(...pick('store', 'ralphs', '900'), '2026-11-04T09:00:00.000Z')]));
  await sendAt(t, '2026-11-03T18:00:00.000Z', Q, [openFirst, pick('store', 'ralphs', '981'), pick('store', 'costco', '752'), pick('appliance', 'grill'), pick('appliance', 'other')]);
  // R's ZIP isn't known: its store picks are counted, in no state
  await sendAt(t, '2026-11-05T12:00:00.000Z', R, [openFirst, pick('store', 'costco', null), pick('store', 'other', null), pick('skip', 'cilantro'), pick('skip', 'other')]);
  await sendAt(t, '2026-11-05T13:00:00.000Z', S, [pick('store', 'publix', '606'), pick('skip', 'mushrooms'), pick('appliance', 'microwave')], { build: 'dev' });
  t.clock.set(NOW);
}

const SCENARIO_NOT_LISTED = {
  store: {
    picks: { ralphs: 2, costco: 2, other: 1 }, // P twice and Q once picked Ralphs: 2
    by_state: { CA: { ralphs: 1 }, TX: { costco: 1 }, WA: { ralphs: 1 } } // R's null zip3 is in no state
  },
  skip: { picks: { cilantro: 2, other: 1 } },
  appliance: { picks: { grill: 2, other: 1 } }
};

test('what people don\'t see: installs per pick on each screen, each install once, stores by state; a null zip3 in no state; dev rows counted nowhere', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await notListedScenario(t);
  const out = await readJson(t.handler);
  assert.equal(out.partial, false);
  assert.equal(out.real_people.iphone.installs, 3);
  assert.deepEqual(out.real_people.iphone.not_listed, SCENARIO_NOT_LISTED);
  assert.deepEqual(Object.keys(out.real_people.iphone.not_listed.store.picks), ['costco', 'ralphs', 'other'], 'most installs first, ties by name');
  assert.deepEqual(Object.keys(out.real_people.iphone.not_listed.store.by_state), ['CA', 'TX', 'WA']);
  assert.equal(out.real_people.iphone.by_name.not_listed, 13, 'rows by name count every row, the batch sent twice included: P 3 + 1 + 1, Q 4, R 4');
  assert.deepEqual(out.before_launch.iphone, EMPTY_GROUP);
  assert.deepEqual(out.dev, { rows: 3, installs: 1, by_name: { not_listed: 3 } }, 'the simulator\'s picks are only counted');
});

test('a kept summary from before not_listed holds none of its facts, and reads as none', () => {
  assert.equal(SUMMARY_VERSION, 5);
  const I = installId('before-not-listed');
  const s = newSummary('2026-11-03', '15');
  addRow(s, { install: I, build: 'release', version: '1.0.0', name: 'open', at: '2026-11-03T15:00:00.000Z', props: { first: true }, received: '2026-11-03T15:05:00.000Z' });
  const { not_listed, ...old } = s.installs[I];
  assert.deepEqual(not_listed, {});
  const stale = mergeSummary(newSummary(), { ...s, installs: { [I]: old } });
  const read = finalizeRead(stale, { launchAt: Date.parse(LAUNCH_AT), now: Date.parse(NOW) });
  assert.equal(read.real_people.iphone.installs, 1);
  assert.deepEqual(read.real_people.iphone.not_listed, EMPTY_NOT_LISTED);
});

test('not_listed facts merge in any order, and the same rows twice change nothing', () => {
  const I = installId('not-listed-merge');
  const row = (props, at) => ({ install: I, build: 'release', version: '1.0.0', name: 'not_listed', at, props, received: at });
  const rows = [
    row({ screen: 'store', pick: 'safeway', zip3: '900' }, '2026-11-03T10:00:00.000Z'),
    row({ screen: 'store', pick: 'safeway', zip3: '752' }, '2026-11-04T10:00:00.000Z'), // moved: the last pick's zip3
    row({ screen: 'appliance', pick: 'rice_cooker' }, '2026-11-04T11:00:00.000Z')
  ];
  const sum = (rs) => { const s = newSummary(); for (const r of rs) addRow(s, r); return s; };
  const read = (s) => finalizeRead(s, { launchAt: null, now: Date.parse(NOW) }).before_launch.iphone.not_listed;
  const expected = { store: { picks: { safeway: 1 }, by_state: { TX: { safeway: 1 } } }, skip: { picks: {} }, appliance: { picks: { rice_cooker: 1 } } };
  assert.deepEqual(read(sum(rows)), expected);
  assert.deepEqual(read(mergeSummary(mergeSummary(newSummary(), sum(rows.slice(2))), sum(rows.slice(0, 2)))), expected);
  assert.deepEqual(read(mergeSummary(sum(rows), sum(rows))), expected);
});

// SITE-18 §5: the read by day, by offer and by version.
const dayOf = (counts) => ({ opened: 0, store_page: 0, setup_done: 0, week_built: 0, paywall_seen: 0, free_week: 0, code: 0, subscribed: 0, ...counts });
const trial = (offer) => ['trial_started', { plan: 'yearly', offer }];

test('by_day: the day in Dallas of the first open, on both sides of its midnight and across both clock changes, oldest first', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT: '2026-10-01T00:00:00-05:00' } });
  // Dallas leaves daylight time on Sun Nov 1, 2026 and goes back to it on Sun Mar 14, 2027: midnight is 05:00 UTC, then
  // 06:00, then 05:00 again. The later opens are sent first, so the order is the read's own.
  const opens = [
    ['2027-03-15T05:00:00.000Z', '2027-03-15'], ['2027-03-15T04:59:59.999Z', '2027-03-14'], ['2027-03-14T06:00:00.000Z', '2027-03-14'], ['2027-03-14T05:59:59.999Z', '2027-03-13'],
    ['2026-11-02T06:00:00.000Z', '2026-11-02'], ['2026-11-02T05:59:59.999Z', '2026-11-01'], ['2026-11-01T05:00:00.000Z', '2026-11-01'], ['2026-11-01T04:59:59.999Z', '2026-10-31']
  ];
  for (const [iso] of opens) await sendAt(t, iso, installId(`day-${iso}`), [openFirst]);
  t.clock.set('2027-03-20T12:00:00.000Z');
  const { by_day: byDay } = (await readJson(t.handler)).real_people.iphone;
  assert.deepEqual(byDay, {
    '2026-10-31': dayOf({ opened: 1 }), '2026-11-01': dayOf({ opened: 2 }), '2026-11-02': dayOf({ opened: 1 }),
    '2027-03-13': dayOf({ opened: 1 }), '2027-03-14': dayOf({ opened: 2 }), '2027-03-15': dayOf({ opened: 1 })
  });
  assert.deepEqual(Object.keys(byDay), [...new Set(opens.map(([, day]) => day))].sort(), 'oldest first; a day with no first open isn\'t listed');
});

test('by_day counts an install once, on its first day, whatever day a later step came; without an open with first: true, by its earliest note', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const I = installId('by-day-I'), J = installId('by-day-J');
  const page = (p) => ['onboarding_page', { page: p }];
  await sendAt(t, '2026-11-04T03:00:00.000Z', I, [openFirst, page('zip'), page('store')]); // Tue Nov 3, 9 pm in Dallas
  await sendAt(t, '2026-11-05T15:00:00.000Z', I, [page('store'), setup(), week('2026-11-05', 'first', 60)]);
  await sendAt(t, '2026-11-06T15:00:00.000Z', I, [['open', { first: false }], week('2026-11-06', 'next', 61), ['paywall_seen', { from: 'home' }], ['paywall_seen', { from: 'home' }], trial('free_week')]);
  await sendAt(t, '2026-11-13T15:00:00.000Z', I, [['subscribed', { plan: 'yearly' }]]);
  await sendAt(t, '2026-11-05T12:00:00.000Z', J, [page('zip'), ['open', { first: false }]]);
  await sendAt(t, '2026-11-07T12:00:00.000Z', J, [setup()]);
  // K's first open tells its day, not a note dated the day before it
  const K = installId('by-day-K');
  await sendAt(t, '2026-11-09T15:00:00.000Z', K, [page('zip')]);
  await sendAt(t, '2026-11-10T15:00:00.000Z', K, [openFirst]);
  t.clock.set(NOW);
  const g = (await readJson(t.handler)).real_people.iphone;
  assert.deepEqual(g.by_day, {
    '2026-11-10': dayOf({ opened: 1 }),
    '2026-11-03': dayOf({ opened: 1, store_page: 1, setup_done: 1, week_built: 1, paywall_seen: 1, free_week: 1, subscribed: 1 }),
    '2026-11-05': dayOf({ opened: 1, setup_done: 1 })
  });
});

test('a free week and a code: each counted by its own offer; an install with both counts in both, however often each came', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const free = installId('offer-free'), code = installId('offer-code'), both = installId('offer-both'), none = installId('offer-none');
  const january = { version: '1.2.0' }; // the first whose codes are noted right
  await sendAt(t, '2026-11-03T15:00:00.000Z', free, [openFirst, trial('free_week')], january);
  await sendAt(t, '2026-11-03T16:00:00.000Z', code, [openFirst, trial('code')], january);
  await sendAt(t, '2026-11-03T17:00:00.000Z', both, [openFirst, trial('code')], january);
  await sendAt(t, '2026-11-09T17:00:00.000Z', both, [trial('free_week')], january);
  await sendAt(t, '2026-11-10T17:00:00.000Z', both, [trial('code')], january);
  await sendAt(t, '2026-11-03T18:00:00.000Z', none, [openFirst], january);
  t.clock.set(NOW);
  const { real_people: { iphone: real }, people_with_a_code: { iphone: codes } } = await readJson(t.handler);
  assert.deepEqual(real.goals.paywall, { seen: 0, free_week_started: 1, code_started: 0, subscribed: 0 });
  assert.deepEqual(real.by_day, { '2026-11-03': dayOf({ opened: 2, free_week: 1 }) });
  assert.deepEqual(codes.goals.paywall, { seen: 0, free_week_started: 1, code_started: 2, subscribed: 0 });
  assert.deepEqual(codes.by_day, { '2026-11-03': dayOf({ opened: 2, free_week: 1, code: 2 }) });
});

test('installs_by_version: the version of each install\'s latest note, so one that updates moves; oldest version first; none is unknown', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const at = (iso, label, version, notes = [['open', { first: false }]]) => sendAt(t, iso, installId(label), notes, { version });
  await at('2026-11-03T15:00:00.000Z', 'stays', '1.0.1', [openFirst]);
  await at('2026-11-03T15:00:00.000Z', 'updates', '1.0.1', [openFirst]);
  await at('2026-11-05T15:00:00.000Z', 'updates', '1.1.1');
  // another updates within one hour, so one hour's rows hold both versions
  await at('2026-11-05T15:00:00.000Z', 'updates-soon', '1.0.1', [openFirst]);
  await at('2026-11-05T15:20:00.000Z', 'updates-soon', '1.1.1');
  await at('2026-11-05T15:00:00.000Z', 'ten', '1.10.0');
  await at('2026-11-05T15:00:00.000Z', 'nine', '1.9.0');
  await at('2026-11-05T15:00:00.000Z', 'none', 'not a version');
  // an old note of the updated install, arriving late from before the update: its latest note is still 1.1.1's
  t.clock.set('2026-11-08T15:00:00.000Z');
  await sendOk(t.handler, batch(installId('updates'), [note('list_opened', { week: '2026-11-02' }, '2026-11-04T10:00:00.000Z')], { version: '1.0.1' }));
  // one note stored under 1.9.0, then again days later under 1.10.0: the later one tells
  await sendAt(t, '2026-11-05T16:00:00.000Z', installId('same-note'), [openFirst], { version: '1.9.0' });
  t.clock.set('2026-11-09T15:00:00.000Z');
  await sendOk(t.handler, batch(installId('same-note'), [note(...openFirst, '2026-11-05T16:00:00.000Z')], { version: '1.10.0' }));
  await sendAt(t, '2026-11-05T15:00:00.000Z', installId('simulator-version'), [openFirst], { version: '9.9.9', build: 'dev' });
  t.clock.set(NOW);
  const g = (await readJson(t.handler)).real_people.iphone;
  assert.deepEqual(g.installs_by_version, { '1.0.1': 1, '1.1.1': 2, '1.9.0': 1, '1.10.0': 2, unknown: 1 });
  assert.deepEqual(Object.keys(g.installs_by_version), ['1.0.1', '1.1.1', '1.9.0', '1.10.0', 'unknown']);
  assert.equal(Object.values(g.installs_by_version).reduce((a, b) => a + b, 0), g.installs);
});

test('the three new parts are in before_launch too, and merge in any order', async () => {
  const t = createBeaconTest(); // LAUNCH_AT empty: every install is there
  const I = installId('before');
  await sendAt(t, '2026-11-03T15:00:00.000Z', I, [openFirst, trial('code')], { version: '1.0.1' });
  await sendAt(t, '2026-11-04T15:00:00.000Z', I, [trial('free_week')], { version: '1.1.1' });
  t.clock.set(NOW);
  const out = await readJson(t.handler);
  assert.deepEqual(out.real_people.iphone, EMPTY_GROUP);
  assert.deepEqual(out.before_launch.iphone.by_day, { '2026-11-03': dayOf({ opened: 1, free_week: 1, code: 1 }) });
  assert.deepEqual(out.before_launch.iphone.installs_by_version, { '1.1.1': 1 });
  const rows = noteRows(t.blobs);
  const sum = (list) => { const s = newSummary(); for (const r of list) addRow(s, r); return s; };
  const read = (s) => ({ ...finalizeRead(s, { launchAt: null, now: Date.parse(NOW) }).before_launch.iphone, rows: 0, by_name: {} });
  const whole = read(sum(rows));
  assert.deepEqual(read(mergeSummary(sum(rows.slice(0, 1)), sum(rows.slice(1)))), whole);
  assert.deepEqual(read(mergeSummary(sum(rows.slice(1)), JSON.parse(JSON.stringify(sum(rows.slice(0, 1)))))), whole);
  assert.deepEqual(read(mergeSummary(sum(rows), sum([...rows].reverse()))), whole, 'the same rows twice change nothing');
});

test('the summaries version 2 kept are summed again from their rows, so the new parts count the old days too', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  await launchScenario(t);
  await asOld(t.blobs);
  const first = await said(t);
  const store = t.blobs.getStore({ name: 'app-summaries' });
  for (const [key, s] of Object.entries(t.blobs.dump('app-summaries'))) {
    const installs = Object.fromEntries(Object.entries(s.installs).map(([id, { starts, version, ...f }]) => [id, { ...f, trial: (Object.keys(starts)[0] || '').split(' ')[0] || null }]));
    await store.setJSON(key, { ...s, v: 2, installs });
  }
  assert.deepEqual(await said(t), first);
  assert.equal(first.real_people.iphone.goals.paywall.free_week_started, 1);
  for (const s of Object.values(t.blobs.dump('app-summaries'))) assert.equal(s.v, 5);
});

test('the first read after the deploy, with 6,200 rows stored the old way: it may run out of time, and the next one finishes', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  // 6,200 rows over 12 days, as one install a day's hour; one busy hour holds 1,000
  let left = 6200;
  for (let h = 0; left > 0; h++) {
    const received = new Date(Date.parse('2026-11-08T00:00:00.000Z') + h * HOUR + 10 * MINUTE).toISOString();
    const n = Math.min(left, h === 100 ? 1000 : 20);
    await storeOld(t.blobs, { install: installId(`many-${h}`), build: 'release', version: '1.0.1', received, notes: Array.from({ length: n }, (_, i) => note('list_tick', { week: '2026-11-08' }, new Date(Date.parse(received) - i * 1000).toISOString())) });
    left -= n;
  }
  t.clock.set(NOW);
  // each stored row costs 2 ms of the read's 8 seconds: about 4,000 fit in one read
  const getStore = (opts) => {
    const store = t.blobs.getStore(opts);
    return { ...store, get: async (...args) => { t.clock.advance(2); return store.get(...args); } };
  };
  const { createHandler } = await import('../../netlify/functions/beacon.mjs');
  const handler = createHandler({ getStore, env: t.env, now: t.clock.now, logger: { log() {}, error() {} } });
  const one = await readJson(handler);
  assert.equal(one.partial, true);
  const two = await readJson(handler);
  assert.equal(two.partial, false);
  assert.deepEqual(two.pending, []);
  assert.equal(two.real_people.iphone.by_name.list_tick, 6200);
});

// SITE-20 §1: what was shared.
// The read of `days` days with `hours` hours of `batches` batches each: how much of it was under way at once at most.
async function atOnce(days, hours, batches) {
  const memory = createMemoryBlobs();
  const start = Date.parse(NOW) - (days + 1) * DAY;
  for (let i = 0; i < days * hours * batches; i++) {
    const at = start + Math.floor(i / (hours * batches)) * DAY + Math.floor((i % (hours * batches)) / batches) * HOUR + (i % batches);
    const received = new Date(at).toISOString();
    await memory.getStore({ name: 'app-events' }).setJSON(`${received.slice(0, 10)}/${received.slice(11, 13)}/${at}-${String(i).padStart(16, '0')}-batch`,
      { install: installId(`${i % 50}`), build: 'release', version: '1.0.0', phone: 'iphone', received, notes: [note('open', { first: false }, received)] });
  }
  const { getStore, most } = countAtOnce(memory, 'app-events');
  const out = await readJson(createBeaconTest({ t0: NOW, env: { LAUNCH_AT }, blobs: { getStore } }).handler);
  assert.deepEqual([out.partial, out.real_people.iphone.by_name.open], [false, days * hours * batches]);
  return most;
}

test('the days are summed side by side when a new version sums them all again, and big hours four at a time: never more than 128 batches at once', async () => {
  const [small, big] = [await atOnce(12, 10, 2), await atOnce(3, 5, 300)];
  assert.ok(small.hours > 20 && small.rows <= 128, JSON.stringify(small));
  assert.ok(big.hours <= 4 && big.rows > 64 && big.rows <= 128, JSON.stringify(big));
});

const shared = (what, done) => ['shared', { what, done }];

test('shares: a list\'s and a recipe\'s apart: sheets closed, sent, can\'t tell, and the installs with one that wasn\'t closed without; a copy counts once', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const P = installId('shares-P'), Q = installId('shares-Q'), R = installId('shares-R'), D = installId('shares-dev');
  await sendAt(t, '2026-11-03T15:00:00.000Z', P, [openFirst, shared('list', true), shared('recipe', false)]);
  await sendAt(t, '2026-11-04T15:00:00.000Z', P, [shared('list', true)]);
  await sendAt(t, '2026-11-05T15:00:00.000Z', P, [shared('list', false)]);
  // the same batch days later, past the counters, so it is stored again
  t.clock.set('2026-11-09T09:00:00.000Z');
  await sendOk(t.handler, batch(P, [note(...shared('list', true), '2026-11-04T15:00:00.000Z')]));
  await sendAt(t, '2026-11-03T16:00:00.000Z', Q, [openFirst, shared('list', null), shared('recipe', null)]);
  await sendAt(t, '2026-11-03T17:00:00.000Z', R, [openFirst, shared('list', false)]); // closed without: no install
  await sendAt(t, '2026-11-03T18:00:00.000Z', D, [shared('list', true)], { build: 'dev' });
  t.clock.set(NOW);
  const out = await readJson(t.handler);
  assert.deepEqual(out.real_people.iphone.shares, {
    list: { times: 5, done: 2, unknown: 1, installs: 2 }, // P 3, Q 1, R 1
    recipe: { times: 2, done: 0, unknown: 1, installs: 1 } // P closed it; Q's phone can't tell
  });
  assert.equal(out.real_people.iphone.by_name.shared, 8, 'rows by name count the copy too');
  assert.deepEqual(out.before_launch.iphone, EMPTY_GROUP);
  assert.deepEqual(out.dev, { rows: 1, installs: 1, by_name: { shared: 1 } }, 'a dev share is only counted');
});

test('shares merge in any order, through a kept summary too, and the same rows twice change nothing', () => {
  const row = (what, done, at) => ({ install: installId('shares-merge'), build: 'release', version: '1.0.0', name: 'shared', at, props: { what, done }, received: at });
  const rows = [
    row('list', true, '2026-11-03T10:00:00.000Z'), row('list', null, '2026-11-03T10:01:00.000Z'),
    row('recipe', false, '2026-11-04T10:00:00.000Z'), row('recipe', true, '2026-11-04T10:00:00.000Z') // the same instant, two answers
  ];
  const sum = (list) => { const s = newSummary(); for (const r of list) addRow(s, r); return JSON.parse(JSON.stringify(s)); };
  const read = (s) => finalizeRead(s, { launchAt: null, now: Date.parse(NOW) }).before_launch.iphone.shares;
  const expected = { list: { times: 2, done: 1, unknown: 1, installs: 1 }, recipe: { times: 2, done: 1, unknown: 0, installs: 1 } };
  assert.deepEqual(read(sum(rows)), expected);
  assert.deepEqual(read(mergeSummary(sum(rows.slice(0, 1)), sum(rows.slice(1)))), expected);
  assert.deepEqual(read(mergeSummary(sum(rows.slice(1)), sum(rows.slice(0, 1)))), expected);
  assert.deepEqual(read(mergeSummary(sum(rows), sum([...rows].reverse()))), expected);
});

// SITE-20 §2: which kind of phone.
test('the scripted launch from Android phones: the same numbers under android, and nothing under iphone', async () => {
  for (const [LAUNCH, group] of [[LAUNCH_AT, 'real_people'], ['', 'before_launch']]) {
    for (const scenario of [launchScenario, leftoversScenario, notListedScenario]) {
      const iphone = createBeaconTest({ env: { LAUNCH_AT: LAUNCH } });
      await scenario(iphone);
      // the same batches, each sent as an Android phone's
      const android = createBeaconTest({ env: { LAUNCH_AT: LAUNCH } });
      const { handler } = android;
      await scenario({ ...android, handler: async (req, context) => handler(new Request(req, { method: 'POST', body: JSON.stringify({ ...await req.json(), phone: 'android' }) }), context) });
      const i = await readJson(iphone.handler);
      const a = await readJson(handler);
      assert.ok(i[group].iphone.installs > 0);
      assert.equal(JSON.stringify([a.real_people.android, a.before_launch.android]), JSON.stringify([i.real_people.iphone, i.before_launch.iphone]), `${scenario.name}, every key and its order`);
      assert.deepEqual([a.real_people.iphone, a.before_launch.iphone], [EMPTY_GROUP, EMPTY_GROUP]);
      assert.deepEqual([i.real_people.android, i.before_launch.android], [EMPTY_GROUP, EMPTY_GROUP]);
      assert.deepEqual(a.goal, i.goal, 'the goal counts both kinds of phone together');
      assert.deepEqual(a.dev, i.dev, 'dev rows are only counted, whatever the phone');
    }
  }
});

test('iPhones and Android phones side by side: each install in its own phone\'s numbers alone, and iPhone\'s are what they are without the Android ones', async () => {
  const made = async (withAndroid) => {
    const t = createBeaconTest({ env: { LAUNCH_AT } });
    if (withAndroid) {
      await sendAt(t, '2026-10-30T10:00:00.000Z', installId('android-tester'), [openFirst, setup()], { phone: 'android' });
      await sendAt(t, '2026-11-03T10:00:00.000Z', installId('android-A'), [openFirst, setup({ chain: 'aldi' }), week('2026-11-03', 'first', 41, { chain: 'aldi' }), shared('list', null)], { phone: 'android', version: '1.2.0' });
      await sendAt(t, '2026-11-03T10:10:00.000Z', installId('android-dev'), [openFirst], { phone: 'android', build: 'dev' });
    }
    await sendAt(t, '2026-10-30T10:20:00.000Z', installId('iphone-tester'), [openFirst]); // no phone, as today
    await sendAt(t, '2026-11-03T10:20:00.000Z', installId('iphone-A'), [openFirst, setup(), week('2026-11-03', 'first', 58), shared('list', true)], { phone: 'iphone' });
    t.clock.set(NOW);
    return readJson(t.handler);
  };
  const alone = await made(false);
  const both = await made(true);
  assert.deepEqual([both.real_people.iphone, both.before_launch.iphone], [alone.real_people.iphone, alone.before_launch.iphone]);
  assert.equal(both.real_people.iphone.installs, 1);
  assert.equal(both.real_people.android.installs, 1);
  assert.equal(both.before_launch.android.installs, 1, 'LAUNCH_AT parts Android phones too');
  assert.deepEqual(both.real_people.android.goals.installs_by_chain, byChain({ aldi: 1 }));
  assert.deepEqual(both.real_people.android.installs_by_version, { '1.2.0': 1 });
  assert.deepEqual(both.real_people.android.shares, { list: { times: 1, done: 0, unknown: 1, installs: 1 }, recipe: NO_SHARES });
  assert.deepEqual(both.dev, { rows: 1, installs: 1, by_name: { open: 1 } });
});

test('one hour with rows stored on their own, a batch from before SITE-20 and new ones: every one with no phone is an iPhone\'s', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const received = '2026-11-05T15:05:00.000Z';
  const notes = [note('open', { first: true }, '2026-11-05T15:00:00.000Z'), note('list_tick', { week: '2026-11-02' }, '2026-11-05T15:01:00.000Z')];
  await storeOld(t.blobs, { install: installId('row'), build: 'release', version: '1.0.1', received, notes });
  await t.blobs.getStore({ name: 'app-events' }).setJSON(`2026-11-05/15/${Date.parse(received)}-00000000000000ab-batch`, { install: installId('old-batch'), build: 'release', version: '1.1.1', received, notes });
  for (const phone of [undefined, 'iphone', 'android']) await sendAt(t, '2026-11-05T15:10:00.000Z', installId(`new-${phone}`), [openFirst, ['list_tick', { week: '2026-11-02' }]], { phone });
  const values = t.blobs.rows('app-events');
  assert.deepEqual(values.map((v) => v.phone || 'none').sort(), ['android', 'iphone', 'iphone', 'none', 'none', 'none'], 'the two rows and the old batch hold none');
  assert.deepEqual([...new Set(Object.keys(t.blobs.dump('app-events')).map((k) => k.slice(0, 13)))], ['2026-11-05/15']);
  for (const now of ['2026-11-05T15:30:00.000Z', NOW, NOW]) { // the hour open, then closed, then from its kept summary
    t.clock.set(now);
    const out = await readJson(t.handler);
    assert.deepEqual([out.real_people.iphone.installs, out.real_people.iphone.rows, out.real_people.android.installs, out.real_people.android.rows], [4, 8, 1, 2], now);
  }
});

test('an install\'s phone is its latest note\'s: it is counted whole there, whatever order the days are summed in, and in no other', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  // an Android tester whose first build didn't say its phone, then one that does
  const I = installId('found-out');
  await sendAt(t, '2026-11-03T15:00:00.000Z', I, [openFirst, week('2026-11-03', 'first', 50)]);
  t.clock.set(NOW);
  const first = await readJson(t.handler);
  assert.deepEqual([first.real_people.iphone.installs, first.real_people.android.installs], [1, 0]);
  await sendAt(t, '2026-11-20T13:00:00.000Z', I, [['list_opened', { week: '2026-11-03' }]], { phone: 'android' });
  // and an older note that arrives late, from the first build
  t.clock.set('2026-11-20T14:00:00.000Z');
  await sendOk(t.handler, batch(I, [note('list_tick', { week: '2026-11-03' }, '2026-11-04T10:00:00.000Z')]));
  const second = await readJson(t.handler);
  assert.deepEqual([second.real_people.iphone, second.before_launch.iphone], [EMPTY_GROUP, EMPTY_GROUP]);
  assert.equal(second.real_people.android.installs, 1);
  assert.equal(second.real_people.android.rows, 4, 'its notes from before too');
  const rows = noteRows(t.blobs);
  const sum = (list) => { const s = newSummary(); for (const r of list) addRow(s, r); return JSON.parse(JSON.stringify(s)); };
  const read = (s) => finalizeRead(s, { launchAt: Date.parse(LAUNCH_AT), now: Date.parse(NOW) });
  const whole = read(sum(rows));
  assert.equal(whole.real_people.android.installs, 1);
  for (let n = 1; n < rows.length; n++) {
    assert.deepEqual(read(mergeSummary(sum(rows.slice(0, n)), sum(rows.slice(n)))), whole);
    assert.deepEqual(read(mergeSummary(sum(rows.slice(n)), sum(rows.slice(0, n)))), whole);
  }
});

// SITE-20 §3: Lidl, a chain and still a store people say they don't see.
test('Lidl: installs at it count under it, on either phone; a pick of it in "Don\'t see yours?" still counts there', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const L = installId('at-lidl'), M = installId('moves-to-lidl'), A = installId('lidl-android'), W = installId('wants-lidl');
  await sendAt(t, '2026-11-03T15:00:00.000Z', L, [openFirst, setup({ chain: 'lidl' }), week('2026-11-03', 'first', 48.2, { chain: 'lidl' }), ['price_typed', { item: 'rice', chain: 'lidl' }]]);
  await sendAt(t, '2026-11-03T15:00:00.000Z', M, [openFirst, setup({ chain: 'aldi' })]);
  await sendAt(t, '2026-11-10T15:00:00.000Z', M, [week('2026-11-09', 'next', 50, { chain: 'lidl' })]);
  await sendAt(t, '2026-11-03T15:00:00.000Z', A, [openFirst, setup({ chain: 'lidl' })], { phone: 'android' });
  await sendAt(t, '2026-11-03T15:00:00.000Z', W, [openFirst, setup(), ['not_listed', { screen: 'store', pick: 'lidl', zip3: '221' }]]);
  t.clock.set(NOW);
  const out = await readJson(t.handler);
  assert.deepEqual(out.real_people.iphone.goals.installs_by_chain, byChain({ walmart: 1, lidl: 2 }));
  assert.equal(out.real_people.iphone.social_proof.groceries_planned_dollars, 98.2);
  assert.equal(out.real_people.iphone.social_proof.shelf_prices_checked, 1);
  assert.deepEqual(out.real_people.iphone.not_listed.store, { picks: { lidl: 1 }, by_state: { VA: { lidl: 1 } } });
  assert.deepEqual(out.real_people.android.goals.installs_by_chain, byChain({ lidl: 1 }));
});
