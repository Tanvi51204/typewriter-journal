import test from 'node:test';
import assert from 'node:assert/strict';
import { changePassword, createLock, newRecoveryCode, openLock, openPage, sealPage } from '../js/lock.js';

const FAST = 1000;
const page = { day: '2026-12-26', text: 'A quiet day ☕️ — नमस्ते', notes: [{ at: 5, text: 'later' }], finishedAt: 7 };

test('a sealed page opens to exactly what was written', async () => {
  const { mine } = await createLock('four random little words', newRecoveryCode(), FAST);
  const sealed = await sealPage(mine, 'me', page);
  assert.deepEqual(await openPage(mine, 'me', page.day, sealed), page);
  assert.ok(!sealed.includes('quiet') && !atob(sealed.split('.')[1]).includes('quiet'));
  assert.notEqual(sealed, await sealPage(mine, 'me', page));
});

test('very long pages survive', async () => {
  const { mine } = await createLock('four random little words', newRecoveryCode(), FAST);
  const long = { ...page, text: 'typing é '.repeat(60000) };
  assert.deepEqual(await openPage(mine, 'me', long.day, await sealPage(mine, 'me', long)), long);
});

test('the password and the recovery code each open the journal, nothing else does', async () => {
  const code = newRecoveryCode();
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
  const { lock, mine } = await createLock('Correct horse!', code, FAST);
  const sealed = await sealPage(mine, 'me', page);
  for (const [secret, by] of [['Correct horse!', 'password'], [code, 'recovery'], [code.toLowerCase().replaceAll('-', ' '), 'recovery']]) {
    const found = await openLock(lock, secret);
    assert.equal(found.by, by);
    assert.deepEqual(await openPage(found.mine, 'me', page.day, sealed), page);
  }
  for (const wrong of ['', 'correct horse!', 'Correct horse! ', newRecoveryCode()]) assert.equal(await openLock(lock, wrong), null);
});

test('what the account stores contains neither secret nor the key', async () => {
  const code = newRecoveryCode();
  const { lock, mine } = await createLock('Correct horse!', code, FAST);
  const stored = JSON.stringify(lock);
  assert.ok(!stored.includes('Correct') && !stored.includes(code) && !stored.includes(code.replaceAll('-', '')));
  assert.equal(mine.key.extractable, false);
});

test('a new password replaces the old one and keeps the pages', async () => {
  const code = newRecoveryCode();
  const { lock, mine } = await createLock('old password', code, FAST);
  const sealed = await sealPage(mine, 'me', page);
  assert.equal(await changePassword(lock, 'wrong', 'new password'), null);
  const changed = { ...lock, ...(await changePassword(lock, code, 'new password')) };
  assert.equal(await openLock(changed, 'old password'), null);
  for (const secret of ['new password', code]) {
    assert.deepEqual(await openPage((await openLock(changed, secret)).mine, 'me', page.day, sealed), page);
  }
});

test('pages can’t be altered, moved to another day or opened by another journal', async () => {
  const { mine } = await createLock('one password', newRecoveryCode(), FAST);
  const { mine: other } = await createLock('one password', newRecoveryCode(), FAST);
  const sealed = await sealPage(mine, 'me', page);
  const [id, body] = sealed.split('.');
  const flipped = `${id}.${body.slice(0, 40)}${body[40] === 'A' ? 'B' : 'A'}${body.slice(41)}`;
  await assert.rejects(openPage(mine, 'me', page.day, flipped));
  await assert.rejects(openPage(mine, 'me', '2026-12-25', sealed));
  await assert.rejects(openPage(mine, 'someone', page.day, sealed));
  await assert.rejects(openPage(other, 'me', page.day, sealed));
  await assert.rejects(openPage({ ...other, id }, 'me', page.day, sealed));
});
