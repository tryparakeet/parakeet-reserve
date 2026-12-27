// data/weeks.json, which scripts/weeks-pick.mjs writes and the free weeks are made from: each number is its list's length,
// each dinner may be shown and links to its own group, and each week keeps the rules of parakeet-app's docs/SITE-24 §2.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupsOnHome } from '../../scripts/weeks-groups.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const data = JSON.parse(read('data/weeks.json'));
const groups = groupsOnHome(read('public/index.html'));

const page = (slug) => data.pages.find((p) => p.slug === slug);
const weeks = data.pages.filter((p) => p.dinners);
const lent = page('lent');
const allDinners = data.pages.flatMap((p) => p.dinners ?? p.nights);
const allLists = [...weeks, ...lent.nights];
const foodsOf = (list) => list.list.flatMap((section) => section.foods);
/** What a vegan list holds none of, by the names the app gives its foods. */
const FROM_ANIMALS = /cheese|monterey jack|burrata|half and half|alfredo|pesto|ranch|(?<!coconut )milk|(?<!peanut )butter$|\beggs?\b|mayonnaise|cream|yogurt|honey|fish|\bcod\b|tuna|clams|oyster sauce|shrimp|salmon|tilapia/i;
/** How many of a week's dinners share each of what `of` gives. */
const most = (dinners, of) => Math.max(0, ...[...new Set(dinners.flatMap(of))].map((one) => dinners.filter((d) => of(d).includes(one)).length));

test('it says which commit of the app\'s repo it was made from', () => {
  assert.equal(data.made.from, 'tryparakeet/parakeet-app');
  assert.match(data.made.commit, /^[0-9a-f]{40}$/);
  assert.equal(data.people, 4);
});

test('it says how many dinners the version on the App Store has, three of them by name, which allergies it knows, and which commit that is, for /about', () => {
  assert.deepEqual(Object.keys(data.live), ['version', 'commit', 'dinners', 'some', 'allergies']);
  assert.match(data.live.version, /^\d+\.\d+\.\d+$/);
  assert.match(data.live.commit, /^[0-9a-f]{40}$/);
  assert.ok(Number.isInteger(data.live.dinners) && data.live.dinners > 0);
  assert.deepEqual(data.live.some, ['Chicken Fajitas', 'Skillet Lasagna', 'Spinach Quesadillas']);
  assert.deepEqual(data.live.allergies, ['dairy', 'eggs', 'gluten', 'peanuts', 'tree nuts', 'soy', 'sesame', 'shellfish', 'fish']);
});

test('the six pages: five weeks of seven dinners, and Lent\'s eight', () => {
  assert.deepEqual(data.pages.map((p) => p.slug), ['seven-dinners', 'no-meat', 'vegan', 'dinner-tonight', 'potatoes-usa', 'lent']);
  for (const week of weeks) assert.equal(week.dinners.length, 7, week.slug);
  assert.deepEqual(lent.nights.map((n) => n.date), ['2027-02-10', '2027-02-12', '2027-02-19', '2027-02-26', '2027-03-05', '2027-03-12', '2027-03-19', '2027-03-26']);
  // Ash Wednesday, then seven Fridays: 46 days before Easter, March 28, 2027, and the last one two days before it.
  assert.deepEqual(lent.nights.map((n) => new Date(`${n.date}T00:00:00Z`).getUTCDay()), [3, 5, 5, 5, 5, 5, 5, 5]);
  assert.equal((Date.parse('2027-03-28') - Date.parse(lent.nights[0].date)) / 864e5, 46);
});

test('each number is its list\'s length, and no food is on a list twice', () => {
  for (const list of allLists) {
    const names = foodsOf(list).map((food) => food.name);
    assert.equal(list.groceries, names.length, list.slug ?? list.name);
    assert.equal(new Set(names).size, names.length, list.slug ?? list.name);
    for (const food of foodsOf(list)) assert.ok(food.pack, `${food.name} has a pack`);
  }
});

