// Umyt's page to delete one person's counts (parakeet-app's docs/SITE-19-DELETE-ONE-APP-IDS-COUNTS.md): the privacy
// page asks people for their App ID, the install id beacon.mjs keeps their notes under.
//   GET  /admin/app/delete?key=ADMIN_KEY   the page with an empty field, whatever else the address carries. It reads no
//                                          store, so a browser, a link preview or a scanner opening it does nothing.
//   POST the same address                  what the page's own buttons send: Find looks for the id, and only do=delete,
//                                          the Delete button, deletes. The id is in the body, never in the address.
// Without the key or with a wrong one it answers as /admin/app does. It is a function of its own, so /beacon and
// /admin/app stay as they are. The page is a plain form with no script.
//
// Where an id is (beacon.mjs): its batches and older rows in "app-events", under the hour they arrived; its facts in the
// hour and day summaries of "app-summaries"; its daily counters in "app-caps". look() finds the days that hold it from
// the read's own day summaries (createSums), so a closed day whose summary doesn't hold it isn't read, and a day it had
// to sum is kept for the next look. remove() then deletes the day's rows of the id, and after them the day's summaries,
// so a run cut in between still finds the day by its summary. An hour's own summary goes before its rows too: with no
// rows left in the hour, nothing would look at it again. A read running at the same moment can write a summary back
// with the old facts, and the app can send new notes, so it looks again until a look finds nothing, and only then says
// "Deleted".
//
// Find and Delete each stop at their budget, or at a store call that fails, and say "Not finished yet". What they did so
// far goes back in the page's form (progress), and the next press goes on from there.
//
// The log holds counts only: never the id, the key, or an error's own words, which may name either.

import { getStore as blobStore } from '@netlify/blobs';
import {
  EVENTS_STORE, SUMMARIES_STORE, CAPS_STORE, SUMMARY_VERSION, READ_CONCURRENCY, HOUR, DAY_RE, HOUR_RE, INSTALL_RE,
  createSums, rowsOf, noteHash, dayInDallas, own, listDirs, listKeys, mapLimit, safeEqual, noStore, json
} from './beacon.mjs';

export const DELETE_BUDGET_MS = 8000; // the read's
const HOUR_CONCURRENCY = 8; // hours of a day gone through at once
const MOST_LOOKS = 5; // in one press; a look finds something only when a read or the app wrote behind it

