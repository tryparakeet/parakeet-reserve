// The free weeks as they ship (parakeet-app's docs/SITE-24-THE-FREE-WEEKS.md): public/weeks.html and public/weeks/*.html are
// what scripts/make-pages.mjs makes from data/weeks.json, word for word the brief's §4 around the data's names; each number
// is its list's length; each dinner's link belongs to the group beside it; and nothing §3 keeps off them is there.
// weeks-data.test.mjs holds the data file itself, seo.test.mjs what search engines read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { piecesOf } from '../../scripts/page-frame.mjs';
import { groupsOnHome } from '../../scripts/weeks-groups.mjs';
import { NOTED_HERE, NOT_SEEN_YET, weeksPages, weeksPictures } from '../../scripts/weeks-pages.mjs';

const at = (file) => new URL(`../../${file}`, import.meta.url);
const read = (file) => readFileSync(at(file), 'utf8');
const data = JSON.parse(read('data/weeks.json'));
const home = read('public/index.html');

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** What a person reads: no tags, one space between words. */
const textOf = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const mainOf = (html) => /<main>([\s\S]*?)<\/main>/.exec(html)[1];
const each = (re, s) => [...s.matchAll(re)].map((m) => m[1]);
/** Each list as its page shows it: the number over it and the names beside its boxes. */
const listsOf = (html) => each(/<h[23][^>]*>(\d+) groceries<\/h[23]>/g, html).map(Number);
const boxes = (html) => each(/<label class="food"><input type="checkbox"><span class="food-name">([^<]+)<\/span>/g, html);

const pages = data.pages.map((week) => ({ ...week, file: `public/weeks/${week.slug}.html`, html: read(`public/weeks/${week.slug}.html`) }));
const allWeeks = read('public/weeks.html');

test('the committed pages are what scripts/make-pages.mjs makes from data/weeks.json and the home, and there are no others', () => {
  const made = weeksPages(data, piecesOf(home));
  assert.deepEqual(Object.keys(made).sort(), ['weeks.html', ...readdirSync(at('public/weeks')).map((f) => `weeks/${f}`)].sort());
  for (const [name, html] of Object.entries(made)) assert.ok(read(`public/${name}`) === html, `public/${name}: run node scripts/make-pages.mjs again`);
});

// ——— The words ———

const THE_WORDS = {
  'seven-dinners': ({ N }) => [`Seven dinners on ${N} groceries.`, 'A week for four people. The dinners share what you buy, so the list stays short.'],
  'no-meat': ({ N }) => ['Seven dinners with no meat or fish.', `A week for four people, on ${N} groceries.`],
  vegan: ({ N }) => ['Seven vegan dinners.', `A week for four people, on ${N} groceries.`],
  lent: () => ['Dinners with no meat, for Ash Wednesday and the Fridays of Lent.', 'Some have fish or shrimp. Each has its own short list, for four people.'],
  'dinner-tonight': () => ['A week of dinners from Dinner Tonight, on one grocery list.', 'For four people. Every name opens the recipe on Dinner Tonight’s own site.'],
  'potatoes-usa': () => ['A week of dinners from Potatoes USA, on one grocery list.', 'For four people. Every name opens the recipe on Potatoes USA’s own site.'],
};
const LOOKED_THROUGH = {
  'seven-dinners': 'dinners', 'no-meat': 'dinners with no meat or fish', vegan: 'vegan dinners', lent: 'dinners with no meat',
  'dinner-tonight': 'dinners from Dinner Tonight', 'potatoes-usa': 'dinners from Potatoes USA',
};
const SHARE = { 'seven-dinners': 'a meat or a base like rice or pasta', 'dinner-tonight': 'a meat or a base like rice or pasta', 'potatoes-usa': 'a meat' };
const MADE_BY = 'Made by Parakeet, an iPhone app that plans dinners like these for your store and your budget, and adds up the total before you shop.';
const ANDROID = 'Email me when it’s on Android';
/** Ours, not the brief's: over a week's dinners. */
const IN_ORDER = 'Cook them in this order, starting the day you shop. The fresh food waits the least that way.';
const DATES = ['Ash Wednesday, February 10, 2027', 'Friday, February 12', 'Friday, February 19', 'Friday, February 26', 'Friday, March 5', 'Friday, March 12', 'Friday, March 19', 'Good Friday, March 26'];

