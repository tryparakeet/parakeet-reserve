// What every page that scripts/make-pages.mjs writes has around its own words: the head, the legal pages' header, and the
// home's own footer, App Store badge, button for Android and email step, read from public/index.html. After a change to
// those on the home, run scripts/make-pages.mjs again.

export const ORIGIN = 'https://tryparakeet.app';

export const html = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const lines = (list) => list.filter(Boolean).join('\n');
export const capital = (words) => words[0].toUpperCase() + words.slice(1);
/** "Walmart, Kroger and Target". */
export const inARow = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "February 12", from "2027-02-12". */
export const monthDay = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`;
/** "February 12, 2027", from "2027-02-12". */
export const fullDay = (date) => `${monthDay(date)}, ${date.slice(0, 4)}`;

/** What the home has and these pages show too, as the home writes it. */
export function piecesOf(home) {
  const one = (what, re) => {
    const found = re.exec(home);
    if (!found) throw new Error(`public/index.html has no ${what}`);
    return found[0];
  };
  return {
    defs: one('bird and wordmark', /<svg class="defs"[\s\S]*?<\/svg>/),
    icon: one('icon', /<img class="logo-icon" [^>]*>/),
    word: one('wordmark', /<svg class="logo-word"[\s\S]*?<\/svg>/),
    badge: one('App Store badge', /<a class="badge" [^>]*>[\s\S]*?<\/a>/),
    android: one('button for Android', /<button class="btn-final for-android"[^>]*>[\s\S]*?<\/button>/),
    footer: one('footer', /<footer class="footer"[^>]*>[\s\S]*?<\/footer>/).replace(' data-reveal', ''),
    sheet: one('email step', /<div class="sheet-root" id="sheet" hidden>[\s\S]*?\n<\/div>/),
  };
}

/** What a link to the site shows, but for the pages with a picture of their own (SITE-15). */
const SHARED = { file: 'share-1200x630.png', alt: 'Parakeet. What’s for dinner this week?' };

/** The lines in a page's head on a picture its link shows: where it is, its size, and what's on it in words. */
const shown = ({ file, alt }, width, height) => lines([
  `<meta property="og:image" content="${ORIGIN}/media/${file}">`,
  `<meta property="og:image:width" content="${width}">`,
  `<meta property="og:image:height" content="${height}">`,
  `<meta property="og:image:alt" content="${html(alt)}">`,
]);

/**
 * A page whole. `main` is its main element; `listed`, the names and links it tells search engines; `picture`, what a link to it
 * shows; `tall`, a second one after it, since Pinterest wants a tall picture or a square one when somebody saves a page.
 */
export function page({ address, title, description, hidden, script, listed, picture = SHARED, tall, body, main }, pieces) {
  const url = `${ORIGIN}${address}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<!-- Made by scripts/make-pages.mjs. Change the words there and run it again, never this file. -->
<title>${html(title)}</title>
<meta name="description" content="${html(description)}">${hidden ? '\n<meta name="robots" content="noindex">' : ''}
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Parakeet">
<meta property="og:title" content="${html(title)}">
<meta property="og:description" content="${html(description)}">
<meta property="og:url" content="${url}">
${shown(picture, 1200, 630)}${tall ? `\n${shown(tall, 1000, 1500)}\n<meta property="pin:media" content="${ORIGIN}/media/${tall.file}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ORIGIN}/media/${picture.file}">
<meta name="theme-color" content="#FBF6EC">
<meta name="color-scheme" content="light">
<meta name="format-detection" content="telephone=no">
<link rel="icon" href="/favicon.ico?v=4" sizes="32x32">
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=4">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png?v=4">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=4">
<link rel="stylesheet" href="/styles.css">
<script src="/app.js" defer></script>${script ? `\n<script src="${script}" defer></script>` : ''}${listed ? `\n<script type="application/ld+json">\n${listed}\n</script>` : ''}
</head>
<body class="${body}">
${pieces.defs}

<div class="page">
<header class="top">
  <a class="logo-link" href="/">${pieces.icon}${pieces.word}</a>
</header>
${main}

${pieces.footer}
</div>

${pieces.sheet}
</body>
</html>
`;
}
