// The read of SITE-30 (parakeet-app's docs/BEACON.md §5, the lines of Dec 30), counted by hand on small sets of people: who
// is a real person, one of ours or a person with a code; the goals of the people who could do it; purchases that end with
// no plan; where people first heard; the homes, the first week against the budget, reminders, coming back, the plans sheet;
// and what was dropped, by app version and kind of phone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSummary, addRow, mergeSummary, finalizeRead, MOST_NAMES } from '../../netlify/functions/beacon.mjs';
import { createBeaconTest, send, sendOk, readApp, readJson, batch, note, noteRows, installId } from '../helpers/beacon.mjs';
import { MINUTE } from '../helpers/http.mjs';

const LAUNCH_AT = '2026-12-19T18:00:00Z';
const NEW = '1.2.0'; // January's version
const OLD = '1.1.2'; // the one before it
const EMPTY = { installs: 0 };

// A time in Dallas in January 2027, as the app writes it.
const at = (day, time = '12:00') => new Date(`2027-01-${String(day).padStart(2, '0')}T${time}:00.000-06:00`).toISOString();
const NOW = at(31);

const open = (first) => ['open', { first }];
const paywall = ['paywall_seen', { from: 'home' }];
const plans = ['plans_seen', { from: 'paywall' }];
const noPrices = ['no_prices', {}];
const press = (plan = 'yearly') => ['buy_pressed', { plan }];
const stop = (how, plan = 'yearly') => ['buy_stopped', { plan, how }];
const free = (plan = 'yearly') => ['trial_started', { plan, offer: 'free_week' }];
const code = (plan = 'yearly') => ['trial_started', { plan, offer: 'code' }];
const paid = (plan = 'yearly') => ['subscribed', { plan }];
const setup = (props = {}) => ['onboarding_done', { chain: 'walmart', zip3: '752', people: 1, nights: 5, diet: 'anything', budget: 100, ...props }];
const week = (w, kind = 'first', { total = 60, budget = 100, chain = 'walmart' } = {}) => ['week_built', { week: `2027-01-${w}`, kind, nights: 5, total, budget, chain, zip3: '752', dinners: ['bean_chili'] }];
const price = ['price_typed', { item: 'rice', chain: 'walmart' }];
const cooked = (night = 'mon', w = '04') => ['cooked', { dinner: 'bean_chili', week: `2027-01-${w}`, night, on: true }];
const heard = (where) => ['heard', { where }];
const page = (p) => ['onboarding_page', { page: p }];
const reminders = (allowed) => ['notifications', { allowed }];

// A site with these people: each a label and its notes, [time, note] pairs, sent one batch a time, a minute after it.
async function siteWith(people, { env = { LAUNCH_AT }, now = NOW, marked = [] } = {}) {
  const t = createBeaconTest({ env });
  const sends = Object.entries(people).flatMap(([label, { notes, ...says }]) => notes.map(([iso, n, more]) => ({ label, iso, n, says: { version: NEW, ...says, ...more } })));
  for (const { label, iso, n, says } of sends.sort((a, b) => (a.iso < b.iso ? -1 : 1))) {
    t.clock.set(Date.parse(iso) + MINUTE);
    await sendOk(t.handler, batch(installId(label), [note(...n, iso)], says));
  }
  for (const label of marked) await t.blobs.getStore({ name: 'app-ours' }).setJSON(installId(label), {});
  t.clock.set(now);
  return t;
}

const readOf = async (people, opts) => readJson((await siteWith(people, opts)).handler);
const installs = (out) => Object.fromEntries(['real_people', 'people_with_a_code', 'ours', 'before_launch'].map((g) => [g, [out[g].iphone.installs, out[g].android.installs]]));

