// The writing page. A hidden textarea takes the typing, so phones, input
// methods and screen readers all work; this file draws its text on the paper
// and moves the machine to match.

import { columnsIn, graphemes, layout, lineAt, widthOf } from './layout.js';
import { inked } from './ink.js';
import { longDate, shortDate } from './dates.js';
import * as sound from './sound.js';
import { drawBody, drawKey, drawPlaten } from './sketch.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const carriage = $('carriage');
const sheet = $('sheet');
const linesBox = $('lines');
const typing = $('typing');
const guide = $('guide');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const ROW = 27;
const ROWS = ['1234567890', 'QWERTYUIOP', "ASDFGHJKL'", 'ZXCVBNM,.?', ' '];

let day = '';
let cols = 58;
let lines = [];
let drawn = [];
let letter = 10.8;
let caret = { line: 0, column: 0 };
let raised = 0; // how far the writer has scrolled back up the page
let onText = () => {};

const keyFor = new Map();
for (const row of ROWS) {
  const div = document.createElement('div');
  for (const label of row) {
    const key = document.createElement('button');
    key.type = 'button';
    key.tabIndex = -1;
    const art = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    drawKey(art, 31 + label.charCodeAt(0) * 7, label === ' ');
    key.append(art, label);
    if (label === ' ') {
      key.className = 'long';
      art.setAttribute('preserveAspectRatio', 'none');
    }
    key.addEventListener('pointerdown', (e) => e.preventDefault());
    key.addEventListener('click', () => {
      typing.focus({ preventScroll: true });
      insert(label.toLowerCase());
    });
    keyFor.set(label, key);
    div.append(key);
  }
  $('keys').append(div);
}

function insert(text) {
  typing.setRangeText(text, typing.selectionStart, typing.selectionEnd, 'end');
  typing.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text }));
}

function measure() {
  const probe = document.createElement('div');
  probe.style.display = 'inline-block';
  probe.textContent = '0'.repeat(50);
  linesBox.append(probe);
  letter = probe.getBoundingClientRect().width / 50 || letter;
  probe.remove();
}

function fit() {
  const width = stage.clientWidth;
  if (!width) return;
  const narrow = width < 820;
  const margin = narrow ? 26 : 56;
  document.body.style.setProperty('--size', narrow ? '17px' : '18px');
  measure();
  cols = narrow ? Math.max(16, Math.floor((width - 32 - margin * 2) / letter)) : 58;
  const paper = Math.ceil(cols * letter) + margin * 2;
  document.body.style.setProperty('--margin', `${margin}px`);
  document.body.style.setProperty('--paper-w', `${paper}px`);
  if (day) $('sheet-date').textContent = longDate(day).length > cols ? shortDate(day) : longDate(day);
  drawArt(paper, narrow);
  drawn = [];
  linesBox.replaceChildren();
  draw();
}

let artSize = '';

function drawArt(paper, narrow) {
  const machine = $('machine');
  const size = `${paper} ${machine.clientWidth} ${machine.clientHeight}`;
  if (size === artSize) return;
  artSize = size;
  drawPlaten($('platen'), paper + (narrow ? 0 : 48), !narrow);
  drawBody($('body-art'), machine.clientWidth, machine.clientHeight, 92);
}

function drawLine(div, text, start, row, from, to) {
  let index = start;
  let column = 0;
  div.replaceChildren(...graphemes(text).map((g) => {
    const span = inked(g, row, column);
    if (index >= from && index < to) span.classList.add('chosen');
    index += g.length;
    column += widthOf(g);
    return span;
  }));
}

function draw() {
  const text = typing.value;
  const from = typing.selectionStart;
  const to = typing.selectionEnd;
  const point = typing.selectionDirection === 'backward' ? from : to;
  lines = layout(text, cols);

  while (linesBox.children.length > lines.length) linesBox.lastChild.remove();
  while (linesBox.children.length < lines.length) linesBox.append(document.createElement('div'));
  lines.forEach(({ start, end }, row) => {
    const content = text.slice(start, end);
    const chosen = to > from && to > start && from < end;
    const key = chosen ? `${from - start},${to - start}|${content}` : content;
    if (drawn[row] === key) return;
    drawn[row] = key;
    drawLine(linesBox.children[row], content, start, row, from, to);
  });
  drawn.length = lines.length;

  const line = lineAt(lines, point);
  const before = text.slice(lines[line].start, Math.min(point, lines[line].end));
  const previous = caret;
  caret = { line, column: Math.min(columnsIn(before), cols) };
  place(caret.line !== previous.line);
  return previous;
}

// Wide windows move the carriage under a still type guide, like the real
// thing. Narrow ones keep the paper in view and move the guide instead.
function place(returning) {
  const half = (cols * letter) / 2;
  const x = caret.column * letter + letter / 2 - half;
  const room = (stage.clientWidth - sheet.offsetWidth) / 2 - 62;
  const resting = typing.disabled;
  const share = stage.clientWidth < 820 ? 0 : Math.min(1, Math.max(0, room / half));
  carriage.classList.toggle('returning', returning);
  carriage.style.transform = `translateX(${resting ? 0 : -x * share}px)`;
  guide.style.transform = `translateX(${resting ? 0 : x * (1 - share)}px)`;
  const down = 54 + ROW * (2 + caret.line + 1) + 5;
  sheet.style.transform = `translateY(${raised - down}px)`;
}

