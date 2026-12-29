// The free weeks and About in a browser (parakeet-app's docs/SITE-24-THE-FREE-WEEKS.md, "Working"):
// - at 320, 393, 768 and 1280 wide, at the widths where the layout turns, and at 200% zoom and 200% text, no page scrolls
//   sideways, no words are drawn over others, and each box is beside its food;
// - a food's name stays on one line wherever its row has the room, and its whole row is its box's target, 44 px or more; a
//   dinner's whole row is its link;
// - the kind of a food to look for stands before its pack, on one line where both fit; where they don't, the pack starts the next;
// - a week's dinners stand one under another, in the order to cook them, at every width and on paper; Lent's dates stand one
//   under another on a phone, two by two on a computer, and four down each side of the paper;
// - on a computer a list takes two even columns, and no section leaves one food alone in either;
// - "Send this list" hands the phone's share sheet the title, the list with its packs and the page's address, and a browser that
//   can't share copies the same words;
// - with the script off each page is whole, less Print and "Send this list", which show only where they work;
// - inside TikTok, Instagram, Facebook and Pinterest one line stands in those two buttons' place and says how to print;
// - a link to one of Lent's dinners opens the page there, its date whole in the window, and its visit counts under its source;
// - each week prints on one sheet of US Letter, an iPhone's too: the list in two halves with its boxes, the dinners' names and
//   the page's address;
// - the code on that sheet, on paper only, opens the same week, as a reader that isn't ours reads it back from the page;
// - at the foot, Apple's badge on an iPhone and a computer, and the Android list on an Android phone;
// - on About, the link to the Android list opens the email step on every device, and its App Store links are counted;
// - the page behind the email step holds still, and the footer's links stand three over two, or five in a line.
// The words, the numbers and the links are tests/static/weeks-pages.test.mjs's, and About's public.test.mjs's.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test, expect, ROOT, APP_STORE, bbox, frames, sheetSettled, sideways, stopAppStore, waitForRows } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS, PINTEREST_UAS } from '../fixtures/user-agents.mjs';
import { capital } from '../../scripts/page-frame.mjs';

const weeks = JSON.parse(readFileSync(join(ROOT, 'data', 'weeks.json'), 'utf8')).pages;
const WEEKS = weeks.map((week) => `/weeks/${week.slug}`);
const PAGES = ['/weeks', ...WEEKS, '/about'];
/** A food's words on the page: "Diced tomatoes Low sodium, 2 packs, 14.5 oz each". */
const rowOf = ({ name, pack, says }) => `${name} ${says ? `${capital(says)}, ` : ''}${pack}`;

/** jsQR, which knows nothing of scripts/scan-code.mjs. */
const READER = createRequire(import.meta.url).resolve('jsqr');

const IPHONE = { userAgent: REAL_UAS.safari_ios };
const ANDROID = { userAgent: REAL_UAS.chrome_android };
const MAC = { isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac };

/** Words drawn over other words, or over the printed sheet's code or its white margin: each line of each text on the page against every other's. */
const drawnOver = (page) => page.evaluate(() => {
  const lines = [...document.querySelectorAll('.week-code svg')].filter((code) => code.getClientRects().length > 0).map((code) => {
    const { left, right, top, bottom } = code.getBoundingClientRect();
    return { text: code, words: 'the code', left, right, top, bottom };
  });
  const texts = document.createTreeWalker(document.querySelector('.page'), NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    if (!text.data.trim() || !text.parentElement.getClientRects().length) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    for (const r of range.getClientRects()) {
      // the letters' part of the line: a line's box is taller than its letters, so tight lines' boxes touch
      if (r.width > 1) lines.push({ text, words: text.data.trim(), left: r.left, right: r.right, top: r.top + r.height * 0.2, bottom: r.bottom - r.height * 0.2 });
    }
  }
  const over = [];
  lines.forEach((a, i) => {
    for (const b of lines.slice(i + 1)) {
      if (a.text !== b.text && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom && b.top < a.bottom) over.push(`"${a.words}" and "${b.words}"`);
    }
  });
  return over;
});

async function fits(page, path) {
  const got = await sideways(page);
  expect(got, `${path}: no sideways scroll, and no box crosses the window's sides`).toEqual({ width: expect.any(Number), body: expect.any(Number), inner: 0, moved: 0, out: [] });
  expect(Math.max(got.width, got.body), `${path}: no wider than the window`).toBeLessThanOrEqual(0);
  expect(await drawnOver(page), `${path}: no words over others`).toEqual([]);
  const apart = await page.evaluate(() => [...document.querySelectorAll('.food')].filter((row) => {
    const box = row.querySelector('input').getBoundingClientRect();
    const line = row.querySelector('.food-name').getClientRects()[0];
    return !(box.right <= line.left && box.top < line.bottom && box.bottom > line.top);
  }).map((row) => row.textContent));
  expect(apart, `${path}: each box is beside its food's first line`).toEqual([]);
}