test('who is who: a real person, a code\'s from January\'s version on, one of ours by its build or by the list; from before LAUNCH_AT a test install for good', async () => {
  const people = {
    'free week': { notes: [[at(4), open(true)], [at(5), free()]] },
    'no plan': { notes: [[at(4), open(true)]], appstore: true },
    'code, 1.2.0': { notes: [[at(4), open(true)], [at(5), code()]] },
    'code, 1.2.1': { notes: [[at(4), open(true)], [at(5), code()]], version: '1.2.1' },
    'code, 1.10.0': { notes: [[at(4), open(true)], [at(5), code()]], version: '1.10.0' },
    'code, 2.0': { notes: [[at(4), open(true)], [at(5), code()]], version: '2.0', phone: 'android' },
    'code, 1.1.2': { notes: [[at(4), open(true)], [at(5), code()]], version: OLD }, // a real person with a free week, until it's marked
    'code, 1.1.2, marked': { notes: [[at(4), open(true)], [at(5), code()]], version: OLD },
    'code, a version in no numbers': { notes: [[at(4), open(true)], [at(5), code()]], version: '1.2.0-test' },
    'code by both': { notes: [[at(4), open(true)], [at(5), code(), { version: OLD }], [at(9), code()]], version: NEW },
    'test build once': { notes: [[at(4), open(true), { appstore: false }], [at(5), free(), { appstore: true }], [at(6), open(false)]] }, // whatever it says later
    'test build with a code': { notes: [[at(4), open(true)], [at(5), code()]], appstore: false },
    'marked': { notes: [[at(4), open(true)], [at(5), free()]] },
    'marked, android': { notes: [[at(4), open(true)], [at(5), code()]], phone: 'android' },
    'before launch': { notes: [['2026-12-19T12:00:00.000Z', open(true)], [at(5), code()]] },
    'before launch, a test build and marked': { notes: [['2026-12-19T12:00:00.000Z', open(true)]], appstore: false }
  };
  const marked = ['code, 1.1.2, marked', 'marked', 'marked, android', 'before launch, a test build and marked', 'nobody here'];
  const out = await readOf(people, { marked });
  assert.deepEqual(installs(out), { real_people: [4, 0], people_with_a_code: [4, 1], ours: [4, 1], before_launch: [2, 0] });
  assert.deepEqual(out.goal, {
    real_people: { installs: 4, reached_the_plans_screen: 0, started_the_free_week: 3, paid: 0 }, // two of them noted as a code's by 1.1.2 and by a version in no numbers
    people_with_a_code: { installs: 5, reached_the_plans_screen: 0, started_the_free_week: 1, paid: 0 }, // the one noted by both: 1.1.2's reads as a free week
    ours: { installs: 5, reached_the_plans_screen: 0, started_the_free_week: 2, paid: 0 } // ours keep a code as it was noted
  });
  assert.deepEqual(out.ours.iphone.goals.paywall, { seen: 0, free_week_started: 2, code_started: 2, subscribed: 0 });
  assert.deepEqual(out.real_people.iphone.goals.paywall, { seen: 0, free_week_started: 3, code_started: 0, subscribed: 0 });
  assert.deepEqual(out.app_ids, { that_may_be_ours: 2, that_are_ours: 5, the_list: '/admin/app/ours' });
  for (const label of Object.keys(people)) assert.ok(!JSON.stringify(out).includes(installId(label)), 'the read shows no App ID');

  // with nobody marked they are back among the others at once: nothing of a mark is kept in the sums
  const none = await readOf(people);
  assert.deepEqual(installs(none), { real_people: [6, 0], people_with_a_code: [4, 2], ours: [2, 0], before_launch: [2, 0] });
  assert.deepEqual(none.app_ids, { that_may_be_ours: 3, that_are_ours: 0, the_list: '/admin/app/ours' });
  // and with LAUNCH_AT empty every one is a test install
  const all = await readOf(people, { env: {}, marked });
  assert.deepEqual(installs(all), { real_people: [0, 0], people_with_a_code: [0, 0], ours: [0, 0], before_launch: [14, 2] });
});

test('a code\'s version is that of the batch that brought it first: a copy sent again by a newer version changes nothing, in any order', async () => {
  const label = 'sent again';
  const events = [note(...open(true), at(4)), note(...code(), at(4, '12:01'))];
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  t.clock.set(at(4, '12:02'));
  await sendOk(t.handler, batch(installId(label), events, { version: OLD }));
  t.clock.set(at(9)); // past the counters, so it is stored again
  await sendOk(t.handler, batch(installId(label), events, { version: NEW }));
  t.clock.set(NOW);
  assert.deepEqual(installs(await readJson(t.handler)), { real_people: [1, 0], people_with_a_code: [0, 0], ours: [0, 0], before_launch: [0, 0] });
  const rows = noteRows(t.blobs);
  assert.equal(rows.length, 4);
  for (const order of [rows, [...rows].reverse()]) {
    const [apart, together] = [newSummary(), newSummary()]; // each row in an hour of its own, and all of them in one
    for (const row of order) {
      const one = newSummary();
      addRow(one, row);
      mergeSummary(apart, JSON.parse(JSON.stringify(one)));
      addRow(together, row);
    }
    for (const s of [apart, together]) assert.equal(finalizeRead(s, { launchAt: Date.parse(LAUNCH_AT), now: Date.parse(NOW) }).real_people.iphone.installs, 1);
  }
});

