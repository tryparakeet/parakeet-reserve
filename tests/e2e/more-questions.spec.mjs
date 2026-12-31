// The home's pair of cards, the card under it and what that opens (SITE-31; parakeet-app's docs/SITE-31-THE-HAND-OFF.md):
// - every word as the opened page draws it, from data/more-questions.json, by taps alone, with the script on and off;
// - the hand-off's numbers at 393 and 375 (a phone), 1024, half way at 1232 and 1440 (a computer);
// - at ten widths from 320 to 1440, at 200% zoom and in letters twice as large, closed and with everything open: nothing over
//   the side, no text cut or over another, the pair level from 900 wide, and the drawing to the card's very edge with no light
//   line under it;
// - no answer ends on one word;
// - what VoiceOver gets, the keyboard's order, targets of 44 px, and nothing that moves.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, ROOT, bbox, frames, sideways } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const WORDS = JSON.parse(readFileSync(join(ROOT, 'data', 'more-questions.json'), 'utf8'));
const LAST = WORDS.last.replace('{address}', 'support.parakeet@gmail.com').replace('{day}', WORDS.day).replace('{labels}', WORDS.labels);
const [WASTED, ALLERGIES] = WORDS.groups;
const QUESTIONS = [...WASTED.questions, ...ALLERGIES.questions];

const IPHONE = { userAgent: REAL_UAS.safari_ios };
const MAC = { isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac };
const PHONE_AND_COMPUTER = [
  { name: 'an iPhone at 393x852', use: { viewport: { width: 393, height: 852 }, ...IPHONE }, computer: false },
  { name: 'a computer at 1440x900', use: { viewport: { width: 1440, height: 900 }, ...MAC }, computer: true }
];

async function load(page, path = '/') {
  await page.goto(path);
  await expect(page.locator('h1')).toHaveText('What’s for dinner this week?');
  await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
  await frames(page);
}

/** The card under the pair and every question in it, open or closed. */
const openAll = (page, open = true) => page.evaluate((to) => { for (const d of document.querySelectorAll('.ask, .ask details')) d.open = to; }, open);

/** Taps `row` in the middle of the window, clear of a phone's pinned bar and a computer's held header. */
async function tap(row) {
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await row.click();
}

/* ---------- every word, by taps alone ---------- */

/** Every text drawn in the part, in the page's order. A closed question's answer has a box but isn't drawn. */
const drawn = (page) => page.evaluate(() => [...document.querySelectorAll('.pair :is(h2, p), .ask :is(summary, h2, h3, p)')]
  .filter((el) => el.checkVisibility()).map((el) => el.textContent.trim().replace(/\s+/g, ' ')));

const PAIR = WORDS.pair.flatMap(({ title, does, cannot, head = [], rows = [] }) => [title, does, cannot, ...[head, ...rows].map((row) => row.join(' ')).filter(Boolean)]);

for (const { name, use } of PHONE_AND_COMPUTER) {
  for (const js of [true, false]) {
    test.describe(`${name}, the script ${js ? 'on' : 'off'}`, () => {
      test.use({ ...use, javaScriptEnabled: js });

      test('the pair shows; the card under it opens at a tap, then each question in it, and every word is the data\'s', async ({ page }) => {
        await page.goto('/');
        expect(await drawn(page), 'closed').toEqual([...PAIR, WORDS.link]);
        const row = page.locator('.ask-row');
        await tap(row);
        const inside = (answers) => [...PAIR, WORDS.link, WORDS.name, ...WORDS.groups.flatMap(({ title, questions }) => [title, ...questions.flatMap(({ question, answer }) => [question, ...(answers ? answer : [])])]), LAST];
        expect(await drawn(page), 'open, its questions closed').toEqual(inside(false));
        for (const { question } of QUESTIONS) await tap(page.locator('.ask summary', { hasText: question }));
        expect(await drawn(page), 'every question open').toEqual(inside(true));
        expect(await page.evaluate(() => [...document.querySelectorAll('.ask .faq-v')].map((v) => getComputedStyle(v).opacity)), 'each plus a minus').toEqual(Array(15).fill('0'));
        await tap(row);
        expect(await drawn(page), 'closed again').toEqual([...PAIR, WORDS.link]);
        expect(await page.evaluate(() => getComputedStyle(document.querySelector('.ask-row .faq-v')).opacity), 'its plus again').toBe('1');
      });
    });
  }
}

/* ---------- the hand-off's numbers ---------- */

