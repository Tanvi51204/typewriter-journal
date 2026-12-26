// "Lock my journal". Pages are encrypted on this device before they're saved
// to the account. Each journal has its own random key. The account holds that
// key only in wrapped form: once under the journal password, and once under
// the recovery code. Neither of those is ever sent anywhere.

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

export function newRecoveryCode() {
  const code = Array.from(bytes(CODE_LENGTH), (b) => ALPHABET[b % 32]).join('');
  return code.match(/.{4}/g).join('-');
}

const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function wrap(raw, secret, id, iterations) {
  const salt = toBase64(bytes(16));
  return { salt, key: await encrypt(await stretch(secret, salt, iterations), raw, `clackety key ${id}`) };
}

// `lock` is what the account stores. `mine` is what this device keeps.
export async function createLock(password, code, iterations = ITERATIONS) {
  const id = crypto.randomUUID();
  const raw = bytes(32);
  const [byPassword, byCode] = await Promise.all([
    wrap(raw, cleanPassword(password), id, iterations),
    wrap(raw, cleanCode(code), id, iterations),
  ]);
  const lock = {
    id,
    iterations,
    password_salt: byPassword.salt,
    password_key: byPassword.key,
    recovery_salt: byCode.salt,
    recovery_key: byCode.key,
  };
  return { lock, mine: { id, key: await importKey(raw) } };
}

async function unwrap(lock, secret) {
  const attempts = [['password', cleanPassword(secret)]];
  if (looksLikeCode(cleanCode(secret))) attempts.push(['recovery', cleanCode(secret)]);
  for (const [by, text] of attempts) {
    const outer = await stretch(text, lock[`${by}_salt`], lock.iterations);
    try {
      return { by, raw: await decrypt(outer, lock[`${by}_key`], `clackety key ${lock.id}`) };
    } catch { /* not this one */ }
  }
  return null;
}

// Opens a lock with its password or recovery code. Null if neither fits.
export async function openLock(lock, secret) {
  const found = await unwrap(lock, secret);
  return found && { by: found.by, mine: { id: lock.id, key: await importKey(found.raw) } };
}

// The parts of the lock to replace when someone chooses a new password.
export async function changePassword(lock, secret, password) {
  const found = await unwrap(lock, secret);
  if (!found) return null;
  const { salt, key } = await wrap(found.raw, cleanPassword(password), lock.id, lock.iterations);
  return { password_salt: salt, password_key: key };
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

// Remembers opened journals on this device. The browser holds each key in a
// form that can be used but not copied out. If it can't store keys, they last
// until the tab closes.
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