test('the goals\' numbers against a count by hand: of the people with a plan, from the day it began, only those whose days are over; a person with a code, ours and somebody with no plan apart (SITE-30 §6.3)', async () => {
  const people = {
    // a real person: free week on the 5th; a price on the 18th, 13 days in; a dinner 7 days less a minute in
    R1: { notes: [[at(4, '10:00'), open(true)], [at(4, '10:05'), week('04')], [at(4, '10:06'), paywall], [at(5, '09:00'), free()], [at(12, '08:59'), cooked()], [at(18), price], [at(12, '10:00'), week('11', 'next')]] },
    // paid at once, on the 6th: a price a minute after its 14 days, a dinner on the last minute of its 7
    R2: { notes: [[at(4, '10:00'), open(true)], [at(6), paid()], [at(13), cooked()], [at(20, '12:01'), price], [at(6, '13:00'), week('04')]] },
    // a free week from the 20th: its 14 days aren't over, so its price isn't counted; no dinner in its 7
    R3: { notes: [[at(19), open(true)], [at(20), free()], [at(21), price], [at(28, '12:01'), cooked()]] },
    // both on the day the plan began, before it did: they count
    R4: { notes: [[at(7, '09:00'), open(true)], [at(7, '10:00'), price], [at(7, '10:01'), cooked()], [at(7, '20:00'), free()]] },
    // both the day before it began: they don't, and a dinner's mark that was taken back doesn't either
    R5: { notes: [[at(7), open(true)], [at(7, '23:59'), price], [at(7, '23:58'), cooked('mon')], [at(8, '08:00'), free()], [at(9), cooked('tue')], [at(9, '13:00'), ['cooked', { dinner: 'bean_chili', week: '2027-01-04', night: 'tue', on: false }]]] },
    // no plan: typed a price and cooked, and counts nowhere
    N: { notes: [[at(4), open(true)], [at(4, '12:01'), week('04')], [at(5), price], [at(5), cooked()]] },
    C: { notes: [[at(4), open(true)], [at(5), code()], [at(6), price], [at(7), cooked()]] },
    O: { notes: [[at(4), open(true)], [at(5), free()], [at(6), price]], appstore: false },
    A: { notes: [[at(4), open(true)], [at(17), free()], [at(31, '11:59'), price]], phone: 'android' }
  };
  const out = await readOf(people);
  const goals = (group, phone = 'iphone') => {
    const g = out[group][phone].goals;
    return [g.price_typed_within_14_days, g.dinner_cooked_within_7_days];
  };
  assert.deepEqual(goals('real_people'), [{ reached: 2, of: 4, rate: 0.5 }, { reached: 3, of: 5, rate: 0.6 }]); // R1 and R4 of R1, R2, R4, R5; R1, R2 and R4 of all five
  assert.deepEqual(goals('real_people', 'android'), [{ reached: 1, of: 1, rate: 1 }, { reached: 0, of: 1, rate: 0 }], 'its 14 days end on the minute');
  assert.deepEqual(goals('people_with_a_code'), [{ reached: 1, of: 1, rate: 1 }, { reached: 1, of: 1, rate: 1 }]);
  assert.deepEqual(goals('ours'), [{ reached: 1, of: 1, rate: 1 }, { reached: 0, of: 1, rate: 0 }]);
  assert.deepEqual(out.goal, {
    real_people: { installs: 7, reached_the_plans_screen: 1, started_the_free_week: 5, paid: 1 },
    people_with_a_code: { installs: 1, reached_the_plans_screen: 0, started_the_free_week: 0, paid: 0 },
    ours: { installs: 1, reached_the_plans_screen: 0, started_the_free_week: 1, paid: 0 }
  });
  // weeks 1 to 8 of the same five people, from their first open: R3's second week isn't over
  assert.deepEqual(out.real_people.iphone.goals.weeks_built_by_week.slice(0, 4), [
    { week: 1, of: 5, built: 2, weeks: 2 }, { week: 2, of: 4, built: 1, weeks: 1 }, { week: 3, of: 4, built: 0, weeks: 0 }, { week: 4, of: 0, built: 0, weeks: 0 }
  ]);
  // the funnel: its last three stages of everybody, and of those with a plan
  const stages = out.real_people.iphone.funnel['2027-01-04'];
  assert.deepEqual([stages.opened, stages.week_built, stages.dinner_cooked, stages.second_week_built], [5, 3, 5, 1]);
  assert.deepEqual(stages.with_a_plan, { people: 4, list_opened: 0, dinner_cooked: 4, second_week_built: 1 }, 'N is in the first three and not here');
});