/** Every dinner of a week starts at the same edge, below the one before it, under the words that say to keep their order. */
async function inOneColumn(page, path) {
  const at = await page.locator('.week-rows > *').evaluateAll((rows) => rows.map((row) => {
    const name = row.querySelector('a').getClientRects()[0];
    return { left: Math.round(name.left), top: name.top, bottom: name.bottom };
  }));
  expect(new Set(at.map((name) => name.left)).size, `${path}: one column`).toBe(1);
  const over = await bbox(page.locator('.week-order'));
  [over, ...at.slice(0, -1)].forEach((before, i) => expect(at[i].top, `${path}: dinner ${i + 1} is under what's before it`).toBeGreaterThanOrEqual(before.bottom - 1));
}

/** The side each of Lent's dates stands on, first to last: L or R, each under the one before it there, and how far apart they are. */
async function sidesOf(page) {
  const at = await page.locator('.week-nights .week-tile').evaluateAll((tiles) => tiles.map((tile) => {
    const { left, top, bottom } = tile.getBoundingClientRect();
    return { left, top, bottom };
  }));
  const first = Math.min(...at.map((date) => date.left));
  const sides = [at.filter((date) => date.left === first), at.filter((date) => date.left > first)];
  return {
    order: at.map((date) => (date.left === first ? 'L' : 'R')).join(''),
    apart: sides.flatMap((side) => side.slice(1).map((date, i) => date.top - side[i].bottom)),
    tops: sides.flatMap((side) => side.slice(0, 1).map((date) => date.top)),
  };
}

// ——— Every width ———

const WINDOWS = [
  { name: 'an iPhone at 320x568', width: 320, height: 568, use: IPHONE },
  { name: 'an iPhone at 393x852', width: 393, height: 852, use: IPHONE },
  { name: 'an Android phone at 360x800', width: 360, height: 800, use: ANDROID },
  { name: 'a tablet at 768x1024', width: 768, height: 1024, use: IPHONE },
  { name: 'a computer at 900x700', width: 900, height: 700, use: MAC },
  { name: 'a computer at 1199x800', width: 1199, height: 800, use: MAC },
  { name: 'a computer at 1200x800', width: 1200, height: 800, use: MAC },
  { name: 'a computer at 1280x800', width: 1280, height: 800, use: MAC },
  { name: 'a computer at 1600x900', width: 1600, height: 900, use: MAC },
  { name: 'a 393 iPhone at 200% zoom (196x426)', width: 196, height: 426, use: IPHONE },
  { name: 'a 412 Android phone at 200% zoom (206x458)', width: 206, height: 458, use: ANDROID },
  { name: 'a 1280 computer at 200% zoom (640x400)', width: 640, height: 400, use: MAC }
];

for (const w of WINDOWS) {
  test.describe(w.name, () => {
    test.use({ viewport: { width: w.width, height: w.height }, ...w.use });

    test('every page fits: no sideways scroll, no words over others, and each row a target', async ({ page }) => {
      for (const path of PAGES) {
        await page.goto(path);
        await fits(page, path);
        if (weeks.some((week) => week.dinners && path === `/weeks/${week.slug}`)) await inOneColumn(page, path);
        if (weeks.some((week) => week.nights && path === `/weeks/${week.slug}`)) {
          const { order, apart } = await sidesOf(page);
          expect(order, `${path}: its dates, in their order`).toBe(w.width < 900 ? 'LLLLLLLL' : 'LRLRLRLR');
          expect(Math.min(...apart), `${path}: each under the one before it`).toBeGreaterThanOrEqual(16);
        }
        const rows = await page.evaluate(() => [...document.querySelectorAll('.food')].map((row) => {
          const r = row.getBoundingClientRect();
          const box = row.querySelector('input').getBoundingClientRect();
          const name = row.querySelector('.food-name');
          const lines = name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight);
          const words = document.createRange();
          words.selectNodeContents(name);
          name.style.whiteSpace = 'nowrap';
          const room = r.right - box.right - 12;
          const roomFor = room - words.getBoundingClientRect().width;
          name.style.whiteSpace = '';
          const both = row.querySelector('.food-pack');
          const at = () => [...both.children].map((el) => el.getBoundingClientRect());
          both.style.whiteSpace = 'nowrap';
          const wide = both.children.length > 0 && at()[1].right - at()[0].left;
          both.style.whiteSpace = '';
          const [kind, pack] = at();
          const placed = !kind ? '' : pack.top === kind.top ? 'beside' : pack.left === kind.left && pack.top >= kind.bottom - 1 ? 'under' : 'elsewhere';
          return { name: name.textContent, height: r.height, box: [box.width, box.height], broken: lines > 1.5 && roomFor > 0, placed, due: !kind ? '' : wide > room ? 'under' : 'beside' };
        }));
        for (const row of rows) {
          expect(row.height, `${path}: a food's row is a target`).toBeGreaterThanOrEqual(44);
          expect(row.box, `${path}: its box keeps its size`).toEqual([22, 22]);
          expect(row.broken, `${path}: "${row.name}" turns only where its row is too short for it`).toBe(false);
          expect(row.placed, `${path}: "${row.name}": its pack beside the kind to look for, or under it where the row is too short for both`).toBe(row.due);
        }
      }
    });
  });
}

