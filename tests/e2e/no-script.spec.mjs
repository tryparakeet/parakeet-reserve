// The page with the script off (SITE-04 §6.3 and §6.6), on a phone at 393 x 852 and a computer at
// 1440 x 900: everything shows. The script only ever adds the waiting state, so with it off no part below
// the first screen waits. Once the load rise and the answer line (plain CSS, which still play) have ended by
// themselves, every tile, every line of words, each phone's still and bezel, and the footer are drawn at
// full opacity, visible and in place: no transform on them or on anything around them, inside the window's
// width, and the parts in their order down the page. Each phone shows one still: the total on the first
// screen, the nights on the story's phone (its focus needs the script), and the price typed in.
// Apple's badge is a plain link (SITE-16): its picture loads, and it opens the App Store page.

import { test, expect, TAGGED_QS, APP_STORE, stopAppStore } from './fixtures.mjs';
import { COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const BOTH = [
  '.top .logo-icon', '.top .logo-word', 'h1', '.answer-line.answer-3',
  '.first-tile', '.first-tile .shot.answer-3', '.first-tile .bezel',
  '.lede', '.lede h2', '.lede p',
  '.story-tile', '.story .shot.on', '.story-tile .bezel', '.story-line', '.story-sub',
  '.tile-yours', '.yours-line', '.tile-yours .shot', '.tile-yours .bezel',
  '.case', '.case-title', '.case-does', '.case-cannot', '.kitchen', '.kitchen p', '.kitchen-row > *', '.hand', '.hand svg', '.ask', '.ask-row', '.ask-row .faq-q', '.ask-row .faq-plus',
  '.facts', '.fact', '.fact .label', '.fact p',
  '.sources', '.sources .label', '.sources .chip',
  '#faq', '#faq .label', '#faq summary', '#faq .faq-q', '#faq .faq-plus', '.faq-more', '.faq-more a',
  '.footer', '.footer > p', '.foot-links a', '.giant', '.giant-bird', '.giant-word'
];

const LAYOUTS = [
  {
    name: 'a phone at 393x852',
    use: { viewport: { width: 393, height: 852 } },
    parts: [...BOTH, '.cta', '.cta .alt.for-reserve', '.cta .badge', '.cta .badge img', '.cta-note', '.stores', '.stores .label', '.stores .chip'],
    badge: '.cta .badge',
    hidden: ['.top-link', '.top-alt', '.top-btn', '.first-row', '.first-btn', '.first-note', '.first-stores', '.for-android'],
    order: ['.first-tile', '.lede', '.story', '.tile-yours', '.case', '.case-milk', '.ask', '.stores', '.facts', '.sources', '#faq', '.faq-more', '.footer']
  },
  {
    name: 'a computer at 1440x900',
    use: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac },
    parts: [...BOTH, '.top-link', '.top-alt.for-reserve', '.top-btn.for-reserve', '.first-words', '.first-row .alt.for-reserve', '.first-row .badge', '.first-row .badge img', '.first-note', '.first-stores', '.first-stores .label', '.first-stores .chip'],
    hidden: ['.cta', '.stores', '.for-android'],
    badge: '.first-row .badge',
    order: ['.first', '.lede', '.story', '.tile-yours', '.pair', '.ask', '.facts', '.sources', '#faq', '.faq-more', '.footer']
  }
];

// Each matching element: how it is drawn, counting everything around it (opacity multiplies down the tree,
// and a transform anywhere above moves it).
function drawn(page, selectors) {
  return page.evaluate((sels) => sels.flatMap((sel) => {
    const els = [...document.querySelectorAll(sel)];
    if (!els.length) return [{ sel, missing: true }];
    return els.map((el, i) => {
      let opacity = 1;
      const moved = [];
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        opacity *= Number(cs.opacity);
        if (cs.transform !== 'none' && cs.transform !== 'matrix(1, 0, 0, 1, 0, 0)') moved.push(`${n.tagName.toLowerCase()}.${n.classList[0] || ''} ${cs.transform}`);
      }
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        sel: els.length > 1 ? `${sel} #${i + 1}` : sel,
        shown: el.getClientRects().length > 0 && r.width > 0 && r.height > 0,
        visibility: cs.visibility,
        opacity: Math.round(opacity * 1000) / 1000,
        moved,
        inside: r.left >= -0.5 && r.right <= innerWidth + 0.5,
        image: el.tagName === 'IMG' ? el.complete && el.naturalWidth > 0 : null
      };
    });
  }), selectors);
}