const PHONE = {
  use: IPHONE, computer: false, side: 12, pad: 20, r: '28px', top: 28, bottom: 24,
  title: '24px 31px -0.24px', text: '17px 24px', textUnder: 8, line: 16, underLine: 14,
  box: { under: 24, r: '20px', sides: 16, height: 233 }, handUnder: 12,
  row: { r: '28px', words: '17px 24px', plus: 20 },
  card: { pad: '24px 20px 8px', r: '28px', title: '24px 31px -0.24px', list: 4, question: '17px 24px', rows: 56, plus: 20, apart: 8 },
  end: { text: '17px 24px', under: 16, next: 24, most: Infinity }
};
const NUMBERS = [
  { name: '393x852', viewport: { width: 393, height: 852 }, ...PHONE },
  { name: '375x667', viewport: { width: 375, height: 667 }, ...PHONE },
  {
    name: '1024x768', viewport: { width: 1024, height: 768 }, use: MAC, computer: true, side: 32, pad: 32, r: '36px', top: 32, bottom: 32,
    title: '28px 36px -0.56px', text: '17px 25px', textUnder: 12, line: 16, underLine: 16,
    box: { under: 24, r: '24px', sides: 20, height: 245 }, handUnder: 12,
    row: { r: '32px', words: '20px 28px', plus: 24, height: 80 },
    card: { pad: '32px 32px 8px', r: '32px', title: '24px 32px -0.48px', list: 8, question: '17px 24px', rows: 64, plus: 24, apart: 12 },
    end: { text: '17px 25px', under: 24, next: 32, most: 720 }
  },
  {
    name: 'half way, 1232x900', viewport: { width: 1232, height: 900 }, use: MAC, computer: true, side: 36, pad: 40, r: '36px', top: 40, bottom: 40,
    title: '32px 40px -0.64px', text: '18px 26px', textUnder: 14, line: 18, underLine: 18,
    box: { under: 28, r: '24px', sides: 22, height: 245 }, handUnder: 16,
    row: { r: '34px', words: '22px 30px', plus: 26, height: 88 },
    card: { pad: '36px 40px 10px', r: '34px', title: '28px 36px -0.56px', list: 8, question: '18.5px 26px', rows: 68, plus: 26, apart: 14 },
    end: { text: '18px 26px', under: 24, next: 32, most: 790 }
  },
  {
    name: '1440x900', viewport: { width: 1440, height: 900 }, use: MAC, computer: true, side: 40, pad: 48, r: '36px', top: 48, bottom: 48,
    title: '36px 44px -0.72px', text: '19px 27px', textUnder: 16, line: 20, underLine: 20,
    box: { under: 32, r: '24px', sides: 24, height: 245 }, handUnder: 20,
    row: { r: '36px', words: '24px 32px', plus: 28, height: 96 },
    card: { pad: '40px 48px 12px', r: '36px', title: '32px 40px -0.64px', list: 8, question: '20px 28px', rows: 72, plus: 28, apart: 16 },
    end: { text: '19px 27px', under: 24, next: 32, most: 860 }
  }
];
const INK = 'rgb(14, 27, 38)', INK_70 = 'rgba(14, 27, 38, 0.7)', INK_62 = 'rgba(14, 27, 38, 0.62)', INK_10 = 'rgba(14, 27, 38, 0.1)';
const WHITE = 'rgb(255, 255, 255)', CREAM = 'rgb(251, 246, 236)', SKY_SOFT = 'rgb(227, 241, 252)';

