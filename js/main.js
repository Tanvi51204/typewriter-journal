import { createStore, memoryStorage } from './store.js';
import { isDay, longDate, monthName, shortDate, dayOf } from './dates.js';
import { inkedText } from './ink.js';
import * as sound from './sound.js';
import * as typewriter from './typewriter.js';

const $ = (id) => document.getElementById(id);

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

const store = createStore(browserStorage());

// Runs a change that writes to storage, and says so if there was no room.
function saving(change) {
  try {
    return { value: change() };
  } catch {
    trouble('That couldn’t be saved: this browser’s storage is full. Download a backup from the landing page, and copy anything new somewhere safe.');
    return null;
  }
}

/* Views */

let landed = null;
let pulling = false;

function route() {
  const hash = location.hash.slice(1);
  const day = hash.startsWith('page-') ? hash.slice(5) : null;
  if (isDay(day) && store.page(day)) return { view: 'read', day };
  if (hash === 'write') return { view: 'write' };
  return { view: 'desk' };
}

function finishedToday() {
  return store.draft().text.trim() === '' && Boolean(store.page(store.today()));
}

function show() {
  const { view, day } = route();
  for (const id of ['write', 'desk', 'read']) $(`view-${id}`).hidden = id !== view;
  document.body.classList.toggle('writing', view === 'write');
  $('to-home').hidden = view === 'desk';
  if (view === 'write') showWriting();
  if (view === 'desk') showDesk();
  if (view === 'read') showPage(day);
  $('pull').hidden = view !== 'write' || finishedToday();
  document.title = view === 'read' ? `${shortDate(day)} · Typewriter journal` : 'Typewriter journal';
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
  a.style.setProperty('--tilt', `${((seed % 9) - 4) * 0.8}deg`);
  a.style.setProperty('--nudge', `${(seed % 5) * 2 - 4}px`);
  if (page.day === landed) a.classList.add('landed');
  return a;
}

// The first paper on the landing page: start today's page, carry on with it,
// or come back tomorrow.
function todayCard() {
  const draft = store.draft();
  let el;
  if (draft.text.trim() !== '') {
    el = element('a', { className: 'card paper going', href: '#write' },
      element('time', { dateTime: draft.day, textContent: shortDate(draft.day) }),
      element('p', { textContent: draft.text.slice(0, 700), ariaHidden: 'true' }),
      element('b', { textContent: 'Keep writing' }));
  } else if (finishedToday()) {
    el = element('div', { className: 'card today rest', textContent: 'Today’s page is done. The next one opens tomorrow.' });
  } else {
    el = element('a', { className: 'card today', href: '#write' },
      element('b', { textContent: '+', ariaHidden: 'true' }), 'Write today’s page');
  }
  el.style.setProperty('--tilt', '-1.5deg');
  return el;
}

function showDesk() {
  const pages = store.pages();
  const fresh = !pages.length && store.draft().text.trim() === '';
  $('welcome').hidden = !fresh;
  $('home-title').hidden = fresh;
  $('months').hidden = fresh;

  const thisMonth = store.today().slice(0, 7);
  const months = groupByMonth(pages);
  if (!months.has(thisMonth)) months.set(thisMonth, []);
  const newestFirst = [...months].sort(([a], [b]) => (a < b ? 1 : -1));
  $('months').replaceChildren(...newestFirst.map(([month, list]) => element('section', {},
    element('h2', { textContent: monthName(`${month}-01`) }),
    element('ol', {}, ...[...(month === thisMonth ? [todayCard()] : []), ...list.map(card)]
      .map((c) => element('li', {}, c))))));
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
  go('home');
  toast('Page thrown away.', 'Take it back out', () => {
    if (store.page(page.day)) {
      toast('There’s already a new page for that day.');
    } else if (saving(() => store.putBack(page))) {
      go(`page-${page.day}`);
    }
  });
});

$('backup').addEventListener('click', () => {
  const file = new Blob([JSON.stringify(store.backup(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  element('a', { href: url, download: `journal-backup-${store.today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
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
  $('sound').textContent = sound.isMuted() ? 'Sound off' : 'Sound on';
}
$('sound').addEventListener('click', () => {
  sound.setMuted(!sound.isMuted());
  labelSound();
  sound.strike();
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
document.addEventListener('visibilitychange', () => { if (!document.hidden) catchUp(); });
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
navigator.storage?.persist?.().catch(() => {});