/** By how many servings a recipe's page says it makes, and how many of them each person gets: what to make of it for four. */
const HOW_MUCH = {
  1: { 4: '', 6: 'It serves six. For four people, make two thirds.', 8: 'It serves eight. For four people, make half.' },
  2: { 6: 'It makes six servings. For two each, make a third more.', 8: 'It makes eight servings, so two each.', 9: 'It makes nine servings, so two each.' },
};
/** A line that says what to check besides, by the dinner's name. */
const SAYS_MORE = { 'Sheet Pan Roasted Turkey and Herbed Potatoes': 'It serves eight. For four people, make half, and check that the turkey reaches 165°F before you eat it.' };
const dinnerWords = (d) => [d.name, d.group, d.time, SAYS_MORE[d.name] ?? HOW_MUCH[d.servingsEach][d.feeds * d.servingsEach]].filter((words) => words !== '');
const foodWords = (f) => [f.name, f.pack, f.says].filter(Boolean);

test('each week, word for word: its title and sentence, its dinners, its list, what you may have, how it was counted, allergies, and the foot', () => {
  for (const week of pages) {
    const { slug, lookedThrough: M, groceries: N, nights } = week;
    const body = nights
      ? nights.flatMap((night, i) => [
        DATES[i], ...dinnerWords(night), `${night.groceries} groceries`, ...night.list.flatMap((s) => s.foods.flatMap(foodWords)),
        ...(night.mayHave.length > 0 ? ['You may have these', night.mayHave.join(', ')] : []),
      ])
      : ['Dinners', IN_ORDER, ...week.dinners.flatMap(dinnerWords), `${N} groceries`, ...week.list.flatMap((s) => [s.section, ...s.foods.flatMap(foodWords)]), 'You may have these', ...week.mayHave];
    assert.equal(textOf(mainOf(week.html)), [
      ...THE_WORDS[slug]({ N }),
      'Print Send this list',
      ...body,
      'How it was counted',
      `We looked through ${M} ${LOOKED_THROUGH[slug]} for the ${nights ? 'eight with the shortest lists' : 'seven with the shortest list'}.`,
      nights
        ? 'Salt, pepper, oil and spices aren’t on the lists. They’re named under each one, so you can see if you have them.'
        : `Salt, pepper, oil and spices aren’t in the ${N}. They’re listed under it, so you can see if you have them.`,
      // From here the words are ours, not the brief's.
      `No more than two dinners share ${SHARE[slug] ?? 'a base like rice or pasta'}.`,
      ...((nights ?? week.dinners).some((d) => /of cooking$/.test(d.time)) ? ['Where a time says “of cooking”, the recipe gives none, so we estimated it from its steps.'] : []),
      'Allergies',
      'Is somebody allergic? Read each recipe and each label yourself. This page can’t know your brands.',
      MADE_BY,
      ANDROID,
      'The recipes belong to the groups named beside them. None of them made this page, and being named here doesn’t mean a group endorses, recommends or approves of Parakeet.',
      `Made by Parakeet, an iPhone app. Every recipe is linked at tryparakeet.app/weeks/${slug}.`,
      'Scan for the recipes.',
    ].join(' '), slug);
  }
});

test('/weeks: its title and sentence, then the open weeks, a line each, by the titles and sentences their pages have', () => {
  const open = pages.filter((week) => !NOT_SEEN_YET.includes(week.slug));
  for (const slug of ['seven-dinners', 'no-meat', 'vegan', 'lent']) assert.ok(open.some((week) => week.slug === slug), slug);
  assert.equal(textOf(mainOf(allWeeks)), [
    'Free weeks of dinners, each on one grocery list.',
    'Real recipes from groups you may know, and one list for the whole week. Print it. There’s nothing to sign up for.',
    ...open.flatMap(({ slug, groceries: N }) => THE_WORDS[slug]({ N })).map((words) => words.replace(/ Every name opens .*/, '')),   // that part is for the week's own page
    MADE_BY,
    ANDROID,
  ].join(' '));
  assert.deepEqual(each(/<a href="(\/weeks\/[^"]+)">/g, mainOf(allWeeks)), open.map((week) => `/weeks/${week.slug}`));
});

