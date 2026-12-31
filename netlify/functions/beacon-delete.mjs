// Umyt's page to delete one person's counts (parakeet-app's docs/SITE-19-DELETE-ONE-APP-IDS-COUNTS.md): the privacy
// page asks people for their App ID, the install id beacon.mjs keeps their notes under. It takes an email address and a
// visitor's id too, for what the website keeps (event.mjs; SITE-22 §2).
//   GET  /admin/app/delete?key=ADMIN_KEY   the page with an empty field, whatever else the address carries. It reads no
//                                          store, so a browser, a link preview or a scanner opening it does nothing.
//   POST the same address                  what the page's own buttons send: Find looks for the id, and only do=delete,
//                                          the Delete button, deletes. The id is in the body, never in the address.
// Without the key or with a wrong one it answers as /admin/app does. It is a function of its own, so /beacon and
// /admin/app stay as they are. The page is a plain form with no script.
//
// Where an id is (beacon.mjs): its batches and older rows in "app-events", under the hour they arrived; its facts in the
// hour and day summaries of "app-summaries"; its daily counters in "app-caps"; and, when it's on the short list of ours, its key in
// "app-ours" (beacon-ours.mjs), which goes last. look() finds the days that hold it from
// the read's own day summaries (createSums), so a closed day whose summary doesn't hold it isn't read, and a day it had
// to sum is kept for the next look. remove() then deletes the day's rows of the id, and after them the day's summaries,
// so a run cut in between still finds the day by its summary. An hour's own summary goes before its rows too: with no
// rows left in the hour, nothing would look at it again. A read running at the same moment can write a summary back
// with the old facts, and the app can send new notes, so it looks again until a look finds nothing, and only then says
// "Deleted".
//
// Where a visitor of the website is (event.mjs): their rows in "events", under the hour they arrived; their id in that
// hour's summary in "summaries"; and the address they left for Android in "android-emails". An address leads to the
// visitors who left it, and a visitor's id to the addresses they left and to whoever else left one of those: one address
// is one person. The summaries that hold them go first, then their rows, then the address, and last the email rows that
// tie the two together, so a Delete that was cut short finds the rest by what was typed. An address one of them left
// besides those stays on the list. A day that loses a row loses its saved totals first ("day-totals", which hold no id),
// so /admin and the clean-up count it again. It looks again until a look finds nothing.
//
// Find and Delete each stop at their budget, or at a store call that fails, and say "Not finished yet". What they did so
// far goes back in the page's form (progress), and the next press goes on from there.
//
// The log holds counts only: never the id, the key, or an error's own words, which may name either.

