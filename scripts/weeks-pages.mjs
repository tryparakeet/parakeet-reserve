// The free weeks: /weeks and each week under it (parakeet-app, docs/SITE-24-THE-FREE-WEEKS.md). Every number, dinner and food
// on them comes from data/weeks.json, which scripts/weeks-pick.mjs writes; the words around them are the brief's (§4 and
// "The report, read"), as docs/SITE-27 says them now, but for the few neither has, each marked below as ours.
// scripts/make-pages.mjs writes the pages, and tests/static/weeks-pages.test.mjs holds the committed ones to what this makes.

import { ORIGIN, capital, html, inARow, lines, monthDay, page } from './page-frame.mjs';
import { scanCodeSvg } from './scan-code.mjs';
import { inSentence } from './weeks-groups.mjs';
import { weekPicture } from './weeks-pictures.mjs';

/**
 * The groups' own weeks, out of /weeks, the sitemap and search until each group has seen its own (the brief, §1). The README's
 * "The free weeks and About" says how to open one.
 */
export const NOT_SEEN_YET = ['dinner-tonight', 'potatoes-usa'];

// ——— The words —————————————————————————————————————————————————————————————————————————————————————————————————————————

/** How many foods a list has, in its title and over it. */
const toBuy = (n) => `${n} ${n === 1 ? 'thing' : 'things'} to buy`;
const inWords = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n];
/** A title whose names stay whole where its lines turn. */
const titleHtml = (title) => html(title).replace(/\b(?:Ash Wednesday|Dinner Tonight|Potatoes USA)\b/g, (name) => name.replace(' ', '&nbsp;'));

const NO_SIGN_UP = 'Print it. There’s nothing to sign up for.';
const ALLERGIES = 'Is somebody allergic? Read each recipe and each label yourself. This page can’t know your brands.';
const MADE_BY = 'Made by Parakeet, an iPhone app that plans dinners like these for your store and your budget, and adds up the total before you shop.';
/** Over a week's dinners, on the screen and on paper: fish, meat and greens can't wait a week. */
const IN_ORDER = 'Cook them in this order, starting the day you shop. That way the fresh food is less likely to go bad.';
const MAY_HAVE = 'You may already have these';
/** Ours: the printed page's foot, since that sentence is about an app nobody can tap on paper. */
const PRINTED = 'Made by Parakeet, an iPhone app. Every recipe is linked at tryparakeet.app';
/** The brief's, beside the printed sheet's code (SITE-25 §1). */
const SCAN = 'Scan for the recipes.';
const BELONG = 'The recipes belong to the groups named beside them. None of them made this page, and being named here doesn’t mean a group endorses, recommends or approves of Parakeet.';

const ALL_WEEKS = {
  title: 'Print a week of dinners and its grocery list for free',
  sentence: `The recipes come from a university, farm groups and U.S. agencies. You get the grocery list too. ${NO_SIGN_UP}`,
};

/** A group's own week: its name as people say it, less what the site adds after it ("Dinner Tonight, Texas A&M AgriLife"). */
const ofOneGroup = (among) => ({
  title: ({ group }) => `A week of dinners from ${group}, on one grocery list`,
  pictured: 'A week of dinners on one grocery list',   // no group's name goes on a picture
  sentence: ({ people }) => `For ${people} people.`,
  opens: ({ group }) => `Every name opens the recipe on ${group}’s own site.`,
  lookedThrough: ({ group }) => `dinners from ${group}`,
  among,
});

/**
 * Each week's words: its title, its sentence, which dinners were looked through, and what the pick kept apart among them, two
 * dinners at most on the same one. And `tall`, for a week that has one (docs/SITE-29): the tall picture its page's head names
 * after the wide one, with what stands on it. It's parakeet-app's own file, and its name ends with the first eight of its SHA-256.
 */
