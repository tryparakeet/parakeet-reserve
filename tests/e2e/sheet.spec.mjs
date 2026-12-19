// The sheet from each place "Android" sits (SITE-16, the launch-day site: the sheet holds only the email
// step and its done line, on every device), on an iPhone at 393 x 852 from the bottom bar, and on a computer
// at 1440 x 900 and 1024 x 768 (no touch) from the header's "Android", pressed after scrolling with the
// header held at the top, and from the white tile's. On a phone the sheet rises from the bottom; on a
// computer it is the dialog in the middle, at both steps.
//
// Each run: "Android", the email step, a good address and the done line; closed by the X, the focus goes back
// to the pressed button and the page stays where it was; reopened, closed by Escape, then by the backdrop, the
// focus back each time. The words and the rows of the flow are launch-day.spec's; this spec is the sheet's
// place and its ways out.
//
// Every in-sheet click that follows an open awaits sheetSettled(): presses inside the sheet during its
// first 500 ms are dropped on purpose (see fixtures.mjs).

import { test, expect, TAGGED_QS, waitForRows, rowsOf, settle, sheetSettled, bbox } from './fixtures.mjs';
import { COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const INK_48 = 'rgba(14, 27, 38, 0.48)';

const PHONE = { viewport: { width: 393, height: 852 } };
const computer = (width, height) => ({ viewport: { width, height }, isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac });

const PLACES = [
  { name: 'a phone at 393x852, from the bottom bar', use: PHONE, button: '.cta .alt[data-tap="android"]', computer: false },
  { name: 'a computer at 1440x900, from the header after scrolling', use: computer(1440, 900), button: '.top .alt[data-tap="android"]', computer: true, scroll: true },
  { name: 'a computer at 1440x900, from the white tile', use: computer(1440, 900), button: '.first-words .alt[data-tap="android"]', computer: true },
  { name: 'a computer at 1024x768, from the header after scrolling', use: computer(1024, 768), button: '.top .alt[data-tap="android"]', computer: true, scroll: true },
  { name: 'a computer at 1024x768, from the white tile', use: computer(1024, 768), button: '.first-words .alt[data-tap="android"]', computer: true }
];

// Where the sheet is: on a phone at the window's bottom, full width in the 430 column, top corners 28 and
// the grabber; on a computer the dialog in the middle, 480 wide, corners 36, its X at 14/14 and no grabber.
async function expectSheetPlace(page, { computer }, step) {
  const got = await page.evaluate(() => {
    const panel = document.getElementById('sheet-panel');
    const cs = getComputedStyle(panel);
    const r = panel.getBoundingClientRect();
    const x = document.querySelector('.sheet-x').getBoundingClientRect();
    return {
      w: innerWidth,
      h: innerHeight,
      panel: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width },
      x: { top: x.top, right: x.right },
      radius: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
      grabber: getComputedStyle(document.querySelector('.grabber')).display,
      dim: [getComputedStyle(document.querySelector('.sheet-backdrop')).backgroundColor, getComputedStyle(document.querySelector('.sheet-backdrop')).opacity]
    };
  });
  expect(got.dim, `${step}: the page dims to ink at 48%`).toEqual([INK_48, '1']);
  if (computer) {
    expect(got.panel.width, `${step}: the dialog is 480 wide`).toBeCloseTo(480, 1);
    expect((got.panel.left + got.panel.right) / 2, `${step}: the dialog is centred across`).toBeCloseTo(got.w / 2, 0);
    expect((got.panel.top + got.panel.bottom) / 2, `${step}: the dialog is centred up and down`).toBeCloseTo(got.h / 2, 0);
    expect(got.radius, `${step}: corners 36`).toEqual(Array(4).fill('36px'));
    expect(got.grabber, `${step}: no grabber on the dialog`).toBe('none');
    expect(got.x.top - got.panel.top, `${step}: the X 14 from the top`).toBeCloseTo(14, 0);
    expect(got.panel.right - got.x.right, `${step}: the X 14 from the right`).toBeCloseTo(14, 0);
  } else {
    expect(got.panel.bottom, `${step}: the sheet sits on the window's bottom`).toBeCloseTo(got.h, 0);
    expect([got.panel.left, got.panel.right], `${step}: the sheet is the window's width`).toEqual([0, got.w]);
    expect(got.radius, `${step}: top corners 28`).toEqual(['28px', '28px', '0px', '0px']);
    expect(got.grabber, `${step}: the grabber`).toBe('block');
  }
}