// Text alone twice as large, as "Zoom Text Only" makes it: every font and line doubled, every box left as it is.
const doubleText = (page) => page.evaluate(() => {
  const all = [...document.querySelectorAll('.page *')].filter((el) => el instanceof HTMLElement).map((el) => [el, getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight]);
  for (const [el, size, line] of all) {
    el.style.fontSize = `${2 * parseFloat(size)}px`;
    if (line !== 'normal') el.style.lineHeight = `${2 * parseFloat(line)}px`;
  }
});

for (const w of [
  { name: 'an iPhone at 320x568', width: 320, height: 568, use: IPHONE },
  { name: 'an iPhone at 393x852', width: 393, height: 852, use: IPHONE },
  { name: 'an Android phone at 412x915', width: 412, height: 915, use: ANDROID },
  { name: 'a tablet at 768x1024', width: 768, height: 1024, use: IPHONE },
  { name: 'a computer at 1280x800', width: 1280, height: 800, use: MAC }
]) {
  test.describe(`${w.name}, its text twice as large`, () => {
    test.use({ viewport: { width: w.width, height: w.height }, ...w.use });

    test('every page still fits', async ({ page }) => {
      for (const path of PAGES) {
        await page.goto(path);
        await doubleText(page);
        await frames(page);
        await fits(page, path);
      }
    });
  });
}

// ——— The columns ———

for (const width of [900, 1200, 1280, 1600]) {
  test.describe(`a computer ${width} wide`, () => {
    test.use({ viewport: { width, height: 800 }, ...MAC });

    test('each week\'s list takes two even columns, and a section that goes on in the second has two foods or more in each', async ({ page }) => {
      for (const { slug } of weeks.filter((week) => week.list)) {
        await page.goto(`/weeks/${slug}`);
        const sections = await page.evaluate(() => {
          const at = (el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), bottom: r.bottom }; };
          const found = [];
          for (const el of document.querySelectorAll('.week-foods .label, .week-foods li')) {
            if (el.matches('.label')) found.push({ title: el.textContent, label: at(el).left, foods: [] });
            else found.at(-1).foods.push(at(el));
          }
          return found;
        });
        const columns = new Map();
        for (const { left, bottom } of sections.flatMap((section) => section.foods)) columns.set(left, Math.max(bottom, columns.get(left) ?? 0));
        expect(columns.size, slug).toBe(2);
        const [one, two] = columns.values();
        expect(Math.abs(one - two), `${slug}: one column ends within three rows of the other`).toBeLessThan(3 * 45);
        for (const { title, label, foods } of sections) {
          expect(foods[0].left, `${slug}: ${title} stands over its first food`).toBe(label);
          const sides = [...columns.keys()].map((left) => foods.filter((food) => food.left === left).length);
          if (!sides.includes(0)) expect(Math.min(...sides), `${slug}: ${title} splits ${sides.join(' and ')}`).toBeGreaterThanOrEqual(2);
        }
      }
    });
  });
}

// ——— The rows ———

test('a tap anywhere on a food\'s row ticks its box and strikes its words, and another takes the tick off', async ({ page }) => {
  await page.goto('/weeks/seven-dinners');
  for (const row of [page.locator('.food').nth(2), page.locator('.food', { has: page.locator('.food-pack > span') }).first()]) {
    const at = await bbox(row);
    for (const ticked of [true, false]) {
      await row.click({ position: { x: at.width - 6, y: 6 } });
      await expect(row.locator('input')).toBeChecked({ checked: ticked });
      for (const words of await row.locator('span').all()) await expect(words).toHaveCSS('text-decoration-line', ticked ? 'line-through' : 'none');
    }
  }
  await expect(page.locator('.food input:checked')).toHaveCount(0);
});

