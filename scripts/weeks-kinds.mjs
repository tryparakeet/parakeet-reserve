// The kind of a food a recipe asks for, where the food's own name doesn't say it: whole wheat penne, low sodium broth.
// scripts/weeks-pick.mjs puts it on the lists in data/weeks.json, and it stands before the food's pack (parakeet-app's
// docs/UI-81, part 2).

import { capital } from './page-frame.mjs';

/**
 * The kinds a word in a food's name denies: a bag of all-purpose flour is never whole wheat. The app has no other food whose
 * name denies a kind that one of its recipes asks for.
 */
const DENIES = { 'All-purpose': ['whole wheat', 'whole grain'] };

/** The kinds a stricter one covers: unsalted broth does for a recipe that asks for low sodium. */
const COVERS = {
  unsalted: ['low sodium', 'reduced sodium'],
  'no salt added': ['low sodium', 'reduced sodium'],
  'fat free': ['low fat', 'reduced fat'],
};

/** Whether a food of one kind does for a recipe that asks for another. A kind can be two at once: "reduced fat and unsalted". */
const covers = (kind, other) => {
  const parts = kind.split(' and ');
  return other.split(' and ').every((wanted) => parts.some((part) => part === wanted || COVERS[part]?.includes(wanted)));
};

/**
 * Each line of these recipes that uses a food, as `{ title, kind }`. Where it asks for no kind, `kind` is null: that dinner
 * needs the food its name says.
 */
export const usesOf = (id, recipes) => recipes.flatMap(({ title, ingredients }) =>
  ingredients.filter((line) => line.ingredientId === id).map((line) => ({ title, kind: line.says ?? null })));

/**
 * A food's name on a list and the kind to look for, null where there's none, from its `uses` in the list's recipes. The same
 * packs serve every dinner that uses the food, so the kind one of them asks for stands, and where they ask for more than one,
 * the kind that covers the rest. Where none does, the pick stops here, since that's somebody's choice.
 *
 * A name never stands beside a kind it denies. Where every dinner asks for that kind, the name says it, "Whole wheat flour".
 * Where one of them needs the food its name says, that's the one to buy.
 */
export function asked(name, uses) {
  const asking = uses.filter(({ kind }) => kind);
  const says = asking.find(({ kind }) => asking.every((other) => covers(kind, other.kind)))?.kind ?? null;
  if (asking.length > 0 && !says) {
    const each = new Set(asking.map(({ title, kind }) => `${title} asks for ${kind}`));
    throw new Error(`${name}: ${[...each].join(', ')}, and none of these covers the rest. Say which does in COVERS, in scripts/weeks-kinds.mjs.`);
  }
  const denying = Object.keys(DENIES).find((word) => name.startsWith(`${word} `) && DENIES[word].includes(says));
  if (!denying) return { name, says };
  return { name: asking.length === uses.length ? name.replace(denying, capital(says)) : name, says: null };
}