// Nothing of a recipe but its name, its link, its time and how many it feeds: no amount and no step, so none can reach a page
// (the brief, §3).
test('a dinner and a food carry these fields and no others', () => {
  const dinner = ['name', 'url', 'group', 'time', 'feeds', 'servingsEach', 'minutes', 'slowCooker', 'base', 'meats', 'diet'];
  for (const week of weeks) for (const d of week.dinners) assert.deepEqual(Object.keys(d), dinner, d.name);
  for (const night of lent.nights) assert.deepEqual(Object.keys(night), ['date', ...dinner, 'groceries', 'list', 'mayHave'], night.name);
  for (const food of allLists.flatMap(foodsOf)) assert.deepEqual(Object.keys(food), ['name', 'pack', 'says'], food.name);
});

test('a food\'s note is the kind a recipe asks for, never an amount, and on a week\'s list it names the dinners that ask for it', () => {
  const KIND = '(?:\\d+(?:%| percent) )?[a-z][a-z ]*';   // "low sodium", "96% lean"
  for (const night of lent.nights) {
    for (const food of foodsOf(night)) if (food.says !== null) assert.match(food.says, new RegExp(`^The recipe asks for ${KIND}\\.$`), `${night.name}: ${food.name}`);
  }
  for (const week of weeks) {
    const names = week.dinners.map((d) => d.name).sort((a, b) => b.length - a.length);
    const theirs = `(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
    const inARow = `The recipes for (${theirs}(?:, ${theirs})*)(,?) and (${theirs}) ask`;
    const note = `(?:The ${theirs} recipe asks|${inARow}) for ${KIND}\\.`;
    for (const food of foodsOf(week)) {
      if (food.says === null) continue;
      assert.match(food.says, new RegExp(`^${note}(?: ${note})*$`), `${week.slug}: ${food.name}`);
      // "The recipes for Lentil Soup, and Red Beans and Rice ask for low sodium.": a comma before the last where a name has an "and" of its own.
      for (const [, others, comma, last] of food.says.matchAll(new RegExp(inARow, 'g'))) assert.equal(comma, `${others}, ${last}`.includes(' and ') ? ',' : '', `${week.slug}: ${food.says}`);
    }
  }
  assert.ok(weeks.flatMap(foodsOf).some((food) => food.says) && lent.nights.flatMap(foodsOf).some((food) => food.says));
});

// docs/SITE-27: the two weeks with Oodles of Noodles said "All-purpose flour" over a line that asked for whole wheat.
test('flour is whole wheat where the one dinner that uses it asks for that, and the row says it alone; every section goes from A to Z', () => {
  const flour = (list) => foodsOf(list).filter((food) => /flour$/.test(food.name));
  const noodles = weeks.filter((week) => week.dinners.some((d) => d.name === 'Oodles of Noodles'));
  assert.ok(noodles.length > 0);
  for (const week of noodles) assert.deepEqual(flour(week).map(({ name, says }) => [name, says]), [['Whole wheat flour', null]], week.slug);
  for (const list of allLists.filter((one) => !noodles.includes(one))) for (const { name, says } of flour(list)) assert.deepEqual([name, says], ['All-purpose flour', null], list.slug ?? list.name);
  for (const { section, foods } of allLists.flatMap((list) => list.list)) {
    const names = foods.map((food) => food.name.toLowerCase());
    assert.deepEqual(names, [...names].sort(), section);
  }
});

test('salt, pepper, spices and oil are listed apart, and nothing is in both places', () => {
  for (const list of allLists) {
    const counted = foodsOf(list).map((food) => food.name.toLowerCase());
    for (const name of counted) assert.doesNotMatch(name, /^(salt|black pepper|dried \w+|ground (cumin|nutmeg|cinnamon|cayenne pepper))$|\boil$/);
    for (const name of list.mayHave) assert.ok(!counted.includes(name.toLowerCase()), `${name} isn't counted too`);
  }
});