export function createHandler({ getStore = blobStore, env = process.env, now = Date.now, logger = console } = {}) {
  // the sums are the read's, but not their log lines: here a failure is only counted
  const { daySummaries, isClosed } = createSums({ now, logger: { log() {}, error() {} } });

  return async function handler(req) {
    try {
      return await answer(req);
    } catch {
      logger.error('beacon-delete: failed');
      return json({ error: 'internal error' }, 500, NO_REFERRER);
    }
  };

  async function answer(req) {
    if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'method not allowed' }, 405, { Allow: 'GET, POST', ...NO_REFERRER });
    const expected = env.ADMIN_KEY;
    if (!expected) return json({ error: 'ADMIN_KEY is not set in the Netlify environment' }, 503, NO_REFERRER);
    if (!safeEqual(new URL(req.url).searchParams.get('key') || '', expected)) return json({ error: 'unauthorized' }, 401, NO_REFERRER);
    if (req.method === 'GET') return page(findForm());

    const form = new URLSearchParams(await req.text());
    const typed = (form.get('id') || '').trim();
    const install = typed.toLowerCase();
    if (!INSTALL_RE.test(install)) return page(findForm(typed) + line('That isn’t a whole App ID.'), 400);
    const progress = readProgress(form.get('progress'));
    return page(form.get('do') === 'delete' ? await erase(install, progress) : await find(install, progress));
  }

  /* ---------------- Find and Delete ---------------- */

  async function find(install, progress) {
    const work = start(progress);
    const { days, counters, whole } = await look(install, work);
    await mapDays(days, (day) => scan(install, day, work, false));
    if (!whole || work.cut) {
      if (work.failed) logger.log(`beacon-delete: find ${JSON.stringify({ failed: work.failed, done: false })}`);
      return again(install, 'Find', work);
    }
    if (!days.length && !counters.length) return findForm(install) + line('Nothing is kept for this App ID.');
    // its rows are gone and a summary or a counter still holds it: a Delete that was cut short, or a read behind it
    if (!work.seen.size) return again(install, 'Delete', start());
    return found(install)
      + line(`This App ID has ${notes(work.seen.size)}${work.from ? `, ${span(work.from, work.to)}` : ''}.`)
      + line('Delete them? This can’t be undone.')
      + buttonForm(install, 'Delete');
  }

  async function erase(install, progress) {
    const work = start(progress);
    let done = false;
    let any = false;
    for (let n = 0; n < MOST_LOOKS && !done && !work.cut; n++) {
      const { days, counters, whole } = await look(install, work);
      if (days.length || counters.length) any = true;
      else done = whole;
      if (!whole && !days.length && !counters.length) break;
      await mapDays(days, (day) => remove(install, day, work));
      if (!work.cut) await each(counters, work, async (key) => { await store(CAPS_STORE).delete(key); work.gone.counters += 1; });
    }
    logger.log(`beacon-delete: ${JSON.stringify({ ...work.gone, failed: work.failed, done })}`);
    if (!done) return again(install, 'Delete', work);
    if (!any && !work.seen.size) return findForm(install) + line('Nothing is kept for this App ID.');
    return line(`Deleted: ${notes(work.seen.size)}. If they still have the app, it keeps counting from now on.`);
  }

  /* ---------------- the stores ---------------- */

  function store(name) { return getStore({ name, consistency: 'strong' }); }

  function start({ hours = [], days = [], seen = [], from = null, to = null } = {}) {
    return {
      deadline: now() + DELETE_BUDGET_MS,
      hours: new Set(hours), // closed hours whose rows are done: counted by Find, deleted by Delete
      days: new Set(days), // days Delete went through: each of their summaries is looked at after
      seen: new Set(seen), // the notes counted so far, by noteHash, so a copy stored twice is one
      from, // the earliest and the latest of those notes' times
      to,
      gone: { rows: 0, summaries: 0, counters: 0 },
      failed: 0,
      cut: false // out of time, or a store call failed: this press ends here
    };
  }

  // fn over the items while there is time; false when one was left or failed, and the press is cut.
  async function each(items, work, fn) {
    let left = 0;
    await mapLimit(items, READ_CONCURRENCY, async (item) => {
      if (now() > work.deadline) { left += 1; return; }
      try { await fn(item); } catch { left += 1; work.failed += 1; }
    });
    if (left) work.cut = true;
    return left === 0;
  }

  async function mapDays(days, fn) {
    for (const day of days) if (!await fn(day)) return;
  }

  // The days whose rows or summaries hold the id, and its counters' keys. `whole` is false when a day couldn't be looked
  // through: what was found is right, and there may be more.
  async function look(install, work) {
    const holding = new Set();
    const counters = [];
    const pending = [];
    let whole = true;
    try {
      const events = store(EVENTS_STORE);
      const summaries = store(SUMMARIES_STORE);
      const caps = store(CAPS_STORE);
      const [rowDays, summaryDays, capDays] = (await Promise.all([events, summaries, caps].map((s) => listDirs(s, ''))))
        .map((days) => days.filter((d) => DAY_RE.test(d)).sort());
      const sums = await daySummaries(events, summaries, rowDays, work.deadline, pending);
      for (const s of sums) {
        if (holds(s, install)) holding.add(s.day);
        if (s.failed) { whole = false; work.failed += s.failed; }
      }
      // every summary, by its own key, of the days with no rows left, which no read looks at, of the days still open, and
      // of the days this Delete went through: a read may have written back an hour that has no rows any more
      const had = new Set(rowDays);
      const open = (d) => !isClosed(`${d}T00:00:00Z`, 24 * HOUR);
      const others = [...new Set([...summaryDays.filter((d) => !had.has(d) || open(d)), ...work.days])].filter((d) => !holding.has(d));
      const keys = [];
      if (!await each(others, work, async (d) => { keys.push(...await listKeys(summaries, `${d}/`)); })) whole = false;
      if (!await each(keys, work, async (key) => { if (holds(await summaries.get(key, { type: 'json' }), install)) holding.add(key.slice(0, 10)); })) whole = false;
      if (!await each(capDays, work, async (d) => { if (await caps.get(`${d}/${install}`) !== null) counters.push(`${d}/${install}`); })) whole = false;
    } catch {
      work.failed += 1;
      whole = false;
    }
    return { days: [...holding].sort(), counters, whole: whole && !pending.length };
  }

  // The id's rows in one day, counted, and deleted too when `erasing`: only the hours whose summary holds it, those with
  // none and those still open are read. False when the press was cut.
  async function scan(install, day, work, erasing) {
    const events = store(EVENTS_STORE);
    let hours = [];
    if (!await each([day], work, async () => { hours = (await listDirs(events, `${day}/`)).filter((h) => HOUR_RE.test(h)).sort(); })) return false;
    let whole = true;
    await mapLimit(hours, HOUR_CONCURRENCY, async (hour) => {
      if (!await scanHour(install, `${day}/${hour}`, isClosed(`${day}T${hour}:00:00Z`, HOUR), work, erasing)) whole = false;
    });
    return whole;
  }

  async function scanHour(install, at, closed, work, erasing) {
    if (work.hours.has(at)) return true;
    const events = store(EVENTS_STORE);
    const summaries = store(SUMMARIES_STORE);
    let keys = [];
    if (!await each([at], work, async () => {
      const kept = closed ? await summaries.get(at, { type: 'json' }) : null;
      if (kept && kept.v === SUMMARY_VERSION && !holds(kept, install)) return;
      keys = await listKeys(events, `${at}/`);
      if (erasing && kept) { await summaries.delete(at); work.gone.summaries += 1; }
    })) return false;
    if (!await each(keys, work, async (key) => {
      const value = await events.get(key, { type: 'json' });
      if (!value || value.install !== install) return;
      // counted first: a delete can happen and still answer with an error
      for (const row of rowsOf(value)) see(work, row);
      if (erasing) { await events.delete(key); work.gone.rows += 1; }
    })) return false;
    if (closed) work.hours.add(at);
    return true;
  }

  // One day's rows of the id, then every summary of that day, so the next read sums it again from what's left.
  async function remove(install, day, work) {
    work.days.add(day);
    if (!await scan(install, day, work, true)) return false;
    const summaries = store(SUMMARIES_STORE);
    let keys = [];
    return await each([day], work, async () => { keys = await listKeys(summaries, `${day}/`); })
      && await each(keys, work, async (key) => { await summaries.delete(key); work.gone.summaries += 1; });
  }
}

