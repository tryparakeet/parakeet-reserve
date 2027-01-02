// The home's pair of cards, the card under it and what that opens (SITE-31), from data/more-questions.json and data/hand.svg,
// and the one answer under Questions that leads there. scripts/make-pages.mjs puts them in public/index.html, and
// tests/static/more-questions.test.mjs holds the page to what this makes.

import { html, lines } from './page-frame.mjs';

/** The first card's rows, a picture of My Kitchen in live text: each food, what's left of it, and its day. VoiceOver reads the
 *  picture's one line and none of the rows. */
const kitchen = ({ picture, head: [name, until], rows }) => [
  `      <div class="kitchen" role="img" aria-label="${html(picture)}">`,
  '        <div aria-hidden="true">',
  `          <p class="kitchen-head"><b>${html(name)}</b> <span>${html(until)}</span></p>`,
  ...rows.map(([food, left, day]) => `          <p class="kitchen-row"><b>${html(food)}</b> <span>${html(left)}</span> <em${day === 'Tomorrow' ? ' class="soon"' : ''}>${html(day)}</em></p>`),
  '        </div>',
  '      </div>',
];

/** The second card's drawing, in the page itself so that its label is in the page's own letters. */
const drawing = ({ picture }, hand) => [
  `      <div class="hand" role="img" aria-label="${html(picture)}">`,
  ...hand.trim().replace(' xmlns="http://www.w3.org/2000/svg"', '').split('\n').map((line) => `        ${line}`),
  '      </div>',
];

const card = (id, kind, { title, does, cannot }, picture) => [
  `    <section class="${kind}" aria-labelledby="${id}" data-reveal>`,
  `      <h2 class="case-title" id="${id}">${html(title)}</h2>`,
  `      <p class="case-does">${html(does)}</p>`,
  `      <p class="case-cannot">${html(cannot)}</p>`,
  ...picture,
  '    </section>',
];

const question = ({ question: asked, answer }, plus) => [
  '            <details>',
  `              <summary><span class="faq-q">${html(asked)}</span>${plus}</summary>`,
  ...answer.map((part) => `              <p>${html(part)}</p>`),
  '            </details>',
];

const group = (id, { questions }, plus, title) => [
  `        <section class="faq ask-group" aria-labelledby="${id}">`,
  `          ${title}`,
  '          <div class="faq-list">',
  ...questions.flatMap((one) => question(one, plus)),
  '          </div>',
  '        </section>',
];

/** The last lines, with the site's own support address, the day this part changed and the month of its newest label. Either of
 *  the two can stand in for the real one (`stand_ins` has its name), and is marked then. */
const last = (words, address) => {
  const shown = (name) => (words.stand_ins.includes(name) ? `<span data-stand-in>${html(words[name])}</span>` : html(words[name]));
  return html(words.last).replace('{address}', address).replace('{day}', shown('day')).replace('{labels}', shown('labels'));
};

const START = '  <!-- Down to the stores, made by scripts/make-pages.mjs from data/more-questions.json: never typed here (README.md). -->\n';

/** The home with these parts as the data has them now. */
export function withMoreQuestions(home, words, hand) {
  const has = (what, re) => {
    const match = re.exec(home);
    if (!match) throw new Error(`public/index.html has no ${what}`);
    return match;
  };
  const [, plus] = has('plus under Questions', / id="faq"[\s\S]*?(<svg class="faq-plus"[\s\S]*?<\/svg>)/);
  const [, address] = has('support address', /<p class="foot-contact">Contact: (<a href="mailto:[^"]+">[^<]+<\/a>)<\/p>/);
  const [leftOver, noMilk] = words.pair;
  const [wasted, allergies] = words.groups;

  const made = lines([
    '  <div class="pair">',
    ...card('left-over', 'case', leftOver, kitchen(leftOver)),
    ...card('no-milk', 'case case-milk', noMilk, drawing(noMilk, hand)),
    '  </div>',
    '',
    '  <details class="ask" data-reveal>',
    `    <summary class="ask-row" id="more-questions"><span class="faq-q">${html(words.link)}</span>${plus}</summary>`,
    '    <div class="ask-in">',
    `      <h2 class="vh">${html(words.name)}</h2>`,
    '      <div class="ask-groups">',
    ...group('wasted-food', wasted, plus, `<h3 class="ask-name" id="wasted-food">${html(wasted.title)}</h3>`),
    // Two addresses lead to this title, app.js opens a different lot for each, and either can take the focus.
    ...group('food-allergies', allergies, plus, `<h3 class="ask-name" id="food-allergies" tabindex="-1"><span id="food-allergies-open" tabindex="-1">${html(allergies.title)}</span></h3>`),
    '      </div>',
    `      <p class="ask-end">${last(words, address)}</p>`,
    '    </div>',
    '  </details>',
  ]);

  const [part] = has('part made here, down to the stores', new RegExp(`${START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?(?=\\n  <div class="stores" data-reveal>)`));
  const { question: asked, answer } = words.skip;
  const [row, before] = has(`question "${asked}"`, new RegExp(`(<span class="faq-q">${asked.replace('?', '\\?')}</span>.*</summary>\\n\\s*)<p>.*</p>`));
  const linked = html(answer).replace(/food allergies\.$/, '<a href="#food-allergies">food allergies</a>.');
  if (linked === html(answer)) throw new Error('The answer about skipping foods no longer ends on "food allergies."');
  return home.replace(part, () => `${START}${made}\n`).replace(row, () => `${before}<p>${linked}</p>`);
}