test('each dinner links to a page of the group named beside it, and that group is one the home names', () => {
  for (const dinner of allDinners) {
    const group = groups.find((g) => g.name === dinner.group);
    assert.ok(group, `${dinner.group} is under "Recipes from"`);
    assert.equal(new URL(dinner.url).protocol, 'https:');
    assert.equal(new URL(dinner.url).host, group.host, dinner.name);
    assert.ok(new URL(dinner.url).pathname.length > 1, `${dinner.name} links to its own page, not to the group's first`);
  }
  // One dinner, one page: no link that several dinners share, as a cookbook's would be.
  const pageOf = new Map(allDinners.map((d) => [d.name, d.url]));
  assert.equal(new Set(pageOf.values()).size, pageOf.size);
});

test('none of the dinners the brief leaves out: the National Pork Board\'s, and three more by name', () => {
  const names = allDinners.map((d) => d.name);
  assert.ok(!allDinners.some((d) => d.group === 'National Pork Board'));
  for (const out of ['Sweet Potato Taquitos', 'Black Bean and Plantain Bowls with Mango Pico', 'Italian Baked Beans']) assert.ok(!names.includes(out), out);
});

test('each week is a real one: no dish twice, two at most on one meat or one base, none over 75 minutes but in a slow cooker', () => {
  for (const { slug, dinners } of [...weeks, { slug: 'lent', dinners: lent.nights }]) {
    assert.equal(new Set(dinners.map((d) => d.name.toLowerCase())).size, dinners.length, `${slug}: no dish twice`);
    assert.ok(most(dinners, (d) => d.meats) <= 2, `${slug}: two at most on one kind of meat`);
    // Every dinner of Potatoes USA's is potatoes.
    if (slug !== 'potatoes-usa') assert.ok(most(dinners, (d) => (d.base === 'none' ? [] : [d.base])) <= 2, `${slug}: two at most on one base`);
    for (const d of dinners) assert.ok(d.minutes <= 75 || d.slowCooker, `${slug}: ${d.name} takes ${d.minutes} minutes`);
  }
});

test('each page holds only what its title says', () => {
  for (const d of page('no-meat').dinners) assert.ok(['vegetarian', 'vegan'].includes(d.diet), d.name);
  for (const d of page('vegan').dinners) assert.equal(d.diet, 'vegan', d.name);
  for (const d of lent.nights) assert.ok(['pescatarian', 'vegetarian', 'vegan'].includes(d.diet), d.name);
  for (const d of [...page('no-meat').dinners, ...page('vegan').dinners, ...lent.nights]) assert.deepEqual(d.meats, [], d.name);
  assert.ok(page('dinner-tonight').dinners.every((d) => d.group === 'Dinner Tonight, Texas A&M AgriLife'));
  assert.ok(page('potatoes-usa').dinners.every((d) => d.group === 'Potatoes USA'));
  for (const slug of ['no-meat', 'vegan', 'lent']) {
    const lists = slug === 'lent' ? lent.nights : [page(slug)];
    for (const food of lists.flatMap(foodsOf)) assert.doesNotMatch(food.name, /chicken|beef|pork|turkey|ham\b|sausage|bacon/i, slug);
  }
  for (const food of foodsOf(page('vegan'))) assert.doesNotMatch(food.name, FROM_ANIMALS);
});

// parakeet-app's docs/SITE-26.
test('Lent has no shrimp, fish on one date at most, and on Good Friday the shortest of its lists with no meat, fish, eggs or dairy', () => {
  for (const food of lent.nights.flatMap(foodsOf)) assert.doesNotMatch(food.name, /shrimp/i);
  assert.ok(lent.nights.filter((night) => night.diet === 'pescatarian').length <= 1);
  const goodFriday = lent.nights.at(-1);
  assert.equal(goodFriday.diet, 'vegan', goodFriday.name);
  for (const food of foodsOf(goodFriday)) assert.doesNotMatch(food.name, FROM_ANIMALS);
  for (const night of lent.nights.filter((one) => one.diet === 'vegan')) assert.ok(goodFriday.groceries <= night.groceries, night.name);
});

test('no two of Lent\'s dates in a row share a base', () => {
  lent.nights.slice(1).forEach((night, i) => {
    if (night.base !== 'none') assert.notEqual(night.base, lent.nights[i].base, night.date);
  });
});