test('a dinner\'s whole row is its link, one tab stop, and a food is named by its words', async ({ page }) => {
  await page.goto('/weeks/seven-dinners');
  const { dinners, list } = weeks.find((week) => week.slug === 'seven-dinners');
  const rows = await page.evaluate(() => [...document.querySelectorAll('.week-rows > li')].map((row) => {
    row.scrollIntoView({ block: 'center' });
    const r = row.getBoundingClientRect();
    const hit = (x, y) => document.elementFromPoint(x, y)?.closest('a')?.href ?? null;
    return { height: r.height, links: [hit(r.left + 2, r.top + 2), hit(r.right - 2, r.bottom - 2)] };
  }));
  expect(rows.map((row) => row.links)).toEqual(dinners.map((d) => [d.url, d.url]));
  for (const row of rows) expect(row.height).toBeGreaterThanOrEqual(44);
  await page.getByRole('link', { name: dinners[0].name, exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: dinners[1].name, exact: true })).toBeFocused();
  const foods = list.flatMap((section) => section.foods);
  for (const food of [foods[0], foods.find((one) => one.says)]) await expect(page.getByRole('checkbox', { name: rowOf(food), exact: true })).toHaveCount(1);
});

// ——— Print ———

/** What stands in the buttons' place inside an app whose own browser can't be counted on to print. */
const HOW_TO_PRINT = 'To print it, open this page in Safari or Chrome.';

test('Print shows on each week and asks the browser to print once; /weeks and About have none', async ({ page }) => {
  await page.addInitScript(() => { window.asked = 0; window.print = () => { window.asked += 1; }; });
  for (const path of WEEKS) {
    await page.goto(path);
    await expect(page.getByText(HOW_TO_PRINT)).toHaveCount(0);
    const button = page.getByRole('button', { name: 'Print', exact: true });
    await button.click();
    expect(await page.evaluate(() => window.asked), path).toBe(1);
    expect((await bbox(button)).height).toBeGreaterThanOrEqual(44);
  }
  for (const path of ['/weeks', '/about']) {
    await page.goto(path);
    await expect(page.getByRole('button', { name: 'Print' })).toHaveCount(0);
  }
});

test('the buttons\' room is kept from the start, so nothing under them moves when they show', async ({ page }) => {
  for (const width of [320, 393, 900]) {
    await page.setViewportSize({ width, height: 700 });
    const tops = () => page.locator('.week-tile').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top + scrollY)));
    await page.route('**/weeks.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await page.goto('/weeks/lent');
    await expect(page.locator('.week-do button:visible')).toHaveCount(0);
    const before = await tops();
    await page.unroute('**/weeks.js');
    await page.reload();
    await expect(page.locator('.week-do button:visible')).toHaveCount(2);
    expect(await tops(), `${width} wide`).toEqual(before);
  }
});

for (const [name, userAgent] of [
  ['TikTok', REAL_UAS.tiktok_ios],
  ['TikTok on Android', REAL_UAS.tiktok_android],
  ['Instagram', REAL_UAS.instagram_ios],
  ['Facebook', REAL_UAS.facebook_ios],
  ['Pinterest', PINTEREST_UAS.ios],
  ['Pinterest on Android', PINTEREST_UAS.android],
]) {
  test.describe(`inside ${name}`, () => {
    test.use({ userAgent });

    test('no Print button and no "Send this list": one line in their place says how to print, on every week', async ({ page }) => {
      for (const path of WEEKS) {
        await page.goto(path);
        await expect(page.locator('.week-top button'), path).toHaveCount(0);
        const line = page.getByText(HOW_TO_PRINT, { exact: true });
        await expect(line, path).toBeVisible();
        for (const width of [320, 393, 1180]) {
          await page.setViewportSize({ width, height: 700 });
          const [sentence, how, below] = await Promise.all([page.locator('.week-top p').first(), line, page.locator('.week-tile').first()].map(bbox));
          expect(how.left, `${path}, ${width} wide: under the sentence, from the same edge`).toBe(sentence.left);
          expect(how.top - sentence.bottom).toBeGreaterThanOrEqual(8);
          expect(below.top - how.bottom, 'and right over the first tile, with no room left empty').toBeLessThanOrEqual(24);
          await fits(page, `${path}, ${width} wide`);
        }
        await page.emulateMedia({ media: 'print' });
        await expect(line, `${path}: not on a sheet the app's own menu prints`).toBeHidden();
        await page.emulateMedia({ media: null });
      }
    });
  });
}

// ——— A link to one of Lent's dinners (docs/SITE-29) ———