test('purchases that end with no plan: each person once, by what the last press came to; and who saw a price at all', async () => {
  const people = {
    'a plan': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), free()]] },
    'a plan the day after, a parent said yes': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), stop('waiting')], [at(5), paid()]] },
    'a plan after the first press, then a press that was cancelled': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), free()], [at(12), press('monthly')], [at(12, '12:01'), stop('cancelled')]] },
    'cancelled': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), stop('cancelled')]] },
    'failed, then cancelled': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), stop('failed')], [at(4, '12:03'), press()], [at(4, '12:04'), stop('cancelled')]] },
    'cancelled, then failed': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), stop('cancelled')], [at(4, '12:03'), press()], [at(4, '12:04'), stop('failed')]] },
    'failed, then left at the sheet': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), stop('failed')], [at(4, '12:03'), press()]] },
    'waiting': { notes: [[at(4), paywall], [at(4, '12:01'), press()], [at(4, '12:02'), stop('waiting')]] },
    'a plan from before the press': { notes: [[at(3), paid()], [at(4, '12:01'), press()], [at(4, '12:02'), stop('cancelled')]] },
    'saw it, no press': { notes: [[at(4), paywall]] },
    'no prices once, then they came': { notes: [[at(4), paywall], [at(4), noPrices], [at(5), paywall]] },
    'no prices, then the plans sheet': { notes: [[at(4), paywall], [at(4), noPrices], [at(4, '12:01'), plans]] },
    'no prices, then Try again and a press': { notes: [[at(4), paywall], [at(4), noPrices], [at(4, '12:01'), press()]] },
    'never a price': { notes: [[at(4), paywall], [at(4), noPrices], [at(5), paywall], [at(5), noPrices]] },
    'never the plans screen': { notes: [[at(4), open(true)]] },
    'saw it in an older version': { notes: [[at(4), paywall]], version: OLD },
    'saw it in an older version, and without prices since': { notes: [[at(4), paywall, { version: OLD }], [at(9), paywall], [at(9), noPrices]] },
    'pressed, and got a code': { notes: [[at(4), press()], [at(4, '12:01'), stop('cancelled')], [at(5), code()]] }
  };
  const out = await readOf(people);
  assert.deepEqual(out.real_people.iphone.purchases, {
    saw_a_price: 15, // all but two who never did; the code's isn't here
    'of_them_in_1.2.0_or_later': 13,
    pressed: 10,
    their_last_press_came_to: { a_plan: 3, cancelled: 3, waiting: 1, failed: 1, no_end_known: 2 }
  });
  assert.deepEqual(out.people_with_a_code.iphone.purchases, {
    saw_a_price: 1, 'of_them_in_1.2.0_or_later': 1, pressed: 1,
    their_last_press_came_to: { a_plan: 0, cancelled: 1, waiting: 0, failed: 0, no_end_known: 0 } // a code isn't a plan that was bought
  });

  // a batch that is stored again days later changes none of it: the same notes, counted once each
  const t = await siteWith({ I: { notes: [[at(4), paywall], [at(4), noPrices], [at(5), paywall], [at(5), noPrices]] } });
  const before = (await readJson(t.handler)).real_people.iphone.purchases;
  t.clock.set(at(20));
  await sendOk(t.handler, batch(installId('I'), [note(...paywall, at(4)), note(...plans, at(4, '12:09'))], { version: NEW }));
  t.clock.set(at(25));
  await sendOk(t.handler, batch(installId('I'), [note(...paywall, at(4)), note(...noPrices, at(6))], { version: NEW }));
  t.clock.set(NOW);
  assert.deepEqual([before.saw_a_price, (await readJson(t.handler)).real_people.iphone.purchases.saw_a_price], [0, 0], 'the sheet made it 3 to 2, a third time without prices 3 to 3');
});