export default createHandler();

function holds(summary, install) {
  if (!summary || typeof summary !== 'object') return false;
  return Boolean(own(summary.installs || {}, install) || own((summary.dev || {}).installs || {}, install));
}

function see(work, row) {
  work.seen.add(noteHash(row, row.build));
  if (!Number.isFinite(Date.parse(row.at))) return;
  if (work.from === null || row.at < work.from) work.from = row.at;
  if (work.to === null || row.at > work.to) work.to = row.at;
}

// What the form carried back from the last press: anything of another shape is left out, which only means the work or
// the count starts again.
function readProgress(text) {
  let p = null;
  try { p = JSON.parse(text); } catch { /* none */ }
  if (!p || typeof p !== 'object') return {};
  const list = (v, re) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && re.test(x)) : []);
  const time = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);
  return {
    hours: list(p.hours, /^\d{4}-\d{2}-\d{2}\/\d{2}$/),
    days: list(p.days, DAY_RE),
    seen: list(p.seen, /^[0-9a-f]{16}$/),
    from: time(p.from),
    to: time(p.to)
  };
}

/* ---------------- the page ---------------- */

const NO_REFERRER = { 'Referrer-Policy': 'no-referrer' };

// In the look of the site's privacy page, from its own stylesheet; nothing else is loaded, and nothing can frame it.
function page(body, status = 200) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Delete one person’s counts</title>
<link rel="stylesheet" href="/styles.css">
</head>
<body class="legal">
<main class="legal-main">
  <h1>Delete one person’s counts</h1>
${body}</main>
</body>
</html>
`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      ...noStore(),
      ...NO_REFERRER
    }
  });
}

// The forms have no action, so they post to the page's own address, and the key is nowhere in the page.
function findForm(typed = '') {
  return `  <h2><label for="id">App ID</label></h2>
  <form method="post">
    <div class="field"><input id="id" name="id" type="text" value="${esc(typed)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></div>
    <button class="btn" name="do" value="find">Find</button>
  </form>
`;
}

// The id looked for, as words and not a field, so the id on the page is always the one the button is for.
function found(install) { return `  <h2>App ID</h2>\n  <p>${esc(install)}</p>\n`; }

function buttonForm(install, button, progress = '') {
  return `  <form method="post">
    <input type="hidden" name="id" value="${esc(install)}">
${progress ? `    <input type="hidden" name="progress" value="${esc(progress)}">\n` : ''}    <button class="btn" name="do" value="${button.toLowerCase()}">${button}</button>
  </form>
`;
}

function again(install, button, work) {
  const progress = { hours: [...work.hours], days: [...work.days], seen: [...work.seen], from: work.from, to: work.to };
  return found(install) + line(`Not finished yet. Press ${button} again.`) + buttonForm(install, button, JSON.stringify(progress));
}

function line(words) { return `  <p>${words}</p>\n`; }

function notes(n) { return `${n.toLocaleString('en-US')} ${n === 1 ? 'note' : 'notes'}`; }

// "from Dec 21 to Dec 23, 2026": the days in Dallas of the first and the last note, by the notes' own times.
function span(from, to) {
  const [a, b] = [from, to].map((at) => {
    const [year, month, day] = dayInDallas(Date.parse(at)).split('-').map(Number);
    return { year, words: `${MONTHS[month - 1]} ${day}` };
  });
  const last = `${b.words}, ${b.year}`;
  if (a.year !== b.year) return `from ${a.words}, ${a.year} to ${last}`;
  return a.words === b.words ? `on ${last}` : `from ${a.words} to ${last}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