for (const [name, use] of [
  ['an iPhone at 393x852', { viewport: { width: 393, height: 852 }, ...IPHONE }],
  ['inside Pinterest at 393x852', { viewport: { width: 393, height: 852 }, userAgent: PINTEREST_UAS.ios }],
  ['a computer at 1280x800', { viewport: { width: 1280, height: 800 }, ...MAC }],
]) {
  test.describe(name, () => {
    test.use(use);

    test('a link to one of Lent\'s dinners opens the page there: its date whole in the window with nothing over it, and the visit under the link\'s source', async ({ page, harness }) => {
      /** The dinner's tile at the top of the window, and its date whole in it. */
      const opened = async (spot) => {
        const at = await page.locator(`[id="${spot}"] time`).evaluate((el) => {
          const { top, right, bottom, left } = el.getBoundingClientRect();
          return {
            whole: top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth,
            clear: [[left + 1, top + 2], [right - 1, bottom - 2]].every(([x, y]) => document.elementFromPoint(x, y) === el),
            tile: el.closest('.week-tile').getBoundingClientRect().top,
          };
        });
        expect(at, spot).toEqual({ whole: true, clear: true, tile: expect.closeTo(16, 0) });
      };
      await page.goto('/weeks/lent?utm_source=pinterest&utm_campaign=lent#split-pea-and-kale-soup');
      await expect(page.locator('#split-pea-and-kale-soup time')).toHaveText(/^Good Friday, /);
      await opened('split-pea-and-kale-soup');
      const [visit] = await waitForRows(harness.blobs, { event: 'pageview' });
      expect([visit.utm_source, visit.utm_campaign]).toEqual(['pinterest', 'lent']);
      const spots = await page.locator('.week-nights .week-tile').evaluateAll((tiles) => tiles.map((tile) => tile.id));
      expect(spots).toHaveLength(8);
      for (const spot of spots) {
        await page.goto('about:blank');
        await page.goto(`/weeks/lent#${spot}`);
        await opened(spot);
      }
    });
  });
}

// ——— Send this list ———

/**
 * What the open week sends: its title, its groceries by section with their packs ("Diced tomatoes, low sodium, 2 packs, 14.5 oz
 * each"), or Lent's dates with their dinners, and its address.
 */
async function listOf(page, week) {
  const dates = await page.locator('.week-nights h2').allTextContents();
  return [
    (await page.title()).replace(' — Parakeet', ''),
    ...(week.list ?? []).flatMap(({ section, foods }) => ['', section, ...foods.map(({ name, pack, says }) => [name, says, pack].filter(Boolean).join(', '))]),
    ...(week.nights ?? []).flatMap((night, i) => [...(i === 0 ? [''] : []), `${dates[i]}: ${night.name}`]),
    '',
    `https://tryparakeet.app/weeks/${week.slug}?utm_source=sent&utm_campaign=${week.slug}`,
  ].join('\n');
}

/** What was copied, pasted in a page of its own. */
async function pasted(context) {
  const page = await context.newPage();
  await page.goto('/terms');
  const words = await page.evaluate(() => navigator.clipboard.readText());
  await page.close();
  return words;
}

test('"Send this list", under Print, opens the phone\'s own share sheet with the list, and neither closing the sheet nor a second tap while it opens changes anything', async ({ page }) => {
  await page.addInitScript(() => {
    window.sheets = [];
    navigator.share = (words) => new Promise((_, reject) => { reject(new DOMException('', window.sheets.push(words) === 1 ? 'AbortError' : 'InvalidStateError')); });
  });
  for (const week of weeks) {
    await page.goto(`/weeks/${week.slug}`);
    const button = page.getByRole('button', { name: 'Send this list', exact: true });
    const sent = { text: await listOf(page, week) };
    for (const sheets of [[sent], [sent, sent]]) {
      await button.click();
      await frames(page);
      expect(await page.evaluate(() => window.sheets), week.slug).toEqual(sheets);
      await expect(button).toBeVisible();
    }
    const { top, height } = await bbox(button);
    expect(height).toBeGreaterThanOrEqual(44);
    expect(top).toBeGreaterThanOrEqual((await bbox(page.locator('[data-print]'))).bottom);
  }
});

test('a browser that can\'t share says "Copy this list", copies the same words and says so, and nothing around it moves', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.install();
  for (const week of weeks) {
    await page.goto(`/weeks/${week.slug}`);
    const button = page.locator('[data-send]');
    for (const width of [320, 900]) {
      await page.setViewportSize({ width, height: 700 });
      const around = () => page.locator('.week-top > :is(h1, p), [data-print], .week-tile').evaluateAll((els) => els.map((el) => {
        const { left, top, width: wide, height } = el.getBoundingClientRect();
        return [left, top + scrollY, wide, height].map(Math.round).join(' ');
      }));
      await expect(button).toHaveText('Copy this list');
      const before = await around();
      await button.click();
      await expect(button).toHaveText('Your list is copied.');
      expect(await around(), `${week.slug}, ${width} wide`).toEqual(before);
      await fits(page, `${week.slug}, ${width} wide, once the list is copied`);
      await page.clock.runFor(5000);
    }
    await expect(button).toHaveText('Copy this list');
    expect(await pasted(context), week.slug).toBe(await listOf(page, week));
  }
});