const WEEKS = {
  'seven-dinners': {
    title: ({ dinners, groceries }) => `${capital(dinners)} dinners, ${toBuy(groceries)}`,
    sentence: ({ people }) => `A week for ${people} people. The same groceries go into more than one dinner, so the list stays short.`,
    lookedThrough: () => 'dinners',
    among: 'meat, rice or pasta',
  },
  'no-meat': {
    title: ({ dinners }) => `${capital(dinners)} dinners with no meat or fish`,
    sentence: ({ people, groceries }) => `A week for ${people} people, with ${toBuy(groceries)}.`,
    lookedThrough: () => 'dinners with no meat or fish',
    among: 'rice or pasta',
  },
  vegan: {
    title: ({ dinners }) => `${capital(dinners)} vegan dinners`,
    sentence: ({ people, groceries }) => `A week for ${people} people, with ${toBuy(groceries)}.`,
    lookedThrough: () => 'vegan dinners',
    among: 'rice or pasta',
  },
  lent: {
    title: () => 'Dinners with no meat, for Ash Wednesday and the Fridays of Lent',
    // The words of docs/SITE-26.
    sentence: ({ people }) => `One has fish. Each has its own short list, for ${people} people.`,
    lookedThrough: () => 'dinners with no meat',
    among: 'rice or pasta',
    tall: {   // its docs/pins/lent-1-the-fridays.png
      file: 'share-lent-tall-58705e9e.png',
      alt: 'Dinners with no meat for the Fridays of Lent. Ash Wednesday to Good Friday. Each dinner has its own short grocery list. Four drawings: a fish with lemon, quesadillas, beans on rice and a bowl of soup. Free to print at tryparakeet.app/weeks/lent.',
    },
  },
  'dinner-tonight': ofOneGroup('meat, rice or pasta'),
  'potatoes-usa': ofOneGroup('meat'),
};

/**
 * How a week was counted, with Lent's dinners each on a list of their own, then what the pick kept to, and the times the app
 * works out itself.
 */
function counted({ lookedThrough, groceries, nights }, words, facts) {
  return [
    `We looked through ${lookedThrough} ${words.lookedThrough(facts)} for the ${facts.dinners} with the shortest ${nights ? 'lists' : 'list'}.`,
    nights
      ? 'Salt, pepper, oil and spices aren’t on the lists. They’re named under each one, so you can see if you have them.'
      : `Salt, pepper, oil and spices aren’t in the ${groceries}. They’re listed under it, so you can see if you have them.`,
    `You won’t get the same ${words.among} more than twice${nights ? '' : ' in the week'}.`,
    facts.estimated && 'Where a time says “of cooking”, it leaves out the chopping. The recipe doesn’t give a time, so we estimated it from its steps.',
  ].filter(Boolean).join(' ');
}

/**
 * What to check besides, by the dinner's name: the brief's words, at the end of the line on how much to make. The app adds
 * a note of its own to some recipes, and the page a link opens doesn't have it, so scripts/weeks-pick.mjs leaves those
 * dinners out, but for the ones here, whose line says it.
 */
export const NOTED_HERE = {
  'Sheet Pan Roasted Turkey and Herbed Potatoes': 'check that the turkey reaches 165°F before you eat it',
};

/** The parts of a recipe a person can make by eye. */
const PARTS = [
  [1 / 2, 'half'], [2 / 3, 'two thirds'], [3 / 4, 'three quarters'],
  [4 / 3, 'a third more'], [3 / 2, 'half as much again'], [2, 'it twice'],
];

/**
 * How much of a recipe to make, since the list buys for four and a recipe may serve three or eight: the number its own page
 * gives, then the part to make, in our words. Where the app gives each person two of its servings, it says so, in docs/SITE-27's.
 * Nothing for a recipe that serves about four, a serving each.
 */