import { getStore as blobStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';
import {
  EVENTS_STORE, SUMMARIES_STORE, CAPS_STORE, OURS_STORE, SUMMARY_VERSION, READ_CONCURRENCY, HOUR, DAY_RE, HOUR_RE, INSTALL_RE,
  createSums, rowsOf, noteHash, dayInDallas, own, listDirs, listKeys, mapLimit, safeEqual, noStore, json
} from './beacon.mjs';
import {
  ADDRESSES_STORE, TOTALS_STORE, VID_RE, READS_AT_ONCE,
  addressKey, hasEmail, hourClosed, isCurrent, keepAddress, keyEvent, looksLikeEmail, visitorsIn, visitsKeptFrom
} from './event.mjs';

export const DELETE_BUDGET_MS = 8000; // the read's
const HOUR_CONCURRENCY = 8; // hours of a day gone through at once
const MOST_LOOKS = 5; // in one press; a look finds something only when a read or the app wrote behind it
const STEP = 1000; // rows of an hour gone through between two notes of how far it is
const WHOLE = '~'; // how far, when an hour is gone through: after every key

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
    if (req.method === 'GET') return page(TITLE, findForm());

    const form = new URLSearchParams(await req.text());
    const typed = (form.get('id') || '').trim();
    const id = typed.toLowerCase();
    const erasing = form.get('do') === 'delete';
    const progress = readProgress(form.get('progress'));
    if (INSTALL_RE.test(id)) return page(TITLE, erasing ? await erase(id, progress) : await find(id, progress));
    if (VID_RE.test(id) || looksLikeEmail(id)) return page(TITLE, erasing ? await eraseVisitor(id, progress) : await findVisitor(id, progress));
    return page(TITLE, findForm(typed) + line('That isn’t a whole App ID, an email address or a visitor’s id.'), 400);
  }

  /* ---------------- Find and Delete ---------------- */

  async function find(install, progress) {
    const work = start(progress);
    const { days, counters, listed, whole } = await look(install, work);
    await mapDays(days, (day) => scan(install, day, work, false));
    if (!whole || work.cut) {
      if (work.failed) logger.log(`beacon-delete: find ${JSON.stringify({ failed: work.failed, done: false })}`);
      return again(install, 'Find', work);
    }
    const counted = days.length || counters.length;
    if (!counted && !listed) return findForm(install) + line('Nothing is kept for this App ID.');
    // its rows are gone and a summary or a counter still holds it: a Delete that was cut short, or a read behind it
    if (counted && !work.seen.size) return again(install, 'Delete', start());
    return found(install)
      + (counted ? line(`This App ID has ${notes(work.seen.size)}${work.from ? `, ${span(work.from, work.to)}` : ''}.`) : '')
      + (listed ? line(counted ? 'It’s on the list of ours too.' : 'It’s on the list of ours, and nothing is counted for it.') : '')
      + line(counted ? 'Delete them? This can’t be undone.' : 'Take it off the list?')
      + buttonForm(install, 'Delete');
  }

  async function erase(install, progress) {
    const work = start(progress);
    let done = false;
    let any = false;
    for (let n = 0; n < MOST_LOOKS && !done && !work.cut; n++) {
      const { days, counters, listed, whole } = await look(install, work);
      if (days.length || counters.length || listed) any = true;
      else done = whole;
      if (!whole && !days.length && !counters.length && !listed) break;
      await mapDays(days, (day) => remove(install, day, work));
      if (!work.cut) await each(counters, work, async (key) => { await store(CAPS_STORE).delete(key); work.gone.counters += 1; });
      // last, so what is left of it by a Delete that was cut short still isn't a real person's
      if (listed) work.listed = true;
      if (listed && !work.cut) await each([install], work, async (key) => { await store(OURS_STORE).delete(key); work.gone.ours += 1; });
    }
    logger.log(`beacon-delete: ${JSON.stringify({ ...work.gone, failed: work.failed, done })}`);
    if (!done) return again(install, 'Delete', work);
    if (!any && !work.seen.size && !work.listed) return findForm(install) + line('Nothing is kept for this App ID.');
    return (work.listed && !work.seen.size ? '' : line(`Deleted: ${notes(work.seen.size)}. If they still have the app, it keeps counting from now on.`))
      + (work.listed ? line('It’s off the list of ours.') : '');
  }

  /* ---------------- a visitor of the website: Find and Delete ---------------- */

  function many(items, work, fn) { return each(items, work, fn, READS_AT_ONCE); }

  async function findVisitor(id, progress) {
    const work = start(progress);
    const left = await lookForVisitor(id, work);
    if (left) await goThrough(left.hours, work);
    if (work.cut) {
      if (work.failed) logger.log(`beacon-delete: find ${JSON.stringify({ failed: work.failed, done: false })}`);
      return again(id, 'Find', work);
    }
    if (left.nothing && !work.seen.size) return findForm(id) + line(nothing(id)) + (VID_RE.test(id) ? line(UNTIED) : '');
    // their rows are gone and a summary still holds them: a Delete that was cut short, or a read behind it
    if (!work.seen.size && !left.listed) return again(id, 'Delete', start());
    const byId = VID_RE.test(id);
    return found(id)
      + (left.listed && !byId ? line('This address is on the Android list.') : '')
      + (work.seen.size ? line(`${whose(byId, work.vids.size)} ${count(work.seen.size, 'row')}, ${span(work.from, work.to)}.`) : '')
      + (left.listed && byId ? line(left.listed === 1 ? 'The address they left for Android goes too.' : `The ${left.listed} addresses they left for Android go too.`) : '')
      + line(`Delete ${work.seen.size + left.listed === 1 ? 'it' : 'them'}? This can’t be undone.`)
      + buttonForm(id, 'Delete');
  }

  async function eraseVisitor(id, progress) {
    const work = start(progress);
    let done = false;
    for (let n = 0; n < MOST_LOOKS && !done && !work.cut; n++) done = await removeVisitor(id, work);
    logger.log(`beacon-delete: ${JSON.stringify({ ...work.gone, failed: work.failed, done })}`);
    if (!done) return again(id, 'Delete', work);
    const gone = [];
    if (work.addresses.size) gone.push(VID_RE.test(id) ? count(work.addresses.size, 'address') : 'the address');
    if (work.seen.size) gone.push(count(work.seen.size, 'row'));
    if (!gone.length) return findForm(id) + line(nothing(id)) + (VID_RE.test(id) ? line(UNTIED) : '');
    return line(`Deleted: ${gone.join(' and ')}. If they open the website again, it counts them from then on.`) + (VID_RE.test(id) ? line(UNTIED) : '');
  }

  // Deletes what one look finds; true when there was nothing to find.
  async function removeVisitor(id, work) {
    const left = await lookForVisitor(id, work);
    if (!left) return false;
    const before = work.gone.rows;
    const remove = (keys, name, what) => many(keys, work, async (key) => { await store(name).delete(key); work.gone[what] += 1; });
    const uncounted = new Set();
    const uncount = async (key) => {
      // The day's saved totals go, to be counted again without the visitor; not those of a day the clean-up may be
      // deleting (event-prune.mjs), which are all that stays of it.
      const day = key.slice(0, 10);
      if (!uncounted.has(day) && day >= visitsKeptFrom(now() + 60 * 1000)) await store(TOTALS_STORE).delete(day);
      uncounted.add(day);
    };
    for (const key of [...left.sums, ...left.ties.keys()]) if (!await many([key], work, uncount)) return false;
    if (!await remove(left.sums, 'summaries', 'summaries')) return false;
    if (!await goThrough(left.hours, work, async (key, row) => {
      if (left.ties.has(key)) return;
      // an address besides those looked for: it stays on the list, and this row may be the only one to know it
      if (row.event === 'email' && row.plan === 'android') await keepAddress(getStore, { email: row.email, day: row.received.slice(0, 10), utm_source: row.utm_source });
      await uncount(key); // the row's hour may have had no summary to say so
      await store('events').delete(key);
      work.gone.rows += 1;
    })) return false;
    if (!await remove(left.kept, ADDRESSES_STORE, 'addresses')) return false;
    // the typed id's own last: only they lead from it to the address, and so to another visitor's row with it
    const own = [...left.ties].filter(([, row]) => row.vid === id).map(([key]) => key);
    if (!await remove([...left.ties.keys()].filter((key) => !own.includes(key)), 'events', 'rows')) return false;
    if (!await remove(own, 'events', 'rows')) return false;
    return left.nothing && work.gone.rows === before;
  }

  // What is kept of a visitor: the email rows with their address (ties), the entries of those addresses by their keys
  // (kept), how many of them the Android list shows (listed), the summaries that hold the visitor (sums), and the hours to
  // go through for the rest of their rows: those whose summary holds them, those with none and those still open. Null
  // when the press was cut.
  async function lookForVisitor(id, work) {
    const days = [];
    const at = { events: [], summaries: [] }; // the hours with rows, and those with a summary
    if (!await many(Object.keys(at), work, async (name) => {
      for (const day of await listDirs(store(name), '')) if (DAY_RE.test(day)) days.push([name, day]);
    })) return null;
    if (!await many(days, work, async ([name, day]) => {
      if (name === 'events') at.events.push(...(await listDirs(store(name), `${day}/`)).map((hour) => `${day}/${hour}`));
      else at.summaries.push(...await listKeys(store(name), `${day}/`));
    })) return null;
    const sums = new Map();
    if (!await many(at.summaries, work, async (key) => { sums.set(key, await store('summaries').get(key, { type: 'json' })); })) return null;
    // the hours a summary can't rule out; an hour still open has none
    const hours = (test) => at.events.filter((hour) => !isCurrent(sums.get(hour)) || test(sums.get(hour))).sort();

    const keys = [];
    if (!await many(hours(hasEmail), work, async (hour) => {
      keys.push(...(await listKeys(store('events'), `${hour}/`)).filter((key) => [null, 'email'].includes(keyEvent(key))));
    })) return null;
    const mail = [];
    if (!await many(keys, work, async (key) => {
      const row = await store('events').get(key, { type: 'json' });
      if (row && row.event === 'email') mail.push([key, row]);
    })) return null;
    // with those of this press's looks before: the clean-up may have put one back on the list since
    const emails = work.emails;
    for (const email of VID_RE.test(id) ? mail.filter(([, row]) => row.vid === id).map(([, row]) => row.email.toLowerCase()) : [id]) emails.add(email);
    const ties = new Map(mail.filter(([, row]) => emails.has(row.email.toLowerCase())));
    const known = work.vids.size;
    if (VID_RE.test(id)) work.vids.add(id);
    for (const row of ties.values()) work.vids.add(row.vid);
    if (work.vids.size > known) work.upto.clear(); // the hours gone through before weren't looked at for this one

    const kept = [];
    if (!await many([...emails].map(addressKey), work, async (key) => {
      if (await store(ADDRESSES_STORE).get(key, { type: 'json' }) !== null) kept.push(key);
    })) return null;
    const listed = new Set([...kept, ...[...ties.values()].filter((row) => row.plan === 'android').map((row) => addressKey(row.email))]);
    for (const key of listed) work.addresses.add(key.slice(0, 16));
    const holds = (s) => visitorsIn(s, work.vids).size > 0;
    const holding = [...sums].filter(([, s]) => s && holds(s)).map(([key]) => key);
    return {
      ties, kept, listed: listed.size, sums: holding, hours: work.vids.size ? hours(holds) : [],
      nothing: !ties.size && !kept.length && !holding.length
    };
  }

  // The visitor's rows in these hours, one hour after the other: counted, and handed to `then` when there is one. How far
  // it is goes along in `work.upto`, so the next press goes on in an hour too big for one; an hour still open is gone
  // through again each time. False when the press was cut.
  async function goThrough(hours, work, then = null) {
    for (const at of hours) {
      const upto = work.upto.get(at) || '';
      if (upto === WHOLE) continue;
      const closed = hourClosed(at, now());
      let keys = [];
      if (!await many([at], work, async () => { keys = (await listKeys(store('events'), `${at}/`)).filter((key) => key > upto).sort(); })) return false;
      for (let i = 0; i < keys.length; i += STEP) {
        const step = keys.slice(i, i + STEP);
        if (!await many(step, work, async (key) => {
          const row = await store('events').get(key, { type: 'json' });
          if (!row || !work.vids.has(row.vid)) return;
          // counted first: a delete can happen and still answer with an error
          see(work, createHash('sha256').update(key).digest('hex').slice(0, 16), row.received);
          if (then) await then(key, row);
        })) return false;
        if (closed) work.upto.set(at, step[step.length - 1]);
      }
      if (closed) work.upto.set(at, WHOLE);
    }
    return true;
  }

  /* ---------------- the stores ---------------- */

  function store(name) { return getStore({ name, consistency: 'strong' }); }

  function start({ hours = [], days = [], seen = [], from = null, to = null, listed = false, vids = [], upto = [], addresses = [] } = {}) {
    return {
      deadline: now() + DELETE_BUDGET_MS,
      hours: new Set(hours), // closed hours whose rows are done: counted by Find, deleted by Delete
      days: new Set(days), // days Delete went through: each of their summaries is looked at after
      seen: new Set(seen), // the notes counted so far, by noteHash, so a copy stored twice is one
      from, // the earliest and the latest of those notes' times
      to,
      listed, // whether it was on the list of ours
      vids: new Set(vids), // a visitor's: the ids found for the address so far
      upto: new Map(upto), // and the last key gone through in each closed hour, or WHOLE
      addresses: new Set(addresses), // and the addresses found on the list, by a piece of their hash
      emails: new Set(), // the addresses this press looks for, never in the form
      gone: { rows: 0, summaries: 0, counters: 0, ours: 0, addresses: 0 },
      failed: 0,
      cut: false // out of time, or a store call failed: this press ends here
    };
  }

  // fn over the items while there is time; false when one was left or failed, and the press is cut.
  async function each(items, work, fn, limit = READ_CONCURRENCY) {
    let left = 0;
    await mapLimit(items, limit, async (item) => {
      if (now() > work.deadline) { left += 1; return; }
      try { await fn(item); } catch { left += 1; work.failed += 1; }
    });
    if (left) work.cut = true;
    return left === 0;
  }

  async function mapDays(days, fn) {
    for (const day of days) if (!await fn(day)) return;
  }

  // The days whose rows or summaries hold the id, its counters' keys, and whether it's on the list of ours. `whole` is false
  // when something couldn't be looked through: what was found is right, and there may be more.
  async function look(install, work) {
    const holding = new Set();
    const counters = [];
    const pending = [];
    let listed = false;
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
      if (!await each([install], work, async (key) => { listed = await store(OURS_STORE).get(key) !== null; })) whole = false;
    } catch {
      work.failed += 1;
      whole = false;
    }
    return { days: [...holding].sort(), counters, listed, whole: whole && !pending.length };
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
      for (const row of rowsOf(value)) see(work, noteHash(row, row.build), row.at);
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

