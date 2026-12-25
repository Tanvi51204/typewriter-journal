import test from 'node:test';
import assert from 'node:assert/strict';
import { columnsIn, layout, lineAt } from '../js/layout.js';

const lines = (text, cols) => layout(text, cols).map(({ start, end }) => text.slice(start, end));

test('breaks at spaces and keeps the space on the line it ends', () => {
  assert.deepEqual(lines('one two three', 8), ['one two ', 'three']);
  assert.deepEqual(lines('abc def', 3), ['abc ', 'def']);
});

test('splits a word longer than the line', () => {
  assert.deepEqual(lines('abcdefgh', 3), ['abc', 'def', 'gh']);
  assert.deepEqual(lines('a bcdefgh', 4), ['a ', 'bcde', 'fgh']);
});

test('keeps empty lines, including the last', () => {
  assert.deepEqual(lines('', 5), ['']);
  assert.deepEqual(lines('a\n\nb\n', 5), ['a', '', 'b', '']);
});

test('never splits an emoji and counts it as two columns', () => {
  assert.equal(columnsIn('a👩‍👧b'), 4);
  assert.deepEqual(lines('👩‍👧👩‍👧👩‍👧', 4), ['👩‍👧👩‍👧', '👩‍👧']);
});

test('lines cover the text and fit, for many random texts', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 2000; i++) {
    const text = Array.from({ length: random(60) }, () => ['a', 'b', ' ', '\n', '漢', 'c'][random(6)]).join('');
    const cols = 2 + random(10);
    let at = 0;
    for (const { start, end } of layout(text, cols)) {
      if (start !== at) assert.equal(text[at], '\n');
      assert.ok(start === at || start === at + 1);
      assert.ok(columnsIn(text.slice(start, end).trimEnd()) <= cols, JSON.stringify({ text, cols }));
      at = end;
    }
    assert.equal(at, text.length);
  }
});

test('a caret at a wrap sits on the new line', () => {
  const l = layout('one two three', 8);
  assert.equal(lineAt(l, 7), 0);
  assert.equal(lineAt(l, 8), 1);
  assert.equal(lineAt(l, 13), 1);
});
