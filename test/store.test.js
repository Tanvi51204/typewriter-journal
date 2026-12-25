import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage } from '../js/store.js';
import { isDay } from '../js/dates.js';

function setup(time = new Date(2026, 11, 25, 21, 0)) {
  const clock = { now: +time };
  return { clock, store: createStore(memoryStorage(), () => clock.now) };
}
const HOUR = 3600_000;

test('finishing files the page and empties the typewriter', () => {
  const { store } = setup();
  assert.equal(store.finish(), null);
  store.saveDraft(store.today(), 'hello');
  assert.equal(store.finish(), '2026-12-25');
  assert.equal(store.page('2026-12-25').text, 'hello');
  assert.equal(store.draft().text, '');
});

test('putting a page back never overwrites something newer', () => {
  const { store } = setup();
  store.saveDraft('2026-12-24', 'old');
  store.finish();
  store.saveDraft('2026-12-25', 'new');
  assert.equal(store.unfinish('2026-12-24'), false);
  store.saveDraft('2026-12-25', '');
  assert.equal(store.unfinish('2026-12-24'), true);
  assert.equal(store.draft().text, 'old');
  assert.equal(store.draft().day, '2026-12-24');
});

test('a forgotten page is filed under its own day, but not while still being written', () => {
  const { store, clock } = setup(new Date(2026, 11, 25, 23, 50));
  store.saveDraft('2026-12-25', 'late');
  clock.now += 0.5 * HOUR;
  assert.equal(store.today(), '2026-12-26');
  assert.equal(store.fileForgotten(), null);
  clock.now += 8 * HOUR;
  assert.equal(store.fileForgotten(), '2026-12-25');
  assert.equal(store.page('2026-12-25').text, 'late');
  assert.equal(store.draft().day, '2026-12-26');
});

test('two drafts for one day are both kept', () => {
  const { store } = setup();
  store.saveDraft('2026-12-25', 'a');
  store.finish();
  store.saveDraft('2026-12-25', 'b');
  store.finish();
  assert.equal(store.page('2026-12-25').text, 'a\n\nb');
});

test('backup survives a round trip, and restoring twice adds nothing', () => {
  const a = setup().store;
  a.saveDraft('2026-12-24', 'eve');
  a.finish();
  a.addNote('2026-12-24', 'a note');
  a.saveDraft('2026-12-25', 'today');
  const file = JSON.parse(JSON.stringify(a.backup()));
  const b = setup().store;
  assert.deepEqual(b.restore(file), { added: 2, kept: [] });
  assert.deepEqual(b.backup(), a.backup());
  assert.deepEqual(b.restore(file), { added: 0, kept: [] });
});

test('restoring keeps what is already here and rejects other files', () => {
  const { store } = setup();
  store.saveDraft('2026-12-24', 'mine');
  store.finish();
  const page = { day: '2026-12-24', text: 'theirs', finishedAt: 1, notes: [] };
  const file = { app: 'typewriter-journal', version: 1, pages: [page, null, { day: '../x', text: 'bad' }], draft: null };
  assert.deepEqual(store.restore(file), { added: 0, kept: ['2026-12-24'] });
  assert.equal(store.page('2026-12-24').text, 'mine');
  assert.throws(() => store.restore({ hello: 1 }));
});

test('rejects days that do not exist', () => {
  assert.ok(isDay('2028-02-29'));
  assert.ok(!isDay('2026-02-30'));
});