function see(work, hash, at) {
  work.seen.add(hash);
  if (!Number.isFinite(Date.parse(at))) return;
  if (work.from === null || at < work.from) work.from = at;
  if (work.to === null || at > work.to) work.to = at;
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
    to: time(p.to),
    listed: p.listed === true,
    vids: list(p.vids, VID_RE),
    upto: Array.isArray(p.upto) ? p.upto.filter((x) => Array.isArray(x) && list(x, /^[\w/~-]+$/).length === 2) : [],
    addresses: list(p.addresses, /^[0-9a-f]{16}$/)
  };
}

/* ---------------- the page ---------------- */

export const NO_REFERRER = { 'Referrer-Policy': 'no-referrer' };
const TITLE = 'Delete one person’s counts';

// In the look of the site's privacy page, from its own stylesheet; nothing else is loaded, and nothing can frame it.
// beacon-ours.mjs's page is made with it too.
export function page(title, body, status = 200) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<link rel="stylesheet" href="/styles.css">
</head>
<body class="legal">
<main class="legal-main">
  <h1>${title}</h1>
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
  return `  <h2><label for="id">App ID, email address or visitor’s id</label></h2>
  <form method="post">
    <div class="field"><input id="id" name="id" type="text" value="${esc(typed)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></div>
    <button class="btn" name="do" value="find">Find</button>
  </form>
`;
}