test('Lent\'s "fish or shrimp" is true of its lists: every dinner there that isn\'t vegetarian buys one of them, and both are bought', () => {
  const foods = pages.find((week) => week.slug === 'lent').nights
    .filter((night) => !['vegetarian', 'vegan'].includes(night.diet))
    .map((night) => night.list.flatMap((s) => s.foods.map((f) => f.name)).filter((name) => /\b(tilapia|catfish|cod|salmon|tuna|shrimp)\b/i.test(name)));
  for (const names of foods) assert.equal(names.length, 1, `one of them in each: ${names.join(', ')}`);
  const shrimp = foods.flat().filter((name) => /shrimp/i.test(name)).length;
  assert.ok(shrimp > 0 && shrimp < foods.length, `${foods.flat().join(', ')}: fish and shrimp both`);
});

test('a dinner the pick keeps though the app adds a note to it: its line, held word for word above, ends with what to check', () => {
  assert.deepEqual(Object.keys(NOTED_HERE).sort(), Object.keys(SAYS_MORE).sort());
  for (const [name, check] of Object.entries(NOTED_HERE)) assert.ok(SAYS_MORE[name].endsWith(`, and ${check}.`), name);
});

test('a list stands in two halves, for paper: each food once and in its order, each section named once, over its first food', () => {
  for (const { slug, list, html } of pages.filter((week) => week.list)) {
    const halves = html.split('<div class="week-half">').slice(1);
    assert.equal(halves.length, 2, slug);
    const parts = halves.flatMap((half) => half.split('<section>').slice(1).map((part, i) => ({
      first: i === 0, name: /^\s*<h3 class="label">([^<]+)<\/h3>/.exec(part)?.[1], foods: boxes(part), goesOn: part.includes('<ul class="goes-on">'),
    })));
    assert.deepEqual(parts.flatMap((part) => part.foods), list.flatMap((section) => section.foods.map((food) => food.name.replace(/&/g, '&amp;'))), slug);
    assert.deepEqual(parts.map((part) => part.name).filter(Boolean), list.map((section) => section.section), slug);
    parts.forEach((part, i) => {
      assert.equal(part.goesOn, parts[i + 1]?.name === undefined && i + 1 < parts.length, `${slug}: ${part.name}'s list says when it goes on`);
      if (part.name === undefined || part.goesOn) assert.ok(part.foods.length > 1, `${slug}: no food of a parted section stands alone`);
      if (part.name === undefined) assert.ok(part.first && i > 0, `${slug}: only the second half's first list has no name`);
    });
  }
});

// ——— The numbers ———

test('every number on a page is the length of the list under it, a box beside each food', () => {
  for (const { slug, groceries, nights, html } of pages) {
    const tiles = nights ? mainOf(html).split('<section class="week-tile">').slice(1) : [html];
    assert.equal(tiles.length, nights?.length ?? 1, slug);
    tiles.forEach((tile, i) => {
      assert.deepEqual(listsOf(tile), [boxes(tile).length], `${slug}: the number over list ${i + 1}`);
      assert.equal(boxes(tile).length, nights ? nights[i].groceries : groceries, slug);
    });
    // Wherever else the number stands: the title, the sentence, the note on how it was counted, and what a search shows.
    const said = [...`${/<title>[^<]*<\/title>/.exec(html)[0]} ${/<meta name="description" content="[^"]*">/.exec(html)[0]} ${textOf(mainOf(html))}`.matchAll(/(?:on|in the) (\d+)(?: groceries|\.)/g)].map((m) => Number(m[1]));
    for (const n of said) assert.equal(n, boxes(html).length, slug);
    if (!nights) assert.ok(said.length >= (['dinner-tonight', 'potatoes-usa'].includes(slug) ? 1 : 3), slug);
  }
});

// ——— The links ———

