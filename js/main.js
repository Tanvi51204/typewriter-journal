import { createStore, memoryStorage } from './store.js';
import { isDay, longDate, monthName, shortDate, dayOf } from './dates.js';
import { inkedText } from './ink.js';
import { drawDesk, drawLines, drawPegs, drawTypewriter } from './sketch.js';
import { available, createAccount, SESSION } from './account.js';
import * as sound from './sound.js';
import * as typewriter from './typewriter.js';

const $ = (id) => document.getElementById(id);
const TITLE = document.title;

let keeping = true; // false when the browser won't store anything

function browserStorage() {
  try {
    const probe = 'typewriter-journal:probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    keeping = false;
    trouble('This browser is blocking storage, so nothing you type here will be kept after you close the page.');
    return memoryStorage();
  }
}

function trouble(message) {
  $('trouble').textContent = message ?? '';
  $('trouble').hidden = !message;
}

const storage = browserStorage();
let account = null;
const store = createStore(storage, Date.now, () => account?.changed());

// Runs a change that writes to storage, and says so if there was no room.
function saving(change) {
  try {
    return { value: change() };
  } catch {
    trouble('That couldn’t be saved: this browser’s storage is full. Download your pages from My pages, and copy anything new somewhere safe.');
    return null;
  }
}

/* Views */

let landed = null;
let lastView = null;
let pulling = false;

function route() {
  const hash = location.hash.slice(1);
  const day = hash.startsWith('page-') ? hash.slice(5) : null;
  if (isDay(day) && store.page(day)) return { view: 'read', day };
  if (hash === 'write' || hash === 'pages') return { view: hash };
  return { view: 'desk' };
}

function finishedToday() {
  return store.draft().text.trim() === '' && Boolean(store.page(store.today()));
}

function show() {
  const { view, day } = route();
  for (const id of ['write', 'desk', 'pages', 'read']) $(`view-${id}`).hidden = id !== view;
  document.body.classList.toggle('writing', view === 'write');
  // On My pages the same link leads back to the typewriter.
  $('to-pages').textContent = view === 'pages' ? 'Home' : 'My pages';
  $('to-pages').href = view === 'pages' ? '#home' : '#pages';
  if (view === 'write') showWriting();
  if (view === 'desk') showWelcome();
  if (view === 'pages') showPages();
  if (view === 'read') showPage(day);
  $('pull').hidden = view !== 'write' || finishedToday();
  placeAccount();
  // Coming back from reading a page, stay where you were in the pile.
  if (view !== lastView && lastView !== 'read' && view !== 'write') scrollTo(0, 0);
  lastView = view;
  document.title = { read: `${day && shortDate(day)} · Clackety`, pages: 'My pages · Clackety' }[view] ?? TITLE;
}

function showWriting() {
  const finished = finishedToday();
  $('read-today').href = `#page-${store.today()}`;
  typewriter.load(store.draft(), { finished });
  updatePull();
}

const updatePull = () => { $('pull').disabled = store.draft().text.trim() === ''; };

