// What a page tells the website's counter since SITE-30 (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §4 and
// §6), in a browser, and what /admin says of it: each row's page; a free week printed, however the print starts, and its
// list sent or copied, each once a visit; our own site is never where a visitor came from; and a browser that opens the test
// link is ours on the days it came before too.

import { test, expect, SMOKE_QS, DAY, HOUR, frames, hide, waitForRows, rowsOf, settle, stopAppStore } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS } from '../fixtures/user-agents.mjs';
import { PAGES } from '../../netlify/functions/event.mjs';
import { cleanUp } from '../../netlify/functions/event-prune.mjs';

const WEEK = '/weeks/no-meat';
const PRINT = { event: 'tap', button: 'print' };
const SEND = { event: 'tap', button: 'send' };
const few = (uniques, app_store_taps = 0, print_taps = 0, send_taps = 0) => ({ uniques, app_store_taps, print_taps, send_taps });
const quiet = { log() {}, error() {} };

/** The free week open, with its pageview kept. */
async function openWeek(page, blobs, path = WEEK) {
  const had = rowsOf(blobs, { event: 'pageview' }).length;
  await page.goto(path);
  await waitForRows(blobs, { event: 'pageview' }, { count: had + 1 });
}

test('every row says its page: each of the nine, its leave and its taps too, and by a file\'s own name as by its address', async ({ page, harness }) => {
  const { blobs } = harness;
  for (const path of PAGES) {
    await page.goto(path);
    await waitForRows(blobs, { event: 'pageview', page: path });
    await hide(page);
    await waitForRows(blobs, { event: 'leave', page: path });
  }
  const said = rowsOf(blobs).length;
  for (const [path, is] of [['/index.html', '/'], ['/about.html', '/about'], [`${WEEK}.html?utm_source=print&utm_campaign=no-meat#x`, WEEK]]) {
    await page.goto(path);
    await waitForRows(blobs, { event: 'pageview', page: is }, { count: 2 });
  }
  await stopAppStore(page);
  await page.locator('.week-made .badge').click();
  await waitForRows(blobs, { event: 'tap', button: 'app_store', page: WEEK });
  expect(rowsOf(blobs).length).toBeGreaterThan(said);
  expect(rowsOf(blobs, (row) => !PAGES.has(row.page)), 'and none is without').toEqual([]);
  expect((await harness.admin()).total.pages[WEEK]).toEqual(few(1, 1));
});

// ——— Print ———

const WAYS = {
  'the button': async (page) => { await page.getByRole('button', { name: 'Print', exact: true }).click(); },
  'the browser\'s own way, told by beforeprint': async (page) => { await page.pdf(); },
  'the browser\'s own way, told by the print styles alone': async (page) => {
    await page.emulateMedia({ media: 'print' });
    await frames(page);   // a page hears of it with its next frame
    await page.emulateMedia({ media: null });
    await frames(page);
  }
};
// What keeps the other ways silent, so that each is held by itself: a real print tells the page by both.
const ALONE = {
  'the button': () => { window.print = () => {}; },
  'the browser\'s own way, told by beforeprint': () => {
    const media = window.matchMedia;
    window.matchMedia = (query) => { if (query === 'print') throw new Error('no print styles'); return media.call(window, query); };
  }
};

for (const [name, print] of Object.entries(WAYS)) {
  test(`a print by ${name} is counted, once a visit`, async ({ page, harness }) => {
    if (ALONE[name]) await page.addInitScript(ALONE[name]);
    await openWeek(page, harness.blobs);
    expect(await settle(harness.blobs, { event: 'tap' }), 'opening the page prints nothing').toEqual([]);
    for (let i = 0; i < 2; i++) await print(page);
    await waitForRows(harness.blobs, PRINT);
    expect((await settle(harness.blobs, { event: 'tap' })).map((r) => [r.button, r.page])).toEqual([['print', WEEK]]);
    // another visit of the same browser is a print of its own, by the same person
    await openWeek(page, harness.blobs);
    await print(page);
    await waitForRows(harness.blobs, PRINT, { count: 2 });
    const { no_tag, pages } = (await harness.admin()).total;
    expect([no_tag.print_taps, no_tag.tap_events_print, pages[WEEK]]).toEqual([1, 2, few(1, 0, 1)]);
  });
}

test('a print by the button and by the browser\'s own way in one visit is one', async ({ page, harness }) => {
  await openWeek(page, harness.blobs);
  for (const print of Object.values(WAYS)) await print(page);
  await waitForRows(harness.blobs, PRINT);
  expect(await settle(harness.blobs, { event: 'tap' })).toHaveLength(1);
});

test('the other pages count no print: it is a free week\'s', async ({ page, harness }) => {
  for (const path of ['/', '/about', '/weeks']) {
    await openWeek(page, harness.blobs, path);
    for (const [name, print] of Object.entries(WAYS)) if (name !== 'the button') await print(page);
  }
  expect(await settle(harness.blobs, { event: 'tap' })).toEqual([]);
});

test.describe('inside Instagram, where the page has neither button', () => {
  test.use({ userAgent: REAL_UAS.instagram_ios });

  test('a print by the app\'s own menu is counted where it tells the page', async ({ page, harness }) => {
    await openWeek(page, harness.blobs);
    await expect(page.locator('.week-top button')).toHaveCount(0);
    await page.pdf();
    const [row] = await waitForRows(harness.blobs, PRINT);
    expect([row.page, row.inapp]).toEqual([WEEK, 'instagram']);
  });
});

// ——— Send this list, Copy this list ———

