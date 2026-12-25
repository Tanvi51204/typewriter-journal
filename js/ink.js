// Gives each letter a slightly different strike, the same way every time.

import { graphemes } from './layout.js';

function hash(a, b, c) {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function inked(g, row, column) {
  const span = document.createElement('span');
  span.textContent = g;
  if (g !== ' ' && g !== '\n') {
    const h = hash(g.codePointAt(0), row, column);
    span.className = `ink d${h % 5} y${(h >>> 8) % 5}`;
  }
  return span;
}

export function inkedText(text) {
  const out = document.createDocumentFragment();
  graphemes(text).forEach((g, i) => out.append(inked(g, 0, i)));
  return out;
}