function howMuch({ name, feeds, servingsEach }, people) {
  const part = people / feeds;
  const about = (size, off) => Math.abs(part / size - 1) <= off;
  const make = about(1, 0.15) ? null : PARTS.find(([size]) => about(size, 0.05))?.[1];
  const servings = inWords(feeds * servingsEach);
  if (make === undefined || !servings) throw new Error(`${name} feeds ${feeds}, and there are no words for what ${people} people need of it.`);
  const check = NOTED_HERE[name];
  if (check && (servingsEach > 1 || !make)) throw new Error(`${name}: there's no line for "${check}" to end.`);
  if (servingsEach === 1) return make && `It serves ${servings}. For ${inWords(people)} people, make ${make}${check ? `, and ${check}` : ''}.`;
  return `It makes ${servings} small servings. Each person gets ${inWords(servingsEach)}${make ? `, so make ${make} for ${inWords(people)} people` : ''}.`;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Friday, February 12", with the two days people know by name, and the year on the first. */
function dayWords(date, dates) {
  if (date === dates[0]) return `Ash Wednesday, ${monthDay(date)}, ${date.slice(0, 4)}`;
  return `${date === dates.at(-1) ? 'Good Friday' : DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${monthDay(date)}`;
}

// ——— The pieces ————————————————————————————————————————————————————————————————————————————————————————————————————————

const dinner = ({ much, ...d }) => lines([
  `<a href="${html(d.url)}" target="_blank" rel="noopener">${html(d.name)}</a>`,
  `        <p>From ${html(inSentence(d.group))}</p>`,
  `        <p>${html(d.time).replace(/(\d) /g, '$1&nbsp;')}</p>`,
  much && `        <p>${much}</p>`,
]);

/** A food, with its box: its name, then its pack, after the kind to look for where there's one: "Low sodium, 2 packs, 14.5 oz each". */
const food = ({ name, pack, says }) => {
  const words = says ? `<span>${html(capital(says))},</span> <span>${html(pack)}</span>` : html(pack);
  return `<li><label class="food"><input type="checkbox"><span class="food-name">${html(name)}</span> <span class="food-pack">${words}</span></label></li>`;
};

/**
 * A list in two halves, which stand side by side on paper. CSS columns part it by themselves on a computer's screen, but WebKit,
 * in Safari and in every browser on an iPhone, prints them as one. It parts where the taller half is shortest, by what each food
 * takes on paper: a line, or two where its words have more than 45 letters, and its section's name over the first. A section that
 * goes on in the second half has two foods or more in each.
 */
function inHalves(list) {
  const letters = ({ name, pack, says }) => [name, says, pack].join(' ').length;
  const rows = list.flatMap(({ section, foods }) => foods.map((one, i) => ({
    section, food: one, before: i, left: foods.length - i, height: (letters(one) > 45 ? 38 : 20) + (i === 0 ? 26 : 0),
  })));
  const height = (part) => part.reduce((sum, row) => sum + row.height, 0);
  const taller = (at) => Math.max(height(rows.slice(0, at)), height(rows.slice(at)));
  const [place] = rows.map((_, at) => at)
    .filter((at) => at > 0 && (rows[at].before === 0 || (rows[at].before > 1 && rows[at].left > 1)))
    .sort((a, b) => taller(a) - taller(b));
  return [rows.slice(0, place), rows.slice(place)].map((half) => list.flatMap(({ section }) => {
    const here = half.filter((row) => row.section === section);
    return here.length === 0 ? [] : [{ section, foods: here.map((row) => row.food), begins: here[0].before === 0, goesOn: here.at(-1).left > 1 }];
  }));
}

/** One list for the whole week: the dinners, then the foods by the app's sections, then what the number leaves out. */
const weekBody = (week) => lines([
  '  <div class="week">',
  '    <section class="week-tile">',
  '      <h2>Dinners</h2>',
  `      <p class="week-order">${IN_ORDER}</p>`,
  '      <ol class="week-rows">',
  ...week.dinners.map((d) => `        <li>${dinner(d)}</li>`.replace('</p></li>', '</p>\n        </li>')),
  '      </ol>',
  '    </section>',
  '    <section class="week-tile">',
  `      <h2>${toBuy(week.groceries)}</h2>`,
  '      <div class="week-foods">',
  ...inHalves(week.list).map((half) => lines([
    '        <div class="week-half">',
    ...half.map(({ section, foods, begins, goesOn }) => lines([
      '          <section>',
      begins && `            <h3 class="label">${html(section)}</h3>`,
      `            <ul${goesOn ? ' class="goes-on"' : ''}>`,
      ...foods.map((f) => `              ${food(f)}`),
      '            </ul>',
      '          </section>',
    ])),
    '        </div>',
  ])),
  '      </div>',
  '    </section>',
  '  </div>',
  '  <section class="sources week-have">',
  `    <h2 class="label">${MAY_HAVE}</h2>`,
  `    <ul class="chips">${week.mayHave.map((name) => `<li class="chip">${html(name)}</li>`).join('')}</ul>`,
  '  </section>',
]);

/**
 * A dinner's name as its spot on the page, for a link to open: /weeks/lent#spinach-quesadillas (docs/SITE-29). Never its date: a
 * link somebody has still opens the dinner in another year's Lent.
 */
const spot = (name) => name.toLowerCase().match(/[a-z0-9]+/g).join('-');

/**
 * A list for each date, as short as they are: in the app's order, with no section over two or three foods. The dates stand in two
 * halves, one down each side of the paper, so a short list leaves no gap beside a long one. A screen takes no notice of the halves.
 */
function nightsBody({ nights }) {
  const dates = nights.map((night) => night.date);
  const tile = (night) => lines([
    `    <section class="week-tile" id="${spot(night.name)}">`,
    `      <h2><time datetime="${night.date}">${dayWords(night.date, dates)}</time></h2>`,
    `      <div class="week-rows"><div>${dinner(night).replace(/\n {8}/g, '\n        ')}</div></div>`,
    `      <h3 class="label week-groceries">${toBuy(night.groceries)}</h3>`,
    '      <ul class="week-foods">',
    ...night.list.flatMap(({ foods }) => foods.map((f) => `        ${food(f)}`)),
    '      </ul>',
    night.mayHave.length > 0 && `      <h3 class="label">${MAY_HAVE}</h3>`,
    night.mayHave.length > 0 && `      <p class="week-have">${html(night.mayHave.join(', '))}</p>`,
    '    </section>',
  ]);
  const half = nights.length / 2;
  return lines([
    '  <div class="week-nights">',
    ...[nights.slice(0, half), nights.slice(half)].flatMap((side) => ['    <div class="week-side">', ...side.map(tile), '    </div>']),
    '  </div>',
  ]);
}

/** "Made by Parakeet", with Apple's badge, or Android's button on an Android phone. Nothing asks anyone else for an address. */
const madeBy = (pieces, belong) => lines([
  '  <section class="week-tile week-made" aria-label="Parakeet">',
  `    <p>${MADE_BY}</p>`,
  `    <div class="reserve-row for-reserve">${pieces.badge}</div>`,
  `    ${pieces.android}`,
  belong && `    <p class="week-belong">${BELONG}</p>`,
  '  </section>',
]);

/**
 * The printed sheet's foot: the page's address, and at the right of the last lines the code that opens this same week, where the
 * recipes are. Never the App Store's: these are free pages and not an ad. A scan is counted apart, by its source.
 */
const sheetFoot = (address, slug) => lines([
  `  <p class="week-address">${PRINTED}${address}.</p>`,
  '  <div class="week-code">',
  `    ${scanCodeSvg(`${ORIGIN}${address}?utm_source=print&utm_campaign=${slug}`)}`,
  `    <p>${SCAN}</p>`,
  '  </div>',
]);

/** The names and links a page lists, for search engines. Never a recipe's own data: the recipes aren't ours. */
const listed = (name, items) => JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name,
  itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, url: item.url })),
}, null, 2).replace(/</g, '\\u003c');