for (const n of NUMBERS) {
  test.describe(`the hand-off's numbers, ${n.name}`, () => {
    test.use({ viewport: n.viewport, ...n.use });

    test('the pair, the rows from My Kitchen, the drawing, the card under them, what it opens and the last lines', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await load(page);
      await openAll(page);
      await frames(page);
      const m = await page.evaluate(() => {
        const all = (sel) => [...document.querySelectorAll(sel)];
        const one = (sel) => document.querySelector(sel);
        const box = (el) => { const r = (typeof el === 'string' ? one(el) : el).getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: innerWidth - r.right, x: r.right, width: r.width, height: r.height }; };
        const cs = (el) => getComputedStyle(typeof el === 'string' ? one(el) : el);
        const font = (el) => `${cs(el).fontSize} ${cs(el).lineHeight}`;
        const spaced = (el) => `${font(el)} ${Math.round(parseFloat(cs(el).letterSpacing) * 100) / 100}px`;
        const shape = (el) => ({ background: cs(el).backgroundColor, line: `${cs(el).borderTopWidth} ${cs(el).borderTopColor}`, r: cs(el).borderTopLeftRadius });
        const cards = all('.case').map((card) => {
          const [title, does, cannot] = ['title', 'does', 'cannot'].map((part) => card.querySelector(`.case-${part}`));
          const picture = card.lastElementChild;
          return {
            ...shape(card), box: box(card), title: { font: spaced(title), weight: cs(title).fontWeight, color: cs(title).color, wrap: cs(title).textWrapStyle, ...box(title) },
            does: { font: font(does), color: cs(does).color, ...box(does) },
            cannot: { font: font(cannot), color: cs(cannot).color, line: `${cs(cannot).borderTopWidth} ${cs(cannot).borderTopColor}`, under: parseFloat(cs(cannot).paddingTop), ...box(cannot) },
            picture: { margin: parseFloat(cs(picture).marginTop), ...box(picture) }
          };
        });
        const groups = all('.ask-group').map((group) => {
          const long = [...group.querySelectorAll('details')].find((d) => d.querySelectorAll('p').length > 1);
          const [first, second] = long.querySelectorAll('p');
          return {
            ...shape(group), box: box(group), pad: cs(group).padding, title: spaced(group.querySelector('h3')), weight: cs(group.querySelector('h3')).fontWeight,
            list: box(group.querySelector('.faq-list')).top - box(group.querySelector('h3')).bottom,
            lines: [...group.querySelectorAll('details')].map((d) => (cs(d).borderTopWidth === '0px' ? '' : `${cs(d).borderTopWidth} ${cs(d).borderTopColor}`)),
            question: font(group.querySelector('.faq-q')), rows: [...new Set([...group.querySelectorAll('summary')].map((s) => Math.min(box(s).height, 1000)))].sort((a, b) => a - b)[0],
            plus: box(group.querySelector('.faq-plus')).width, plusAt: box(group.querySelector('.faq-plus')).right,
            answer: font(first), answerColor: cs(first).color,
            apart: box(second).top + parseFloat(cs(second).paddingTop) - (box(first).bottom - parseFloat(cs(first).paddingBottom))
          };
        });
        const next = all('.stores, .facts').find((el) => el.getClientRects().length);
        const svg = one('.hand svg'), hand = box('.hand');
        return {
          cards, groups, tile: box('.tile-yours'), next: { name: next.className, ...box(next) },
          kitchen: { ...shape('.kitchen'), ...box('.kitchen'), sides: parseFloat(cs('.kitchen').paddingLeft) },
          head: { name: `${spaced('.kitchen-head b')} ${cs('.kitchen-head b').fontWeight} ${cs('.kitchen-head b').color}`, until: `${font('.kitchen-head span')} ${cs('.kitchen-head span').color}`, pad: cs('.kitchen-head').padding },
          rows: all('.kitchen-row').map((row) => {
            const [food, left, day] = row.children;
            return { line: `${cs(row).borderTopWidth} ${cs(row).borderTopColor}`, pad: [parseFloat(cs(row).paddingTop), parseFloat(cs(row).paddingBottom)], food: `${font(food)} ${cs(food).fontWeight} ${cs(food).color}`, left: `${font(left)} ${cs(left).color}`, day: `${font(day)} ${cs(day).fontWeight} ${cs(day).color} ${cs(day).fontStyle}`, level: box(food).top - box(day).top, under: box(left).top - box(food).bottom, whole: box(left).width - box(row).width, atRight: box(day).x - box(row).x };
          }),
          hand, drawing: { width: svg.getBoundingClientRect().width, top: svg.getBoundingClientRect().top + scrollY - hand.top, left: svg.getBoundingClientRect().left - hand.left },
          row: { ...shape('.ask-row'), ...box('.ask-row'), pad: cs('.ask-row').padding, words: font('.ask-row .faq-q'), spacing: cs('.ask-row .faq-q').letterSpacing, weight: cs('.ask-row .faq-q').fontWeight, plus: box('.ask-row .faq-plus').width, plusAt: box('.ask-row .faq-plus').right },
          end: { ...box('.ask-end'), font: font('.ask-end'), color: cs('.ask-end').color },
          page: box('.page')
        };
      });

      const [left, milk] = m.cards;
      // the pair: 16 under the price's card, at the page's sides
      expect(left.box.top - m.tile.bottom).toBeCloseTo(16, 1);
      expect(left).toMatchObject({ background: WHITE, line: `1px ${INK_10}`, r: n.r });
      expect(milk).toMatchObject({ background: SKY_SOFT, r: n.r });
      expect(milk.line, 'no edge line on the sky').toMatch(/^0px/);
      expect(left.box.left - m.page.left).toBeCloseTo(n.side, 1);
      expect(milk.box.right - m.page.right).toBeCloseTo(n.side, 1);
      if (n.computer) {
        expect(milk.box.left - left.box.x, 'two columns 16 apart').toBeCloseTo(16, 1);
        expect(milk.box.width, 'as wide as each other').toBeCloseTo(left.box.width, 1);
        expect([milk.box.top, milk.box.bottom]).toEqual([left.box.top, left.box.bottom]);
        expect(left.title.wrap).toBe('balance');
      } else {
        expect(milk.box.top - left.box.bottom, 'one under the other').toBeCloseTo(16, 1);
        expect([milk.box.left, milk.box.right]).toEqual([left.box.left, left.box.right]);
      }
      for (const card of m.cards) {
        expect(card.title).toMatchObject({ font: n.title, weight: '700', color: INK });
        expect(card.does).toMatchObject({ font: n.text, color: INK_70 });
        expect(card.cannot).toMatchObject({ font: n.text, color: INK, line: `1px ${INK_10}` });
        expect(card.title.top - card.box.top, 'the card\'s padding, with its line or without').toBeCloseTo(n.top + 1, 1);
        for (const text of [card.title, card.does, card.cannot]) expect([text.left - card.box.left, text.right - card.box.right].map((side) => Math.round(side * 10) / 10)).toEqual([n.pad + 1, n.pad + 1]);
        expect(card.does.top - card.title.bottom).toBeCloseTo(n.textUnder, 1);
        if (!n.computer) expect(card.cannot.top - card.does.bottom, 'the line under the first text').toBeCloseTo(n.line, 1);
        expect(card.cannot.under, 'the second text under the line').toBeCloseTo(n.underLine, 1);
      }
      expect(Math.min(...m.cards.map((card) => card.cannot.top - card.does.bottom)), 'on a computer the longer of the two first texts sets both lines').toBeCloseTo(n.line, 1);

      // the rows from My Kitchen
      expect(left.picture.margin).toBeCloseTo(n.box.under, 1);
      expect(m.kitchen).toMatchObject({ background: CREAM, r: n.box.r, sides: n.box.sides });
      expect(m.kitchen.line).toMatch(/^0px/);
      expect(m.kitchen.height).toBeCloseTo(n.box.height, 1);
      expect(left.box.bottom - m.kitchen.bottom, 'its end at the card\'s padding').toBeCloseTo(n.bottom + 1, 1);
      expect(m.head).toEqual({ name: `17px 22px -0.17px 700 ${INK}`, until: `13px 18px ${INK_62}`, pad: n.computer ? '18px 0px 12px' : '14px 0px 10px' });
      expect(m.rows).toHaveLength(3);
      for (const [i, row] of m.rows.entries()) {
        expect(row).toMatchObject({ line: `1px ${INK_10}`, food: `17px 22px 400 ${INK}`, left: `13px 18px ${INK_62}`, day: `15px 22px 600 ${i ? INK_70 : INK} normal`, pad: [10, i < 2 ? 10 : n.computer ? 20 : 14] });
        for (const zero of [row.level, row.under, row.whole, row.atRight]) expect(zero).toBeCloseTo(0, 1);
      }

      // the drawing, from edge to edge and to the card's end
      expect(milk.picture.margin).toBeCloseTo(n.handUnder, 1);
      expect([m.hand.left, m.hand.right]).toEqual([milk.box.left, milk.box.right]);
      expect(m.hand.bottom, 'its box ends with the card').toBeCloseTo(milk.box.bottom, 1);
      expect(m.drawing.top).toBeCloseTo(0, 1);
      if (n.computer) {
        expect(m.hand.height).toBeGreaterThanOrEqual(280);
        expect(m.drawing.width).toBeCloseTo(408, 1);
        expect(m.drawing.left).toBeCloseTo(m.hand.width / 2 - 184, 1);
      } else {
        expect(m.hand.width / m.hand.height).toBeCloseTo(369 / 289, 2);
        expect(m.drawing.width / m.hand.width).toBeCloseTo(0.9973, 3);
        expect(m.drawing.left / m.hand.width).toBeCloseTo(0.0352, 3);
      }

      // the card under the pair
      expect(m.row.top - milk.box.bottom).toBeCloseTo(16, 1);
      expect([m.row.left, m.row.right]).toEqual([left.box.left, milk.box.right]);
      expect(m.row).toMatchObject({ background: WHITE, line: `1px ${INK_10}`, r: n.row.r, words: n.row.words, weight: '600', pad: n.computer ? `16px ${n.pad}px` : '24px 20px' });
      if (n.computer) {
        expect(m.row.height).toBeCloseTo(n.row.height, 1);
        expect(parseFloat(m.row.spacing) / parseFloat(n.row.words)).toBeCloseTo(-0.01, 4);
      }
      expect(m.row.plus).toBeCloseTo(n.row.plus, 1);

      // what it opens
      const [wasted, allergies] = m.groups;
      expect(wasted.box.top - m.row.bottom).toBeCloseTo(16, 1);
      if (n.computer) {
        expect([wasted.box.left, wasted.box.width, allergies.box.left, allergies.box.width], 'in the pair\'s two columns').toEqual([left.box.left, left.box.width, milk.box.left, milk.box.width]);
        expect(allergies.box.top).toBe(wasted.box.top);
        expect(allergies.box.height, 'each as tall as its own answers').toBeGreaterThan(wasted.box.height + 100);
      } else {
        expect(allergies.box.top - wasted.box.bottom).toBeCloseTo(16, 1);
        expect([allergies.box.left, allergies.box.right]).toEqual([left.box.left, left.box.right]);
      }
      expect(allergies.plusAt, 'its pluses in line with the one above them').toBeCloseTo(m.row.plusAt, 1);
      for (const group of m.groups) {
        expect(group).toMatchObject({ background: WHITE, line: `1px ${INK_10}`, r: n.card.r, pad: n.card.pad, title: n.card.title, weight: '700', answer: n.text, answerColor: INK_70 });
        expect(group.list).toBeCloseTo(n.card.list, 1);
        expect(group.lines, 'a hairline between two questions, and none over the first').toEqual(['', ...Array(6).fill(`1px ${INK_10}`)]);
        const [size, line] = group.question.split(' ').map(parseFloat);
        const [wantSize, wantLine] = n.card.question.split(' ').map(parseFloat);
        expect(size).toBeCloseTo(wantSize, 1);
        expect(line).toBeCloseTo(wantLine, 1);
        expect(group.rows).toBeCloseTo(n.card.rows, 1);
        expect(group.plus).toBeCloseTo(n.card.plus, 1);
        expect(group.apart, 'a long answer\'s paragraphs').toBeCloseTo(n.card.apart, 1);
      }

      // the last lines
      expect(m.end).toMatchObject({ font: n.end.text, color: INK_70 });
      expect(m.end.left - left.box.left, 'in line with the cards\' words').toBeCloseTo(n.pad + 1, 1);
      expect(m.end.width).toBeLessThanOrEqual(n.end.most);
      expect(m.end.top - Math.max(wasted.box.bottom, allergies.box.bottom)).toBeCloseTo(n.end.under, 1);
      expect(m.next.name).toBe(n.computer ? 'facts' : 'stores');
      expect(m.next.top - m.end.bottom).toBeCloseTo(n.end.next, 1);
    });
  });
}