for (const layout of LAYOUTS) {
  test.describe(`the script off, ${layout.name}`, () => {
    test.use({ ...layout.use, javaScriptEnabled: false });

    test('everything shows: every tile, line, still and the footer at full opacity and in place; nothing waits', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto(TAGGED_QS);
      await expect(page.locator('h1')).toHaveText('What’s for dinner this week?');

      // the load rise and the answer line play from CSS and end by themselves (by 6.1 s); with the script off
      // the page's own timers don't run, so the waiting is done from here
      const until = Date.now() + 9000;
      for (;;) {
        const left = await page.evaluate(() => document.getAnimations().filter((a) => a.playState !== 'finished').map((a) => a.animationName));
        if (!left.length) break;
        expect(Date.now(), `still running: ${left.join(', ')}`).toBeLessThan(until);
        await page.waitForTimeout(250);
      }

      // the script never ran: no device class, no story focus, no waiting state anywhere
      const state = await page.evaluate(() => ({
        html: document.documentElement.className,
        focus: document.querySelector('.story').classList.contains('focus'),
        waiting: document.querySelectorAll('.wait, .in, .band, [data-reveal].wait, [data-reveal].in').length,
        reveals: [...document.querySelectorAll('[data-reveal]')].map((el) => el.classList[0])
      }));
      expect(state).toEqual({ html: '', focus: false, waiting: 0, reveals: ['lede', 'story-tile', 'tile-yours', 'case', 'case', 'ask', 'stores', 'facts', 'sources', 'faq', 'footer'] });

      // every part, at the top and after scrolling to the end
      for (const at of ['top', 'end']) {
        if (at === 'end') await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        for (const part of await drawn(page, layout.parts)) {
          expect(part.missing, `${part.sel} is on the page`).toBeUndefined();
          expect(part.shown, `${part.sel} has a box (${at})`).toBe(true);
          expect(part.visibility, `${part.sel} is visible (${at})`).toBe('visible');
          expect(part.opacity, `${part.sel} at full opacity (${at})`).toBe(1);
          expect(part.moved, `${part.sel} in place: nothing around it moved (${at})`).toEqual([]);
          expect(part.inside, `${part.sel} inside the window's width (${at})`).toBe(true);
          if (part.image !== null) expect(part.image, `${part.sel} loaded`).toBe(true);
        }
      }
      for (const sel of layout.hidden) {
        const shown = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => el.getClientRects().length > 0).length, sel);
        expect(shown, `${sel}: not in this layout`).toBe(0);
      }

      // each phone shows its one still: the total, the nights, the price typed in
      const stills = await page.evaluate(() => [...document.querySelectorAll('.shot')].map((s) => `${s.closest('.first-tile, .story, .tile-yours').className.split(' ')[0]} ${/screen-([a-z]+)-/.exec(s.currentSrc || s.src)[1]} ${getComputedStyle(s).opacity}`));
      expect(stills.filter((s) => s.endsWith(' 1'))).toEqual(['first-tile total 1', 'story nights 1', 'tile-yours yours 1']);

      // the parts in their order down the page, none over another
      const boxes = await page.evaluate((sels) => sels.map((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return { sel, top: r.top + scrollY, bottom: r.bottom + scrollY };
      }), layout.order);
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].top, `${boxes[i].sel} starts under ${boxes[i - 1].sel}`).toBeGreaterThanOrEqual(boxes[i - 1].bottom - 0.5);
      }
    });

    test('Apple\'s badge is a plain link: one shows, its picture loads at 48 or 56 tall, and it opens the App Store page in the same tab', async ({ page }) => {
      const apple = await stopAppStore(page);
      await page.goto(TAGGED_QS);
      const shown = await page.evaluate(() => [...document.querySelectorAll('.badge')].filter((el) => el.getClientRects().length > 0).length);
      expect(shown, 'one badge per layout').toBe(1);
      const badge = page.locator(layout.badge);
      expect(await badge.evaluate((a) => [a.tagName, a.getAttribute('href'), a.getAttribute('target'), a.querySelector('img').complete && a.querySelector('img').naturalWidth > 0, a.querySelector('img').getBoundingClientRect().height]))
        .toEqual(['A', APP_STORE, null, true, layout.badge.startsWith('.cta') ? 48 : 56]);
      // the load rise and the answer line's pass have ended by themselves (by 6.1 s)
      await expect.poll(() => page.evaluate(() => document.getAnimations().filter((x) => x.playState !== 'finished').length), { timeout: 9000 }).toBe(0);
      await badge.click();
      await expect.poll(() => apple.length).toBe(1);
      expect(apple[0]).toEqual({ url: APP_STORE, navigation: true });
    });
  });
}

