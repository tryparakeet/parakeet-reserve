// The brief's shots (SITE-04 §6.6 and SITE-03 §4), made as the acceptance shots always were: written to
// test-results/screenshots/ on every run (Playwright empties test-results/ when a run starts, so the set is
// always the current page), each the size of the window (not the whole page), after the motion has come to
// rest (every animation finished, then a wait).
//
// - At 393 x 852, 375 x 667 (an iPhone: DPR 2, touch, Safari's user agent, as the config has it), 1440 x 900
//   and 1024 x 768 (a computer: no touch, DPR 1, a Mac's Safari): the first screen; the headline under it;
//   the story with each of its four lines in focus (the line scrolled just past the focus line: halfway
//   between the held tile and the bar on a phone, the middle on a computer; each line shows whole); the
//   price; the stores; Prices and Recipes; the footer, every question closed; the sheet from "Android" (the
//   email with an address typed, 12, and the done line, 13; SITE-16 closed the plan step, 11), the dialog
//   in the middle on a computer; and the questions with 'How do I cancel?' open (§6.10), 14.
//   SITE-31 adds 15, the pair of cards (on a phone the second one too, 16), 22, what the card under it opens, and 23,
//   what a visit through /allergies lands on. SITE-06 adds, from 17: at 375 x 667 the swap sentence 68 px further on (S-375-more; the story's
//   line 3 shot is S-393, S-375, S-1440 and S-1024); the questions with the boards' question open
//   (Q-393 'Does it fit my family?', Q-375 'Do I need an account?', Q-1440 'Can it skip foods I don't
//   eat?', and at 1024 'Can it remind me?'); and the support line under the questions, every one
//   closed (Q-end-393, with the line DESIGN.md §4 adds). SITE-10 adds 20: Prices and Recipes with the Recipes
//   from tile under them, framed together (at 375 x 667, where they don't fit, also the tile alone, 21).
// - An Android phone in Chrome at 412 x 915 and 360 x 800: the page at rest (the band has crossed), the
//   email step with an address typed, the done line, and its questions with 'Is it on Android?' open; and
//   from SITE-06 its questions with 'Can it remind me?' open (Q-412), and the support
//   line under them.
// - SITE-16, the launch-day site: an iPhone at 375 x 667, 393 x 852 and 430 x 932 (the page at rest with the
//   badge in the bar; the sheet's email step from "Android"; the questions open, the price and cancelling,
//   then Android and the email) and a computer at 1024 x 768 and 1440 x 900 (the header and the first tile).
//   An Android phone at 412 x 915 is the Android shots' above.
// - Privacy's and Terms' changed parts at 393 x 852 and 1440 x 900: Privacy's top with the date and what the
//   page collects, its Why, its How long and its last line; Terms' date, and the Android list with Apple's
//   marks.
// - §6.4's windows, 375 x 550, 1440 x 780 and 1024 x 660: the first screen, and the story with its tile held
//   (on the phone a whole line between the tile and the pinned bar, on a computer the tile under the header).
//   An iPhone on its side, 852 x 393, adds the window too short for the words, a 200 px phone and the bar:
//   the first screen, and the bar where it sits in the page under it.
//
// Below the first screen the page is first scrolled through once, so every part has risen into place, as a
// visitor who has scrolled sees it. Only the pictures the shot needs are waited for: every image that isn't
// lazy, and the lazy stills in view. The container has no SF Pro, so the words render in a stand-in font.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, TAGGED_QS, RESULTS_DIR, sheetSettled, frames, focusLineAt, focusPartsAt } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const DIR = join(RESULTS_DIR, 'screenshots');
const MAC = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: COMPUTER_UAS.safari_mac };
const ADDRESS = 'you@example.com';

function shooter(page, prefix) {
  mkdirSync(DIR, { recursive: true });
  return (name) => page.screenshot({ path: join(DIR, `${prefix}-${name}.png`), fullPage: false });
}

// Every animation and transition finished at its end state, then a wait.
async function settleMotion(page) {
  await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
  await page.waitForTimeout(100);
}

// Every image that isn't lazy has loaded, and so has every lazy one with a box in the window.
function imagesReady(page) {
  return page.waitForFunction(() => [...document.images].every((img) => {
    if (img.loading === 'lazy') {
      if (!img.getClientRects().length) return true;
      const r = img.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return true;
    }
    return img.complete && img.naturalWidth > 0;
  }));
}

