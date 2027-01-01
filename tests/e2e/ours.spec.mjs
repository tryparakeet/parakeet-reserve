// /admin/app/ours on a phone (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §3.4), with JavaScript off: an App
// ID goes on the short list and comes off it with one press each, one is added by hand, and nothing is wider than the phone.

import { test, expect, ADMIN_KEY } from './fixtures.mjs';
import { installId, storeOld, note } from '../helpers/beacon.mjs';

const PATH = `/admin/app/ours?key=${ADMIN_KEY}`;
const ID = installId('an older code');
const MINE = installId('my own phone');

test.use({ javaScriptEnabled: false, harnessOptions: { now: '2027-01-05T18:30:00.000Z', beaconKey: 'dev', launchAt: '2026-12-19T18:00:00Z' } });

test('It’s ours, then Take it off, and one added by hand: the page and the read change at once, and only the page\'s own stylesheet is asked for', async ({ page, harness }) => {
  const received = '2026-12-29T01:42:00.000Z';
  await storeOld(harness.blobs, { install: ID, build: 'release', version: '1.1.2', received, notes: [note('open', { first: true }, received), note('trial_started', { plan: 'yearly', offer: 'code' }, received)] });
  const asked = [];
  page.on('request', (r) => asked.push([new URL(r.url()).pathname, r.headers().referer]));
  const read = async () => { const r = await (await page.request.get(`/admin/app?key=${ADMIN_KEY}`)).json(); return [r.goal.real_people.started_the_free_week, r.goal.ours.installs, r.app_ids.that_are_ours]; };
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const line = page.getByText(ID);

  await page.goto(PATH);
  await expect(page.getByRole('heading')).toHaveText(['App IDs that are ours', 'May be ours', 'Ours', 'Add an App ID']);
  await expect(line).toHaveText(`${ID}First open: Dec 28, 2026.Free time began: Dec 28, 2026, 7:42 pm.`);
  await fits();
  expect(await read()).toEqual([1, 0, 0]);

  await page.getByRole('button', { name: 'It’s ours' }).click();
  await expect(page.getByText('It’s on the list. It counts as ours now.')).toBeVisible();
  await expect(page.getByRole('button')).toHaveText(['Take it off', 'Add']);
  expect(page.url()).toBe(harness.origin + PATH);
  expect(await read()).toEqual([0, 1, 1]);
  await fits();

  const field = page.getByLabel('Add an App ID');
  await field.fill(` ${MINE.toUpperCase()} `);
  await field.press('Enter');
  await expect(page.getByRole('button')).toHaveText(['Take it off', 'Take it off', 'Add']);
  await expect(page.getByText(MINE)).toHaveText(`${MINE}Nothing is counted for it.`);
  await expect(field).toHaveValue('');
  await fits();

  await field.fill('not one');
  await field.press('Enter');
  await expect(page.getByText('That isn’t a whole App ID.')).toBeVisible();
  await expect(field).toHaveValue('not one');

  await page.getByRole('button', { name: 'Take it off' }).first().click();
  await page.getByRole('button', { name: 'Take it off' }).click();
  await expect(page.getByText('It’s off the list.')).toBeVisible();
  await expect(page.getByRole('button')).toHaveText(['It’s ours', 'Add']);
  expect(await read()).toEqual([1, 0, 0]);
  expect([...new Set(asked.map(([path]) => path))].sort()).toEqual(['/admin/app/ours', '/styles.css']);
  expect(asked.map(([, referer]) => referer).filter(Boolean)).toEqual([]);
});

test('without the key it is the read\'s 401', async ({ request }) => {
  for (const q of ['', '?key=wrong']) {
    const [res, read] = [await request.get(`/admin/app/ours${q}`), await request.get(`/admin/app${q}`)];
    expect(res.status()).toBe(401);
    expect(await res.text()).toBe(await read.text());
  }
});