test('each way that fails gives way to the next: a share that can\'t open to a copy, the clipboard to the old way to copy, and then the button goes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    if (location.pathname === '/terms') return;
    navigator.share = navigator.clipboard.writeText = () => Promise.reject(new DOMException('', 'NotAllowedError'));
  });
  await page.goto('/weeks/vegan');
  const button = page.locator('[data-send]');
  await expect(button).toHaveText('Send this list');
  await button.click();
  await expect(button).toHaveText('Copy this list');
  await button.click();
  await expect(button).toHaveText('Your list is copied.');
  expect(await pasted(context)).toBe(await listOf(page, weeks.find((week) => week.slug === 'vegan')));

  await page.evaluate(() => { document.execCommand = () => false; });
  await page.bringToFront();
  await button.click();
  await expect(button).toBeHidden();
});

test.describe('printed', () => {
  test.use({ viewport: { width: 1280, height: 800 }, ...MAC });

  for (const week of weeks) {
    const path = `/weeks/${week.slug}`;

    test(`${path}: one sheet of Letter, with the list, its boxes, the dinners' names and the address`, async ({ page }) => {
      await page.goto(path);
      const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
      expect(pdf.match(/\/Type\s*\/Page\b/g), 'one sheet').toHaveLength(1);
      expect(/\/MediaBox\s*\[([^\]]+)\]/.exec(pdf)[1].trim().split(/\s+/).map(Number), 'of US Letter').toEqual([0, 0, 612, 792]);

      // An iPhone's sheet is the shortest, 720 by 914 (measured Dec 25, 2026, on one with no printer chosen; scripts/print-in-webkit.swift
      // prints it on a Mac). Half an inch stays free under it, since a printer may keep larger margins and another font may take
      // a line more.
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 720, height: 914 });
      await frames(page);
      await fits(page, `${path} on paper`);
      if (week.dinners) await inOneColumn(page, `${path} on paper`);
      const { bottom } = await bbox(page.locator('main'));
      expect(bottom, 'it ends half an inch or more above the sheet\'s end').toBeLessThanOrEqual(914 - 48);
      const turned = await page.locator('.food-pack').evaluateAll((packs) => packs.filter((pack) => pack.getClientRects().length > 1).map((pack) => pack.textContent));
      expect(turned, 'no pack is cut in two, or from the kind before it').toEqual([]);

      // WebKit prints CSS columns as one, so none are used, and on an iPhone it lays a page out 630 wide unless a box asks for more.
      const columns = await page.evaluate(() => [...document.querySelectorAll('.page *')].filter((el) => getComputedStyle(el).columnCount !== 'auto').map((el) => el.className));
      expect(columns, 'no CSS columns').toEqual([]);
      if (week.dinners) {
        const [one, two] = await page.locator('.week-half').evaluateAll((halves) => halves.map((half) => {
          const { left, top } = half.getBoundingClientRect();
          return { left, top, bottom: half.lastElementChild.getBoundingClientRect().bottom };
        }));
        expect([two.top, two.left > one.left], 'the list\'s halves stand side by side').toEqual([one.top, true]);
        expect(Math.abs(one.bottom - two.bottom), 'and end within three lines of each other').toBeLessThanOrEqual(60);
      } else {
        const { order, apart, tops } = await sidesOf(page);
        expect(order, 'the dates run down the left side, then down the right').toBe('LLLLRRRR');
        expect(tops[0], 'both from the same line').toBe(tops[1]);
        expect([Math.min(...apart), Math.max(...apart)], 'and no list leaves a gap under it').toEqual([4, 4]);
      }

      // Nor does the window's width change the sheet, which WebKit goes by on paper too: a computer's rules stay on its screen.
      const sheet = () => page.evaluate(() => {
        const edge = document.querySelector('.page').getBoundingClientRect().left;
        return [...document.querySelectorAll('.page *')].filter((el) => el.getClientRects().length > 0).map((el) => {
          const { left, top, width, height } = el.getBoundingClientRect();
          return `${el.tagName} ${el.className}: ${[left - edge, top + scrollY, width, height].map(Math.round).join(' ')}`;
        });
      });
      const paper = await sheet();
      for (const width of [630, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await sheet(), `the same sheet from a window ${width} wide`).toEqual(paper);
      }

      const dinners = week.dinners ?? week.nights;
      const foods = (week.nights ?? [week]).flatMap((one) => one.list.flatMap((section) => section.foods));
      const shown = await page.evaluate(() => {
        const seen = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
        return {
          dinners: seen('.week-rows a').map((el) => el.textContent),
          foods: seen('.food').filter((el) => el.querySelector('input').getClientRects().length > 0).map((el) => el.innerText.replace(/\s+/g, ' ').trim()),
          rest: seen('.top, .footer, button, .badge, .sheet-root, .week-counted, .week-opens').map((el) => el.className),
          words: document.querySelector('main').innerText.replace(/\s+/g, ' ')
        };
      });
      expect(shown.dinners).toEqual(dinners.map((d) => d.name));
      expect(shown.foods).toEqual(foods.map(rowOf));
      expect(shown.rest, 'and nothing of the screen\'s own').toEqual([]);
      for (const words of [
        'Is somebody allergic? Read each recipe and each label yourself. This page can’t know your brands.',
        'The recipes belong to the groups named beside them. None of them made this page, and being named here doesn’t mean a group endorses, recommends or approves of Parakeet.',
        `Made by Parakeet, an iPhone app. Every recipe is linked at tryparakeet.app${path}.`
      ]) expect(shown.words).toContain(words);
      if (week.dinners) expect(shown.words).toContain('Cook them in this order, starting the day you shop.');
      expect(shown.words, 'and not the foot the screen has').not.toContain('an iPhone app that plans dinners');
    });

    test(`${path}: the code on the sheet, read back from its picture, opens this week, and a screen never shows it`, async ({ page, context }) => {
      await page.goto(path);
      const code = page.locator('.week-code');
      await expect(code).toBeHidden();
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 720, height: 914 });
      await frames(page);
      await expect(code).toHaveText('Scan for the recipes.');
      const white = await code.locator('svg').evaluate((svg) => {
        const { x, y, width: wide, height: high } = svg.querySelector('path').getBBox();
        const { width: all, height: tall } = svg.viewBox.baseVal;
        return [x, y, all - x - wide, tall - y - high];
      });
      expect(white, 'four squares of white on each side').toEqual([4, 4, 4, 4]);
      const { width, height, right } = await bbox(code.locator('svg'));
      expect([width, height].map((side) => (side / 96).toFixed(1)), '0.8 inch each way, with its white margin').toEqual(['0.8', '0.8']);
      expect(right, 'at the sheet\'s right').toBe((await bbox(page.locator('main'))).right);

      const sheet = await page.screenshot();
      const reader = await context.newPage();
      await reader.addScriptTag({ path: READER });
      const read = await reader.evaluate(async (png) => {
        const picture = new Image();
        picture.src = `data:image/png;base64,${png}`;
        await picture.decode();
        const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
        canvas.drawImage(picture, 0, 0);
        return window.jsQR(canvas.getImageData(0, 0, picture.width, picture.height).data, picture.width, picture.height)?.data;
      }, sheet.toString('base64'));
      expect(read).toBe(`https://tryparakeet.app${path}?utm_source=print&utm_campaign=${week.slug}`);
    });
  }
});

