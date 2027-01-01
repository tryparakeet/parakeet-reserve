// Deletes the website's visits once they are 90 days old, as the privacy page says (parakeet-app's
// docs/SITE-22-THE-HUNTS-FIXES.md §3): the rows in "events", and the hourly summaries in "summaries", which hold
// visitors' ids. What stays is each day's totals in "day-totals", plain numbers with no id, no address and no browser's
// name, which /admin shows the day from. Netlify runs it every day at midnight UTC. A scheduled function gets 30 seconds,
// so a run stops at its budget and the next one goes on.
//
// The night after a day is over, its Android addresses are copied to their own store and its totals are saved. The day
// goes 90 days later, and it can't be too much:
//   - Only a day that is all more than 90 days old goes (visitsKeptFrom), and at most MOST_DAYS begin to in one run.
//   - Its totals were saved by an earlier run, and read back the same.
//   - They count exactly the rows the day has. If they don't, it is counted again and waits for a later run.
//   - Its totals say "going" before its first row is deleted, and "gone" after the last. From then on nothing counts that
//     day again, so a run cut off in the middle is finished by the next, and /admin shows the day whole.
//   - An address left for Android is in its own store before its row goes. If it can't be, the row stays.
//
// A browser that opens the test link is ours on every day (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §4.5),
// also on those it came before, whose totals are saved by then: as long as such a day has its rows, it is counted and saved
// again. That never holds a day back: one that is due goes as it was saved. The marks on a day that goes are read first, for
// the day that is saved that night.
//
// The report, for /admin, and the log hold days and counts only.

import { getStore as blobStore } from '@netlify/blobs';
import { isDeepStrictEqual } from 'node:util';
import {
  DAY_RE, GATE_START, HOUR_CONCURRENCY, READS_AT_ONCE, REPORT_KEY, SUMMARY_VERSION, TOTALS_STORE,
  createReads, finalizeDay, hasEmail, holdsTrue, hourClosed, hourStart, isCurrent, keepAddress, keyEvent, listDirs, listKeys, mapLimit, mergeSummary,
  newSummary, plainNames, visitorsIn, visitsKeptFrom
} from './event.mjs';

const BUDGET_MS = 22 * 1000;
const RUN_MS = 40 * 1000; // no run lasts longer
const MOST_DAYS = 3; // one is due a night; the others are for nights that were missed
const CALL_MS = 5500; // no call but a list, which has many pages, is waited for longer: the library tries one that fails 5 times more, 5 seconds apart

export default async function run() {
  console.log(`event-prune: ${JSON.stringify(await cleanUp())}`);
}

export const config = { schedule: '@daily' };