test('where people first heard: each one\'s last answer, in the page\'s order, and what they did after; who reached the page and gave none', async () => {
  const people = {
    T1: { notes: [[at(4), page('heard')], [at(4, '12:01'), heard('tiktok')], [at(4, '12:05'), week('04')], [at(4, '12:06'), paywall], [at(5), free()], [at(12), paid()]] },
    T2: { notes: [[at(4), page('heard')], [at(4, '12:01'), heard('reddit')], [at(4, '12:02'), heard('tiktok')]] }, // went back and picked another
    T3: { notes: [[at(4, '12:02'), heard('tiktok')], [at(4, '12:05'), week('04')]] }, // its page's note didn't come
    F: { notes: [[at(4), page('heard')], [at(4, '12:01'), heard('friends_family')], [at(4, '12:05'), week('04')], [at(6), paywall]] },
    none1: { notes: [[at(4), page('heard')], [at(4, '12:05'), week('04')]] },
    none2: { notes: [[at(4), page('allergies')], [at(4), page('heard')], [at(4), page('budget')]] },
    older: { notes: [[at(4), page('allergies')], [at(4), page('budget')]], version: OLD }
  };
  const got = (await readOf(people)).real_people.iphone;
  assert.deepEqual(got.first_heard, {
    tiktok: {
      people: 3, built_a_week: 2, reached_the_plans_screen: 1, started_the_free_week: 1, paid: 1,
      note: 'The first row of a list always gets a few taps too many: the page doesn’t say it can be skipped, so some tap any row to go on.'
    },
    instagram_facebook: { people: 0 }, youtube: { people: 0 }, app_store: { people: 0 },
    friends_family: { people: 1, built_a_week: 1, reached_the_plans_screen: 1, started_the_free_week: 0, paid: 0 },
    web_email_group: { people: 0 }, reddit: { people: 0 }, other: { people: 0 },
    reached_the_page_and_gave_none: 2
  });
  assert.deepEqual(Object.keys(got.first_heard).slice(0, 8), ['tiktok', 'instagram_facebook', 'youtube', 'app_store', 'friends_family', 'web_email_group', 'reddit', 'other']);
  assert.deepEqual(got.funnel['2027-01-04'].onboarding_pages, { allergies: 2, heard: 5, budget: 2 });
  assert.deepEqual(Object.keys(got.funnel['2027-01-04'].onboarding_pages), ['allergies', 'heard', 'budget'], 'heard between the allergies and the budget');
});

test('the setup\'s pages stand in its own order, and those of older versions after them, by name', async () => {
  const sent = ['style', 'budget', 'heard', 'welcome', 'building', 'fix', 'zip', 'allergies', 'scan', 'diet', 'store', 'nights', 'people', 'appliances'];
  const got = (await readOf({ I: { notes: sent.map((p) => [at(4), page(p)]) } })).real_people.iphone;
  assert.deepEqual(Object.keys(got.funnel['2027-01-04'].onboarding_pages), ['welcome', 'zip', 'scan', 'store', 'people', 'nights', 'diet', 'allergies', 'heard', 'budget', 'building', 'appliances', 'fix', 'style']);
});

test('the homes, by each one\'s last setup: people, nights, diet and budget in steps of $20, the four that stood there marked, and who changed none of them', async () => {
  const home = (props) => ({ notes: [[at(4), setup(props)]] });
  const people = {
    untouched: home({}), 'untouched too': home({}),
    'one of the four': home({ people: 2 }),
    'last one counts': { notes: [[at(4), setup({})], [at(9), setup({ people: 4, nights: 1, diet: 'vegan', budget: null })]] },
    'last one counts, back to the four': { notes: [[at(4), setup({ people: 6, budget: 40 })], [at(9), setup({})]] },
    a: home({ people: 6, budget: 40 }), b: home({ people: 6, budget: 55 }), c: home({ people: 3, budget: 60 }), d: home({ budget: 95 }), e: home({ budget: 105 }), f: home({ budget: 115 }), g: home({ budget: 120 }),
    h: home({ budget: 195, diet: 'pescatarian' }), i: home({ budget: 200, nights: 7, diet: 'vegetarian' }), j: home({ budget: null }), k: home({ budget: 30 }), l: home({ people: 12, budget: 240 }),
    'no setup yet': { notes: [[at(4), open(true)]] }
  };
  const { homes } = (await readOf(people)).real_people.iphone;
  assert.deepEqual(homes, {
    homes: 17, changed_none_of_the_four_answers_that_stood_there: 3,
    people: { '1 person (stood there already)': 11, '2 people': 1, '3 people': 1, '4 people': 1, '6 people': 2, '12 people': 1 },
    nights: { '1 night': 1, '5 nights (stood there already)': 15, '7 nights': 1 },
    diet: { 'anything (stood there already)': 14, pescatarian: 1, vegetarian: 1, vegan: 1 },
    budget: { 'under $40': 1, '$40 to $59': 2, '$60 to $79': 1, '$80 to $99': 1, '$100 (stood there already)': 4, '$101 to $119': 2, '$120 to $139': 1, '$180 to $199': 1, '$200 or more': 2, 'the cheapest week': 2 }
  });
  assert.deepEqual(Object.keys(homes), ['homes', 'changed_none_of_the_four_answers_that_stood_there', 'people', 'nights', 'diet', 'budget']);
  assert.deepEqual(Object.keys(homes.people), ['1 person (stood there already)', '2 people', '3 people', '4 people', '6 people', '12 people'], 'by the number, not as words');
  assert.deepEqual(Object.keys(homes.budget), ['under $40', '$40 to $59', '$60 to $79', '$80 to $99', '$100 (stood there already)', '$101 to $119', '$120 to $139', '$180 to $199', '$200 or more', 'the cheapest week']);
});