// The id looked for, as words and not a field, so the id on the page is always the one the button is for.
function found(id) { return `  <h2>${INSTALL_RE.test(id) ? 'App ID' : VID_RE.test(id) ? 'Visitor’s id' : 'Email address'}</h2>\n  <p>${esc(id)}</p>\n`; }

function buttonForm(id, button, progress = '') {
  return `  <form method="post">
    <input type="hidden" name="id" value="${esc(id)}">
${progress ? `    <input type="hidden" name="progress" value="${esc(progress)}">\n` : ''}    <button class="btn" name="do" value="${button.toLowerCase()}">${button}</button>
  </form>
`;
}

function again(id, button, work) {
  const progress = { hours: [...work.hours], days: [...work.days], seen: [...work.seen], from: work.from, to: work.to, listed: work.listed };
  if (!INSTALL_RE.test(id)) Object.assign(progress, { vids: [...work.vids], upto: [...work.upto], addresses: [...work.addresses] });
  return found(id) + line(`Not finished yet. Press ${button} again.`) + buttonForm(id, button, JSON.stringify(progress));
}

export function line(words) { return `  <p>${words}</p>\n`; }

function count(n, one) { return `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : one.endsWith('s') ? 'es' : 's'}`; }

function notes(n) { return count(n, 'note'); }

function nothing(id) { return `Nothing is kept for this ${VID_RE.test(id) ? 'visitor’s id' : 'address'}.`; }

// The row that ties an address to its visitor goes with its day (event-prune.mjs), and the address stays on the list.
const UNTIED = 'An address they left more than 90 days ago isn’t tied to their id any more: delete that one by the address.';

// Who the rows are of: an address's visitors, or the visitor and whoever left the same address.
function whose(byId, visitors) {
  if (!byId) return visitors === 1 ? 'The visitor who left it has' : `The ${visitors} visitors who left it have`;
  return visitors === 1 ? 'This visitor has' : `This visitor and ${visitors - 1} more who left the same address have`;
}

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

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