async function scrollTo(page, y) {
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await frames(page, 3);
}

// The page loaded with its tags, its pictures in, the first screen's motion at rest.
async function load(page, path = TAGGED_QS) {
  await page.goto(path);
  await expect(page.locator('h1')).toBeVisible();
  await imagesReady(page);
  await settleMotion(page);
}

// Scrolled through once, a third of the window at a time, so every part below the first screen has risen;
// then back to the top.
async function scrollThrough(page) {
  const { end, step } = await page.evaluate(() => ({ end: document.documentElement.scrollHeight - innerHeight, step: Math.round(innerHeight / 3) }));
  for (let y = 0; y < end + step; y += step) await scrollTo(page, Math.min(y, end));
  await page.waitForFunction(() => !document.querySelector('.wait'));
  await settleMotion(page);
  await scrollTo(page, 0);
}

// Where a part sits in the shot: in the middle of the room the window leaves it (under a computer's held
// header, above a phone's pinned bar), or 12 px under the room's top where it is taller than the room.
// Given a list of selectors, the parts are framed together, from the first one's top to the last one's bottom.
function partScroll(page, selector) {
  return page.evaluate((sels) => {
    const parts = [].concat(sels).map((sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length > 0));
    const top = document.querySelector('.top');
    const bar = document.querySelector('.cta');
    const roomTop = getComputedStyle(top).position === 'sticky' ? top.getBoundingClientRect().height : 0;
    const roomBottom = innerHeight - (getComputedStyle(bar).position === 'fixed' ? bar.getBoundingClientRect().height : 0);
    const first = parts[0].getBoundingClientRect();
    const r = { top: first.top, height: parts[parts.length - 1].getBoundingClientRect().bottom - first.top };
    const docTop = r.top + window.scrollY;
    const room = roomBottom - roomTop;
    return r.height <= room - 24 ? docTop - roomTop - (room - r.height) / 2 : docTop - roomTop - 12;
  }, selector);
}

// The story with line n in focus: the line's top 12 px past the focus line (focusPartsAt: halfway between the
// held tile and the bar on a phone, the middle on a computer); the line is ink and the phone shows its screen.
// On a phone the line also shows whole (SITE-04 §6.4): where a line of two rows would run under the bar, its
// top goes higher, to end 12 px above the bar, though never nearer the held tile than 4 px. Once there, the
// line's box and its words lie between the held tile and the bar (on a computer, under the header and in the
// window), and its top is past the focus line, or the shot fails.
async function storyLine(page, n) {
  const parts = await focusPartsAt(page);
  const y = await page.evaluate(([i, p]) => {
    const r = document.querySelectorAll('.story-line')[i].getBoundingClientRect();
    const top = p.computer ? p.at - 12 : Math.max(Math.min(p.at - 12, p.barTop - r.height - 12), p.tileBottom + 4);
    return r.top + window.scrollY - top;
  }, [n, parts]);
  await scrollTo(page, y);
  await page.waitForFunction((i) => {
    const on = (list) => [...list].findIndex((el) => el.classList.contains('on'));
    return on(document.querySelectorAll('.story-line')) === i && on(document.querySelectorAll('.story .shot')) === i;
  }, n);
  await imagesReady(page);
  await settleMotion(page);
  const box = await page.evaluate((i) => {
    const line = document.querySelectorAll('.story-line')[i];
    const words = document.createRange();
    words.selectNodeContents(line);
    const rects = [line.getBoundingClientRect(), ...words.getClientRects()];
    const header = document.querySelector('.top');
    const bar = document.querySelector('.cta');
    const barStyle = getComputedStyle(bar);
    const computer = matchMedia('(min-width: 900px)').matches;
    return {
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
      lineTop: rects[0].top,
      above: computer ? 'the header' : 'the held tile',
      roomTop: computer
        ? (getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().bottom : 0)
        : document.querySelector('.story-tile').getBoundingClientRect().bottom,
      below: !computer && barStyle.position === 'fixed' ? 'the bar' : 'the window\'s bottom',
      roomBottom: !computer && barStyle.display !== 'none' && barStyle.position === 'fixed' ? bar.getBoundingClientRect().top : innerHeight
    };
  }, n);
  expect(box.top, `story line ${n + 1} starts below ${box.above}`).toBeGreaterThanOrEqual(box.roomTop);
  expect(box.bottom, `story line ${n + 1} ends above ${box.below}`).toBeLessThanOrEqual(box.roomBottom);
  expect(box.lineTop, `story line ${n + 1} is past the focus line`).toBeLessThan(await focusLineAt(page));
}