function element(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

function card(page) {
  const seed = Number(page.day.slice(8)) * 7 + Number(page.day.slice(5, 7)) * 3;
  const a = element('a', { className: 'card paper', href: `#page-${page.day}` },
    element('time', { dateTime: page.day, textContent: shortDate(page.day) }),
    element('p', { textContent: page.text.slice(0, 700), ariaHidden: 'true' }));
  a.style.setProperty('--tilt', `${((seed % 9) - 4) * 0.45}deg`);
  if (page.day === landed) a.classList.add('landed');
  return a;
}

// The typewriter on the landing page is the one way in to writing. Its paper
// shows whether today's page is blank, begun or done.
function showWelcome() {
  const draft = store.draft();
  let state = ['+', 'Click the typewriter to look back on today.', 'Write today’s page', 'write'];
  if (draft.text.trim() !== '') {
    state = ['keep writing…', `${longDate(draft.day)} is still in the typewriter. Click it to carry on.`, 'Keep writing', 'write'];
  } else if (finishedToday()) {
    state = ['done for today', 'To be continued tomorrow.', 'Read today’s page', `page-${store.today()}`];
  }
  const [paper, prompt, label, target] = state;
  drawTypewriter($('picture').querySelector('svg'), paper);
  $('prompt').textContent = prompt;
  $('today-was').hidden = finishedToday();
  $('picture').setAttribute('aria-label', label);
  $('picture').href = `#${target}`;
}

// Stands the typewriter on a desk that reaches the edges of the window.
function setDesk() {
  const main = $('view-desk');
  if (main.hidden) return;
  const width = document.documentElement.clientWidth;
  const top = main.getBoundingClientRect().top;
  const machine = $('picture').getBoundingClientRect();
  const left = $('welcome').getBoundingClientRect().left;
  const edge = machine.top - top + machine.height * 0.88;
  const foot = machine.bottom - top;
  const narrow = matchMedia('(max-width: 720px)').matches;
  const scale = narrow ? Math.min(0.72, width / 520) : Math.min(1, width / 1280);
  const placed = narrow ? [
    { thing: 'letters', x: width - left - 205 * scale, y: foot + 74 },
    { thing: 'mug', x: left + 8, y: foot + 96 },
  ] : [
    { thing: 'letters', x: left + 24, y: edge + 92 * scale },
    { thing: 'pencil', x: left + 245 * scale + 24, y: edge + 100 * scale },
    { thing: 'mug', x: machine.left + machine.width * 0.05 - 118 * scale, y: edge + 78 * scale },
    { thing: 'vase', x: Math.min(width - 76 * scale, machine.right + 6), y: edge + 58 * scale },
  ];
  drawDesk($('desk-art'), { width, height: main.offsetHeight, edge, placed: placed.map((item) => ({ scale, ...item })) });
}
const deskSize = new ResizeObserver(setDesk);
for (const id of ['view-desk', 'welcome', 'picture']) deskSize.observe($(id));
document.fonts?.ready.then(setDesk);

// Hangs My pages on strings above the desk, one string to a row.
function hangPages() {
  const main = $('view-pages');
  if (main.hidden) return;
  const width = document.documentElement.clientWidth;
  const top = main.getBoundingClientRect().top;
  const place = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top - top, right: r.right };
  };
  const string = (y) => (x) => y - 16 + 18 * Math.min(1, width / 1000) * Math.sin((Math.PI * x) / width);
  const strings = [];
  const pegs = [];
  let row = null;
  let last = null;
  for (const item of document.querySelectorAll('#months li')) {
    const at = place(item);
    if (row === null || Math.abs(at.y - row) > 2) {
      row = at.y;
      strings.push(string(row));
    }
    const y = strings.at(-1)(at.x);
    item.firstElementChild.style.setProperty('--drop', `${(y - row + 10).toFixed(1)}px`);
    pegs.push({ x: at.x, y });
    last = at;
  }
  // Empty pegs wait on the first string until it's full.
  const list = document.querySelector('#months ol');
  if (list) {
    const style = getComputedStyle(list);
    const columns = style.gridTemplateColumns.split(' ').map(parseFloat);
    const step = columns[0] + parseFloat(style.columnGap);
    for (let i = list.children.length; i < columns.length; i++) {
      const x = pegs[0].x + step * i;
      pegs.push({ x, y: strings[0](x), empty: true });
    }
  } else {
    strings.push(string(place($('empty')).y + 40));
    for (let x = Math.min(110, width / 6); x < width - 20; x += Math.min(170, width / 3)) pegs.push({ x, y: strings[0](x), empty: true });
  }

  const narrow = width <= 720;
  const scale = narrow ? 0.66 : Math.min(1, width / 1100);
  const right = main.getBoundingClientRect().right - parseFloat(getComputedStyle(main).paddingRight);
  const first = narrow ? 252 : 382;
  // Make room for the things on the desk when pages hang right above them.
  $('months').style.marginBottom = `${last && last.right > right - first * scale - 16 ? 84 + 190 * scale : 84}px`;
  const base = signedIn && !needsOpening && accountKnown ? $('account') : main.querySelector('footer');
  const edge = place(base).y - 34;
  const placed = [
    ...(narrow ? [] : [{ thing: 'mug', x: right - 382 * scale }]),
    { thing: 'books', x: right - 252 * scale },
    { thing: 'vase', x: right - 77 * scale },
  ].map((item) => ({ ...item, y: edge + 21 * scale, scale }));
  const height = main.offsetHeight;
  drawLines($('line-art'), { width, height, edge, strings, placed });
  drawPegs($('peg-art'), { width, height, pegs });
}
const lineSize = new ResizeObserver(hangPages);
for (const id of ['view-pages', 'months', 'account']) lineSize.observe($(id));
document.fonts?.ready.then(hangPages);

function showPages() {
  const pages = store.pages();
  $('empty').hidden = pages.length > 0;
  $('months').replaceChildren(...Array.from(groupByMonth(pages), ([month, list]) => element('section', {},
    element('h2', { textContent: monthName(`${month}-01`) }),
    element('ol', {}, ...list.map((p) => element('li', {}, card(p)))))));
  landed = null;
}

