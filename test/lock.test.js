import test from 'node:test';
import assert from 'node:assert/strict';
import { createLock, newSpareKey, openLock, openPage, sealPage, withPassword, withSpareKey } from '../js/lock.js';

const FAST = 1000;
const page = { day: '2026-12-26', text: 'A quiet day ☕️ — नमस्ते', notes: [{ at: 5, text: 'later' }], finishedAt: 7 };

test('a sealed page opens to exactly what was written', async () => {
  const { mine } = await createLock('four random little words', FAST);
  const sealed = await sealPage(mine, 'me', page);
  assert.deepEqual(await openPage(mine, 'me', page.day, sealed), page);
  assert.ok(!sealed.includes('quiet') && !atob(sealed.split('.')[1]).includes('quiet'));
  assert.notEqual(sealed, await sealPage(mine, 'me', page));
});

test('very long pages survive', async () => {
  const { mine } = await createLock('four random little words', FAST);
  const long = { ...page, text: 'typing é '.repeat(60000) };
  assert.deepEqual(await openPage(mine, 'me', long.day, await sealPage(mine, 'me', long)), long);
});

test('the password and a spare key each open the journal, nothing else does', async () => {
  const { lock, mine } = await createLock('Correct horse!', FAST);
  const code = newSpareKey();
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(await openLock(lock, code), null);
  const both = { ...lock, ...(await withSpareKey(lock, mine, code)) };
  const sealed = await sealPage(mine, 'me', page);
  for (const [secret, by] of [['Correct horse!', 'password'], [code, 'recovery'], [code.toLowerCase().replaceAll('-', ' '), 'recovery']]) {
    const found = await openLock(both, secret);
    assert.equal(found.by, by);
    assert.deepEqual(await openPage(found.mine, 'me', page.day, sealed), page);
  }
  for (const wrong of ['', 'correct horse!', 'Correct horse! ', newSpareKey()]) assert.equal(await openLock(both, wrong), null);
  const stored = JSON.stringify(both);
  assert.ok(!stored.includes('Correct') && !stored.includes(code) && !stored.includes(code.replaceAll('-', '')));
});

test('a new spare key replaces the old one', async () => {
  const { lock, mine } = await createLock('Correct horse!', FAST);
  const [first, second] = [newSpareKey(), newSpareKey()];
  const once = { ...lock, ...(await withSpareKey(lock, mine, first)) };
  const twice = { ...once, ...(await withSpareKey(once, mine, second)) };
  assert.equal(await openLock(twice, first), null);
  assert.equal((await openLock(twice, second)).by, 'recovery');
});

test('an open device can set a new password without the old one', async () => {
  const { lock, mine } = await createLock('old password', FAST);
  const sealed = await sealPage(mine, 'me', page);
  const changed = { ...lock, ...(await withPassword(lock, mine, 'new password')) };
  assert.equal(await openLock(changed, 'old password'), null);
  assert.deepEqual(await openPage((await openLock(changed, 'new password')).mine, 'me', page.day, sealed), page);
});

test('pages can’t be altered, moved to another day or opened by another journal', async () => {
  const { mine } = await createLock('one password', FAST);
  const { mine: other } = await createLock('one password', FAST);
  const sealed = await sealPage(mine, 'me', page);
  const [id, body] = sealed.split('.');
  const flipped = `${id}.${body.slice(0, 40)}${body[40] === 'A' ? 'B' : 'A'}${body.slice(41)}`;
  await assert.rejects(openPage(mine, 'me', page.day, flipped));
  await assert.rejects(openPage(mine, 'me', '2026-12-25', sealed));
  await assert.rejects(openPage(mine, 'someone', page.day, sealed));
  await assert.rejects(openPage(other, 'me', page.day, sealed));
  await assert.rejects(openPage({ ...other, id }, 'me', page.day, sealed));
});