async function part(page, selector) {
  await scrollTo(page, await partScroll(page, selector));
  await imagesReady(page);
  await settleMotion(page);
}

// The questions with one open, as its board draws them, in the middle of the room; then it closes again.
async function faq(page, shot, name, question) {
  const row = page.locator('#faq details').filter({ has: page.locator('.faq-q', { hasText: question }) });
  await row.locator('summary').click();
  await expect(row).toHaveAttribute('open', '');
  await expect(page.locator('#faq details[open]')).toHaveCount(1);
  await part(page, '#faq');
  await shot(name);
  await row.locator('summary').click();
  await expect(page.locator('#faq details[open]')).toHaveCount(0);
}

// The sheet from `button` ("Android"): the email step with an address typed, and the done line.
async function sheetSteps(page, shot, button) {
  await scrollTo(page, 0);
  await settleMotion(page);
  await page.locator(button).click();
  await sheetSettled(page);
  await expect(page.locator('#step-2')).toBeVisible();
  await expect(page.locator('#email')).toBeFocused();
  await page.locator('#email').fill(ADDRESS);
  await settleMotion(page);
  await shot('12-email');

  await page.locator('#email-form button[type="submit"]').click();
  await expect(page.locator('#step-3')).toBeVisible();
  await expect(page.locator('#step-3 .done-email')).toHaveText(ADDRESS);
  await settleMotion(page);
  await shot('13-done');
}

/* ---------- the home at 393x852, 375x667, 1440x900 and 1024x768 ---------- */

const SIZES = [
  { width: 393, height: 852, use: {}, question: 'Does it fit my family?' },
  { width: 375, height: 667, use: {}, question: 'Do I need an account?', more: true },
  { width: 1440, height: 900, use: MAC, computer: true, question: 'Can it skip foods I don’t eat?' },
  { width: 1024, height: 768, use: MAC, computer: true, question: 'Can it remind me?' }
];

// SITE-06's parts: the swap sentence a little further on at 375 x 667, the questions with the board's question open, and
// the support line under them.
async function site06(page, shot, size) {
  if (size.more) {
    await storyLine(page, 2);
    await scrollTo(page, (await page.evaluate(() => window.scrollY)) + 68);
    await page.waitForFunction(() => document.querySelectorAll('.story-line')[2].classList.contains('on'));
    await settleMotion(page);
    await shot('17-swap-more');
  }
  await faq(page, shot, '18-faq', size.question);
  await part(page, '.faq-more');
  await shot('19-support-line');
}

// SITE-31's: the pair of cards (one under the other on a phone, side by side on a computer), the card under it with what it
// opens, and the same with the answers on food allergies open, as somebody who comes through /allergies sees it.
async function site31(page, shot, size) {
  await part(page, size.computer ? '.pair' : '.case');
  await shot('15-pair');
  if (!size.computer) {
    await part(page, '.case-milk');
    await shot('16-pair-more');
  }
  await part(page, '.ask');
  await page.locator('.ask-row').click();
  await expect(page.locator('.ask')).toHaveAttribute('open', '');
  await settleMotion(page);
  await shot('22-more-questions');
  await page.locator('.ask-row').click();
  await expect(page.locator('details[open]')).toHaveCount(0);
}

async function allergies(page, shot) {
  await load(page, '/allergies');
  await expect(page.locator('details[open]')).toHaveCount(1 + 7);
  await shot('23-food-allergies');
}