function groupByMonth(pages) {
  const months = new Map();
  for (const p of pages) {
    const month = p.day.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), p]);
  }
  return months;
}

let reading = null;

function showPage(day) {
  const page = store.page(day);
  if (reading !== day) $('note').value = '';
  const turned = reading !== day;
  reading = day;
  $('read-date').textContent = longDate(day);
  $('read-text').replaceChildren(inkedText(page.text));
  $('notes').replaceChildren(...page.notes.map((n) => element('li', {},
    element('time', { dateTime: dayOf(n.at), textContent: longDate(dayOf(n.at)) }),
    element('div', { textContent: n.text }))));
  const days = store.pages().map((p) => p.day);
  const at = days.indexOf(day);
  link($('older'), days[at + 1]);
  link($('newer'), days[at - 1]);
  if (turned) {
    scrollTo(0, 0);
    $('read-date').focus({ preventScroll: true });
  }
}

function link(a, day) {
  a.hidden = !day;
  if (day) a.href = `#page-${day}`;
}

function go(hash) {
  if (location.hash === `#${hash}`) show();
  else location.hash = hash;
}

/* Messages */

let undo = null;
let timer;

function toast(message, label, action) {
  clearTimeout(timer);
  $('toast-text').textContent = message;
  $('toast-undo').hidden = !action;
  $('toast-undo').textContent = label ?? '';
  undo = action;
  $('toast').classList.add('up');
  timer = setTimeout(hideToast, action ? 12000 : 7000);
}

function hideToast() {
  // Don't take the button away while someone is on it.
  if ($('toast').contains(document.activeElement)) {
    timer = setTimeout(hideToast, 3000);
    return;
  }
  $('toast').classList.remove('up');
  undo = null;
}

$('toast-undo').addEventListener('click', () => {
  const action = undo;
  $('toast-undo').blur();
  clearTimeout(timer);
  hideToast();
  action?.();
});

/* Actions */

typewriter.whenTyped((day, text) => {
  if (saving(() => store.saveDraft(day, text)) && keeping) trouble(null);
  if (undo) hideToast();
  updatePull();
});

$('pull').addEventListener('click', async () => {
  if (pulling) return;
  const filed = saving(() => store.finish());
  if (!filed?.value) return;
  const day = filed.value;
  pulling = true;
  $('pull').disabled = true;
  await typewriter.pullOut();
  pulling = false;
  landed = day;
  go('home');
  toast('Page finished. It’s locked from now on.', 'Put it back', () => {
    const done = saving(() => store.unfinish(day));
    if (done?.value) go('write');
    else if (done) toast('There’s already a new page in the typewriter.');
  });
});

$('add-note').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('note').value;
  if (!text.trim()) return;
  if (!saving(() => store.addNote(reading, text))) return;
  $('note').value = '';
  sound.carriageReturn();
  showPage(reading);
});

$('throw').addEventListener('click', () => {
  const page = store.throwAway(reading);
  if (!page) return;
  go('pages');
  toast('Page thrown away.', 'Take it back out', () => {
    if (store.page(page.day)) {
      toast('There’s already a new page for that day.');
    } else if (saving(() => store.putBack(page))) {
      go(`page-${page.day}`);
    }
  });
});

