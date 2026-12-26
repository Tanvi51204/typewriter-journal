import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage } from '../js/store.js';
import { sync } from '../js/sync.js';

function server() {
  const rows = new Map();
  let clock = Date.UTC(2026, 0, 1);
  return {
    rows,
    offline: false,
    async pull(since) {
      if (this.offline) throw new Error('offline');
      return [...rows.values()].filter((r) => !since || r.updatedAt >= since)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : 1)).map((r) => structuredClone(r));
    },
    async push(items) {
      if (this.offline) throw new Error('offline');
      for (const { day, page } of items) {
        clock += 61_000;
        rows.set(day, structuredClone({ day, page, updatedAt: new Date(clock).toISOString() }));
      }
      return items.map((i) => i.day);
    },
  };
}

function device(remote, user = 'me') {
  const storage = memoryStorage();
  const store = createStore(storage, () => +new Date(2026, 11, 25, 12));
  const write = (day, text) => { store.saveDraft(day, text); store.finish(); };
  return { storage, store, write, sync: () => sync(store, storage, remote, user) };
}
const text = (d) => Object.fromEntries(d.store.pages().map((p) => [p.day, p.text]));

test('pages reach the account and another device', async () => {
  const remote = server();
  const [a, b] = [device(remote), device(remote)];
  a.write('2026-12-01', 'one');
  b.write('2026-12-02', 'two');
  await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual(text(a), { '2026-12-01': 'one', '2026-12-02': 'two' });
  assert.deepEqual(text(b), text(a));
});

test('a page thrown away disappears everywhere and its text leaves the account', async () => {
  const remote = server();
  const [a, b] = [device(remote), device(remote)];
  a.write('2026-12-01', 'secret');
  await a.sync(); await b.sync();
  b.store.throwAway('2026-12-01');
  await b.sync(); await a.sync();
  assert.deepEqual(text(a), {});
  assert.equal(remote.rows.get('2026-12-01').page, null);
  assert.deepEqual(a.store.removedDays().concat(b.store.removedDays()), []);
});

test('taking a page back out after it synced restores it everywhere', async () => {
  const remote = server();
  const [a, b] = [device(remote), device(remote)];
  a.write('2026-12-01', 'one');
  await a.sync(); await b.sync();
  const page = a.store.throwAway('2026-12-01');
  await a.sync(); await b.sync();
  a.store.putBack(page);
  await a.sync(); await b.sync();
  assert.deepEqual(text(b), { '2026-12-01': 'one' });
});

test('putting a page back in the typewriter and rewriting it replaces the saved one', async () => {
  const remote = server();
  const a = device(remote);
  a.write('2026-12-01', 'first try');
  await a.sync();
  a.store.unfinish('2026-12-01');
  a.write('2026-12-01', 'second go');
  await a.sync();
  assert.equal(remote.rows.get('2026-12-01').page.text, 'second go');
});

test('the same day written on two devices keeps both texts and both notes', async () => {
  const remote = server();
  const [a, b] = [device(remote), device(remote)];
  a.write('2026-12-01', 'laptop'); a.store.addNote('2026-12-01', 'note a');
  b.write('2026-12-01', 'phone'); b.store.addNote('2026-12-01', 'note b');
  await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual(text(a), { '2026-12-01': 'laptop\n\nphone' });
  assert.deepEqual(text(b), text(a));
  assert.equal(a.store.page('2026-12-01').notes.length, 2);
});

test('pages the browser lost come back instead of being deleted', async () => {
  const remote = server();
  const a = device(remote);
  a.write('2026-12-01', 'one');
  await a.sync();
  a.store.drop('2026-12-01');
  await a.sync();
  assert.deepEqual(text(a), { '2026-12-01': 'one' });
  assert.ok(remote.rows.get('2026-12-01').page);
});

test('nothing is lost while offline', async () => {
  const remote = server();
  const a = device(remote);
  remote.offline = true;
  a.write('2026-12-01', 'one');
  await assert.rejects(a.sync());
  remote.offline = false;
  await a.sync();
  assert.equal(remote.rows.get('2026-12-01').page.text, 'one');
});

test('refuses to mix two people’s pages', async () => {
  const remote = server();
  const a = device(remote);
  a.write('2026-12-01', 'one');
  await a.sync();
  await assert.rejects(sync(a.store, a.storage, server(), 'someone else'), { code: 'other-account' });
});

test('three devices always agree in the end, and never lose words', async () => {
  let seed = 11;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 150; round++) {
    const remote = server();
    const devices = [device(remote), device(remote), device(remote)];
    const written = new Map();
    const thrown = new Set();
    for (let step = 0; step < 30; step++) {
      const d = devices[random(3)];
      const day = `2026-12-0${1 + random(4)}`;
      const action = random(6);
      if (action < 2) {
        const word = `w${round}x${step}`;
        d.write(day, word);
        written.set(word, day);
      } else if (action === 2) d.store.addNote(day, `n${step}`);
      else if (action === 3 && random(3) === 0) { if (d.store.throwAway(day)) thrown.add(day); }
      else {
        remote.offline = random(4) === 0;
        await d.sync().catch(() => {});
        remote.offline = false;
      }
    }
    for (let i = 0; i < 3; i++) for (const d of devices) await d.sync();
    const [a, b, c] = devices.map((d) => d.store.pages());
    assert.deepEqual(a, b);
    assert.deepEqual(b, c);
    const all = a.map((p) => p.text).join(' ');
    for (const [word, day] of written) if (!thrown.has(day)) assert.ok(all.includes(word), `${word} was lost`);
  }
});