export async function cleanUp({ getStore: from = blobStore, now = Date.now, budgetMs = BUDGET_MS, callMs = CALL_MS, logger = console } = {}) {
  const getStore = (options) => {
    const store = from(options);
    const soon = (op) => (...args) => inTime(store[op](...args), callMs);
    return { get: soon('get'), setJSON: soon('setJSON'), delete: soon('delete'), list: (...args) => store.list(...args) };
  };
  const started = now();
  const deadline = started + budgetMs;
  const late = () => now() > deadline;
  const { store, daysWithRows, keptHours, sumHours, emailRows, savedTotals } = createReads({ getStore, now, logger });
  const totals = store(TOTALS_STORE);
  const saved = await savedTotals();
  if (saved.report && !saved.report.finished && started - Date.parse(saved.report.last_run) < RUN_MS) return saved.report; // another run is at it
  const report = { last_run: new Date(started).toISOString(), finished: false, rows_deleted: 0, days_waiting: [] };
  await totals.setJSON(REPORT_KEY, { ...report, rows_deleted: null, days_waiting: null }); // not known until it ends

  const state = (day) => saved.days.get(day)?.state; // "going" or "gone"; none before
  const going = [...saved.days.keys()].filter((day) => state(day) === 'going');
  const over = [...new Set([...await daysWithRows(), ...going])].filter((day) => hourClosed(`${day}/23`, started) && state(day) !== 'gone').sort();
  const due = (day) => day < visitsKeptFrom(started);
  const isSaved = (day) => Boolean(state(day)) || isCurrent(saved.days.get(day));
  const waiting = new Set(over.filter((day) => due(day) || !isSaved(day)));
  let room = MOST_DAYS;
  const leaving = await tried('the marks that go', async () => {
    const keys = (await mapLimit(over.filter(due), HOUR_CONCURRENCY, (day) => listKeys(store('summaries'), `${day}/`))).flat();
    return (await mapLimit(keys, READS_AT_ONCE, (key) => store('summaries').get(key, { type: 'json' }))).filter(isCurrent);
  }) || [];
  for (const day of over.filter((day) => due(day) && isSaved(day))) if (await tried(day, () => remove(day))) waiting.delete(day);
  const swept = await tried('what is left', sweep);
  // a day whose totals couldn't be read is left alone: they may say it is going
  await tried('totals', () => saveAll(over.filter((day) => !isSaved(day) && !saved.unread.includes(day))));

  report.days_waiting = [...waiting].sort();
  report.finished = swept && !waiting.size;
  await totals.setJSON(REPORT_KEY, report);
  return report;

  // Whether it was done to the end. A store call that failed is logged, and the rest of the run goes on.
  async function tried(what, fn) {
    try {
      return !late() && await fn();
    } catch (err) {
      logger.error('event-prune failed', what, err);
      return false;
    }
  }

  async function rowKeys(day) {
    return (await mapLimit(await listDirs(store('events'), `${day}/`), READS_AT_ONCE, (hour) => listKeys(store('events'), `${day}/${hour}/`))).flat();
  }

  // Deletes a day whose totals are saved.
  async function remove(day) {
    if (!state(day) && !room) return false;
    const keys = await rowKeys(day);
    if (!state(day)) {
      if (keys.length !== saved.days.get(day).rows) return recount(day);
      await put(day, { ...saved.days.get(day), state: 'going' });
      room -= 1;
    }
    if (!await removeRows(day, keys)) return false;
    await put(day, { ...saved.days.get(day), state: 'gone' });
    return true;
  }

  // Deletes these rows of a day, each after its address is in its own store; true when none is left.
  async function removeRows(day, keys) {
    const events = store('events');
    let left = 0;
    await mapLimit(keys, READS_AT_ONCE, async (key) => {
      if (late()) { left += 1; return; }
      try {
        const row = [null, 'email'].includes(keyEvent(key)) ? await events.get(key, { type: 'json' }) : null;
        if (row && row.plan === 'android') await keepAddress(getStore, { email: row.email, day, utm_source: row.utm_source });
        await events.delete(key);
        report.rows_deleted += 1;
      } catch (err) {
        if (!left) logger.error('event-prune failed', day, err);
        left += 1;
      }
    });
    return !left;
  }

  // A day whose totals count other rows than it has, as when someone's were deleted in the meantime: its summaries and its
  // totals go, and the next run makes them again.
  async function recount(day) {
    const there = await totals.get(day, { type: 'json' });
    if (there && there.state) return false; // another run is deleting it, which is why
    for (const key of await listKeys(store('summaries'), `${day}/`)) await store('summaries').delete(key);
    await totals.delete(day);
    return false;
  }

  // What is left of the days that have gone: the summaries, with any that a read put back behind an earlier run, and a row
  // that a list missed.
  async function sweep() {
    const missed = (await daysWithRows()).filter((day) => state(day) === 'gone');
    const rows = await mapLimit(missed, HOUR_CONCURRENCY, async (day) => removeRows(day, await rowKeys(day)));
    const summaries = store('summaries');
    const days = (await listDirs(summaries, '')).filter((day) => DAY_RE.test(day) && due(day));
    const keys = await mapLimit(days, HOUR_CONCURRENCY, async (day) => ((await rowKeys(day)).length ? [] : listKeys(summaries, `${day}/`)));
    await mapLimit(keys.flat(), READS_AT_ONCE, (key) => summaries.delete(key));
    return !rows.includes(false);
  }

  // Saves the totals of these days, one after the other, the oldest first, and then of every day whose saved totals count a
  // browser that has turned out to be ours. Whoever came before the start, and whoever is ours, is left out of every day
  // (event.mjs), so every hour that's kept is read, and none is saved while an hour before the start can't be.
  async function saveAll(open) {
    const days = (await daysWithRows()).filter((day) => !state(day));
    const { hours, kept } = await keptHours(days, deadline);
    const sum = async (hours) => {
      for (const [at, s] of (await sumHours(hours, kept, deadline)).sums) if (!s.failed) kept.set(at, s);
      return hours.every((at) => kept.has(at)); // false when one is missing something
    };
    const of = (day) => hours.filter((at) => at.startsWith(`${day}/`));
    const summed = (hours) => hours.filter((at) => kept.has(at)).map((at) => kept.get(at));
    const marks = (list) => new Set([...leaving, ...kept.values()].flatMap((s) => s[list]));
    const saveOne = (day) => tried(day, async () => await sum(of(day)) && save(day, summed(of(day)), marks('pre'), marks('own')));
    if (!await sum(hours.filter((at) => hourStart(at) < GATE_START))) return;
    for (const day of open) if (await saveOne(day) && !due(day)) waiting.delete(day);
    await sum(hours.filter((at) => hourClosed(at, now()))); // the days that aren't over have marks too
    const ours = marks('own');
    for (const day of days.filter(isSaved)) if (!holdsTrue(saved.days.get(day), summed(of(day)), ours) && !await saveOne(day)) waiting.add(day);
  }

  async function save(day, sums, prestart, ours) {
    const mail = await emailRows(sums.filter(hasEmail).map((s) => `${day}/${s.hour}`), deadline);
    if (mail.failed || mail.skipped) return false;
    const first = new Map(); // each address once, as it first came that day
    for (const row of mail.rows) if (row.plan === 'android' && !first.has(row.email.toLowerCase())) first.set(row.email.toLowerCase(), row);
    await mapLimit([...first.values()], READS_AT_ONCE, (row) => keepAddress(getStore, { email: row.email, day, utm_source: row.utm_source }));
    const all = newSummary(day, '');
    for (const s of sums) mergeSummary(all, s);
    await put(day, { v: SUMMARY_VERSION, gs: GATE_START, ...finalizeDay(plainNames(all), prestart, ours) });
    // Whom it left out stays with its last hour, since the mark may be another day's and go before this one. That comes
    // second: until it is there, the day is counted again.
    const known = Object.fromEntries([['pre', prestart], ['own', ours]].map(([list, ids]) => [list, [...visitorsIn(all, new Set([...ids, ...all.known[list]]))]]));
    if (known.pre.length + known.own.length > all.known.pre.length + all.known.own.length) {
      const last = sums[sums.length - 1];
      last.known = known;
      await store('summaries').setJSON(`${day}/${last.hour}`, last);
      // Somebody may have been deleted since these were read (beacon-delete.mjs), and this would bring their id back: a day
      // that has lost a row in the meantime is counted again.
      const there = await mapLimit(sums, READS_AT_ONCE, (s) => listKeys(store('events'), `${day}/${s.hour}/`).catch(() => []));
      if (there.flat().length !== all.rows) return recount(day);
    }
    return true;
  }

  // Writes a day's totals and reads them back: anything but the same is an error.
  async function put(day, value) {
    await totals.setJSON(day, value);
    if (!isDeepStrictEqual(await totals.get(day, { type: 'json' }), JSON.parse(JSON.stringify(value)))) throw new Error('the totals read back otherwise');
    saved.days.set(day, value);
  }
}

// A call's answer, or an error when it takes longer than this: one row that fails every time costs its day a night, and
// no other day.
function inTime(call, ms) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`no answer in ${ms} ms`)), ms); });
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
}
