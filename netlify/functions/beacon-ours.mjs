// The short list of App IDs that are ours (parakeet-app's docs/BEACON.md §1 and §5; its
// docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §3.4), for the owner alone: our own phones are counted apart from real people,
// and only the owner can say which they are.
//   GET  /admin/app/ours?key=ADMIN_KEY   the page: the App IDs that may be ours, since a version before January's noted a
//                                        code for them; those that are; and a field to add one. A line is the App ID, the
//                                        day of the first open and when a free time began, nothing else. It changes nothing.
//   POST the same address                what the page's own buttons send, then the page again: do=add marks an App ID,
//                                        do=remove takes it away. The App ID is in the body, never in the address.
// Without the key or with a wrong one it answers as /admin/app does. The page is a plain form with no script, made as the
// delete page is (beacon-delete.mjs).
//
// The list is the Blobs store "app-ours", a key for each App ID with nothing in it, so two presses at once can't lose each
// other's. It is never in a repo. The read asks for it each time (beacon.mjs), so a mark counts at once, for every day; the
// delete page takes an App ID it deletes off it. The log never holds an App ID, the key, or an error's own words.

import { getStore as blobStore } from '@netlify/blobs';
import { INSTALL_RE, JANUARY, OURS_STORE, createSums, dayInDallas, idsOfOurs, json, launchAt, listOfOurs, safeEqual } from './beacon.mjs';
import { NO_REFERRER, esc, line, page } from './beacon-delete.mjs';

const TITLE = 'App IDs that are ours';

export function createHandler({ getStore = blobStore, env = process.env, now = Date.now, logger = console } = {}) {
  // a store's own error can name a key, and this function's log never does
  const { everyDay } = createSums({ now, logger: { log() {}, error() {} } });

  return async function handler(req) {
    // Netlify takes an address in capitals for the function's too: none of ours has any.
    if (/[A-Z%]/.test(new URL(req.url).pathname)) return json({ error: 'not found' }, 404, NO_REFERRER);
    try {
      return await answer(req);
    } catch {
      logger.error('beacon-ours: failed');
      return json({ error: 'internal error' }, 500, NO_REFERRER);
    }
  };

  async function answer(req) {
    if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'method not allowed' }, 405, { Allow: 'GET, POST', ...NO_REFERRER });
    const expected = env.ADMIN_KEY;
    if (!expected) return json({ error: 'ADMIN_KEY is not set in the Netlify environment' }, 503, NO_REFERRER);
    if (!safeEqual(new URL(req.url).searchParams.get('key') || '', expected)) return json({ error: 'unauthorized' }, 401, NO_REFERRER);
    const launch = launchAt(env.LAUNCH_AT);
    if (launch.error) return json({ error: launch.error }, 503, NO_REFERRER);

    let said = '';
    let typed = '';
    let status = 200;
    if (req.method === 'POST') {
      const form = new URLSearchParams(await req.text());
      const id = (form.get('id') || '').trim();
      if (!INSTALL_RE.test(id.toLowerCase())) {
        [said, typed, status] = ['That isn’t a whole App ID.', id, 400];
      } else {
        said = await mark(id.toLowerCase(), form.get('do'));
      }
    }
    const [ours, { total, pending }] = await Promise.all([idsOfOurs(getStore), everyDay(getStore)]);
    const lists = listOfOurs(total, { launchAt: launch.at, ours });
    return page(TITLE, (said ? line(said) : '')
      + (pending.length || total.failed ? line('Not every day could be read. Open this page again.') : '')
      + '  <h2>May be ours</h2>\n'
      + line(`An app older than ${JANUARY} noted a code for each of these, and it can take a real free week for a code. Until you mark one, it counts as a real person with a free week. RevenueCat shows which it was: look for what began at the same time.`)
      + (lists.maybe.map((one) => entry(one, 'add', 'It’s ours')).join('') || line('None.'))
      + '  <h2>Ours</h2>\n'
      + line('These are counted apart from real people, for every day.')
      + (lists.ours.map((one) => entry(one, 'remove', 'Take it off')).join('') || line('None.'))
      + addForm(typed)
      + line('Every day and time here is in Dallas.'), status);
  }

  async function mark(id, what) {
    const store = getStore({ name: OURS_STORE, consistency: 'strong' });
    if (what === 'add') {
      await store.setJSON(id, {});
      return 'It’s on the list. It counts as ours now.';
    }
    if (what !== 'remove') return '';
    await store.delete(id);
    return 'It’s off the list.';
  }
}

export default createHandler();

export const config = { path: '/admin/app/ours' };

/* ---------------- the page ---------------- */

function entry({ id, opened, began }, what, button) {
  const facts = opened
    ? [`First open: ${dayWords(opened)}.`, began ? `Free time began: ${dayWords(began)}, ${timeWords(began)}.` : 'No free time began.']
    : ['Nothing is counted for it.'];
  return line([esc(id), ...facts].join('<br>')) + `  <form method="post">
    <input type="hidden" name="id" value="${esc(id)}">
    <button class="btn" name="do" value="${what}">${button}</button>
  </form>
`;
}

function addForm(typed) {
  return `  <h2><label for="id">Add an App ID</label></h2>
  <form method="post">
    <div class="field"><input id="id" name="id" type="text" value="${esc(typed)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></div>
    <button class="btn" name="do" value="add">Add</button>
  </form>
`;
}

// "Dec 21, 2026" and "7:42 pm", in Dallas.
function dayWords(iso) {
  return new Date(`${dayInDallas(Date.parse(iso))}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

function timeWords(iso) {
  return new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }).replace(/\s*([AP])M$/, (_, half) => ` ${half.toLowerCase()}m`);
}