function download(file, name) {
  const url = URL.createObjectURL(file);
  element('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

$('backup').addEventListener('click', () => {
  const file = new Blob([JSON.stringify(store.backup(), null, 2)], { type: 'application/json' });
  download(file, `clackety-backup-${store.today()}.json`);
});

$('restore').addEventListener('change', async () => {
  const [file] = $('restore').files;
  $('restore').value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { data = null; }
  if (data?.app !== 'typewriter-journal' || !Array.isArray(data.pages)) {
    toast('That file isn’t a backup from this journal.');
    return;
  }
  const result = saving(() => store.restore(data));
  show();
  if (!result) return;
  const { added, kept } = result.value;
  const parts = [added === 1 ? '1 page restored.' : `${added} pages restored.`];
  if (kept.length) parts.push(`Kept the version already here for ${kept.map(shortDate).join(', ')}.`);
  toast(parts.join(' '));
});

function labelSound() {
  $('sound').querySelector('span').textContent = sound.isMuted() ? 'Unmute' : 'Mute';
  $('sound').classList.toggle('muted', sound.isMuted());
}
$('sound').addEventListener('click', () => {
  sound.setMuted(!sound.isMuted());
  labelSound();
  sound.strike();
});

/* Account */

let accountKnown = false;
let signedIn = false;
let needsOpening = false; // signed in, but the journal is locked on this device

// Signed out, the invitation shows on the main page and above the pages.
// Signed in, the account sits below the pages and leaves the main page clear.
function placeAccount() {
  const onPages = route().view === 'pages';
  const box = $('account');
  if (signedIn && !needsOpening) {
    if (box.previousElementSibling !== $('months')) $('months').after(box);
  } else if (onPages) {
    if (box.nextElementSibling !== $('empty')) $('empty').before(box);
  } else if (box.previousElementSibling !== $('welcome')) {
    $('welcome').after(box);
  }
  box.hidden = !accountKnown;
  hangPages();
}

function showAccount({ status, email, locked, spare }) {
  const inside = ['saving', 'saved', 'behind', 'locked'].includes(status) && email;
  accountKnown = true;
  signedIn = Boolean(inside);
  needsOpening = signedIn && status === 'locked';
  $('unlock').hidden = !needsOpening;
  $('lock').hidden = !signedIn || locked;
  $('lock-settings').hidden = !signedIn || !locked || needsOpening;
  $('make-spare').textContent = spare ? 'Replace my spare key' : 'Save a spare key';
  placeAccount();
  $('sign-in').hidden = Boolean(inside);
  $('sign-out').hidden = !inside;
  $('delete').hidden = !inside;
  $('account-text').textContent = {
    'signed-out': 'Sign in to keep your pages safe and open them on any device.',
    saving: `Saving to ${email}…`,
    saved: locked ? `Your pages are locked, and saved to ${email}.` : `Your pages are saved to ${email}.`,
    locked: 'Your journal is locked. Open it with your journal password.',
    behind: inside
      ? `Some pages aren’t in your account yet. They’re safe on this device, and Clackety will keep trying.`
      : 'Clackety couldn’t reach your account. Your pages here are safe.',
    failed: 'Signing in didn’t work. Please try again.',
    'other-account': 'This browser still holds pages from a different account. Sign in to that one first, then sign out.',
  }[status];
  $('where').hidden = Boolean(inside);
  for (const id of ['restore', 'restore-label']) $(id).hidden = Boolean(inside);
}

if (available && keeping) {
  account = createAccount({
    store,
    storage,
    onStatus: showAccount,
    onPages: () => { if (!pulling && route().view !== 'write') show(); },
  });
  // With a saved sign-in, wait to hear about it rather than flash the invitation.
  if (!localStorage.getItem(SESSION)) showAccount({ status: 'signed-out', email: '' });
}

$('sign-in').addEventListener('click', async () => {
  $('sign-in').disabled = true;
  try { await account.signIn(); } catch { showAccount({ status: 'failed', email: '' }); }
  $('sign-in').disabled = false;
});

// An open, locked journal needs its password next time, so check first.
$('sign-out').addEventListener('click', () => {
  if ($('lock-settings').hidden) signOut();
  else $('leave-dialog').showModal();
});
$('leave-yes').addEventListener('click', () => {
  $('leave-dialog').close();
  signOut();
});

async function signOut() {
  $('sign-out').disabled = true;
  const done = await account.signOut().catch(() => false);
  $('sign-out').disabled = false;
  if (!done) {
    toast('Some pages aren’t saved to your account yet, so you’re still signed in. Try again when you’re online.');
    return;
  }
  show();
  if (done === 'kept') {
    toast('Signed out. Any pages on this device are still here.');
    return;
  }
  toast(store.draft().text.trim()
    ? 'Signed out. The page you’re still writing is on this device.'
    : 'Signed out. Your pages are in your account.');
}

$('delete').addEventListener('click', () => $('delete-dialog').showModal());
$('delete-no').addEventListener('click', () => $('delete-dialog').close());
$('delete-yes').addEventListener('click', async () => {
  $('delete-yes').disabled = true;
  try {
    await account.deleteAccount();
    toast('Your account has been deleted.');
  } catch {
    toast('Your account couldn’t be deleted. Check your connection and try again.');
  }
  $('delete-yes').disabled = false;
  $('delete-dialog').close();
});

/* Lock my journal */

for (const button of document.querySelectorAll('dialog .close')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

for (const button of document.querySelectorAll('dialog .peek')) {
  button.addEventListener('click', () => {
    const input = button.previousElementSibling;
    input.type = input.type === 'password' ? 'text' : 'password';
    button.textContent = input.type === 'password' ? 'Show' : 'Hide';
    input.focus();
  });
}

// A dialog with one secret in it. `work` returns a problem to show, or nothing
// when it's done. The secret is wiped from the page as the dialog closes.
function secretForm(name, work) {
  const [dialog, form, problem] = [$(`${name}-dialog`), $(`${name}-form`), $(`${name}-problem`)];
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    problem.textContent = '';
    let wrong;
    try { wrong = await work(form.querySelector('input').value); } catch {
      wrong = 'That didn’t go through. Check your connection and try again.';
    }
    button.disabled = false;
    if (wrong) problem.textContent = wrong;
    else dialog.close();
  });
  dialog.addEventListener('close', () => {
    form.reset();
    problem.textContent = '';
    form.querySelector('input').type = 'password';
    form.querySelector('.peek').textContent = 'Show';
  });
}

// The same dialog sets the first password and any later one.
let locking = true;
function askPassword(first, title, why) {
  locking = first;
  $('lock-title').textContent = title;
  $('lock-why').textContent = why;
  $('lock-yes').textContent = first ? 'Lock my journal' : 'Save my password';
  $('lock-dialog').showModal();
}

$('lock').addEventListener('click', () => askPassword(true, 'Lock my journal',
  'Choose a password, and nobody else can read your saved pages. Not even us.'));

secretForm('lock', async (password) => {
  if (locking) {
    await account.lockJournal(password);
    toast('Your journal is locked.', 'Save a spare key', showSpareKey);
  } else {
    await account.choosePassword(password);
    toast('Your new password is saved.');
  }
});

$('unlock').addEventListener('click', () => $('open-dialog').showModal());
secretForm('open', async (secret) => {
  const by = await account.openJournal(secret);
  if (!by) return 'That didn’t fit. Check it and try again.';
  if (by === 'recovery') {
    askPassword(false, 'Choose a new password', 'Your spare key worked, and your journal is open.');
  }
  return null;
});

$('lock-settings').addEventListener('click', () => $('settings-dialog').showModal());
$('change-password').addEventListener('click', () => {
  $('settings-dialog').close();
  askPassword(false, 'Change my password', 'Your pages stay locked. Other devices that are already open stay open.');
});

async function showSpareKey() {
  $('make-spare').disabled = true;
  try {
    $('code').textContent = await account.makeSpareKey();
    $('spare-dialog').showModal();
  } catch {
    toast('That didn’t go through. Check your connection and try again.');
  }
  $('make-spare').disabled = false;
  $('settings-dialog').close();
}
$('make-spare').addEventListener('click', showSpareKey);
$('spare-dialog').addEventListener('close', () => {
  $('code').textContent = '';
  $('spare-problem').textContent = '';
});
$('copy-code').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('code').textContent);
    $('spare-problem').textContent = 'Copied.';
  } catch {
    $('spare-problem').textContent = 'That didn’t copy. Try downloading it.';
  }
});
$('save-code').addEventListener('click', () => {
  download(new Blob([`Clackety spare key\n\n${$('code').textContent}\n\nIt opens your locked journal if you forget your password. Keep it somewhere safe.\n`],
    { type: 'text/plain' }), 'clackety-spare-key.txt');
});