for (const size of SIZES) {
  test.describe(`shots at ${size.width}x${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, ...size.use });

    test('the first screen, the headline, the story\'s four lines, the price, the pair and what opens under it, the stores, Prices and Recipes, the footer, the sheet\'s three steps, the questions', async ({ page }) => {
      test.setTimeout(60_000);
      const shot = shooter(page, `${size.width}x${size.height}`);
      await load(page);
      expect(await page.evaluate(() => matchMedia('(min-width: 900px)').matches), 'the layout').toBe(!!size.computer);
      await shot('01-first-screen');

      await scrollThrough(page);
      await part(page, '.lede');
      await shot('02-headline');
      for (let n = 0; n < 4; n++) {
        await storyLine(page, n);
        await shot(`0${3 + n}-story-${n + 1}`);
      }
      await part(page, '.tile-yours');
      await shot('07-price');
      await site31(page, shot, size);
      // on a phone the stores are their own tile under the price; on a computer, the first screen's tile
      await part(page, size.computer ? '.first-stores' : '.stores');
      await shot('08-stores');
      await part(page, '.facts');
      await shot('09-prices-recipes');
      // SITE-10 §2.6: Prices and Recipes with the Recipes from tile under them
      await part(page, ['.facts', '.sources']);
      await shot('20-recipes-from');
      if (size.more) {
        // at 375 x 667 the two don't fit above the bar together: the tile itself too
        await part(page, '.sources');
        await shot('21-recipes-from-more');
      }
      await faq(page, shot, '14-faq', 'How do I cancel?');
      await site06(page, shot, size);
      await scrollTo(page, await page.evaluate(() => document.documentElement.scrollHeight));
      await imagesReady(page);
      await settleMotion(page);
      await shot('10-footer');

      await sheetSteps(page, shot, size.computer ? '.first-words .alt[data-tap="android"]' : '.cta .alt[data-tap="android"]');
      await allergies(page, shot);
    });
  });
}

/* ---------- an Android phone in Chrome at 412x915 and 360x800 (SITE-03 §4) ---------- */

for (const win of [{ width: 412, height: 915 }, { width: 360, height: 800 }]) {
  test.describe(`Android shots at ${win.width}x${win.height}`, () => {
    test.use({ viewport: win, userAgent: REAL_UAS.chrome_android });

    test('the page at rest, the email step, the done line, the questions', async ({ page }) => {
      const shot = shooter(page, `android-${win.width}x${win.height}`);
      await load(page);
      expect(await page.evaluate(() => document.documentElement.classList.contains('android'))).toBe(true);
      await expect(page.locator('.cta .btn-final')).toBeVisible();
      await shot('1-page');

      await page.locator('.cta .btn-final').click();
      await sheetSettled(page);
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#email')).toBeFocused();
      await page.locator('#email').fill(ADDRESS);
      await settleMotion(page);
      await shot('2-email');

      await page.locator('#email-form button[type="submit"]').click();
      await expect(page.locator('#step-3')).toBeVisible();
      await expect(page.locator('#step-3 .done-email')).toHaveText(ADDRESS);
      await settleMotion(page);
      await shot('3-done');

      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      await scrollThrough(page);
      await faq(page, shot, '4-faq', 'Is it on Android?');
      await faq(page, shot, '5-faq', 'Can it remind me?');
      await part(page, '.faq-more');
      await shot('6-support-line');
    });
  });
}

/* ---------- SITE-16: the launch-day site on an iPhone and a computer ---------- */

// An iPhone (Safari) at 375 x 667, 393 x 852 and 430 x 932: the page at rest with Apple's badge in the bar and
// "Android" on its left, the sheet's email step opened from "Android" with an address typed, and the
// questions open: the price and cancelling (the Terms' words), then Android and the email. A computer at
// 1024 x 768 and 1440 x 900: the first screen, which holds the header with "Get it for iPhone" and the first
// tile with the badge. An Android phone's page (412 x 915) is the Android shots' above.
async function questionsOpen(page, shot, name, questions) {
  for (const q of questions) {
    const row = page.locator('#faq details').filter({ has: page.locator('.faq-q', { hasText: q }) });
    await row.locator('summary').click();
    await expect(row).toHaveAttribute('open', '');
  }
  await page.locator('#faq details[open]').first().evaluate((el) => {
    // the first open question near the window's top, clear of the header
    const top = el.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo(0, top);
  });
  await imagesReady(page);
  await settleMotion(page);
  await shot(name);
  for (const q of questions) await page.locator('#faq details').filter({ has: page.locator('.faq-q', { hasText: q }) }).locator('summary').click();
  await expect(page.locator('#faq details[open]')).toHaveCount(0);
}

for (const size of [
  { width: 375, height: 667, use: {} },
  { width: 393, height: 852, use: {} },
  { width: 430, height: 932, use: {} },
  { width: 1024, height: 768, use: MAC, computer: true },
  { width: 1440, height: 900, use: MAC, computer: true }
]) {
  test.describe(`SITE-16 shots at ${size.width}x${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, ...size.use });

    test(size.computer ? 'the header with "Get it for iPhone" and the first tile with the badge' : 'the page at rest with the badge in the bar, the email step from "Android", the questions open', async ({ page }) => {
      const shot = shooter(page, `site16-${size.width}x${size.height}`);
      await load(page);
      expect(await page.evaluate(() => document.documentElement.classList.contains('android'))).toBe(false);
      if (size.computer) {
        await expect(page.locator('.top-btn[data-tap="app_store"]')).toHaveText('Get it for iPhone');
        await expect(page.locator('.first-words .badge')).toBeVisible();
        await shot('1-first-screen');
        return;
      }
      await expect(page.locator('.cta .badge')).toBeVisible();
      await shot('1-page');

      await page.locator('.cta .alt[data-tap="android"]').click();
      await sheetSettled(page);
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#email')).toBeFocused();
      await page.locator('#email').fill(ADDRESS);
      await settleMotion(page);
      await shot('2-email');
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();

      await scrollThrough(page);
      await questionsOpen(page, shot, '3-questions', ['What does it cost?', 'How do I cancel?']);
      await questionsOpen(page, shot, '4-questions', ['Is it on Android?', 'What do you do with my email?']);
    });
  });
}