test('the first week against the budget: in cents, a cent over is over; the earliest first week alone; no budget apart; the weeks over it by store and by people', async () => {
  const first = (total, budget, { chain = 'walmart', people = 2 } = {}) => ({ notes: [[at(4), setup({ people, budget })], [at(4, '12:05'), week('04', 'first', { total, budget, chain })]] });
  const people = {
    under: first(80.2, 100), exact: first(100, 100), 'a cent over': first(100.01, 100), '5 over': first(105, 100, { chain: 'aldi' }), '5.01 over': first(105.01, 100, { chain: 'aldi', people: 4 }),
    '15 over': first(75, 60, { chain: 'aldi', people: 4 }), '15.01 over': first(75.01, 60, { people: 10 }), 'floats': first(64.3, 59.3), 'no budget': first(44, null, { people: 4 }),
    'the earliest': { notes: [[at(4), setup({ budget: 50 })], [at(4, '12:05'), week('04', 'first', { total: 49, budget: 50 })], [at(9), week('11', 'first', { total: 90, budget: 50 })], [at(4, '12:06'), week('04', 'rebuild', { total: 70, budget: 50 })]] },
    'no first week': { notes: [[at(4), week('04', 'this', { total: 200 })]] },
    'over, and no setup came': { notes: [[at(4), week('04', 'first', { total: 101, chain: 'kroger' })]] }
  };
  assert.deepEqual((await readOf(people)).real_people.iphone.first_week, {
    first_weeks: 11, at_or_under_the_budget: 3, over_by_up_to_5_dollars: 4, over_by_5_to_15_dollars: 2, over_by_more_than_15_dollars: 1, with_no_budget: 1,
    over_by_store: { aldi: 3, walmart: 3, kroger: 1 },
    over_by_number_of_people: { '2 people': 3, '4 people': 2, '10 people': 1, unknown: 1 }
  });
});

test('reminders: the last answer of the people who had a plan, since the app asks nobody else', async () => {
  const people = {
    yes: { notes: [[at(4), free()], [at(5), reminders(true)]] },
    'no, then yes': { notes: [[at(4), paid()], [at(5), reminders(false)], [at(9), reminders(true)]] },
    'yes, then no': { notes: [[at(4), free()], [at(5), reminders(true)], [at(9), reminders(false)]] },
    never: { notes: [[at(4), free()]] },
    'no plan': { notes: [[at(4), open(true)], [at(5), reminders(true)]] }
  };
  assert.deepEqual((await readOf(people)).real_people.iphone.reminders, { people_with_a_plan: 4, allowed: 2, not_allowed: 1, never_answered: 1 });
});

test('came back: a later day in Dallas, with a plan by then and without; in the last 7 days; and of those who saw the plans and started nothing that day', async () => {
  const people = {
    // 11:59 pm and midnight in Dallas are two days; two opens on one day are one
    'the next day': { notes: [[at(4, '23:59'), open(true)], [at(5, '00:00'), open(false)]] },
    'the same day': { notes: [[at(4, '00:00'), open(true)], [at(4, '23:59'), open(false)]] },
    'with a plan': { notes: [[at(4), open(true)], [at(6), free()], [at(8), open(false)]] },
    'a plan on the last day it came': { notes: [[at(4), open(true)], [at(8), open(false)], [at(8, '13:00'), free()]] },
    'a plan it never came back to': { notes: [[at(4), open(true)], [at(5), open(false)], [at(5), paywall], [at(6), free()]] },
    'this week, new': { notes: [[at(30), open(true)]] },
    'this week, on the 7th day back': { notes: [[at(4), open(true)], [at(25, '00:00'), open(false)]] },
    'the day before it': { notes: [[at(4), open(true)], [at(24, '23:59'), open(false)]] },
    // saw the plans, and started nothing that day
    'gone': { notes: [[at(4), open(true)], [at(4, '12:05'), paywall]] },
    'came to look again': { notes: [[at(4), open(true)], [at(4, '12:05'), paywall], [at(6), open(false)], [at(6), paywall]] },
    'then started': { notes: [[at(4), open(true)], [at(4, '23:58'), paywall], [at(5, '00:01'), open(false)], [at(5, '00:02'), free()]] },
    'started that day': { notes: [[at(4), open(true)], [at(4, '12:05'), paywall], [at(4, '23:59'), free()], [at(6), open(false)]] },
    'had a plan before it': { notes: [[at(4), open(true)], [at(4, '12:05'), paid()], [at(6), open(false)], [at(6), paywall]] }
  };
  assert.deepEqual((await readOf(people)).real_people.iphone.came_back, {
    on_a_later_day: { people: 10, with_a_plan_by_then: 5, without: 5 },
    in_the_last_7_days: { people: 2, on_a_later_day_than_their_first: 1 },
    saw_the_plans_and_started_nothing_that_day: { people: 4, opened_on_a_later_day: 3, then_started: 2 }
  });
});