// ——— The script off ———

for (const w of [{ name: 'an iPhone at 393x852', width: 393, height: 852, use: IPHONE }, { name: 'a computer at 1280x800', width: 1280, height: 800, use: MAC }]) {
  test.describe(`the script off, ${w.name}`, () => {
    test.use({ viewport: { width: w.width, height: w.height }, ...w.use, javaScriptEnabled: false });

    test('each page is whole: every dinner, food and line shows, a box still ticks, and only Print and "Send this list" are gone', async ({ page }) => {
      for (const path of PAGES) {
        await page.goto(path);
        await fits(page, path);
        const hidden = await page.evaluate(() => [...document.querySelectorAll('main *, .footer *')]
          .filter((el) => el instanceof HTMLElement && !el.closest('.for-android, .week-code, .week-address, .week-do'))
          .filter((el) => getComputedStyle(el).display !== 'contents')   // Lent's two halves, which have a box on paper alone
          .filter((el) => el.getClientRects().length === 0 || getComputedStyle(el).visibility !== 'visible' || getComputedStyle(el).opacity !== '1')
          .map((el) => `${el.tagName} ${el.className} ${el.textContent.trim().slice(0, 40)}`));
        expect(hidden, `${path}: nothing else is hidden`).toEqual([]);
        await expect(page.locator('.week-do button:visible'), `${path}: neither button`).toHaveCount(0);
        const room = await page.evaluate(() => document.querySelector('.week-do')?.getBoundingClientRect().height ?? 0);
        expect(room, `${path}: no room left empty for them`).toBe(0);
        await expect(page.locator('.badge:visible'), `${path}: Apple's badge`).toHaveCount(path === '/about' ? 0 : 1);
      }
      await page.goto('/weeks/vegan');
      const row = page.locator('.food').first();
      await row.click();
      await expect(row.locator('input')).toBeChecked();
    });
  });
}

// ——— The foot ———