/* ---------- ten widths and 200% zoom: nothing over the side, nothing cut ---------- */

const texts = '.pair :is(h2, p, b, span, em), .hand text, .ask :is(.faq-q, h3, p)';

/** What's wrong with the part as it's drawn now, if anything. The label's words are drawn at the drawing's size, which may
 *  leave them smaller than the pack has room for but never larger: `label` false leaves them out. */
const faults = (page, { label = true } = {}) => page.evaluate(({ selector, label }) => {
  const out = [];
  const box = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
  const say = (el, what) => out.push(`${el.className?.baseVal ?? el.className ?? el.tagName} "${el.textContent.trim().slice(0, 30)}": ${what}`);
  for (const el of document.querySelectorAll(selector)) {
    if (!el.checkVisibility()) continue;
    const words = box(el);
    const card = (el.closest('.kitchen, .case, .ask-group, .ask-row') ?? document.querySelector('.page')).getBoundingClientRect();
    if (words.left < card.left + 10 || words.right > card.right - 10) say(el, 'closer than 10 to its card\'s side');
    if (words.top < card.top - 0.5 || words.bottom > card.bottom + 0.5) say(el, 'over its card\'s end');
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline' && !(el instanceof SVGElement)) say(el, 'wider than its box');
  }
  // two texts on one line of the rows, and a question and its plus, keep clear of each other
  for (const row of document.querySelectorAll('.kitchen-head, .kitchen-row')) {
    const [first, , last = row.lastElementChild] = row.children;
    if (box(first).bottom > box(last).top && box(first).right > box(last).left - 8) say(row, 'its two ends meet');
  }
  for (const row of document.querySelectorAll('.ask summary')) {
    if (row.checkVisibility() && box(row.querySelector('.faq-q')).right > row.querySelector('.faq-plus').getBoundingClientRect().left - 8) say(row, 'its words meet the plus');
  }
  // the label's words stay on the pack, in whatever letters the page has
  const pack = document.querySelector('.hand svg g path:nth-of-type(2)').getBoundingClientRect();
  if (label) for (const text of document.querySelectorAll('.hand text')) if (text.getBoundingClientRect().right > pack.right - 4) say(text, 'over the pack\'s edge');
  // the drawing fills its box, which ends with the card
  const [card, hand, svg] = ['.case-milk', '.hand', '.hand svg'].map((sel) => document.querySelector(sel).getBoundingClientRect());
  if (Math.abs(card.bottom - hand.bottom) > 0.1 || svg.bottom < hand.bottom) out.push('the drawing doesn\'t reach the card\'s end');
  if (Math.abs(card.left - hand.left) > 0.1 || Math.abs(card.right - hand.right) > 0.1) out.push('the drawing\'s box doesn\'t reach the card\'s sides');
  // the pair: level from 900 wide, one under the other below
  const tops = [...document.querySelectorAll('.case')].map((el) => ['.case-title', '.case-does', '.case-cannot'].map((sel) => Math.round(el.querySelector(sel).getBoundingClientRect().top * 10) / 10));
  const level = String(tops[0]) === String(tops[1]);
  if (level !== (innerWidth >= 900)) out.push(`the pair's rows stand at ${tops[0]} and ${tops[1]}`);
  return out;
}, { selector: texts, label });