function press(char) {
  const key = keyFor.get(char.toUpperCase());
  if (!key) return;
  key.classList.add('down');
  setTimeout(() => key.classList.remove('down'), 90);
}

function hammer() {
  if (calm.matches) return;
  $('hammer').animate(
    [{ opacity: 1, transform: 'translateY(26px) scaleY(.4)' }, { opacity: 1, transform: 'none', offset: 0.4 }, { opacity: 0, transform: 'translateY(26px) scaleY(.4)' }],
    { duration: 85 },
  );
}

typing.addEventListener('input', (e) => {
  raised = 0;
  const before = draw();
  const type = e.inputType || '';
  if (type.startsWith('delete')) sound.back();
  else if (e.data === ' ') { press(' '); sound.space(); }
  else if (e.data) { press(e.data.at(-1)); hammer(); sound.strike(); }
  if (type.startsWith('insert')) {
    const warn = cols - 7;
    if (caret.line > before.line) sound.carriageReturn();
    else if (caret.line === before.line && before.column < warn && caret.column >= warn) sound.bell();
  }
  onText(day, typing.value);
});

// Covers arrow keys, select all and anything else that moves the caret.
document.addEventListener('selectionchange', () => {
  if (document.activeElement === typing) draw();
});
typing.addEventListener('select', draw);

// The textarea wraps in its own way, so moves between lines are done here.
typing.addEventListener('keydown', (e) => {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  const line = lines[caret.line];
  let target;
  if (e.key === 'Home') target = line.start;
  else if (e.key === 'End') target = endOf(caret.line);
  else if (e.key === 'ArrowUp') target = caret.line ? indexAt(caret.line - 1, caret.column) : 0;
  else if (e.key === 'ArrowDown') target = caret.line < lines.length - 1 ? indexAt(caret.line + 1, caret.column) : typing.value.length;
  else return;
  e.preventDefault();
  raised = 0;
  const { selectionStart: a, selectionEnd: b, selectionDirection: way } = typing;
  const anchor = e.shiftKey ? (way === 'backward' ? b : a) : target;
  typing.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target), target < anchor ? 'backward' : 'forward');
  draw();
});

// The last place on a line that isn't already the start of the next one.
function endOf(row) {
  const { start, end } = lines[row];
  if (lines[row + 1]?.start !== end) return end;
  return end - (graphemes(typing.value.slice(start, end)).at(-1)?.length ?? 0);
}

function indexAt(row, column) {
  let index = lines[row].start;
  let at = 0;
  for (const g of graphemes(typing.value.slice(index, lines[row].end))) {
    if (at + widthOf(g) / 2 > column) break;
    at += widthOf(g);
    index += g.length;
  }
  return Math.min(index, endOf(row));
}

stage.addEventListener('mousedown', (e) => {
  if (!typing.disabled && !e.target.closest('a')) e.preventDefault();
});
stage.addEventListener('click', (e) => {
  if (typing.disabled || e.target.closest('a, #keys')) return;
  typing.focus({ preventScroll: true });
  if (!e.target.closest('#lines')) return;
  const box = linesBox.getBoundingClientRect();
  const row = Math.min(lines.length - 1, Math.max(0, Math.floor((e.clientY - box.top) / ROW)));
  const index = indexAt(row, (e.clientX - box.left) / letter);
  raised = 0;
  typing.setSelectionRange(index, index);
  draw();
});

stage.addEventListener('wheel', (e) => {
  const step = e.deltaMode === 1 ? e.deltaY * ROW : e.deltaY;
  scrollBack(-step);
}, { passive: true });

let touchY = null;
stage.addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
stage.addEventListener('touchmove', (e) => {
  scrollBack(e.touches[0].clientY - touchY);
  touchY = e.touches[0].clientY;
}, { passive: true });

function scrollBack(by) {
  const visible = stage.clientHeight - $('machine').offsetHeight;
  const paperOut = 54 + ROW * (caret.line + 3);
  raised = Math.min(Math.max(0, paperOut - visible + 24), Math.max(0, raised + by));
  place(false);
}

// Typing anywhere on this page goes to the paper.
document.addEventListener('keydown', (e) => {
  if (stage.offsetParent && !typing.disabled && document.activeElement === document.body
    && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    typing.focus({ preventScroll: true });
  }
});

new ResizeObserver(fit).observe(stage);
document.fonts.ready.then(fit);
document.fonts.addEventListener?.('loadingdone', fit);

export function whenTyped(callback) { onText = callback; }

export function load(draft, { finished }) {
  day = draft.day;
  if (typing.value !== draft.text) typing.value = draft.text;
  typing.disabled = finished;
  carriage.style.visibility = '';
  $('slot').hidden = finished;
  $('done').hidden = !finished;
  raised = 0;
  typing.setSelectionRange(draft.text.length, draft.text.length);
  fit();
  if (!finished) typing.focus({ preventScroll: true });
}

export async function pullOut() {
  typing.disabled = true;
  sound.pull();
  if (calm.matches) return;
  const now = sheet.style.transform;
  await sheet.animate(
    [{ transform: now }, { transform: `${now} translateY(24px)`, offset: 0.15 }, { transform: `${now} translateY(-160vh)` }],
    { duration: 700, easing: 'ease-in', fill: 'none' },
  ).finished.catch(() => {});
  $('slot').hidden = true;
}