/** The title, its sentence, what a name on the screen opens, and a week's two buttons, which weeks.js shows where they work. */
const top = ({ title, sentence, opens, buttons }) => lines([
  '  <div class="week-top">',
  `    <h1>${titleHtml(title)}.</h1>`,
  `    <p>${html(sentence)}${opens ? ` <span class="week-opens">${html(opens)}</span>` : ''}</p>`,
  buttons && lines([
    '    <div class="week-do">',
    '      <button class="btn" type="button" data-print hidden>Print</button>',
    '      <button class="alt" type="button" data-send aria-live="polite" hidden>Send this list</button>',
    '    </div>',
  ]),
  '  </div>',
]);

// ——— The pages —————————————————————————————————————————————————————————————————————————————————————————————————————————

/** A page's own parts, as the frame takes them. */
const framed = ({ title, items, body, ...rest }, pieces) => page({
  ...rest,
  title: `${title} — Parakeet`,
  listed: listed(title, items),
  body: 'legal weeks',
  main: lines(['<main>', body, '</main>']),
}, pieces);

/** A week with its words: what the data holds of it, how much of each dinner to make, and what its page says over them. */
function weekOf(picked, data) {
  const part = picked.dinners ? 'dinners' : 'nights';
  const dinners = picked[part].map((d) => ({ ...d, much: howMuch(d, data.people) }));
  const facts = {
    people: inWords(data.people),
    dinners: inWords(dinners.length),
    groceries: picked.groceries,
    estimated: dinners.some((d) => d.time.endsWith(' of cooking')),
    group: dinners[0].group.split(',')[0],
  };
  const words = WEEKS[picked.slug];
  return {
    ...picked,
    [part]: dinners,
    address: `/weeks/${picked.slug}`,
    hidden: NOT_SEEN_YET.includes(picked.slug),
    title: words.title(facts),
    pictured: words.pictured ?? words.title(facts),
    sentence: words.sentence(facts),
    opens: words.opens?.(facts),
    tall: words.tall,
    counted: counted(picked, words, facts),
  };
}