test('the plans sheet: who opened it, and yearly or monthly for each start; one free week a person, however often it was noted', async () => {
  const people = {
    a: { notes: [[at(4), plans], [at(4, '12:01'), plans], [at(5), free('yearly')], [at(12), paid('yearly')]] },
    b: { notes: [[at(4), plans], [at(5), free('monthly')], [at(12), paid('monthly')], [at(20), paid('yearly')]] },
    // 1.1.2 noted the free week again, as a code's
    c: { notes: [[at(4), free('yearly'), { version: '1.1.1' }], [at(6), code('yearly')]], version: OLD },
    d: { notes: [[at(4), plans]] },
    e: { notes: [[at(4), code('yearly')], [at(20), paid('monthly')]] }
  };
  const out = await readOf(people);
  assert.deepEqual(out.real_people.iphone.plans_sheet, { opened_by: 3, free_weeks: { yearly: 2, monthly: 1 }, codes: { yearly: 0, monthly: 0 }, paid: { yearly: 2, monthly: 1 } });
  assert.deepEqual(out.people_with_a_code.iphone.plans_sheet, { opened_by: 0, free_weeks: { yearly: 0, monthly: 0 }, codes: { yearly: 1, monthly: 0 }, paid: { yearly: 0, monthly: 1 } });
  assert.equal(out.app_ids.that_may_be_ours, 1, 'c, whose code an older version noted');
});

test('what was dropped: a line for each version, phone and appstore, the newest first, with the notes taken beside it; the days that lost any; dev builds apart; the days before it was counted in none', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const arrives = async (iso, label, says, notes) => {
    t.clock.set(iso);
    await sendOk(t.handler, batch(installId(label), notes.map((n) => note(...n, iso)), says));
  };
  const good = (n) => Array.from({ length: n }, (_, i) => ['list_tick', { week: `2027-01-${10 + i}` }]);
  await arrives('2027-01-01T05:59:00.000Z', 'the day before', { version: OLD }, [...good(3), ['made_up', {}]]);
  await arrives(at(1, '00:00'), 'the first day', { version: OLD }, good(2));
  await arrives(at(5), 'iPhone', { version: NEW, appstore: true }, good(4));
  await arrives(at(6), 'test iPhone', { version: NEW, appstore: false }, good(5));
  await arrives(at(8), 'test iPhone', { version: NEW, appstore: false }, good(1));
  await arrives(at(6), 'Android', { version: NEW, phone: 'android' }, [...good(2), ['heard', { where: 'nowhere' }], ['heard', { where: 'nobody' }], ['made_up', {}]]);
  await arrives(at(7), 'Android', { version: NEW, phone: 'android' }, [...good(1), ['open', { zip: 1 }]]);
  await arrives(at(6), 'simulator', { version: '1.3.0', build: 'dev', appstore: false }, [...good(1), ['new_note', {}]]);
  await arrives(at(6), 'ten', { version: '1.10.0' }, good(1));
  await arrives(at(6), 'none', { version: '' }, good(1));
  t.clock.set(at(7, '13:00'));
  await send(t.handler, batch(installId('Android'), 'no list', { version: NEW, phone: 'android' }));
  await send(t.handler, null, { raw: 'not json' });
  t.clock.set(at(9));
  const { dropped } = await readJson(t.handler);
  assert.deepEqual(dropped, {
    counted_since: '2027-01-01',
    builds: {
      '1.10.0, iPhone': { last_day: '2027-01-06', notes_taken: 1, notes_dropped: 0, batches_refused: 0 },
      '1.2.0, iPhone, a test build (appstore false)': { last_day: '2027-01-08', notes_taken: 6, notes_dropped: 0, batches_refused: 0 },
      '1.2.0, iPhone, from the App Store (appstore true)': { last_day: '2027-01-05', notes_taken: 4, notes_dropped: 0, batches_refused: 0 },
      '1.2.0, Android': {
        last_day: '2027-01-07', notes_taken: 3, notes_dropped: 4, batches_refused: 1,
        days: { '2027-01-06': { dropped: { 'value:heard:where': 2, 'name:made_up': 1 } }, '2027-01-07': { dropped: { 'prop:open:zip': 1 }, refused: { 'bad events': 1 } } }
      },
      '1.1.2, iPhone': { last_day: '2027-01-01', notes_taken: 2, notes_dropped: 0, batches_refused: 0 },
      'no version, iPhone': { last_day: '2027-01-06', notes_taken: 1, notes_dropped: 0, batches_refused: 0 },
      'no version, unknown phone, unknown build': { last_day: '2027-01-07', notes_taken: 0, notes_dropped: 0, batches_refused: 1, days: { '2027-01-07': { refused: { 'bad json': 1 } } } }
    },
    dev_builds: { '1.3.0, iPhone, a test build (appstore false)': { last_day: '2027-01-06', notes_taken: 1, notes_dropped: 1, batches_refused: 0, days: { '2027-01-06': { dropped: { 'name:new_note': 1 } } } } },
    reasons: dropped.reasons
  });
  assert.deepEqual(Object.keys(dropped.builds), [
    '1.10.0, iPhone', '1.2.0, iPhone, a test build (appstore false)', '1.2.0, iPhone, from the App Store (appstore true)', '1.2.0, Android', '1.1.2, iPhone', 'no version, iPhone', 'no version, unknown phone, unknown build'
  ]);
  assert.deepEqual(Object.keys(dropped.reasons), ['name', 'prop', 'missing', 'value', 'at', 'when', 'props', 'shape', 'cap', '?', 'refused']);
  for (const secret of ['nowhere', 'nobody', installId('Android')]) assert.ok(!JSON.stringify(dropped).includes(secret), secret);

  // read from the kept summaries, the same
  assert.deepEqual((await readJson(t.handler)).dropped, dropped);
});

