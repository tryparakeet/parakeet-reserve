// The picture a link to the free weeks shows where it's sent: 1200 x 630, in the look of the site's own (SITE-15), with the
// page's title, the first of its list, the white bird and the wordmark. It's drawn from the same data and words as its page
// (weeksPictures, in weeks-pages.mjs). A browser may keep a picture for a year, so its name ends with a mark of what's on it: a
// changed list makes a new picture with a new name. scripts/make-pictures.mjs draws them.

import { createHash } from 'node:crypto';
import { lines } from './page-frame.mjs';

/** The site's colors (public/styles.css) and Outfit, the wordmark's letters, which make-pictures.mjs brings. */
const STYLE = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body { position: relative; width: 1200px; height: 630px; background: #FBF6EC; color: #0E1B26; font: 500 34px/40px Outfit; }
.defs { position: absolute; width: 0; height: 0; }
.poster, .sky { position: absolute; top: 40px; height: 550px; border-radius: 36px; overflow: hidden; }
.poster { left: 40px; width: 600px; padding: 58px 48px 50px 58px; border: 1px solid rgba(14, 27, 38, 0.10); background: #FFFFFF; }
.word { display: block; width: 226px; height: 44px; margin-left: -2px; }
h1 { position: absolute; left: 53px; right: 48px; bottom: 50px; font-size: 88px; font-weight: 700; line-height: 1.04; letter-spacing: -0.01em; text-wrap: balance; }
.sky { left: 656px; width: 504px; background: #4FA8E8; }
.bird { position: absolute; top: 28px; right: 42px; width: 93.55px; height: 140px; color: #FFFFFF; }
ul { position: absolute; top: 196px; left: 40px; right: 40px; min-height: 354px; padding: 12px 32px 0; border-radius: 28px; background: #FFFFFF; list-style: none; }
li { min-height: 62px; padding: 11px 0 10px; border-bottom: 1px solid rgba(14, 27, 38, 0.10); }
.food { position: relative; padding-left: 52px; }
.food::before { content: ""; position: absolute; top: 14px; left: 0; width: 32px; height: 32px; border: 2.5px solid rgba(14, 27, 38, 0.48); border-radius: 22.37%; }
.named { padding: 11px 0 12px; font-size: 30px; font-weight: 600; line-height: 36px; }
.named small { display: block; font-size: 23px; font-weight: 500; line-height: 32px; color: rgba(14, 27, 38, 0.70); }`;

/** One picture: its title, the rows of its list, whose last goes on past the tile's edge, and `alt`, what it says in words. */
export function weekPicture({ name, title, rows, alt }, { defs }) {
  const drawing = lines([
    '<!doctype html>',
    '<meta charset="utf-8">',
    `<style>${STYLE}</style>`,
    defs,
    `<div class="poster"><svg class="word"><use href="#pk-word"/></svg><h1>${title}.</h1></div>`,
    '<div class="sky"><svg class="bird"><use href="#pk-mark"/></svg><ul>',
    ...rows,
    '</ul></div>',
  ]);
  return { file: `share-${name}-${createHash('sha256').update(drawing).digest('hex').slice(0, 8)}.png`, alt, drawing };
}