/** The colours of twelve pixels, one under the other, down the sleeve and over the card's end. */
async function sleeveEnd(page) {
  await page.locator('.hand').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const at = await page.evaluate(() => {
    const card = document.querySelector('.case-milk').getBoundingClientRect(), svg = document.querySelector('.hand svg').getBoundingClientRect();
    return { x: Math.round(svg.left + svg.width * 0.86), y: Math.round(card.bottom) - 6 };
  });
  const png = (await page.screenshot({ clip: { ...at, width: 1, height: 12 } })).toString('base64');
  const reader = await page.context().newPage();
  const colors = await reader.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
    canvas.drawImage(picture, 0, 0);
    const pixels = canvas.getImageData(0, 0, 1, picture.height).data;
    return Array.from({ length: picture.height }, (_, i) => [...pixels.slice(i * 4, i * 4 + 3)]);
  }, png);
  await reader.close();
  return colors;
}

/** The sleeve runs down to the card's end, and the page's cream comes next: between them one pixel at most, a blend of the
 *  two and never the card's own light sky. */
async function expectNoLightLine(page, what) {
  const colors = await sleeveEnd(page);
  const ofTheSleeve = ([r, g, b]) => r <= 79 && g <= 168 && b <= 232;   // its sky, its ink, or between the two
  const isCream = ([r, g, b]) => r === 251 && g === 246 && b === 236;
  const from = colors.findIndex((c) => !ofTheSleeve(c)), to = colors.findIndex(isCream);
  const all = `${what}: ${JSON.stringify(colors)}`;
  expect(from, all).toBeGreaterThan(3);
  expect(to - from, all).toBeLessThanOrEqual(1);
  expect(colors.slice(from, to).every(([, , blue]) => blue <= 240), all).toBe(true);
  expect(colors.slice(to).every(isCream), all).toBe(true);
}