/* ---------- a phone under 360 wide, the script off: the bar's own height ---------- */

// Under 360 wide the line under the badge takes a third line (at 320 it does in any likely face), and with
// the script off nothing measures the bar, so its fallback height has to count that line: otherwise the
// pinned bar covers the bottom of the phone's tile. Where the line keeps two, the gap is only wider. Under
// 290 wide the fallback counts "Android" on its own line over the badge (SITE-16: 64 px; under 283 in the
// stand-in font, so at 286 the gap is only wider), and under 268 a fourth line; in a 700 window (712 under
// 268, the same 12 px past its threshold the 700 was past main's 688) the words, a 200 px phone and the bar
// still fit there. Where it wraps, the badge keeps its 12 px of clear space above
// (to "Android"'s hit area) and below (to the line under it).
for (const [width, height] of [[320, 640], [340, 640], [356, 640], [286, 700], [275, 700], [250, 712]]) {
  test.describe(`the script off, a phone at ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, javaScriptEnabled: false });

    test('the bar is pinned and the phone\'s tile ends 12 px or more above it', async ({ page }) => {
      await page.goto(TAGGED_QS);
      await expect(page.locator('h1')).toHaveText('What’s for dinner this week?');
      await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
      const got = await page.evaluate(() => {
        const r = (sel) => document.querySelector(sel).getBoundingClientRect();
        return { tile: r('.first-tile').bottom, phone: r('.first-tile .phone').height, bar: r('.cta').top, barBottom: r('.cta').bottom, lines: Math.round(r('.cta-note').height / 18), wrapped: r('.cta .reserve-row').height > 60, androidBottom: r('.cta .alt[data-tap="android"]').bottom, badgeTop: r('.cta .badge').top, badgeBottom: r('.cta .badge').bottom, noteTop: r('.cta-note').top, position: getComputedStyle(document.querySelector('.cta')).position };
      });
      expect(got.position, 'the bar is pinned').toBe('fixed');
      expect(got.barBottom).toBeCloseTo(height, 0);
      expect(got.bar - got.tile, `the tile ends 12 or more above the bar (its line in ${got.lines} lines)`).toBeGreaterThanOrEqual(11.5);
      expect(got.wrapped, '"Android" over the badge only under 283 wide (the stand-in font)').toBe(width < 283);
      if (got.wrapped) {
        expect(got.badgeTop - got.androidBottom, 'the badge 12 px under "Android"\'s hit area').toBeCloseTo(12, 1);
        expect(got.noteTop - got.badgeBottom, 'and the line 12 px under the badge').toBeCloseTo(12, 1);
      }
      const counted = width < 268 ? 4 : 3;
      if (got.lines === counted && got.wrapped === width < 290) expect(got.bar - got.tile, `with ${counted} lines${got.wrapped ? ' and "Android" over the badge' : ''}, exactly the 12`).toBeCloseTo(12, 0);
      expect(got.phone, 'the bezel at least 200 px').toBeGreaterThanOrEqual(199.99);
    });
  });
}

/* ---------- a phone under 280 wide, the script off: a window too short ---------- */

// At 250 wide the H1 takes three lines (it is wider than the 210 px line in any likely face) and the line
// under the button three or more, so a 600 px window is too short for the words, a 200 px phone and the bar
// (700 px or more with "Android" on its own line over the badge, SITE-16): with the script off too, the bar sits in the page under the first screen, over nothing.
test.describe('the script off, a phone at 250x600', () => {
  test.use({ viewport: { width: 250, height: 600 }, javaScriptEnabled: false });

  test('the bar sits in the page under the first screen, its phone at 200 px', async ({ page }) => {
    await page.goto(TAGGED_QS);
    await expect(page.locator('h1')).toHaveText('What’s for dinner this week?');
    await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
    const got = await page.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      return { first: r('.first').bottom, tile: r('.first-tile').bottom, phone: r('.first-tile .phone').height, bar: r('.cta').top, position: getComputedStyle(document.querySelector('.cta')).position, pin: getComputedStyle(document.querySelector('.story-pin')).position };
    });
    expect(got.position, 'the bar sits in the page').toBe('relative');
    expect(got.bar, 'under the first screen').toBeGreaterThanOrEqual(got.first - 0.5);
    expect(got.bar, 'over nothing of the phone\'s tile').toBeGreaterThanOrEqual(got.tile);
    expect(got.phone, 'the phone at 200').toBeCloseTo(200, 1);
    expect(got.pin, 'the story\'s tile scrolls with its lines').toBe('relative');
  });
});
