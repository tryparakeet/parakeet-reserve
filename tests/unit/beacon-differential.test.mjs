// The read against the one main had before SITE-20 (tests/previous/beacon-v3.mjs, summary version 3): the same made-up
// batches through both receivers, and the same stored rows read by both, give the same numbers, in the same order; only
// the parts SITE-20 adds are new.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as before from '../previous/beacon-v3.mjs';
import * as live from '../../netlify/functions/beacon.mjs';
import { createBeaconTest, sendOk, readJson, batch, note, asOld, installId } from '../helpers/beacon.mjs';
import { MINUTE, HOUR, DAY } from '../helpers/http.mjs';

const LAUNCH_AT = '2026-11-02T00:00:00-06:00';
const START = Date.parse('2026-10-28T00:00:00.000Z'); // five days before LAUNCH_AT, so both groups have installs
const NOW = '2026-12-10T12:30:00.000Z';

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

// Batches of every note main's receiver takes, from 30 installs over six weeks: [when it arrives, the batch]. Some are
// dev, some come twice, at once or days later, and some notes are late.
function madeUp(seed) {
  const random = randomFrom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const whole = (least, most) => least + Math.floor(random() * (most - least + 1));
  const yes = () => random() < 0.5;
  const dinner = () => pick(['bean_chili', 'chicken_tacos', 'salmon_rice', 'veggie_wraps', 'quesadillas']);
  const item = () => pick(['black_beans', 'rice', 'cilantro', 'sour_cream']);
  const week = () => pick(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']);
  const chain = () => pick(before.CHAIN_IDS);
  const zip3 = () => pick(['752', '100', '606', '900', '200', '000', null]);
  const budget = () => pick([null, 60, 100]);
  const PROPS = {
    open: () => pick([{ first: true }, { first: false }, {}]),
    onboarding_page: () => ({ page: pick(['welcome', 'zip', 'store', 'budget']) }),
    onboarding_done: () => ({ chain: chain(), zip3: zip3(), people: whole(1, 6), nights: whole(1, 7), diet: pick(before.DIET_IDS), budget: budget() }),
    week_built: () => ({ week: week(), kind: pick(before.KINDS), nights: 5, total: whole(2000, 12000) / 100, budget: budget(), chain: chain(), zip3: zip3(), dinners: [dinner()] }),
    recipe_opened: () => ({ dinner: dinner(), week: week() }),
    see_dish: () => ({ dinner: dinner(), where: pick(before.WHERES) }),
    swap: () => ({ week: week(), night: pick(before.NIGHT_IDS), from: dinner(), to: dinner() }),
    thumb: () => ({ dinner: dinner(), mark: pick(before.MARKS) }),
    hide: () => ({ dinner: dinner(), on: yes() }),
    cooked: () => ({ dinner: dinner(), week: week(), night: pick(before.NIGHT_IDS), on: yes() }),
    list_opened: () => ({ week: week() }),
    list_tick: () => ({ week: week() }),
    price_typed: () => ({ item: item(), chain: chain() }),
    grocery_day: () => ({ week: week(), how: pick(before.HOWS), day: whole(-14, 6) }),
    kitchen_opened: () => ({ left: whole(0, 3) }),
    left_gone: () => ({ item: item(), week: week(), days_left: whole(0, 9), days_in: whole(0, 3) }),
    left_expired: () => ({ item: item(), week: week() }),
    paywall_seen: () => ({ from: 'home' }),
    plans_seen: () => ({ from: 'paywall' }),
    trial_started: () => ({ plan: pick(before.PLAN_IDS), offer: pick(before.OFFERS) }),
    subscribed: () => ({ plan: pick(before.PLAN_IDS) }),
    restored: () => ({ found: yes() }),
    notifications: () => ({ allowed: yes() }),
    not_listed: () => pick([{ screen: 'store', pick: pick(['ralphs', 'costco', 'lidl', 'other']), zip3: zip3() }, { screen: 'skip', pick: item() }, { screen: 'appliance', pick: 'grill' }])
  };
  assert.deepEqual(Object.keys(PROPS).sort(), Object.keys(before.NOTES).sort(), 'every note main takes');
  const names = Object.keys(PROPS);
  const sends = [];
  for (let i = 0; i < 30; i++) {
    const first = START + whole(0, 30 * 24) * HOUR;
    for (let b = 0, n = whole(1, 9); b < n; b++) {
      const at = first + b * whole(1, 5 * 24) * HOUR + whole(0, 59) * MINUTE;
      const notes = Array.from({ length: whole(1, 25) }, () => { const name = pick(names); return note(name, PROPS[name](), new Date(at - whole(0, 40 * 60) * MINUTE).toISOString()); });
      if (b === 0 && random() < 0.8) notes.push(note('open', { first: true }, new Date(at).toISOString()));
      const body = batch(installId(`made-up-${seed}-${i}`), notes, { build: random() < 0.1 ? 'dev' : 'release', version: pick(['1.0.1', '1.1.1', '1.10.0', 'none of it']) });
      sends.push([at, body]);
      if (random() < 0.2) sends.push([at + pick([MINUTE, 3 * DAY]), body]);
    }
  }
  return sends.filter(([at]) => at < Date.parse(NOW)).sort((x, y) => x[0] - y[0]);
}

async function receivedBy(module, sends) {
  const t = createBeaconTest({ env: { LAUNCH_AT }, create: module.createHandler });
  for (const [at, body] of sends) {
    t.clock.set(at);
    await sendOk(t.handler, body);
  }
  return t;
}

// What `module` reads from the rows in t's store, with no summary kept before.
async function readBy(module, t) {
  if (t.blobs.stores.has('app-summaries')) t.blobs.stores.get('app-summaries').clear();
  const out = await readJson(createBeaconTest({ env: { LAUNCH_AT }, t0: NOW, blobs: t.blobs, create: module.createHandler }).handler);
  assert.equal(out.partial, false);
  return out;
}

// The read as main gives it: SITE-20's parts taken out, each of them empty for rows that have none of it.
const NO_SHARES = { times: 0, done: 0, unknown: 0, installs: 0 };
function withoutNewParts(out) {
  const { version, ...rest } = structuredClone(out);
  assert.equal(version, live.SUMMARY_VERSION);
  for (const group of [rest.launch, rest.before_launch]) {
    assert.deepEqual(group.shares, { list: NO_SHARES, recipe: NO_SHARES });
    delete group.shares;
    assert.equal(Object.keys(group.goals.installs_by_chain).at(-1), 'lidl');
    assert.equal(group.goals.installs_by_chain.lidl, 0);
    delete group.goals.installs_by_chain.lidl;
  }
  // no batch here is an Android phone's, so its two groups are the read of no installs at all
  const none = live.numbers([], Date.parse(NOW));
  assert.deepEqual(rest.android, { launch: none, before_launch: none });
  assert.deepEqual([none.installs, none.rows], [0, 0]);
  delete rest.android;
  return { version: before.SUMMARY_VERSION, ...rest };
}

// As text, so a key that moved is seen too.
const text = (out) => JSON.stringify(out, null, 1);

test('the same batches through main\'s receiver and this one, stored either way: every number the same, but the new parts', async () => {
  for (const seed of [1, 2, 3]) {
    const sends = madeUp(seed);
    const main = await receivedBy(before, sends);
    const expected = await readBy(before, main);
    assert.ok(expected.launch.installs > 10 && expected.before_launch.installs > 0 && expected.dev.installs > 0, 'installs in every group');
    assert.ok(expected.launch.social_proof.dinners_cooked > 0 && expected.launch.goals.paywall.subscribed > 0 && expected.launch.leftovers.items.expired > 0);
    assert.equal(text(withoutNewParts(await readBy(live, main))), text(expected), 'the batches main stored');
    assert.equal(text(withoutNewParts(await readBy(live, await receivedBy(live, sends)))), text(expected), 'the batches this one stored');
    await asOld(main.blobs, (n) => n % 2 === 0);
    assert.equal(text(withoutNewParts(await readBy(live, main))), text(await readBy(before, main)), 'half of them stored the old way, a row a note');
    await asOld(main.blobs);
    assert.equal(text(withoutNewParts(await readBy(live, main))), text(expected), 'all of them the old way');
  }
});

test('the summaries main kept are summed again from their rows, and the numbers stay', async () => {
  const main = await receivedBy(before, madeUp(4));
  const expected = await readBy(before, main);
  const kept = Object.values(main.blobs.dump('app-summaries'));
  assert.ok(kept.length > 10 && kept.every((s) => s.v === 3));
  const t = createBeaconTest({ env: { LAUNCH_AT }, t0: NOW, blobs: main.blobs });
  assert.equal(text(withoutNewParts(await readJson(t.handler))), text(expected));
  for (const [key, s] of Object.entries(main.blobs.dump('app-summaries'))) if (key.endsWith('/day')) assert.equal(s.v, live.SUMMARY_VERSION, key);
});
