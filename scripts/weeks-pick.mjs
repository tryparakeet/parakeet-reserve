// Picks the free weeks' dinners, counts their groceries and writes data/weeks.json. scripts/make-pages.mjs makes the
// pages from that file, so nothing on them is typed by hand: no number, no dinner, no food.
//
//   node scripts/weeks-pick.mjs ../parakeet-app            the data of its branch january
//   node scripts/weeks-pick.mjs ../parakeet-app main       another branch's or commit's, January's update or later
//   node scripts/weeks-pick.mjs ../parakeet-app --live     only what /about says of the version on the App Store (LIVE,
//                                                          below): the weeks stay as they are
//   node scripts/weeks-pick.mjs ../parakeet-app --show     writes nothing: prints every line each dinner's page prints,
//                                                          then what the list buys, to shop it as a person would, and
//                                                          why each of the other dinners can't be picked
//
// It only reads the app's repo, and only the commit the data file names, never the files somebody is working on there.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appLoader } from './weeks-app.mjs';
import { groupsOnHome } from './weeks-groups.mjs';
import { asked, usesOf } from './weeks-kinds.mjs';
import { NOTED_HERE } from './weeks-pages.mjs';
import { fewestFoods, freshFirst, ordersOf } from './weeks-search.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PEOPLE = 4;
/**
 * The commit of the version on the App Store: /about says how many dinners it has, and which allergies it knows. When a
 * version with others goes live, put its commit here and run this again with --live.
 */
const LIVE = '3ec94efde72aa50614869280b625719b5555aeec';
/** Three of its dinners, for /about to name (docs/SITE-27). A version without one of them stops the script. */
const SOME = ['Chicken Fajitas', 'Skillet Lasagna', 'Spinach Quesadillas'];

// ——— Which dinners may be picked ———————————————————————————————————————————————————————————————————————————————————————

/** What the brief leaves out (§2): one group's dinners, and three more by name. */
const NOT_THEIRS = ['National Pork Board'];
const NOT_THESE = ['Sweet Potato Taquitos', 'Black Bean and Plantain Bowls with Mango Pico', 'Italian Baked Beans'];
const MOST_MINUTES = 75;
/**
 * A sentence the app adds to a step, mostly to keep somebody safe: "eggs are safe once the white and the yolk are both firm".
 * A dinner with one is out, unless its line on our page says it too (NOTED_HERE).
 */
const OUR_NOTE = /\(Parakeet.s note:/;

/**
 * What a page doesn't count, and lists apart as "You may already have these": salt, pepper, dried spices in a jar, and oil. A
 * packet of seasoning is bought for one dinner, and vinegar isn't oil, so those count.
 */
const mayHave = (food) =>
  (food.pantryGroup === 'spices' && !/packet$/.test(food.pack.label)) || (food.pantryGroup === 'oils' && /\boil$/i.test(food.name));

/** How a page writes the seasoning it gives no amount of, beside each one's own name, and the words around it: "Kosher or fine sea salt, to taste". */
const SEASONINGS = ['salt', 'pepper', 'cooking spray', 'spray', 'cayenne', 'red pepper', 'red pepper flakes'];
const AROUND_THEM = [
  'a and as c cracked dash drippings fine for free freshly fresh gluten ground kosher large needed non nonstick of',
  'optional or pan pinch sea stick taste teaspoon to toasted tsp vegetable water',
].join(' ').split(' ');
/** The foods a step can name that the page's own ingredients don't have: "Serve over steamed rice." */
const IN_STEPS = [
  'avocados?', 'basil', 'beef (?:broth|stock)', 'bread(?! ?crumbs)', 'cheese', 'chicken (?:broth|stock)', 'chips', 'cilantro',
  'cornbread', 'crackers', 'green onions?', 'guacamole', 'hot sauce', 'ketchup', 'lemons?', 'lettuce', 'limes?', 'mushrooms?',
  'mustard', 'olives', 'parsley', 'polenta', 'rice', 'rolls', 'salsa', 'sour cream', 'sugar', 'swiss chard', 'thyme',
  'tomato(es)?', 'vegetable (?:broth|stock)', 'wine',
];

const has = (text, food) => new RegExp(`\\b(${food})\\b`, 'i').test(text);
const stepsOf = (recipe) => recipe.phases.flatMap((phase) => phase.steps);
/** How many servings of its page's a recipe makes. The app may give each person two, so eight of them feed four. */
const servingsOf = (recipe) => recipe.servings * (recipe.servingsPerDinner ?? 1);

// ——— The pages —————————————————————————————————————————————————————————————————————————————————————————————————————————

const isGroup = (name) => (dinner) => dinner.group.startsWith(name);
const WEEKS = [
  { slug: 'seven-dinners', from: () => true },
  { slug: 'no-meat', from: ({ recipe }) => ['vegetarian', 'vegan'].includes(recipe.diet) },
  { slug: 'vegan', from: ({ recipe }) => recipe.diet === 'vegan' },
  { slug: 'dinner-tonight', from: isGroup('Dinner Tonight') },
  // Every dinner of theirs is potatoes, so two at most on one base can't hold.
  { slug: 'potatoes-usa', from: isGroup('Potatoes USA'), anyBase: true },
];
/** Ash Wednesday 2027, and each Friday from the one after it to Good Friday. */
const LENT = ['2027-02-10', '2027-02-12', '2027-02-19', '2027-02-26', '2027-03-05', '2027-03-12', '2027-03-19', '2027-03-26'];
/** Fish may be in these. The app's data holds every other diet to no meat, broth included. */
const NO_MEAT = ({ recipe }) => recipe.diet !== 'anything';

// ——— Reading the app ———————————————————————————————————————————————————————————————————————————————————————————————————

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 1 << 29 });

