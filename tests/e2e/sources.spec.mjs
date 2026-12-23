// Recipes from (SITE-10 §2.3; Umyt, Dec 13; SITE-13; SITE-18): the twelve sources as the stores' chips. A name that doesn't fit
// its row wraps, and its chip grows with its lines, its board height the least, with the same ring, corners
// and type, its corners the board chip's own (half its board height). At 320 wide and at 200% zoom no chip's words leave its ring (the pill's rounded ends included),
// no two chips overlap, and every chip stays inside the tile; at the boards' sizes no chip wraps and every
// chip is its board height.

import { test, expect, TAGGED_QS, frames } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const MAC = { isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac };

async function load(page) {
  await page.goto(TAGGED_QS);
  await expect(page.locator('h1')).toHaveText('What’s for dinner this week?');
  await page.locator('.sources').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => !document.querySelector('.sources').classList.contains('wait'));
  await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
  await frames(page, 3);
}

// Each chip as drawn: its box, the inside of its ring and the ring's corner radius, its words' boxes, line by
// line, and its type; the tile's box beside them.
function chips(page) {
  return page.evaluate(() => {
    const tile = document.querySelector('.sources');
    const t = tile.getBoundingClientRect();
    return {
      tile: { top: t.top, bottom: t.bottom, left: t.left, right: t.right },
      chips: [...tile.querySelectorAll('.chip')].map((a) => {
        const r = a.getBoundingClientRect();
        const cs = getComputedStyle(a);
        const ring = parseFloat(cs.borderTopWidth);
        const words = document.createRange();
        words.selectNodeContents(a);
        const rects = [...words.getClientRects()].filter((x) => x.width > 0);
        return {
          name: a.textContent,
          box: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height },
          inner: { top: r.top + ring, bottom: r.bottom - ring, left: r.left + ring, right: r.right - ring, radius: Math.min(parseFloat(cs.borderTopLeftRadius), r.height / 2) - ring },
          words: rects.map((x) => ({ top: x.top, bottom: x.bottom, left: x.left, right: x.right })),
          lines: new Set(rects.map((x) => Math.round(x.top))).size,
          look: [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, cs.borderTopLeftRadius, cs.backgroundColor, cs.fontWeight, cs.lineHeight, cs.color, cs.textDecorationLine]
        };
      })
    };
  });
}

// A point is inside the ring's inside: the rectangle with its corners rounded by the ring's radius.
function insideRing(x, y, inner) {
  const e = 0.5;
  if (x < inner.left - e || x > inner.right + e || y < inner.top - e || y > inner.bottom + e) return false;
  const rad = inner.radius;
  const cx = Math.min(Math.max(x, inner.left + rad), inner.right - rad);
  const cy = Math.min(Math.max(y, inner.top + rad), inner.bottom - rad);
  return Math.hypot(x - cx, y - cy) <= rad + e;
}

const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

// the stores' chip: its ring, its corners (half its board height: the board chip's own), its fill and its type
const look = (board) => ['1px', 'solid', 'rgba(14, 27, 38, 0.1)', `${board / 2}px`, 'rgb(255, 255, 255)', '500', '20px', 'rgb(14, 27, 38)', 'none'];

const NARROW = [
  { width: 320, height: 568, use: { userAgent: REAL_UAS.safari_ios }, name: 'an iPhone at 320x568', board: 34 },
  { width: 320, height: 568, use: { userAgent: REAL_UAS.chrome_android }, name: 'an Android phone at 320x568', board: 34 },
  { width: 196, height: 426, use: { userAgent: REAL_UAS.safari_ios }, name: 'a 393 phone at 200% zoom (196x426)', board: 34 }
];

for (const w of NARROW) {
  test.describe(`Recipes from, ${w.name}`, () => {
    test.use({ viewport: { width: w.width, height: w.height }, ...w.use });

    test('a name too wide for its row wraps and its chip grows: no chip\'s words leave its ring, no two chips overlap, every chip inside the tile', async ({ page }) => {
      await load(page);
      const m = await chips(page);
      expect(m.chips).toHaveLength(12);
      expect(m.chips.some((c) => c.lines > 1), 'at this width a name wraps').toBe(true);
      for (const c of m.chips) {
        expect(c.look, `${c.name}: the stores' chip, its ring, corners and type`).toEqual(look(w.board));
        expect(c.box.height, `${c.name}: its board height the least`).toBeGreaterThanOrEqual(w.board - 0.5);
        expect(c.box.height, `${c.name}: grows with its lines, 20 px a line`).toBeCloseTo(w.board + 20 * (c.lines - 1), 0);
        for (const r of c.words) {
          for (const [x, y] of [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]]) {
            expect(insideRing(x, y, c.inner), `${c.name}: its words stay inside its ring (${x.toFixed(1)}, ${y.toFixed(1)})`).toBe(true);
          }
        }
        expect(c.box.left, `${c.name} inside the tile`).toBeGreaterThanOrEqual(m.tile.left);
        expect(c.box.right, `${c.name} inside the tile`).toBeLessThanOrEqual(m.tile.right);
        expect(c.box.bottom, `${c.name} inside the tile`).toBeLessThanOrEqual(m.tile.bottom);
      }
      for (let i = 0; i < m.chips.length; i++) {
        for (let j = i + 1; j < m.chips.length; j++) {
          expect(overlap(m.chips[i].box, m.chips[j].box), `${m.chips[i].name} and ${m.chips[j].name} don't overlap`).toBe(false);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'nothing scrolls sideways').toBe(0);
    });
  });
}

const BOARDS = [
  { width: 393, height: 852, use: {}, board: 34 },
  { width: 375, height: 667, use: {}, board: 34 },
  { width: 1024, height: 768, use: MAC, board: 32 },
  { width: 1440, height: 900, use: MAC, board: 36 }
];

for (const b of BOARDS) {
  test.describe(`Recipes from at ${b.width}x${b.height}`, () => {
    test.use({ viewport: { width: b.width, height: b.height }, ...b.use });

    test('at the boards\' sizes nothing changes: no chip wraps and every chip is its board height', async ({ page }) => {
      await load(page);
      const m = await chips(page);
      expect(m.chips).toHaveLength(12);
      for (const c of m.chips) {
        expect(c.lines, `${c.name} on one line`).toBe(1);
        expect(c.box.height, `${c.name}: ${b.board} tall`).toBeCloseTo(b.board, 1);
        expect(c.look, `${c.name}: the stores' chip`).toEqual(look(b.board));
        expect(c.inner.radius, `${c.name}: a pill, its ends round`).toBeCloseTo(c.inner.bottom - c.inner.top - c.inner.radius, 1);
      }
    });
  });
}