for (const w of [{ name: 'an iPhone', use: { viewport: { width: 393, height: 852 }, ...IPHONE } }, { name: 'a computer', use: { viewport: { width: 1280, height: 800 }, ...MAC } }]) {
  test.describe(`${w.name}: the foot`, () => {
    test.use(w.use);

    test('Apple\'s badge, which opens the App Store and is counted, and nothing that asks for an address', async ({ page, harness }) => {
      const apple = await stopAppStore(page);
      await page.goto('/weeks/seven-dinners?utm_source=own&utm_campaign=smoke');
      await expect(page.locator('main [data-tap]:visible')).toHaveCount(1);
      await page.locator('.week-made .badge').click();
      await expect.poll(() => apple.map((a) => a.url)).toEqual([APP_STORE]);
      const [tap] = await waitForRows(harness.blobs, { event: 'tap' });
      expect(tap.button).toBe('app_store');
      await expect(page.locator('#sheet')).toBeHidden();
    });
  });
}

test.describe('an Android phone: the foot', () => {
  test.use({ viewport: { width: 412, height: 915 }, ...ANDROID });

  test('the Android list in the badge\'s place, on every week and on /weeks: its button opens the email step, and an address is kept', async ({ page, harness }) => {
    for (const path of ['/weeks', ...WEEKS]) {
      await page.goto(path);
      await expect(page.locator('main [data-tap]:visible')).toHaveText(['Email me when it’s on Android']);
    }
    await page.locator('.week-made .btn-final').click();
    await sheetSettled(page);
    await page.locator('#email').fill('cook@example.com');
    await page.locator('#email-form button[type="submit"]').click();
    await expect(page.locator('#step-3')).toBeVisible();
    const [email] = await waitForRows(harness.blobs, { event: 'email' });
    expect([email.email, email.plan]).toEqual(['cook@example.com', 'android']);
  });
});

// ——— About's links ———

for (const w of [
  { name: 'an iPhone', use: { viewport: { width: 393, height: 852 }, ...IPHONE } },
  { name: 'an Android phone', use: { viewport: { width: 412, height: 915 }, ...ANDROID } },
  { name: 'a computer', use: { viewport: { width: 1280, height: 800 }, ...MAC } }
]) {
  test.describe(`${w.name}: About`, () => {
    test.use(w.use);

    test('the link to the list for Android opens the email step and keeps an address, and each link to the App Store is counted', async ({ page, harness }) => {
      const apple = await stopAppStore(page);
      await page.goto('/about');
      const link = page.locator('main [data-tap="android"]');
      expect((await bbox(link)).height, 'a target').toBeGreaterThanOrEqual(44);
      await link.click();
      await sheetSettled(page);
      await page.locator('#email').fill('cook@example.com');
      await page.locator('#email-form button[type="submit"]').click();
      await expect(page.locator('#step-3')).toBeVisible();
      const [email] = await waitForRows(harness.blobs, { event: 'email' });
      expect([email.email, email.plan]).toEqual(['cook@example.com', 'android']);

      for (const n of [1, 2]) {
        await page.goto('/about');
        await page.locator('main [data-tap="app_store"]').nth(n - 1).click();
        await expect.poll(() => apple.length).toBe(n);
        await waitForRows(harness.blobs, { event: 'tap', button: 'app_store' }, { count: n });
      }
      expect(apple.map((a) => a.url)).toEqual([APP_STORE, APP_STORE]);
    });
  });
}

for (const [name, path, use] of [['a computer: About', '/about', MAC], ['an Android tablet: a week', '/weeks/vegan', ANDROID]]) {
  test.describe(name, () => {
    test.use({ viewport: { width: 1280, height: 800 }, ...use });

    test('the page behind the email step holds still', async ({ page }) => {
      await page.goto(path);
      const title = page.locator('h1');
      const link = page.locator('main [data-tap="android"]:visible');
      await link.scrollIntoViewIfNeeded();
      const before = await bbox(title);
      await link.click();
      await sheetSettled(page);
      const during = await bbox(title);
      expect([during.left, during.top]).toEqual([before.left, before.top]);
    });
  });
}

// ——— The footer ———

for (const [width, use, lines] of [[320, IPHONE, [3, 2]], [393, IPHONE, [3, 2]], [412, ANDROID, [3, 2]], [768, IPHONE, [3, 2]], [900, MAC, [5]], [1280, MAC, [5]]]) {
  test.describe(`${width} wide: the footer`, () => {
    test.use({ viewport: { width, height: 800 }, ...use });

    test(`its links stand ${lines.join(' over ')}`, async ({ page }) => {
      for (const path of ['/', '/weeks', '/about', '/privacy']) {
        await page.goto(path);
        const tops = await page.locator('.foot-links a').evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().top)));
        expect([...new Set(tops)].map((top) => tops.filter((other) => other === top).length), path).toEqual(lines);
      }
    });
  });
}
