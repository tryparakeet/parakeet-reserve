// The groups the home names under "Recipes from", read from the page itself, so the free weeks and /about name the same
// ones, the same way, with the same links.

const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

/** A group's name inside a sentence, as the app writes them: an institute, a board, a committee or an association takes "the". */
export const inSentence = (name) => (/\b(?:Institute|Board|Committee|Association)\b/.test(name) ? `the ${name}` : name);

/** `[{ name, url, host }]`, in the home's order. */
export function groupsOnHome(home) {
  return [...home.matchAll(/<a class="chip" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, url, name]) => ({ name: text(name), url, host: new URL(url).host }));
}