/** The commit a branch of the app's repo is at: the one on GitHub, when this copy of it has that. */
function commitOf(repo, ref) {
  for (const name of [`origin/${ref}`, ref]) {
    try {
      return git(repo, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`).toString().trim();
    } catch { /* the next name */ }
  }
  throw new Error(`${repo} has no branch or commit ${ref}. Fetch it first.`);
}

const STRING = '"(?:[^"\\\\]|\\\\.)*"';

/**
 * What a dinner's own page prints, from the app's notes on it: the lines the app buys, the ones it leaves out for having no
 * amount or being optional, the foods only the page's steps use, which the app adds, the steps in the page's own words,
 * where the app shows others ("chicken broth" in a step, on a page whose list has vegetable broth), and its number of
 * servings, where the app counts another.
 */
function printedOn(recipe, notes) {
  const servings = /^servings_note = "the page says (\d+), but /m.exec(notes);
  const printed = { lines: [], leftOut: [], fromSteps: [], steps: stepsOf(recipe), servings: servings ? Number(servings[1]) : servingsOf(recipe) };
  const parts = notes.split(/^(\[\[?[\w.]+\]\]?)$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const line = new RegExp(`^line = (${STRING})$`, 'm').exec(parts[i + 1]);
    if (line && parts[i] === '[[lines]]') printed.lines.push(JSON.parse(line[1]));
    // The page's second line of a food the app has once: garlic for the potatoes, then for the shrimp.
    const also = /^also = (\[[^\]]*\])/m.exec(parts[i + 1]);
    if (also) printed.lines.push(...JSON.parse(also[1].replace(/,\s*\]$/, ']')));
    if (line && parts[i] === '[[out]]') printed.leftOut.push(JSON.parse(line[1]));
    const item = !line && parts[i] === '[[lines]]' && /^item = "(\w+)"$/m.exec(parts[i + 1]);
    if (item) printed.fromSteps.push(item[1].replaceAll('_', ' '));
    if (parts[i] !== '[[phases]]') continue;
    for (const [, shown, own] of parts[i + 1].matchAll(new RegExp(`\\{ shown = (${STRING}), page = (${STRING})`, 'g'))) {
      const step = printed.steps.indexOf(JSON.parse(shown));
      if (step < 0) throw new Error(`${recipe.title}: the app has no step ${shown}`);
      printed.steps[step] = JSON.parse(own);
    }
  }
  return printed;
}

async function readApp(folder) {
  const load = appLoader(folder);
  const json = (name) => JSON.parse(readFileSync(path.join(folder, 'src', 'data', name), 'utf8'));
  const recipes = json('recipes.json');
  const ingredients = json('ingredients.json');
  const foods = new Map(ingredients.map((food) => [food.id, food]));
  const { buildList } = await load('engine/list.ts');
  const { dishOf, keptForLast } = await load('engine/kinder.ts');
  const { storingRows } = await load('engine/data.ts');
  const { keepingDays, needsSomeLate, usesAsShown } = await load('engine/storing.ts');
  const { listSections, packWords } = await load('state/listWords.ts');
  const { minutesWords } = await load('state/homeWords.ts');
  const { foodInSentence } = await load('state/foodWords.ts');
  const { nightsFrom } = await load('state/setupModel.ts');

  // With no prices, every food comes in its usual pack, whichever store is asked for.
  const noPrices = { recipes, ingredients, prices: [], notCarried: [], notFound: [], storing: json('storing.json') };
  const keeping = storingRows(noPrices);
  const nights = (week) => week.map((recipe, i) => ({ night: nightsFrom()[i], recipe, servings: PEOPLE }));
  const lines = (week) => buildList(nights(week), noPrices, 'walmart', new Map(), new Set()).lines;
  const notes = (recipe) => readFileSync(path.join(folder, 'research', 'data-01', 'dinners', `${recipe.id}.toml`), 'utf8');

  /** The foods of a week, with how long the app says each keeps, as freshFirst asks for them. */
  const spoiling = (week) => {
    const uses = nights(week).map((night) => new Map(usesAsShown(night, foods)));
    return lines(week).flatMap(({ ingredientId, section, packs, pack }) => {
      const row = keeping.get(ingredientId);
      if (!row) return [];
      const daysLate = (days) => {
        const used = week.flatMap((_, i) => (uses[i].has(ingredientId) ? [{ day: days[i], amount: uses[i].get(ingredientId) }] : []));
        if (!needsSomeLate(used, packs, pack.size, row)) return 0;
        return row.from === 'opened' ? 1 : Math.max(...used.map(({ day }) => day)) - keepingDays(row);
      };
      return [{ isMeat: section === 'Meat', isOpened: row.from === 'opened', daysLate }];
    });
  };

  return {
    recipes, foods, dishOf, listSections, packWords, minutesWords, foodInSentence, lines, spoiling,
    isLast: keptForLast({ allergies: [] }, new Map(), recipes),
    printed: new Map(recipes.map((recipe) => [recipe.id, printedOn(recipe, notes(recipe))])),
  };
}

// ——— The rules —————————————————————————————————————————————————————————————————————————————————————————————————————————

const foodsOf = (recipe, app) => recipe.ingredients.map((line) => app.foods.get(line.ingredientId));
const namesOf = (foods) => foods.flatMap((food) => [food.name, food.words.one, food.words.many]);

/**
 * What a dinner's page names that its list doesn't, to buy or to have. Only a dinner with none may be picked: every
 * ingredient its page prints is then on the list, and nobody gets home to find one missing.
 */
function missingFrom(recipe, app) {
  const { lines, leftOut, steps } = app.printed.get(recipe.id);
  const known = [...SEASONINGS, ...namesOf([...app.foods.values()].filter(mayHave))].sort((a, b) => b.length - a.length);
  // A line with no amount, or an optional one, that names more than salt, pepper, spices and oil.
  const more = leftOut.filter((line) => {
    const rest = known.reduce((text, words) => text.replace(new RegExp(`\\b${words}\\b`, 'gi'), ' '), line);
    return rest.toLowerCase().split(/[^a-z]+/).some((word) => word && !AROUND_THEM.includes(word));
  });
  // A food the list buys instead of the page's: "in place of white kidney beans".
  const instead = recipe.ingredients.map((line) => line.note ?? '').filter((note) => note.startsWith('in place of '));
  const named = [recipe.title, ...lines, ...namesOf(foodsOf(recipe, app))].join(' ');
  return [...more, ...instead, ...IN_STEPS.filter((food) => has(steps.join(' '), food) && !has(named, food))];
}

/** Every dinner of a group the home names, and for one that can't be picked, why. */
function dinnersOf(app, groups) {
  const sharing = new Map();
  for (const { source } of app.recipes) sharing.set(source.url, (sharing.get(source.url) ?? 0) + 1);
  return app.recipes.flatMap((recipe) => {
    const { url, name } = recipe.source;
    const group = url && groups.find((g) => g.host === new URL(url).host);
    if (url && !group) return [];
    const missing = missingFrom(recipe, app);
    const { servings } = app.printed.get(recipe.id);
    const not = !url ? `${name} has no link in the app's data`
      : NOT_THEIRS.includes(group.name) || NOT_THESE.includes(recipe.title) ? 'the brief leaves it out'
      : sharing.get(url) > 1 ? 'its link opens a whole cookbook'
      : recipe.minutes > MOST_MINUTES && !recipe.appliances.includes('slow_cooker') ? `${recipe.minutes} minutes`
      : app.isLast(recipe) ? 'on gluten-free pasta, which the app keeps for last'
      : OUR_NOTE.test(stepsOf(recipe).join(' ')) && !(recipe.title in NOTED_HERE) ? 'the app adds a note to its steps, and the page its link opens has none'
      : !recipe.minutesFromSteps && recipe.ingredients.some((line) => line.cookFirst) ? `its page's time leaves out a food to cook first, so it says less than the app's ${recipe.minutes} minutes`
      : servings !== servingsOf(recipe) ? `its page says ${servings} servings, and the app counts ${servingsOf(recipe)}`
      : missing.length > 0 ? `its page also names: ${missing.join('; ')}`
      : null;
    return [{ id: recipe.id, recipe, group: group?.name, not }];
  });
}

const counted = (lines) => lines.filter((line) => !mayHave(line.ingredient));
/** The parts of packs a list leaves over, added up: half a bag of rice and a quarter of a bunch of kale are 0.75. */
const leftOver = (lines) => counted(lines).reduce((sum, line) => sum + line.leftover / line.pack.size, 0);

const meatsOf = (recipe, app) => [...new Set(foodsOf(recipe, app).filter((food) => food.section === 'Meat' && food.meat).map((food) => food.kind))];

/** What a dinner counts toward, and how many of a week's dinners may share it: its dish one, its base and each kind of meat two. */
function limitsOf(recipe, app, anyBase = false) {
  const limits = [[`dish ${app.dishOf(recipe)}`, 1], ...meatsOf(recipe, app).map((meat) => [`meat ${meat}`, 2])];
  return anyBase || recipe.base === 'none' ? limits : [...limits, [`base ${recipe.base}`, 2]];
}

/** Of the sets with the fewest foods, the one that leaves the least over, then the first by name, so the same data always gives the same one. */
function best(sets, over) {
  const scored = sets.map((set) => ({ set, over: over(set), names: set.map((d) => d.id).sort().join(' ') }));
  scored.sort((a, b) => (Math.abs(a.over - b.over) > 1e-9 ? a.over - b.over : a.names < b.names ? -1 : 1));
  return scored[0];
}

/** Quick ones first. */
const byMinutes = (a, b) => a.recipe.minutes - b.recipe.minutes || (a.recipe.title < b.recipe.title ? -1 : 1);

/** A week's dinners in the order to cook them, so the fresh food waits the least; quick ones first where that's all the same. */
function inOrder(week, app) {
  const quickFirst = [...week].sort(byMinutes);
  return freshFirst(quickFirst.length, app.spoiling(quickFirst.map((d) => d.recipe))).map((i) => quickFirst[i]);
}

// ——— What a page is made from —————————————————————————————————————————————————————————————————————————————————————————

/**
 * A dinner as a page names it, with how many people its recipe feeds and how many of its servings the app gives each of them,
 * then what the tests hold the rules to. A page that gives no time has only its steps' minutes, which the app calls cooking.
 */
function dinnerWords({ recipe, group }, app) {
  return {
    name: recipe.title,
    url: recipe.source.url,
    group,
    time: `${app.minutesWords(recipe.minutes)}${recipe.minutesFromSteps ? ' of cooking' : ''}`,
    feeds: recipe.servings,
    servingsEach: recipe.servingsPerDinner ?? 1,
    minutes: recipe.minutes,
    slowCooker: recipe.appliances.includes('slow_cooker'),
    base: recipe.base,
    meats: meatsOf(recipe, app),
    diet: recipe.diet,
  };
}

/** A section's foods by name without its case, as the app has them: a row with another name than the app's goes by its own. */
const byName = (a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);

/** A food's name on these recipes' list, and the kind to look for. */
const asPrinted = (line, recipes) => asked(line.name, usesOf(line.ingredientId, recipes));

/** The list a page prints: the app's sections and words, whole packs, and apart from them what the number doesn't count. */
function listWords(recipes, app) {
  const lines = app.lines(recipes);
  const have = new Set(lines.filter((line) => mayHave(line.ingredient)).map((line) => line.name));
  // The app's list has none of the ones a page gives no amount of ("Salt and pepper, to taste").
  for (const recipe of recipes) {
    const { leftOut, steps } = app.printed.get(recipe.id);
    if (has(leftOut.join(' '), 'salt')) have.add('Salt');
    if (has(leftOut.join(' '), 'pepper')) have.add('Black pepper');
    if (has([...leftOut, ...steps].join(' '), 'spray|sprayed with oil')) have.add('Cooking spray');
  }
  const words = (line) => {
    const { name, says } = asPrinted(line, recipes);
    return { name, pack: app.packWords(line), says };
  };
  // One dinner's few stand in a line, so all but the first go as they do in a sentence: "Black pepper, olive oil, salt".
  const inLine = (name) => {
    const food = [...app.foods.values()].find((one) => one.name === name);
    return food ? app.foodInSentence(food) : name.toLowerCase();
  };
  return {
    groceries: counted(lines).length,
    list: app.listSections(counted(lines)).map((group) => ({ section: group.section, foods: group.lines.map(words).sort(byName) })),
    mayHave: [...have].sort((a, b) => (a < b ? -1 : 1)).map((name, i) => (recipes.length === 1 && i > 0 ? inLine(name) : name)),
  };
}

/** Seven dinners on one list: the fewest foods for a week that keeps the rules. */
function weekPage({ slug, from, anyBase }, dinners, app) {
  const pool = dinners.filter(from);
  const foods = (recipe) => [...new Set(foodsOf(recipe, app).filter((food) => !mayHave(food)).map((food) => food.id))];
  const { sets } = fewestFoods(pool.map((d) => ({ ...d, foods: foods(d.recipe), limits: limitsOf(d.recipe, app, anyBase) })), 7);
  const { set, over } = best(sets, (dinnersOfSet) => leftOver(app.lines(dinnersOfSet.map((d) => d.recipe))));
  const week = inOrder(set, app);
  const recipes = week.map((d) => d.recipe);
  return { slug, lookedThrough: pool.length, ...listWords(recipes, app), dinners: week.map((d) => dinnerWords(d, app)), search: { recipes, over, sets: sets.length } };
}

/**
 * Eight dinners for eight dates, each with a list of its own: the eight shortest that keep the same rules, with no shrimp, and
 * fish on one date at most. Good Friday gets the plainest of them (parakeet-app's docs/SITE-26).
 */
function lentPage(dinners, app) {
  const pool = dinners.filter(NO_MEAT).filter(({ recipe }) => !foodsOf(recipe, app).some((food) => /shrimp/i.test(food.name)));
  const ownList = (recipe) => counted(app.lines([recipe]));
  const limits = (recipe) => [...limitsOf(recipe, app), ...(recipe.diet === 'pescatarian' ? [['fish', 1]] : [])];
  // Each food goes by its dinner's name too, so no two dinners share one, and the search keeps the eight lists' sum low.
  const { sets } = fewestFoods(pool.map((d) => ({ ...d, foods: ownList(d.recipe).map((line) => `${d.id} ${line.ingredientId}`), limits: limits(d.recipe) })), LENT.length);
  if (sets.length === 0) throw new Error('No eight dinners keep Lent\'s rules: no meat or shrimp, fish on one date at most, and two at most on one base.');
  const { set, over } = best(sets, (dinnersOfSet) => dinnersOfSet.reduce((sum, d) => sum + leftOver(app.lines([d.recipe])), 0));
  const left = [...set].sort((a, b) => a.foods.length - b.foods.length || byMinutes(a, b));
  // The plainest is the shortest list with no fish, eggs or dairy either.
  const plainest = left.findIndex(({ recipe }) => recipe.diet === 'vegan');
  if (plainest < 0) throw new Error('Each of Lent\'s eight has fish, eggs or dairy, so none is plain enough for Good Friday.');
  const goodFriday = left.splice(plainest, 1);
  // Before it the shortest list comes first, but not the same base on two dates in a row, Good Friday's own among them. Two at
  // most share a base, so there's always such an order.
  const apart = (order) => order.every(({ recipe }, i) => recipe.base === 'none' || recipe.base !== order[i + 1]?.recipe.base);
  const order = [...ordersOf(left)].map((before) => [...before, ...goodFriday]).find(apart);
  const nights = order.map((d, i) => ({ date: LENT[i], ...dinnerWords(d, app), ...listWords([d.recipe], app) }));
  return { slug: 'lent', lookedThrough: pool.length, nights, search: { recipes: order.map((d) => d.recipe), over, sets: sets.length } };
}

// ——— Run it ———————————————————————————————————————————————————————————————————————————————————————————————————————————

/** Every line each dinner's page prints, then what its list buys, and how much of that the dinners use. */
function show({ slug, lookedThrough, search, ...page }, app) {
  const groceries = page.groceries ?? page.nights.map((night) => night.groceries).join(', ');
  console.log(`\n\n━━ ${slug}: ${groceries} groceries, from ${lookedThrough} dinners. Sets as short: ${search.sets}. Packs left over: ${search.over.toFixed(2)}.`);
  for (const recipes of page.nights ? search.recipes.map((recipe) => [recipe]) : [search.recipes]) {
    for (const recipe of recipes) {
      const { lines, leftOut, fromSteps } = app.printed.get(recipe.id);
      const each = recipe.servingsPerDinner ? `, ${recipe.servingsPerDinner} servings a person` : '';
      console.log(`\n  ${recipe.title} (serves ${recipe.servings}${each}) ${recipe.source.url}`);
      for (const line of [...lines, ...fromSteps.map((food) => `${food} (only in its steps)`), ...leftOut.map((words) => `${words} (no amount to buy)`)]) console.log(`      ${line}`);
    }
    console.log('\n  The list:');
    for (const line of app.lines(recipes)) {
      const [used, bought] = [line.amount, line.packs * line.pack.size].map((amount) => Number(amount.toFixed(2)));
      console.log(`      ${mayHave(line.ingredient) ? '(may have) ' : ''}${asPrinted(line, recipes).name}: ${app.packWords(line)}. Uses ${used} of ${bought} ${line.ingredient.unit}`);
    }
  }
}

/** The version people have today: its number of dinners, three of them by name, and the allergies it can leave out, by its own names. */
function liveVersion(repo) {
  const file = (name) => git(repo, 'show', `${LIVE}:${name}`).toString();
  const allergens = /^export const ALLERGENS = \[([^\]]*)\]/m.exec(file('src/state/setupModel.ts'))[1];
  const titles = JSON.parse(file('src/data/recipes.json')).map((recipe) => recipe.title);
  const gone = SOME.filter((name) => !titles.includes(name));
  if (gone.length > 0) throw new Error(`The live version has no ${gone.join(' and no ')}, which /about names. Pick others in SOME.`);
  return {
    version: JSON.parse(file('app.json')).expo.version,
    commit: LIVE,
    dinners: titles.length,
    some: SOME,
    allergies: [...allergens.matchAll(/name: '([^']+)'/g)].map(([, name]) => name.toLowerCase()),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const [repo, ref = 'january'] = args.filter((arg) => !arg.startsWith('--'));
  if (!repo) throw new Error('Say where the app\'s repo is: node scripts/weeks-pick.mjs ../parakeet-app');
  const file = path.join(ROOT, 'data', 'weeks.json');
  const write = (data) => {
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`The app has ${data.live.dinners} dinners in ${data.live.version}, the live version.`);
  };
  if (args.includes('--live')) return write({ ...JSON.parse(readFileSync(file, 'utf8')), live: liveVersion(repo) });
  const commit = commitOf(repo, ref);
  const folder = mkdtempSync(path.join(tmpdir(), 'weeks-'));
  try {
    execFileSync('tar', ['-x', '-C', folder], { input: git(repo, 'archive', '--format=tar', commit, 'src', 'research/data-01/dinners') });
    const app = await readApp(folder);
    const all = dinnersOf(app, groupsOnHome(readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8')));
    const dinners = all.filter((dinner) => dinner.not === null);
    const pages = [...WEEKS.map((week) => weekPage(week, dinners, app)), lentPage(dinners, app)];
    if (args.includes('--show')) {
      for (const page of pages) show(page, app);
      console.log(`\n\n━━ ${all.length - dinners.length} of these groups' ${all.length} dinners can't be picked:`);
      for (const dinner of all.filter((d) => d.not !== null)) console.log(`  ${dinner.recipe.title}: ${dinner.not}`);
      return;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    const made = { by: 'scripts/weeks-pick.mjs', from: 'tryparakeet/parakeet-app', branch: ref, commit };
    write({ made, live: liveVersion(repo), people: PEOPLE, pages: pages.map(({ search, ...page }) => page) });
    for (const page of pages) {
      const count = page.nights ? `${page.nights.length} dinners, lists of ${page.nights.map((night) => night.groceries).join(', ')}` : `${page.dinners.length} dinners on ${page.groceries} groceries`;
      console.log(`${page.slug}: ${count}, from ${page.lookedThrough}`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

await main();