for (const w of [
  { name: 'an iPhone\'s page', use: { viewport: { width: 393, height: 852 }, ...IPHONE }, widths: [320, 375, 393, 430, 768, 899] },
  { name: 'a computer\'s page', use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, ...MAC }, widths: [900, 1024, 1280, 1440] },
  { name: 'a 393 iPhone at 200% zoom', use: { viewport: { width: 196, height: 426 }, ...IPHONE }, widths: [196], zoomed: true }
]) {
  test.describe(w.name, () => {
    test.use(w.use);

    test(`from ${w.widths[0]} to ${w.widths.at(-1)} wide, closed and with everything open: nothing over the side, nothing cut, the drawing to the card's very edge`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await load(page);
      for (const width of w.widths) {
        await page.setViewportSize({ width, height: w.use.viewport.height });
        for (const open of [false, true]) {
          await openAll(page, open);
          await frames(page);
          const what = `${width} wide, ${open ? 'open' : 'closed'}`;
          expect(await faults(page, { label: !w.zoomed }), what).toEqual([]);
          const { inner, width: over, moved, out } = await sideways(page);
          expect({ inner, over, moved, out }, what).toEqual({ inner: 0, over: 0, moved: 0, out: [] });
        }
        await expectNoLightLine(page, `${width} wide`);
      }
    });
  });
}