$('lock-off').addEventListener('click', () => {
  $('settings-dialog').close();
  $('off-dialog').showModal();
});
$('off-yes').addEventListener('click', async () => {
  $('off-yes').disabled = true;
  try {
    await account.unlockJournal();
    toast('The lock is off.');
  } catch {
    toast('The lock couldn’t be turned off. Check your connection and try again.');
  }
  $('off-yes').disabled = false;
  $('off-dialog').close();
});

/* Keeping up with the day, other tabs and the phone keyboard */

let shownDay = store.today();

function catchUp() {
  if (pulling) return;
  const filed = saving(() => store.fileForgotten())?.value;
  const today = store.today();
  if (!filed && today === shownDay) return;
  shownDay = today;
  show();
  if (filed) toast(`${longDate(filed)} was still in the typewriter, so it’s been filed with your other pages.`);
}

addEventListener('hashchange', show);
// Phones only open the keyboard if the paper gets focus during the tap itself.
document.addEventListener('click', (e) => {
  if (!e.target.closest('a[href="#write"]') || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  go('write');
  show();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  catchUp();
  account?.refresh();
});
addEventListener('online', () => account?.refresh());
addEventListener('pageshow', (e) => { if (e.persisted) { catchUp(); show(); } });
setInterval(catchUp, 60000);
addEventListener('storage', (e) => {
  if (!pulling && (e.key === null || /^typewriter-journal:(draft|page:)/.test(e.key))) show();
});

const viewport = window.visualViewport;
const fitView = () => document.body.style.setProperty('--view', `${viewport.height}px`);
if (viewport) {
  viewport.addEventListener('resize', fitView);
  fitView();
}

labelSound();
show();
catchUp();
account?.start();
navigator.storage?.persist?.().catch(() => {});
