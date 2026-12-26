// Keeps this browser's pages and the account's pages the same. It remembers a
// fingerprint of each page as the account last had it, which tells "changed
// here" apart from "changed there".

const STATE = 'typewriter-journal:sync';
const OVERLAP = 60 * 1000; // re-reads a little, in case saves landed out of order

function fingerprint(page) {
  if (!page) return '';
  const notes = page.notes.map((n) => [n.at, n.text]);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (const char of JSON.stringify([page.text, notes])) {
    const code = char.codePointAt(0);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

function combine(mine, theirs) {
  const notes = [...theirs.notes];
  for (const n of mine.notes) {
    if (!notes.some((o) => o.at === n.at && o.text === n.text)) notes.push(n);
  }
  notes.sort((a, b) => a.at - b.at);
  let text = `${theirs.text}\n\n${mine.text}`;
  if (theirs.text.includes(mine.text)) text = theirs.text;
  else if (mine.text.includes(theirs.text)) text = mine.text;
  return { day: mine.day, text, notes, finishedAt: Math.max(mine.finishedAt, theirs.finishedAt) };
}

export function readState(storage) {
  try { return JSON.parse(storage.getItem(STATE)) ?? {}; } catch { return {}; }
}

export const forget = (storage) => storage.removeItem(STATE);

// remote.pull(since) resolves to { pages: [{ page, day, updatedAt }] }, where
// page is null if it was thrown away. remote.push([{ day, page }]) resolves to
// the days it saved.
export async function sync(store, storage, remote, user) {
  const state = readState(storage);
  if (state.user && state.user !== user) throw Object.assign(new Error('Another account'), { code: 'other-account' });
  state.user = user;
  const known = (state.known ??= {});

  // A page that vanished without being thrown away is fetched again.
  const removed = store.removedDays();
  for (const day of Object.keys(known)) {
    if (known[day] && !store.page(day) && !removed.includes(day)) {
      delete known[day];
      state.since = null;
    }
  }

  const since = state.since ? new Date(Date.parse(state.since) - OVERLAP).toISOString() : null;
  const incoming = await remote.pull(since);

  let changed = false;
  for (const { day, page: theirs, updatedAt } of incoming) {
    if (!state.since || updatedAt > state.since) state.since = updatedAt;
    const mine = store.page(day);
    const [here, there, before] = [fingerprint(mine), fingerprint(theirs), known[day] ?? ''];
    known[day] = there;
    if (here === there || there === before) continue;
    if (here === before || !mine) {
      if (theirs) store.receive(theirs);
      else store.drop(day);
      changed = true;
    } else if (theirs) {
      store.receive(combine(mine, theirs));
      changed = true;
    }
  }
  storage.setItem(STATE, JSON.stringify(state));

  const outgoing = store.pages()
    .filter((p) => fingerprint(p) !== (known[p.day] ?? ''))
    .map((page) => ({ day: page.day, page }));
  for (const day of store.removedDays()) {
    if (known[day] && !store.page(day)) outgoing.push({ day, page: null });
    else store.forgetRemoved(day);
  }
  if (outgoing.length) {
    const saved = new Set(await remote.push(outgoing));
    for (const { day, page } of outgoing) {
      if (!saved.has(day)) continue;
      known[day] = fingerprint(page);
      if (!page && !store.page(day)) store.forgetRemoved(day);
    }
    storage.setItem(STATE, JSON.stringify(state));
    if (saved.size < outgoing.length) throw new Error('Some pages were not saved');
  }
  return changed;
}