// Safari and Firefox can enlarge the letters alone, while the boxes around them stay as they are.
for (const w of [
  { name: 'an iPhone', use: { viewport: { width: 393, height: 852 }, ...IPHONE }, widths: [320, 375, 393] },
  { name: 'a computer', use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, ...MAC }, widths: [900, 1024, 1440] }
]) {
  test.describe(w.name, () => {
    test.use(w.use);

    test('in letters half as large again and twice as large: no text over another or over its card\'s side, and the drawing still to the card\'s end', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (const width of w.widths) {
        for (const times of [1.5, 2]) {
          await page.setViewportSize({ width, height: w.use.viewport.height });
          await load(page);
          await openAll(page);
          await page.evaluate((by) => {
            const all = [...document.querySelectorAll('.pair :is(h2, p, b, span, em), .ask :is(.faq-q, h3, p)')].map((el) => [el, getComputedStyle(el)]).map(([el, cs]) => [el, parseFloat(cs.fontSize) * by, parseFloat(cs.lineHeight) * by]);
            for (const [el, size, line] of all) { el.style.fontSize = `${size}px`; el.style.lineHeight = `${line}px`; }
          }, times);
          await frames(page);
          const what = `${width} wide, ${times} times as large`;
          expect(await faults(page, { label: false }), what).toEqual([]);
          const { inner, width: over } = await sideways(page);
          expect({ inner, over }, what).toEqual({ inner: 0, over: 0 });
          await expectNoLightLine(page, what);
        }
      }
    });
  });
}

/* ---------- no answer ends on one word (parakeet-app's docs/SITE-27) ---------- */

for (const w of [
  { name: 'an iPhone', use: { viewport: { width: 393, height: 852 }, ...IPHONE }, widths: [320, 335, 360, 375, 390, 393, 402, 430, 440] },
  { name: 'a computer', use: { viewport: { width: 1280, height: 800 }, ...MAC }, widths: [900, 1024, 1152, 1280, 1366, 1440, 1512, 1920] }
]) {
  test.describe(w.name, () => {
    test.use(w.use);

    test(`no text of the pair, no answer and not the last lines end on one word, from ${w.widths[0]} to ${w.widths.at(-1)} wide`, async ({ page }) => {
      await load(page);
      await openAll(page);
      for (const width of w.widths) {
        await page.setViewportSize({ width, height: w.use.viewport.height });
        await frames(page);
        const alone = await page.evaluate(() => [...document.querySelectorAll('.case > p, .ask-group details p, .ask-end')].map((p) => {
          const words = [];
          const nodes = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          while (nodes.nextNode()) {
            for (const { 0: word, index } of nodes.currentNode.data.matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(nodes.currentNode, index);
              range.setEnd(nodes.currentNode, index + word.length);
              const { top, bottom } = range.getBoundingClientRect();
              words.push({ word, middle: Math.round((top + bottom) / 2) });
            }
          }
          const last = words.filter(({ middle }) => Math.abs(middle - words.at(-1).middle) < 6);
          return last.length < 2 && words.length > last.length ? `${p.textContent.slice(0, 40)}… ${last[0].word}` : null;
        }).filter(Boolean));
        expect(alone, `${width} wide`).toEqual([]);
      }
    });
  });
}

/* ---------- VoiceOver, the keyboard, targets and motion ---------- */

