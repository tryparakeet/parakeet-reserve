// The kind of a food a recipe asks for, where the food's own name doesn't say it: whole wheat penne, low sodium broth.
// scripts/weeks-pick.mjs puts it on the lists in data/weeks.json, in the words of parakeet-app's docs/SITE-27.

import { capital, inARow } from './page-frame.mjs';

/**
 * The kinds a word in a food's name denies: a bag of all-purpose flour is never whole wheat. The app has no other food whose
 * name denies a kind that one of its recipes asks for.
 */
const DENIES = { 'All-purpose': ['whole wheat', 'whole grain'] };

/** Dinners in a row, with a comma before the last where a name has an "and" of its own: "Red Beans and Rice, and Oodles of Noodles". */
const dinnersInARow = (titles) =>
  (titles.length > 1 && titles.some((title) => title.includes(' and ')) ? `${titles.slice(0, -1).join(', ')}, and ${titles.at(-1)}` : inARow(titles));

/**
 * Each line of these recipes that uses a food, as `{ title, kind }`. Where it asks for no kind, `kind` is null: that dinner
 * needs the food its name says.
 */
export const usesOf = (id, recipes) => recipes.flatMap(({ title, ingredients }) =>
  ingredients.filter((line) => line.ingredientId === id).map((line) => ({ title, kind: line.says ?? null })));

/**
 * A food's name on a list and the small line under it, null where there's nothing to say, from its `uses` in the list's
 * recipes. One dinner's own list (`alone`) says "The recipe asks for low fat."; on a week's, where that could be any of seven,
 * the line names the ones that ask. Where every recipe asks for one kind and the food's name denies it, the row has the kind's
 * name and no line: "Whole wheat flour".
 */
export function asked(name, uses, alone) {
  const kinds = new Map();
  for (const { title, kind } of uses) kinds.set(kind, new Set(kinds.get(kind)).add(title));
  const [first] = kinds.keys();
  const denying = kinds.size === 1 && Object.keys(DENIES).find((word) => name.startsWith(`${word} `) && DENIES[word].includes(first));
  if (denying) return { name: name.replace(denying, capital(first)), says: null };
  kinds.delete(null);
  const says = [...kinds].map(([kind, titles]) => {
    if (alone) return `The recipe asks for ${kind}.`;
    const [one, ...more] = titles;
    return more.length === 0 ? `The ${one} recipe asks for ${kind}.` : `The recipes for ${dinnersInARow([one, ...more])} ask for ${kind}.`;
  });
  return { name, says: says.join(' ') || null };
}
