// About's words (parakeet-app, docs/SITE-24-THE-FREE-WEEKS.md, §5 and "The report, read"): each fact under a question a person
// asks, with the answer in the first sentence under it. Its fourteen lines are the brief's, as they stand there or as
// docs/SITE-27 says them now; the rest is what the home, Terms and Support say. The stores and the groups are the home's own,
// and the number of dinners and the three it names are data/weeks.json's.

import { groupsOnHome } from './weeks-groups.mjs';
import { fullDay, html, inARow, lines, page } from './page-frame.mjs';

const TITLE = 'About Parakeet: Budget Meal Planner';
const DESCRIPTION = 'Parakeet is an iPhone app that plans a week of dinners for your grocery budget, at the store you pick, and adds up one grocery list before you shop.';
/** The App Store page, counted when it's tapped, as every link to it here is. */
const APP_STORE = 'href="https://apps.apple.com/us/app/id6837571317" data-tap="app_store"';

/** The stores the home names, each with a hyphen in it kept on one line. */
const storesOnHome = (home) => [.../<div class="stores"[\s\S]*?<ul class="chips">([\s\S]*?)<\/ul>/.exec(home)[1].matchAll(/<li class="chip">([^<]+)<\/li>/g)]
  .map(([, name]) => (name.includes('-') ? `<span class="whole">${name}</span>` : name));

/** A link on a line of its own, to where the home says more. Nothing counts its taps: nobody notes who reads about an allergy. */
const more = (href, words) => ({ piece: `<p class="legal-more"><a href="${href}">${words}</a></p>` });

/** Each question, and what stands under it: sentences, or a piece of the page. */
const questions = ({ live, home }) => [
  ['What is Parakeet?',
    'Parakeet: Budget Meal Planner is an iPhone app that plans a week of dinners for your grocery budget, at the store you pick, and adds up one grocery list before you shop.'],
  ['Are there other apps called Parakeet?',
    `Other apps and products are called Parakeet too. This one is the meal planner, on the App Store as <a ${APP_STORE}>Parakeet: Budget Meal Planner</a>.`],
  ['Who is it for?',
    'Parakeet is for people in the United States who want to know what dinner costs before they shop.'],
  ['Where can I get it?',
    `Parakeet has been on the <a ${APP_STORE}>App Store</a> since December 20, 2026, for iPhone, in the United States.`],
  ['Is it on Android?',
    'Parakeet isn’t on Android yet.',
    { piece: '<button class="alt" type="button" data-tap="android">Email me when it’s on Android</button>' }],
  ['What does it cost?',
    'Yearly is $29.99 a year and starts with a free week for new subscribers. Monthly is $9.99 a month, with no free week. You need one of the two to use the app. Billing is through Apple.'],
  ['Can it plan around my grocery budget?',
    'You set what you want to spend for the week, from $40 to $200, or ask for the cheapest week.'],
  ['How many people does it plan for?',
    'It plans dinners for one to six people, on one to seven nights a week. It plans dinners, not breakfast or lunch.'],
  ['Does it have my store?',
    `Parakeet estimates prices at ${inARow(storesOnHome(home))}. It isn’t connected to any store, and it isn’t affiliated with or endorsed by any of them.`],
  ['Can it order my groceries?',
    'Parakeet doesn’t order groceries or fill a store’s cart, and it doesn’t show sales, coupons or live prices.'],
  ['How accurate are the prices?',
    'Every price is an estimate of the regular shelf price at your store’s chain, for the whole pack you’d actually buy, and never a sale price. It says “est.” beside it until you type what you paid. At some stores we read a few prices and estimate the rest. Your total at the register may come out a little different.'],
  ['Does it remember what I paid?',
    'When you type what you paid, Parakeet remembers that price for that item at that store. It stays on your iPhone.'],
  ['How does the grocery list work?',
    'Your list counts whole packs, the way the store sells them, and adds up the total before you shop. Totals don’t include tax.'],
  ['Does it help me waste less food?',
    'We pick dinners that share ingredients, so one bunch of parsley can go into two. If half a bag of spinach is left over, the app shows the day it’s good until. Food can go bad sooner, so check it before you cook. And the app doesn’t plan next week around what’s left yet.',
    more('/#left-over', 'More about leftovers')],
  ['Can it plan around a diet or an allergy?',
    'A week can be vegetarian, vegan or pescatarian. Pick an allergy, like dairy, and dinners with that food are left out. If a label we’ve read says “may contain milk,” dinners with that food are left out too. But brands differ, labels change, and we haven’t read them all. So read every label, every time.',
    // The app knows these and no others, and says the rest itself, on its allergy question.
    `The allergies you can pick are ${inARow(live.allergies)}. Allergic to something else? We can’t leave it out, so read each recipe’s ingredients and swap any dinner that has it.`,
    more('/allergies', 'What we can’t know about allergies')],
  ['How many dinners does it have?',
    `Parakeet has ${live.dinners} dinners. Some of them are ${inARow(live.some)}. Each recipe shows who published it.`],
  ['Where do the recipes come from?',
    // Some, since the site doesn't name every group in the app. What the home says of the ones it names, that they said yes to
    // sharing their recipes, is said there of those alone, so it isn't said here of them all.
    'The recipes come from food and health groups. Most link to the original. None will be made by AI. These are some of the groups.',
    { piece: lines(['<ul>', ...groupsOnHome(home).map(({ name, url }) => `    <li><a href="${url}" target="_blank" rel="noopener">${html(name)}</a></li>`), '  </ul>']) },
    'Being listed here doesn’t mean a group endorses, recommends or approves of Parakeet.'],
  ['Is it a chatbot?',
    'There’s no chatbot in Parakeet. The app works out your week on your iPhone, from recipes their publishers wrote.'],
  ['Does it have an account, ads or tracking?',
    'There’s no account and no sign-in, there are no ads, and nothing is used to track you. Your notes, your lists and the prices you type stay on your iPhone. The app does count what people do in it, like how many weeks of dinners get planned, but never with a name. <a href="/privacy">Our privacy page</a> says what it counts.'],
  ['Who makes Parakeet?',
    'Parakeet is made by Umytjan Baynazarov.'],
];

/** The page whole, with the day it last changed, "2026-12-25", at its foot, or one that stands in for it. */
export const aboutPage = (data, home, pieces, { day, standsIn = false }) => page({
  address: '/about',
  title: TITLE,
  description: DESCRIPTION,
  body: 'legal',
  main: lines([
    '<main class="legal-main legal-questions">',
    '  <h1>About Parakeet</h1>',
    ...questions({ live: data.live, home }).flatMap(([question, ...under]) => [
      `  <h2>${question}</h2>`,
      ...under.map((what) => `  ${what.piece ?? `<p>${what}</p>`}`),
    ]),
    `  <p class="legal-sign-off">This page last changed on <time datetime="${day}"${standsIn ? ' data-stand-in' : ''}>${fullDay(day)}</time>.</p>`,
    '</main>',
  ]),
}, pieces);

/** The day on the page as it is: its own while its words are the same, else today, in Dallas. One that stands in there stays,
 *  whatever the words do, until scripts/put-the-day.mjs puts the real one in its place. */
export function aboutChanged(data, home, pieces, before) {
  const [, day, standIn] = /<time datetime="([\d-]+)"( data-stand-in)?>/.exec(before ?? '') ?? [];
  if (standIn) return { day, standsIn: true };
  const main = (whole) => /<main[\s\S]*<\/main>/.exec(whole)[0];
  if (day && main(aboutPage(data, home, pieces, { day })) === main(before)) return { day };
  return { day: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()) };
}