/* ---------- Privacy's and Terms' changed parts at 393x852 and 1440x900 ---------- */

for (const size of [{ width: 393, height: 852, use: {} }, { width: 1440, height: 900, use: MAC }]) {
  test.describe(`Privacy and Terms at ${size.width}x${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, ...size.use });

    test('their changed parts', async ({ page }) => {
      const at = async (path, heading, name) => {
        if (heading) {
          await page.locator('h2', { hasText: heading }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 24));
        } else {
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        await settleMotion(page);
        await page.screenshot({ path: join(DIR, `${path}-${size.width}-${name}.png`), fullPage: false });
      };
      await load(page, '/privacy');
      await expect(page.locator('h1')).toHaveText('Privacy');
      await at('privacy', null, '1-top');
      await at('privacy', 'Why.', '2-why');
      await at('privacy', 'How long.', '3-how-long');
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await settleMotion(page);
      await page.screenshot({ path: join(DIR, `privacy-${size.width}-4-end.png`), fullPage: false });

      await load(page, '/terms');
      await expect(page.locator('h1')).toHaveText('Terms');
      await at('terms', null, '1-top');
      await at('terms', 'The Android list.', '2-android-list');
    });
  });
}

/* ---------- §6.4's windows, and one too short for the pinned bar ---------- */

const WINDOWS = [
  { width: 375, height: 550, use: {}, bar: 'fixed' },
  { width: 1440, height: 780, use: MAC, bar: 'none' },
  { width: 1024, height: 660, use: MAC, bar: 'none' },
  { width: 852, height: 393, use: {}, bar: 'relative' }
];

for (const win of WINDOWS) {
  test.describe(`the window ${win.width}x${win.height}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, ...win.use });

    test(win.bar === 'relative' ? 'the first screen, and the bar in the page under it' : 'the first screen, and the story with its tile held', async ({ page }) => {
      const shot = shooter(page, `window-${win.width}x${win.height}`);
      await load(page);
      const bar = await page.locator('.cta').evaluate((el) => (getComputedStyle(el).display === 'none' ? 'none' : getComputedStyle(el).position));
      expect(bar, 'where the bar is').toBe(win.bar);
      await shot('1-first-screen');

      await scrollThrough(page);
      if (win.bar === 'relative') {
        await part(page, '.cta');
        await shot('2-bar-in-page');
      } else {
        await storyLine(page, 1);
        const held = await page.evaluate(() => {
          const top = document.querySelector('.top');
          return document.querySelector('.story-tile').getBoundingClientRect().top - (getComputedStyle(top).position === 'sticky' ? top.getBoundingClientRect().bottom : 0);
        });
        expect(held, 'the story\'s tile is held at the top').toBeLessThan(40);
        await shot('2-story');
      }
    });
  });
}
