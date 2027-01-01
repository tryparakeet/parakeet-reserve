// The read against the one main had before SITE-30 (tests/previous/beacon-v4.mjs, summary version 4): the same made-up
// batches through both receivers, and the same stored rows read by both, give the same numbers where nothing was meant to
// change. What was meant to: `launch` is three groups now, the goals count the people with a plan, a group nobody is in is
// its count, the setup's pages stand in its order, and there are new parts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as before from '../previous/beacon-v4.mjs';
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

// Batches of every note main's receiver takes, from 90 installs over six weeks: [when it arrives, the batch]. Some are
// dev, some an Android phone's, some come twice, at once or days later, and some notes are late. `offers`: how a free time
// begins; a code is only ever noted by January's version or a later one, since an older one's reads another way now.
function madeUp(seed, offers = before.OFFERS) {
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
    trial_started: () => ({ plan: pick(before.PLAN_IDS), offer: pick(offers) }),
    subscribed: () => ({ plan: pick(before.PLAN_IDS) }),
    restored: () => ({ found: yes() }),
    notifications: () => ({ allowed: yes() }),
    not_listed: () => pick([{ screen: 'store', pick: pick(['ralphs', 'costco', 'lidl', 'other']), zip3: zip3() }, { screen: 'skip', pick: item() }, { screen: 'appliance', pick: 'grill' }]),
    shared: () => ({ what: pick(before.SHARED), done: pick([true, false, null]) })
  };
  assert.deepEqual(Object.keys(PROPS).sort(), Object.keys(before.NOTES).sort(), 'every note main takes');
  const names = Object.keys(PROPS);
  const sends = [];
  for (let i = 0; i < 90; i++) {
    const first = START + whole(0, 30 * 24) * HOUR;
    const phone = pick([undefined, 'iphone', 'android']);
    for (let b = 0, n = whole(1, 9); b < n; b++) {
      const at = first + b * whole(1, 5 * 24) * HOUR + whole(0, 59) * MINUTE;
      const notes = Array.from({ length: whole(1, 25) }, () => { const name = pick(names); return note(name, PROPS[name](), new Date(at - whole(0, 40 * 60) * MINUTE).toISOString()); });
      if (b === 0 && random() < 0.8) notes.push(note('open', { first: true }, new Date(at).toISOString()));
      const newer = notes.some((n) => n.name === 'trial_started' && n.props.offer === 'code');
      const body = batch(installId(`made-up-${seed}-${i}`), notes, { build: random() < 0.1 ? 'dev' : 'release', version: pick(newer ? ['1.2.0', '1.10.0'] : ['1.0.1', '1.1.1', '1.10.0', 'none of it']), phone });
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

// A group of either read, as far as both say the same: without the new parts, and without the goals that count other
// people now. The setup's pages by name, as main had them.
const NEW_PARTS = ['purchases', 'first_heard', 'homes', 'first_week', 'reminders', 'came_back', 'plans_sheet'];
const NEW_GOALS = ['price_typed_within_14_days', 'dinner_cooked_within_7_days', 'weeks_built_by_week'];
function shared(group) {
  if (!group.installs) return { installs: 0 };
  const g = structuredClone(group);
  for (const part of NEW_PARTS) delete g[part];
  for (const goal of NEW_GOALS) delete g.goals[goal];
  for (const cohort of Object.values(g.funnel)) {
    delete cohort.with_a_plan;
    cohort.onboarding_pages = Object.fromEntries(Object.entries(cohort.onboarding_pages).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  }
  return g;
}

// Groups added up, every count with its like: not the rates and the number of states, which don't add.
function added(groups) {
  const add = (a, b) => {
    if (typeof b === 'number') return Math.round(((a || 0) + b) * 100) / 100; // the dollars are in cents
    if (typeof b === 'string') return b;
    if (Array.isArray(b)) return b.map((x, i) => add(a && a[i], x));
    const out = { ...a };
    for (const [k, x] of Object.entries(b)) if (!/^rate/.test(k) && k !== 'count' && k !== 'day' && k !== 'week') out[k] = add(out[k], x);
    return out;
  };
  return groups.reduce((sum, g) => (g.installs ? add(sum, g) : sum), {});
}

// As text, so a key that moved is seen too.
const text = (out) => JSON.stringify(out, null, 1);

// Main's read and this one's, of the same rows.
function same(now, then, why) {
  assert.deepEqual([then.version, now.version], [4, live.SUMMARY_VERSION]);
  for (const [phone, main] of [['iphone', then], ['android', then.android]]) {
    assert.equal(text(shared(now.before_launch[phone])), text(shared(main.before_launch)), `${why}: before launch, ${phone}`);
    assert.deepEqual(added([now.real_people, now.people_with_a_code, now.ours].map((g) => shared(g[phone]))), added([shared(main.launch)]), `${why}: since launch, ${phone}`);
    // the goal's numbers are the same counts, of the groups they're of
    for (const [k, was] of [['reached_the_plans_screen', 'seen'], ['started_the_free_week', 'free_week_started'], ['paid', 'subscribed']]) {
      const both = [then, then.android].reduce((n, m) => n + m.launch.goals.paywall[was], 0);
      assert.equal(now.goal.real_people[k] + now.goal.people_with_a_code[k] + now.goal.ours[k], both, `${why}: ${k}`);
    }
  }
  assert.equal(text(now.dev), text(then.dev), `${why}: dev`);
}

test('the same batches through main\'s receiver and this one, stored either way: every number that was to stay is the same', async () => {
  for (const seed of [1, 2]) {
    const sends = madeUp(seed);
    const main = await receivedBy(before, sends);
    const then = await readBy(before, main);
    assert.ok([then, then.android].every((m) => m.launch.installs > 4 && m.before_launch.installs > 0) && then.dev.installs > 0, 'installs in every group');
    assert.ok(then.launch.social_proof.dinners_cooked > 0 && then.launch.goals.paywall.subscribed > 0 && then.launch.leftovers.items.expired > 0 && then.launch.shares.list.times > 0);
    const now = await readBy(live, main);
    assert.ok(now.real_people.iphone.installs > 0 && now.people_with_a_code.iphone.installs > 0, 'and real people beside those with a code');
    same(now, then, 'the batches main stored');
    same(await readBy(live, await receivedBy(live, sends)), then, 'the batches this one stored');
    await asOld(main.blobs, (n) => n % 2 === 0);
    same(await readBy(live, main), await readBy(before, main), 'half of them stored the old way, a row a note');
  }
});

test('with no code among them everybody since launch is a real person, and their numbers are main\'s launch, key by key in its order; weeks 1 to 8 are main\'s of the people with a plan', async () => {
  for (const seed of [5, 6]) {
    const sends = madeUp(seed, ['free_week']);
    const now = await readBy(live, await receivedBy(live, sends));
    const then = await readBy(before, await receivedBy(before, sends));
    assert.deepEqual([now.people_with_a_code, now.ours], [1, 2].map(() => ({ iphone: { installs: 0 }, android: { installs: 0 } })));
    assert.equal(text(shared(now.real_people.iphone)), text(shared(then.launch)));
    assert.equal(text(shared(now.real_people.android)), text(shared(then.android.launch)));

    const started = new Set(sends.filter(([, b]) => b.build === 'release' && b.events.some((n) => ['trial_started', 'subscribed'].includes(n.name))).map(([, b]) => b.install));
    const withAPlan = await readBy(before, await receivedBy(before, sends.filter(([, b]) => started.has(b.install))));
    assert.ok(started.size > 5 && withAPlan.launch.installs < then.launch.installs);
    assert.deepEqual(now.real_people.iphone.goals.weeks_built_by_week, withAPlan.launch.goals.weeks_built_by_week);
    assert.deepEqual(now.real_people.android.goals.weeks_built_by_week, withAPlan.android.launch.goals.weeks_built_by_week);
    for (const [cohort, stages] of Object.entries(now.real_people.iphone.funnel)) {
      const { opened, list_opened, dinner_cooked, second_week_built } = withAPlan.launch.funnel[cohort] || { opened: 0, list_opened: 0, dinner_cooked: 0, second_week_built: 0 };
      assert.deepEqual(stages.with_a_plan, { people: opened, list_opened, dinner_cooked, second_week_built }, cohort);
    }
  }
});

test('the summaries main kept are summed again from their rows, and the numbers stay', async () => {
  const main = await receivedBy(before, madeUp(4));
  const then = await readBy(before, main);
  const kept = Object.values(main.blobs.dump('app-summaries'));
  assert.ok(kept.length > 10 && kept.every((s) => s.v === 4));
  const t = createBeaconTest({ env: { LAUNCH_AT }, t0: NOW, blobs: main.blobs });
  same(await readJson(t.handler), then, 'over the summaries main kept');
  for (const [key, s] of Object.entries(main.blobs.dump('app-summaries'))) if (key.endsWith('/day')) assert.equal(s.v, live.SUMMARY_VERSION, key);
});

test('whatever order the rows and the days are summed in, and however often, the read is the same but for the rows it counts', async () => {
  for (const seed of [7, 8]) {
    // with January's notes and builds in it too
    const random = randomFrom(seed);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const extra = [
      ['buy_pressed', { plan: 'yearly' }], ['buy_stopped', { plan: 'yearly', how: 'cancelled' }], ['buy_stopped', { plan: 'monthly', how: 'failed' }], ['no_prices', {}],
      ['heard', { where: 'tiktok' }], ['heard', { where: 'reddit' }], ['trial_started', { plan: 'yearly', offer: 'code' }]
    ];
    const t = await receivedBy(live, madeUp(seed).map(([at, body]) => [at, {
      ...body, ...(random() < 0.3 ? { appstore: random() < 0.8 } : {}),
      events: [...body.events, ...Array.from({ length: 3 }, () => note(...pick(extra), new Date(at - Math.floor(random() * 600) * MINUTE).toISOString()))]
    }]));
    const rows = t.blobs.rows('app-events').flatMap(live.rowsOf);
    const sum = (list) => { const s = live.newSummary(); for (const r of list) live.addRow(s, r); return JSON.parse(JSON.stringify(s)); };
    const shuffled = (list) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    const read = (s) => live.finalizeRead(s, { launchAt: Date.parse(LAUNCH_AT), now: Date.parse(NOW), ours: new Set([installId(`made-up-${seed}-3`)]) });
    const whole = read(sum(rows));
    assert.ok(['real_people', 'people_with_a_code', 'ours'].every((g) => whole[g].iphone.installs + whole[g].android.installs > 2), 'everybody is there');
    const parts = (list) => { const out = []; const l = shuffled(list); while (l.length) out.push(sum(l.splice(0, 1 + Math.floor(random() * 60)))); return out; };
    for (let n = 0; n < 5; n++) assert.deepEqual(read(shuffled(parts(rows)).reduce(live.mergeSummary, live.newSummary())), whole);
    // the same rows twice: only the rows, the notes by name and what was taken count them again
    const twice = read([...parts(rows), ...parts(rows)].reduce(live.mergeSummary, live.newSummary()));
    const once = (out) => JSON.parse(JSON.stringify(out, (k, v) => (['rows', 'by_name', 'dropped'].includes(k) ? undefined : v)));
    assert.deepEqual(once(twice), once(whole));
  }
});
