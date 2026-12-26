// Everything the journal remembers. Finished pages can be annotated or thrown
// away, but there is deliberately no way to change their text.

import { dayOf, isDay } from './dates.js';

const DRAFT = 'typewriter-journal:draft';
const PAGE = 'typewriter-journal:page:';
const REMOVED = 'typewriter-journal:removed';
const IDLE_BEFORE_FILING = 60 * 60 * 1000;

const blank = (text) => text.trim() === '';

function readNotes(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((n) => n && typeof n.text === 'string' && Number.isFinite(n.at))
    .map(({ text, at }) => ({ text, at }));
}

function readPage(value) {
  if (!value || !isDay(value.day) || typeof value.text !== 'string' || blank(value.text)) return null;
  return {
    day: value.day,
    text: value.text,
    finishedAt: Number.isFinite(value.finishedAt) ? value.finishedAt : 0,
    notes: readNotes(value.notes),
  };
}

// onChange is called when the writer changes a finished page, not when a page
// arrives from their account.
export function createStore(storage, now = Date.now, onChange = () => {}) {
  const read = (key) => {
    try { return JSON.parse(storage.getItem(key)); } catch { return null; }
  };
  const write = (key, value) => storage.setItem(key, JSON.stringify(value));

  const removedDays = () => {
    const days = read(REMOVED);
    return Array.isArray(days) ? days.filter(isDay) : [];
  };
  const forgetRemoved = (day) => write(REMOVED, removedDays().filter((d) => d !== day));

  const receive = (p) => write(PAGE + p.day, p);
  const drop = (day) => storage.removeItem(PAGE + day);

  function keep(p) {
    receive(p);
    if (removedDays().includes(p.day)) forgetRemoved(p.day);
    onChange();
  }

  function remove(day) {
    write(REMOVED, [...new Set([...removedDays(), day])]);
    drop(day);
    onChange();
  }

  function clearPages() {
    pages().forEach((p) => drop(p.day));
    storage.removeItem(REMOVED);
  }

  const today = () => dayOf(now());
  const page = (day) => readPage(read(PAGE + day));

  function pages() {
    const found = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key.startsWith(PAGE)) {
        const p = readPage(read(key));
        if (p) found.push(p);
      }
    }
    return found.sort((a, b) => (a.day < b.day ? 1 : -1));
  }

  function draft() {
    const d = read(DRAFT);
    if (d && isDay(d.day) && typeof d.text === 'string' && !blank(d.text)) return d;
    return { day: today(), text: d?.text ?? '', updatedAt: now() };
  }

  function saveDraft(day, text) {
    write(DRAFT, { day, text, updatedAt: now() });
  }

  // Locks the draft and files it with the finished pages. Returns its day, or null if blank.
  function finish() {
    const d = draft();
    if (blank(d.text)) return null;
    const existing = page(d.day);
    // Only possible when two tabs wrote the same day: keep both texts.
    const text = existing && existing.text !== d.text ? `${existing.text}\n\n${d.text}` : d.text;
    keep({ day: d.day, text, finishedAt: now(), notes: existing?.notes ?? [] });
    storage.removeItem(DRAFT);
    return d.day;
  }

  function unfinish(day) {
    const p = page(day);
    if (!p || !blank(draft().text)) return false;
    saveDraft(day, p.text);
    remove(day);
    return true;
  }

  // Files a page left in the typewriter on an earlier day. The idle check keeps
  // it from being taken away from someone still writing past midnight.
  function fileForgotten() {
    const d = draft();
    if (blank(d.text) || d.day >= today()) return null;
    if (now() - (d.updatedAt || 0) < IDLE_BEFORE_FILING) return null;
    return finish();
  }

  function addNote(day, text) {
    const p = page(day);
    if (!p || blank(text)) return;
    keep({ ...p, notes: [...p.notes, { text: text.trim(), at: now() }] });
  }

  function throwAway(day) {
    const p = page(day);
    if (p) remove(day);
    return p;
  }

  const putBack = (p) => keep(p);

  function backup() {
    const d = draft();
    return {
      app: 'typewriter-journal',
      version: 1,
      pages: pages(),
      draft: blank(d.text) ? null : { day: d.day, text: d.text },
    };
  }

  // Never replaces a page that is already here; reports the days it skipped.
  function restore(data) {
    if (data?.app !== 'typewriter-journal' || !Array.isArray(data.pages)) {
      throw new Error('Not a journal backup');
    }
    let added = 0;
    const kept = [];
    for (const p of data.pages.map(readPage).filter(Boolean)) {
      const mine = page(p.day);
      if (!mine) {
        putBack(p);
        added++;
      } else if (mine.text !== p.text || mine.notes.length < p.notes.length) {
        kept.push(p.day);
      }
    }
    const d = data.draft;
    if (d && isDay(d.day) && typeof d.text === 'string' && !blank(d.text)) {
      const mine = draft();
      if (page(d.day)) {
        if (page(d.day).text !== d.text) kept.push(d.day);
      } else if (blank(mine.text)) {
        saveDraft(d.day, d.text);
        added++;
      } else if (mine.day !== d.day) {
        putBack({ day: d.day, text: d.text, finishedAt: now(), notes: [] });
        added++;
      } else if (mine.text !== d.text) {
        kept.push(d.day);
      }
    }
    return { added, kept };
  }

  return {
    today, page, pages, draft, saveDraft, finish, unfinish, fileForgotten,
    addNote, throwAway, putBack, backup, restore,
    receive, drop, clearPages, removedDays, forgetRemoved,
  };
}

// Stands in when the browser refuses localStorage, so the page still works.
export function memoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}