for (const place of PLACES) {
  test.describe(place.name, () => {
    test.use(place.use);

    test('"Android", the email step, the done line; the X, Escape and the backdrop each give the focus back, the page where it was', async ({ page, harness }) => {
      const { blobs } = harness;
      await page.goto(TAGGED_QS);
      const [pv] = await waitForRows(blobs, { event: 'pageview' });
      expect(pv.device).toBe(place.computer ? 'other' : 'ios');

      const android = page.locator(place.button);
      await expect(android).toHaveText('Android');
      // the first screen's load rise has ended (it moves the white tile's row for 600 ms)
      await page.waitForFunction(() => [...document.querySelectorAll('.first-words, .first-words > *, .first-tile, .first-stores')]
        .every((el) => el.getAnimations().every((a) => a.playState === 'finished')));
      if (place.scroll) {
        await page.mouse.wheel(0, 1600);
        // scrolled, and come to rest (the same place two frames apart)
        await page.waitForFunction(() => new Promise((done) => {
          const y = window.scrollY;
          requestAnimationFrame(() => requestAnimationFrame(() => done(y > 1000 && window.scrollY === y)));
        }));
        const top = await bbox(page.locator('.top'));
        expect(top.top, 'the header holds the top while the page scrolls').toBe(0);
      }
      await expect(android).toBeInViewport();
      const scrolled = await page.evaluate(() => window.scrollY);
      const pressedAt = await bbox(android);

      // "Android": the sheet on its email step, the field focused
      await android.click();
      await waitForRows(blobs, { event: 'tap', button: 'android' });
      await expect(page.locator('#sheet')).toBeVisible();
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#email')).toBeFocused();
      await sheetSettled(page);
      await expectSheetPlace(page, place, 'the email');
      expect(await bbox(android), 'the page keeps its place under the sheet').toEqual(pressedAt);

      await page.locator('#email').fill('sheet@example.com');
      await page.locator('#email-form button[type="submit"]').click();
      await waitForRows(blobs, { event: 'email' });
      await expect(page.locator('#step-3')).toBeVisible();
      await expectSheetPlace(page, place, 'the done line');

      // the X closes; the focus goes back to the pressed button, the page where it was
      await page.locator('.sheet-x').click();
      await expect(page.locator('#sheet')).toBeHidden();
      await expect(android).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
      expect(await page.evaluate(() => document.documentElement.classList.contains('sheet-open'))).toBe(false);

      // Escape closes; the focus goes back
      await android.click();
      await sheetSettled(page);
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      await expect(android).toBeFocused();

      // the backdrop closes, once the sheet has settled; the focus goes back
      await android.click();
      await sheetSettled(page);
      await page.locator('.sheet-backdrop').click({ position: { x: 12, y: 12 } });
      await expect(page.locator('#sheet')).toBeHidden();
      await expect(android).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

      await settle(blobs);
      expect(rowsOf(blobs, { event: 'tap' }).map((r) => r.button)).toEqual(['android', 'android', 'android']);
      expect(rowsOf(blobs, { event: 'email' }).map((r) => `${r.email} ${r.plan}`)).toEqual(['sheet@example.com android']);
    });
  });
}

/* ---------- a classic scroll bar: nothing behind the dim moves ---------- */

// Windows, and a Mac set to always show them, draw a classic scroll bar, which the sheet's scroll lock takes
// away. The page behind the dim keeps its width, so nothing in it moves sideways as the sheet opens or
// closes, and the dim still covers the whole window. Playwright hides scroll bars, so each run launches its
// own browser with them shown.
const SCROLL_BARS = [
  { width: 1440, height: 900, scroll: 0, button: '.top .alt[data-tap="android"]' },
  { width: 1440, height: 900, scroll: 1200, button: '.top .alt[data-tap="android"]' },
  { width: 800, height: 900, scroll: 0, button: '.cta .alt[data-tap="android"]' }
];

for (const run of SCROLL_BARS) {
  test(`with a classic scroll bar at ${run.width}x${run.height}, scrolled ${run.scroll}, nothing behind the dim moves as the sheet opens and closes`, async ({ playwright, launchOptions, harness }) => {
    const browser = await playwright.chromium.launch({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
    try {
      // a computer's context (the runner's own defaults are the iPhone's, whose scroll bars overlay the page)
      const context = await browser.newContext({ baseURL: harness.url, viewport: { width: run.width, height: run.height }, isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: COMPUTER_UAS.safari_mac });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const rest = async () => {
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      };
      await page.goto(TAGGED_QS);
      await rest();
      if (run.scroll) await page.evaluate((y) => window.scrollTo(0, y), run.scroll);
      await rest();
      expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth), 'the window draws a classic scroll bar').toBeGreaterThan(0);
      const where = () => page.evaluate(() => ['.top', '.top-btn', 'h1', '.first-tile', '.lede h2', '.story-tile', '.cta'].map((sel) => {
        const el = document.querySelector(sel);
        if (!el.getClientRects().length) return `${sel} not shown`;
        const r = el.getBoundingClientRect();
        return `${sel} ${r.left.toFixed(1)}..${r.right.toFixed(1)} at ${r.top.toFixed(1)}`;
      }));
      const before = await where();
      await page.evaluate((sel) => document.querySelector(sel).click(), run.button);
      await sheetSettled(page);
      expect(await where(), 'nothing behind the dim moved').toEqual(before);
      const dim = await bbox(page.locator('.sheet-backdrop'));
      expect([dim.left, dim.right], 'the dim covers the whole window').toEqual([0, run.width]);
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      expect(await where(), 'nor as it closed').toEqual(before);
      expect(errors, 'no uncaught exception in the page').toEqual([]);
    } finally {
      await browser.close();
    }
  });
}
