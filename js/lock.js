// "Lock my journal". Pages are encrypted on this device before they're saved
// to the account. Each journal has its own random key. The account holds that
// key only in wrapped form: under the journal password and, if the writer
// saves one, under a spare key. Neither of those is ever sent anywhere.

const ITERATIONS = 600000;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U
const CODE_LENGTH = 24;

const bytes = (length) => crypto.getRandomValues(new Uint8Array(length));
const utf8 = (text) => new TextEncoder().encode(text);

function toBase64(data) {
  let binary = '';
  for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(binary);
}
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function encrypt(key, data, about) {
  const iv = bytes(12);
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(about) }, key, data));
  const whole = new Uint8Array(12 + out.length);
  whole.set(iv);
  whole.set(out, 12);
  return toBase64(whole);
}

async function decrypt(key, text, about) {
  const whole = fromBase64(text);
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: whole.subarray(0, 12), additionalData: utf8(about) }, key, whole.subarray(12)));
}

async function stretch(secret, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', utf8(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const cleanPassword = (text) => text.normalize('NFKC');
// Forgives lower case, spaces, dashes and the letters that look like digits.
const cleanCode = (text) => text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const looksLikeCode = (text) => text.length === CODE_LENGTH && [...text].every((c) => ALPHABET.includes(c));

export function newSpareKey() {
  const code = Array.from(bytes(CODE_LENGTH), (b) => ALPHABET[b % 32]).join('');
  return code.match(/.{4}/g).join('-');
}

// Extractable, so an open device can set a new password without the old one.
const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);

async function wrap(raw, secret, id, iterations) {
  const salt = toBase64(bytes(16));
  return { salt, key: await encrypt(await stretch(secret, salt, iterations), raw, `clackety key ${id}`) };
}

// `lock` is what the account stores. `mine` is what this device keeps.
export async function createLock(password, iterations = ITERATIONS) {
  const id = crypto.randomUUID();
  const raw = bytes(32);
  const mine = { id, key: await importKey(raw) };
  const lock = { id, iterations, recovery_salt: null, recovery_key: null };
  return { lock: { ...lock, ...(await withPassword(lock, mine, password)) }, mine };
}

const exported = async (mine) => new Uint8Array(await crypto.subtle.exportKey('raw', mine.key));

// These give the parts of the lock to replace.
export async function withPassword(lock, mine, password) {
  const { salt, key } = await wrap(await exported(mine), cleanPassword(password), lock.id, lock.iterations);
  return { password_salt: salt, password_key: key };
}

export async function withSpareKey(lock, mine, code) {
  const { salt, key } = await wrap(await exported(mine), cleanCode(code), lock.id, lock.iterations);
  return { recovery_salt: salt, recovery_key: key };
}

// Opens a lock with its password or spare key. Null if neither fits.
export async function openLock(lock, secret) {
  const attempts = [['password', cleanPassword(secret)]];
  if (lock.recovery_key && looksLikeCode(cleanCode(secret))) attempts.push(['recovery', cleanCode(secret)]);
  for (const [by, text] of attempts) {
    const outer = await stretch(text, lock[`${by}_salt`], lock.iterations);
    try {
      const raw = await decrypt(outer, lock[`${by}_key`], `clackety key ${lock.id}`);
      return { by, mine: { id: lock.id, key: await importKey(raw) } };
    } catch { /* not this one */ }
  }
  return null;
}

// The person and the day are sealed in too, so pages can't be swapped about.
const label = (user, day) => `clackety page ${user} ${day}`;

export async function sealPage(mine, user, page) {
  const { text, notes, finishedAt } = page;
  return `${mine.id}.${await encrypt(mine.key, utf8(JSON.stringify({ text, notes, finishedAt })), label(user, page.day))}`;
}

export async function openPage(mine, user, day, sealed) {
  const [id, body] = sealed.split('.');
  if (!mine || id !== mine.id) throw new Error('Sealed with another key');
  const { text, notes, finishedAt } = JSON.parse(new TextDecoder().decode(await decrypt(mine.key, body, label(user, day))));
  return { day, text, notes, finishedAt };
}

// Remembers opened journals on this device. If the browser can't store keys,
// they last until the tab closes.
export function keyRing(name = 'clackety') {
  const spare = new Map();

  function use(mode, action) {
    return new Promise((resolve, reject) => {
      const opening = indexedDB.open(name, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore('keys');
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const work = db.transaction('keys', mode);
        const request = action(work.objectStore('keys'));
        work.oncomplete = () => { db.close(); resolve(request.result); };
        work.onabort = () => { db.close(); reject(work.error); };
      };
    });
  }

  return {
    async get(user) {
      if (spare.has(user)) return spare.get(user);
      try { return (await use('readonly', (keys) => keys.get(user))) ?? null; } catch { return null; }
    },
    async set(user, mine) {
      spare.delete(user);
      try { await use('readwrite', (keys) => keys.put(mine, user)); } catch { spare.set(user, mine); }
    },
    async remove(user) {
      spare.delete(user);
      try { await use('readwrite', (keys) => keys.delete(user)); } catch { /* nothing was stored */ }
    },
  };
}