test('a day of the read shows 20 names that aren\'t ours at most, the ones that came most, whatever the values of the day hold', async () => {
  const t = createBeaconTest({ env: { LAUNCH_AT } });
  const events = t.blobs.getStore({ name: 'app-events' });
  const letters = [...'abcdefghijklmnopqrstuvwx']; // 24 names, stored by sends that each found room for one
  for (const [i, c] of letters.entries()) {
    await events.setJSON(`2027-01-05/18/${String(i).padStart(16, '0')}-lost`, { day: '2027-01-05', build: 'release', version: i % 2 ? NEW : OLD, phone: 'iphone', dropped: { [`name:name_${c}`]: i < 4 ? 1 : 2, [`prop:open:name_${c}`]: 1, 'value:heard:where': 1 } });
  }
  t.clock.set(at(9));
  const { dropped } = await readJson(t.handler);
  const names = new Set();
  let other = 0;
  let all = 0;
  for (const line of Object.values(dropped.builds)) {
    for (const [key, n] of Object.entries(line.days['2027-01-05'].dropped)) {
      const [reason, a, b] = key.split(':');
      const name = reason === 'prop' ? b : a;
      if (name === '?') other += n; else if (name.startsWith('name_')) names.add(name);
      all += n;
    }
  }
  assert.equal(names.size, MOST_NAMES);
  assert.ok(!['name_a', 'name_b', 'name_c', 'name_d'].some((n) => names.has(n)), 'the four that came least are the line "?"');
  assert.deepEqual([other, all], [8, 24 * 3 + 20], 'none is lost');
  assert.equal(Object.values(dropped.builds).reduce((sum, line) => sum + line.notes_dropped, 0), 24 * 3 + 20);
});

test('an empty group is its count, and nothing else of the read changes with who is in it', async () => {
  const out = await readOf({ one: { notes: [[at(4), open(true)]] } });
  assert.deepEqual([out.real_people.android, out.people_with_a_code, out.ours, out.before_launch], [EMPTY, { iphone: EMPTY, android: EMPTY }, { iphone: EMPTY, android: EMPTY }, { iphone: EMPTY, android: EMPTY }]);
  assert.deepEqual(Object.keys(out.real_people.iphone), [
    'installs', 'rows', 'by_name', 'social_proof', 'funnel', 'by_day', 'installs_by_version', 'goals',
    'purchases', 'first_heard', 'homes', 'first_week', 'reminders', 'came_back', 'plans_sheet', 'leftovers', 'not_listed', 'shares'
  ]);
});

test('a list of ours that can\'t be read is an error, never a read that takes ours for real people', async () => {
  const t = await siteWith({ mine: { notes: [[at(4), open(true)]] } }, { marked: ['mine'] });
  let fails = 1;
  t.blobs.breaks = ({ store, op }) => store === 'app-ours' && op === 'list' && fails-- > 0;
  assert.deepEqual(installs(await readJson(t.handler)), { real_people: [0, 0], people_with_a_code: [0, 0], ours: [1, 0], before_launch: [0, 0] }, 'once more when it fails once');
  fails = 2;
  const res = await readApp(t.handler);
  assert.deepEqual([res.status, await res.json()], [500, { error: 'internal error' }]);
});