test('every dinner\'s name opens a page of the group named beside it, in a new tab', () => {
  const groups = groupsOnHome(home);
  for (const { slug, dinners, nights, html } of pages) {
    const shown = [...html.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener">([^<]+)<\/a>\s*<p>([^<]+)<\/p>/g)].map(([, url, name, group]) => ({ url: decode(url), name: decode(name), group: decode(group) }));
    assert.deepEqual(shown.map((d) => d.name), (dinners ?? nights).map((d) => d.name), slug);
    for (const { url, name, group } of shown) assert.equal(new URL(url).host, groups.find((g) => g.name === group)?.host, `${slug}: ${name}`);
    assert.equal(each(/<a [^>]*href="(https?:[^"]+)"/g, mainOf(html)).length, shown.length + 1, `${slug}: no other link out but the App Store's`);
  }
});

// ——— The picture a link to each page shows (SITE-25 §2) ———

test('each page\'s picture: its title over the first of its list, in the site\'s colors, with no group\'s name; the same in words; and a changed list is a new picture', () => {
  const pictures = weeksPictures(data, piecesOf(home));
  const title = ({ slug, groceries: N }) => THE_WORDS[slug]({ N })[0].replace(/ from [^,]+,/, '');
  const open = pages.filter((week) => !['dinner-tonight', 'potatoes-usa'].includes(week.slug)).slice(0, 4).map(title);   // open or not, a group's week isn't on it
  const want = {
    '/weeks': ['Free weeks of dinners, each on one grocery list.', open, open.join(' ')],
    ...Object.fromEntries(pages.map((week) => {
      const foods = week.list?.flatMap((s) => s.foods.map((f) => f.name));
      return [`/weeks/${week.slug}`, [title(week), ...(foods
        ? [foods.slice(0, 6), `The list begins: ${foods.slice(0, 4).join(', ')} and ${foods[4]}.`]
        : [week.nights.slice(0, 4).map((night, i) => `${DATES[i]} ${night.name}`), week.nights.slice(0, 3).map((night, i) => `${DATES[i]}: ${night.name}.`).join(' ')])]];
    })),
  };
  assert.deepEqual(Object.keys(pictures).sort(), Object.keys(want).sort());
  const tokens = /:root \{[\s\S]*?\n\}/.exec(read('public/styles.css'))[0];
  for (const [address, [over, rows, said]] of Object.entries(want)) {
    const { file, alt, drawing } = pictures[address];
    const words = textOf(drawing.slice(drawing.indexOf('<div class="poster">')));
    assert.equal(words, `${over} ${rows.join(' ')}`, address);
    assert.equal(alt, `Parakeet. ${over} ${said}`, address);
    for (const { name } of groupsOnHome(home)) assert.ok(!`${words} ${alt}`.includes(name.split(',')[0]), `${address}: ${name}`);
    for (const color of drawing.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]+\)/gi)) assert.ok(tokens.includes(color), `${address}: ${color}`);
    assert.match(file, new RegExp(`^share-${address.split('/').pop()}-[0-9a-f]{8}\\.png$`));
  }
  const changed = structuredClone(data);
  changed.pages.find((week) => week.slug === 'vegan').list[0].foods[0].name = 'Fennel';
  const others = Object.entries(weeksPictures(changed, piecesOf(home))).filter(([address, { file }]) => file !== pictures[address].file);
  assert.deepEqual(others.map(([address]) => address), ['/weeks/vegan']);
});

// ——— What never stands on them ———

test('no price, no "$", no word about saving, no store\'s name, no "AI" and no picture but our icon and Apple\'s badge', () => {
  const stores = each(/<li class="chip">([^<]+)<\/li>/g, /<div class="first-stores">[\s\S]*?<\/ul>/.exec(home)[0]).map(decode);
  assert.equal(stores.length, 12);
  for (const [name, html] of [['weeks', allWeeks], ...pages.map((week) => [week.slug, week.html])]) {
    const text = `${textOf(/<head>[\s\S]*?<\/head>/.exec(html)[0].replace(/content="([^"]*)"/g, '>$1<'))} ${textOf(mainOf(html))}`.replaceAll(MADE_BY, ' ');
    assert.doesNotMatch(text, /[$¢€£]|\b(cents?|dollars?|bucks|prices?|priced|costs?|cheap\w*|afford\w*|budgets?|sav(e|es|ed|ing|ings)|deals?|sales?|coupons?|discounts?|bargains?|money|spend\w*|est\.)(?!\w)/i, name);
    assert.doesNotMatch(text, /\bA\.?I\b\.?|artificial intelligence/i, name);
    for (const store of stores) assert.doesNotMatch(text, new RegExp(`(?<![\\w-])${store.replace(/[’']/g, '[’\']')}(?![\\w-])`), `${name}: ${store}`);
    assert.deepEqual(each(/<img [^>]*\bsrc="([^"]+)"/g, html), ['/media/icon-v1-30.webp', '/download-on-the-app-store.svg'], name);
    assert.doesNotMatch(html, /<(video|picture|iframe|audio|object|embed)\b/i, name);
  }
});