/** The picture each page's link shows, by the page's address: its title over the first of its list, and the same in words. */
export function weeksPictures(data, pieces) {
  const whole = (title) => titleHtml(title).replace(/(\d) /g, '$1&nbsp;');
  const picture = (name, title, rows, said) => weekPicture({ name, title: whole(title), rows, alt: `Parakeet. ${title}. ${said}` }, pieces);
  const weeks = data.pages.map((picked) => weekOf(picked, data));
  const open = weeks.filter((week) => !week.hidden && week.title === week.pictured).slice(0, 4).map((week) => week.title);   // never a group's own, whose title names it
  return {
    '/weeks': picture('weeks', ALL_WEEKS.title, open.map((title) => `<li class="named">${whole(title)}.</li>`), open.map((title) => `${title}.`).join(' ')),
    ...Object.fromEntries(weeks.map(({ address, slug, pictured, list, nights }) => {
      const dates = nights?.map((night) => [dayWords(night.date, nights.map((n) => n.date)), night.name]);
      const foods = list?.flatMap((section) => section.foods.map((one) => one.name));
      return [address, dates
        ? picture(slug, pictured, dates.slice(0, 4).map(([date, name]) => `<li class="named"><small>${date}</small>${html(name)}</li>`),
          dates.slice(0, 3).map(([date, name]) => `${date}: ${name}.`).join(' '))
        : picture(slug, pictured, foods.slice(0, 6).map((name) => `<li class="food">${html(name)}</li>`), `The list begins: ${inARow(foods.slice(0, 5))}.`)];
    })),
  };
}

/** Every page, by its file's path under public/. */
export function weeksPages(data, pieces) {
  const weeks = data.pages.map((picked) => weekOf(picked, data));
  const open = weeks.filter((week) => !week.hidden);
  const pictures = weeksPictures(data, pieces);
  return {
    ...Object.fromEntries(weeks.map((week) => [`weeks/${week.slug}.html`, framed({
      address: week.address,
      title: week.title,
      description: [week.sentence, week.opens, NO_SIGN_UP].filter(Boolean).join(' '),
      hidden: week.hidden,
      picture: pictures[week.address],
      tall: week.tall,
      items: week.dinners ?? week.nights,
      script: '/weeks.js',
      body: lines([
        top({ ...week, buttons: true }),
        week.nights ? nightsBody(week) : weekBody(week),
        '  <div class="facts">',
        '    <section class="fact week-counted">',
        '      <h2 class="label">How it was counted</h2>',
        `      <p>${html(week.counted)}</p>`,
        '    </section>',
        '    <section class="fact">',
        '      <h2 class="label">Allergies</h2>',
        `      <p>${ALLERGIES}</p>`,
        '    </section>',
        '  </div>',
        madeBy(pieces, true),
        sheetFoot(week.address, week.slug),
      ]),
    }, pieces)])),
    'weeks.html': framed({
      address: '/weeks',
      title: ALL_WEEKS.title,
      description: ALL_WEEKS.sentence,
      picture: pictures['/weeks'],
      items: open.map((week) => ({ name: week.title, url: `${ORIGIN}${week.address}` })),
      body: lines([
        top(ALL_WEEKS),
        '  <ul class="week-tile week-rows">',
        ...open.map((week) => `    <li><a href="${week.address}">${titleHtml(week.title)}.</a>\n      <p>${html(week.sentence)}</p>\n    </li>`),
        '  </ul>',
        madeBy(pieces, false),
      ]),
    }, pieces),
  };
}
