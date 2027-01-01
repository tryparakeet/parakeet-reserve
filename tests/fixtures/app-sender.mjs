// How the app sends its notes, to test what it sends and what it makes of an answer: sendOnce() and postWithin() of
// parakeet-app's src/state/beaconSend.ts as of Dec 30, 2026 (116099f7, on its branch january), without the types and the log
// lines. createOutbox() stands for its database (src/db/eventsRepo.ts): each note is waiting, on its way or sent. It's a
// copy, not live code: when the app's rule changes, copy it again.

const SEND_TIMEOUT_MS = 10_000;
const MOST_NOTES = 200;
const MOST_BYTES = 64 * 1024;
const utf8Bytes = (text) => Buffer.byteLength(text, 'utf8');

export async function sendOnce(deps, beside = false) {
  try {
    if (!beside) await deps.outbox.cleanUp(deps.now());
    const { url, key, build, version, phone } = deps.config;
    if (url === null || key === null) return 'nothing';
    const install = await deps.install();
    if (install === null) return 'nothing';
    const appstore = deps.appstore();
    const envelope = { install: install.id, build, version, phone, ...(appstore === null ? {} : { appstore }) };
    const room = MOST_BYTES - utf8Bytes(JSON.stringify({ ...envelope, events: [] })) + 2;
    const batch = await deps.outbox.take(MOST_NOTES, room);
    if (batch.length === 0) return 'nothing';
    const ids = batch.map((b) => b.id);
    const body = JSON.stringify({ ...envelope, events: batch.map((b) => b.note) });
    const status = await postWithin(deps.post, url, key, body);
    const outcome = status === 204 ? 'sent' : status === 400 ? 'dropped' : 'kept';
    await deps.outbox.settle(ids, outcome);
    return outcome;
  } catch {
    return 'kept';
  }
}

async function postWithin(post, url, key, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await post(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-beacon-key': key }, body, signal: controller.signal });
    return response.status;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const WAITING = 0;
const SENT = 1;
const ON_ITS_WAY = 2;

export function createOutbox() {
  let notes = [];
  return {
    write(name, props, at) { notes.push({ id: notes.length + 1, note: { name, at, props }, sent: WAITING }); },
    waiting: () => notes.filter((n) => n.sent === WAITING).map((n) => n.note),
    async cleanUp() { for (const n of notes) if (n.sent === ON_ITS_WAY) n.sent = WAITING; },
    async take(most, room) {
      const taken = [];
      let used = 2;
      for (const n of notes.filter((x) => x.sent === WAITING).slice(0, most)) {
        used += utf8Bytes(JSON.stringify(n.note)) + (taken.length > 0 ? 1 : 0);
        if (used > room) break;
        n.sent = ON_ITS_WAY;
        taken.push({ id: n.id, note: n.note });
      }
      return taken;
    },
    async settle(ids, outcome) {
      if (outcome === 'dropped') notes = notes.filter((n) => !ids.includes(n.id));
      else for (const n of notes) if (ids.includes(n.id)) n.sent = outcome === 'sent' ? SENT : WAITING;
    }
  };
}