test('the list is counted when it is sent, once a visit, and not when the share sheet is closed without', async ({ page, harness }) => {
  await page.addInitScript(() => {
    window.asked = 0;
    navigator.share = () => {
      window.asked += 1;
      if (window.asked === 1) return Promise.reject(new DOMException('', 'AbortError'));         // closed without
      if (window.asked === 2) return Promise.reject(new DOMException('', 'InvalidStateError'));  // a second tap while it opens
      return Promise.resolve();
    };
  });
  await openWeek(page, harness.blobs, `${WEEK}?utm_source=print&utm_campaign=no-meat`);
  const send = page.getByRole('button', { name: 'Send this list', exact: true });
  const press = async (nth) => { await send.click(); await expect.poll(() => page.evaluate(() => window.asked)).toBe(nth); };
  await press(1);
  await press(2);
  expect(await settle(harness.blobs, { event: 'tap' }), 'closed without').toEqual([]);
  await press(3);
  await waitForRows(harness.blobs, SEND);
  await press(4);
  expect((await settle(harness.blobs, { event: 'tap' })).map((r) => [r.button, r.page, r.utm_source])).toEqual([['send', WEEK, 'print']]);
  const { sources, campaigns, pages } = (await harness.admin()).total;
  expect([sources.print.send_taps, sources.print.print_taps, campaigns, pages[WEEK]]).toEqual([1, 0, { 'no-meat': 1 }, few(1, 0, 0, 1)]);
});

test.describe('a computer', () => {
  test.use({ isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac, viewport: { width: 1280, height: 800 } });

  test('a list that is copied counts as sent, once a visit; one that couldn\'t be copied doesn\'t', async ({ page, context, harness }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openWeek(page, harness.blobs);
    const button = page.locator('[data-send]');
    await expect(button).toHaveText('Copy this list');
    for (let i = 0; i < 2; i++) {
      await button.click();
      await expect(button).toHaveText('Your list is copied.');
    }
    await waitForRows(harness.blobs, SEND);
    expect(await settle(harness.blobs, { event: 'tap' })).toHaveLength(1);

    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new DOMException('', 'NotAllowedError'));
      document.execCommand = () => false;
    });
    await openWeek(page, harness.blobs);
    await button.click();
    await expect(button).toBeHidden();
    expect(await settle(harness.blobs, { event: 'tap' })).toHaveLength(1);
  });
});

// ——— Where they came from ———

test('from the home to a week and on: our own site is never where they came from', async ({ page, harness }) => {
  const { blobs } = harness;
  await openWeek(page, blobs, '/');
  await page.locator('a[href="/weeks"]').first().click();
  await waitForRows(blobs, { event: 'pageview', page: '/weeks' });
  await page.locator(`a[href="${WEEK}"]`).first().click();
  const [week] = await waitForRows(blobs, { event: 'pageview', page: WEEK });
  expect(week.ref, 'the browser does say it').toBe(harness.origin);
  const { no_tag, pages, excluded } = (await harness.admin()).total;
  expect([no_tag.uniques, no_tag.sites, no_tag.no_site]).toEqual([1, {}, { uniques: 1, by_page: { '/': 1 } }]);
  expect(pages).toEqual({ '/': few(1), '/weeks': few(1), [WEEK]: few(1) });
  expect(Object.keys(excluded)).toEqual(['ours', 'bot', 'prestart']);
});

test('a visitor from another site, by the site', async ({ page, harness }) => {
  await page.goto('about:blank');
  await page.goto(WEEK, { referer: 'https://www.pinterest.com/pin/1/' });
  await waitForRows(harness.blobs, { event: 'pageview' });
  const { no_tag } = (await harness.admin()).total;
  expect([no_tag.sites, no_tag.no_site.uniques]).toEqual([{ 'pinterest.com': 1 }, 0]);
});

// ——— The test link ———

test('the test link in a browser that came two days before, with that day\'s totals saved already: that visit is ours too, on the page at once and in what is saved that night', async ({ page, context, harness }) => {
  const { blobs, clock } = harness;
  const night = () => cleanUp({ getStore: blobs.getStore, now: clock.now, logger: quiet });
  const saved = () => blobs.dump('day-totals')['2026-10-25'];
  await openWeek(page, blobs, `${WEEK}?utm_source=print&utm_campaign=no-meat`);
  await page.emulateMedia({ media: 'print' });
  await waitForRows(blobs, PRINT);
  await page.emulateMedia({ media: null });
  clock.set(Date.parse('2026-10-27T00:00:05.000Z'));
  await night();
  expect([saved().blended.uniques, saved().blended.print_taps, saved().excluded.ours.uniques, saved().campaigns]).toEqual([1, 1, 0, { 'no-meat': 1 }]);

  clock.advance(20 * HOUR);
  await page.goto(SMOKE_QS);
  await waitForRows(blobs, { event: 'pageview', flag: 'smoke' });
  const [first, today] = (await harness.admin()).days;
  for (const day of [first, today]) expect([day.blended.uniques, day.no_tag.uniques, day.excluded.ours.uniques, day.pages, day.campaigns], day.day).toEqual([0, 0, 1, {}, {}]);
  expect([first.day, first.excluded.ours.print_taps]).toEqual(['2026-10-25', 1]);
  expect(saved().blended.uniques, 'nothing saved changes by a look').toBe(1);

  clock.advance(DAY - 20 * HOUR);
  await night();
  expect([saved().blended.uniques, saved().excluded.ours.uniques, saved().excluded.ours.print_taps, saved().campaigns]).toEqual([0, 1, 1, {}]);

  // somebody else's browser is nobody of ours
  const other = await context.browser().newContext();
  const their = await other.newPage();
  await their.goto(harness.url + WEEK);
  await waitForRows(blobs, { event: 'pageview', page: WEEK }, { count: 2 });
  await other.close();
  expect((await harness.admin()).days.at(-1).no_tag.uniques).toBe(1);
});