for (const { name, use } of PHONE_AND_COMPUTER) {
  test.describe(name, () => {
    test.use(use);

    test('what VoiceOver gets: each card by its title, one line for each picture and nothing of what\'s in it, the hidden name, and the titles in order', async ({ page }) => {
      await load(page);
      const [leftOver, noMilk] = WORDS.pair;
      const quoted = (text) => JSON.stringify(text);
      expect(await page.locator('.pair').ariaSnapshot()).toBe([leftOver, noMilk].flatMap(({ title, does, cannot, picture }) => [
        `- region ${quoted(title)}:`,
        `  - heading ${quoted(title)} [level=2]`,
        `  - paragraph: ${does}`,
        `  - paragraph: ${cannot}`,
        `  - 'img ${quoted(picture)}'`   // in quotes, since the line has a colon in it
      ]).join('\n'));
      expect(await page.locator('.ask').ariaSnapshot(), 'closed, only its row').toBe(`- group: ${WORDS.link}`);

      await tap(page.locator('.ask-row'));
      const roles = (await page.locator('.ask').ariaSnapshot()).split('\n').map((line) => line.trim()).filter((line) => /^- (region|heading|img)/.test(line));
      expect(roles).toEqual([
        `- heading ${quoted(WORDS.name)} [level=2]`,
        `- region ${quoted(WASTED.title)}:`, `- heading ${quoted(WASTED.title)} [level=3]`,
        `- region ${quoted(ALLERGIES.title)}:`, `- heading ${quoted(ALLERGIES.title)} [level=3]`
      ]);
      const hidden = await bbox(page.locator('.ask .vh'));
      expect(Math.max(hidden.width, hidden.height), 'the name is for VoiceOver alone').toBeLessThanOrEqual(1);
    });

    test('with the keyboard alone: the row, its fourteen questions in order and the address, each with its ring, and what\'s closed is passed over', async ({ page }) => {
      await load(page);
      const at = () => page.evaluate(() => [document.activeElement.textContent.trim(), getComputedStyle(document.activeElement).outlineStyle]);
      await page.locator('.ask-row').focus();
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement.closest('.ask')), 'closed, the row leads out of the part').toBeNull();
      await page.keyboard.press('Shift+Tab');
      expect(await at()).toEqual([WORDS.link, 'solid']);
      await page.keyboard.press('Enter');
      for (const { question } of QUESTIONS) {
        await page.keyboard.press('Tab');
        expect(await at()).toEqual([question, 'solid']);
      }
      await page.keyboard.press('Space');
      await expect(page.locator('.ask-group details[open]')).toHaveCount(1);
      await expect(page.getByText(QUESTIONS.at(-1).answer[0], { exact: true })).toBeVisible();
      await page.keyboard.press('Tab');
      expect(await at()).toEqual(['support.parakeet@gmail.com', 'solid']);
    });

    test('every target is 44 px tall or more, the two links too', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await load(page);
      await openAll(page);
      expect(await page.evaluate(() => [...document.querySelectorAll('.ask summary')].filter((s) => s.getBoundingClientRect().height < 44).length)).toBe(0);
      await tap(page.locator('#faq summary', { hasText: WORDS.skip.question }));
      for (const link of [page.locator('.ask-end a'), page.locator('#faq a')]) {
        await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const got = await link.evaluate((a) => {
          const cs = getComputedStyle(a), r = a.getClientRects()[0];
          const hit = (y) => { const el = document.elementFromPoint((r.left + r.right) / 2, y); return el === a; };
          const middle = (r.top + r.bottom) / 2;
          return { look: `${cs.color} ${cs.fontWeight} ${cs.textDecorationLine}`, lines: a.getClientRects().length, target: getComputedStyle(a, '::after').height, hits: [hit(middle - 21), hit(middle), hit(middle + 21)] };
        });
        expect(got).toEqual({ look: `${INK} 600 underline`, lines: 1, target: '44px', hits: [true, true, true] });
      }
      expect(await page.locator('.ask-end a').getAttribute('href')).toBe('mailto:support.parakeet@gmail.com');
    });

    test('opening it moves nothing, with Reduce Motion or without; with it, nothing waits to rise either', async ({ page }) => {
      for (const reducedMotion of ['no-preference', 'reduce']) {
        await page.emulateMedia({ reducedMotion });
        await load(page);
        if (reducedMotion === 'reduce') expect(await page.locator('.pair .wait, .ask.wait').count()).toBe(0);
        await page.locator('.ask-row').evaluate((el) => el.scrollIntoView({ block: 'center' }));
        if (reducedMotion === 'no-preference') await expect(page.locator('.ask')).toHaveClass(/\bin\b/);
        await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
        const got = await page.locator('.ask-row').evaluate((row) => {
          row.click();
          const parts = [row.parentElement, ...row.parentElement.querySelectorAll('*')];
          return {
            open: row.parentElement.open, shown: document.querySelector('.ask-group').getBoundingClientRect().height > 100,
            timed: parts.filter((el) => getComputedStyle(el).transitionDuration.split(',').some((d) => parseFloat(d) > 0)).length,
            running: row.parentElement.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
          };
        });
        expect(got, reducedMotion).toEqual({ open: true, shown: true, timed: 0, running: 0 });
      }
    });
  });
}
