// Signing in with Google, and saving pages to the account.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { createLock, keyRing, newSpareKey, openLock, openPage, sealPage, withPassword, withSpareKey } from './lock.js';
import { forget, sync } from './sync.js';

export const SESSION = 'clackety:session';
const LIBRARY = 'vendor/supabase-2.121.0.js';
const BATCH = 50;
const RETRY = 60 * 1000;

export const available = Boolean(SUPABASE_URL && SUPABASE_KEY);

export function createAccount({ store, storage, onStatus, onPages }) {
  let client = null;
  let loading = null;
  let user = null;
  let status = 'signed-out';
  let running = null;
  let again = false;
  let timer;
  let lock = null; // the account's lock, if the journal has one
  const keys = keyRing();

  function report(next) {
    status = next;
    onStatus({ status, email: user?.email ?? '', locked: Boolean(lock), spare: Boolean(lock?.recovery_key) });
  }

  function load() {
    loading ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = LIBRARY;
      script.onload = resolve;
      script.onerror = () => { loading = null; script.remove(); reject(new Error('Could not load')); };
      document.head.append(script);
    }).then(() => {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { flowType: 'pkce', storageKey: SESSION },
      });
      client.auth.onAuthStateChange((event, session) => {
        const before = user?.id;
        user = session?.user ?? null;
        if (!user) lock = null;
        if (!user) report('signed-out');
        // Supabase asks that its own calls not be made from inside this callback.
        else if (user.id !== before) setTimeout(run, 0);
      });
    });
    return loading;
  }

  // Asks each time, because another device may have locked the journal since.
  // Resolves to this device's key, or null if the journal isn't locked.
  async function findKey() {
    const { data, error } = await client.from('locks').select('*').maybeSingle();
    if (error) throw error;
    lock = data;
    if (!lock) return null;
    const mine = await keys.get(user.id);
    if (mine?.id !== lock.id) throw Object.assign(new Error('Journal is locked'), { code: 'locked' });
    return mine;
  }

  async function changeLock(make) {
    const mine = await findKey();
    const parts = await make(mine);
    const { data, error } = await client.from('locks').update(parts).eq('id', lock.id).select('id');
    if (error || !data.length) throw error ?? new Error('Not changed');
    Object.assign(lock, parts);
    report(status);
  }

  async function fetchRows(since) {
    const found = [];
    for (let from = 0; ; from += 500) {
      let query = client.from('pages').select('day,text,notes,finished_at,deleted,sealed,updated_at')
        .order('updated_at').order('day').range(from, from + 499);
      if (since) query = query.gte('updated_at', since);
      const { data, error } = await query;
      if (error) throw error;
      found.push(...data);
      if (data.length < 500) return found;
    }
  }

  async function readRow(row, key) {
    if (row.deleted) return null;
    if (row.sealed) return openPage(key, user.id, row.day, row.sealed);
    return { day: row.day, text: row.text, notes: row.notes, finishedAt: row.finished_at };
  }

  async function writeRow(day, page, key) {
    const row = { user_id: user.id, day, text: '', notes: [], finished_at: 0, deleted: !page, sealed: null };
    if (!page) return row;
    if (key) return { ...row, sealed: await sealPage(key, user.id, page) };
    return { ...row, text: page.text, notes: page.notes, finished_at: page.finishedAt };
  }

  const remote = (key) => ({
    async pull(since) {
      const rows = await fetchRows(since);
      return Promise.all(rows.map(async (row) => ({
        day: row.day,
        updatedAt: row.updated_at,
        page: await readRow(row, key),
      })));
    },
    async push(items) {
      const saved = [];
      const save = async (list) => {
        const rows = await Promise.all(list.map(({ day, page }) => writeRow(day, page, key)));
        const { error } = await client.from('pages').upsert(rows);
        if (!error) saved.push(...list.map(({ day }) => day));
        return !error;
      };
      for (let i = 0; i < items.length; i += BATCH) {
        const list = items.slice(i, i + BATCH);
        // If a batch is refused, one bad page shouldn't hold back the others.
        if (!(await save(list)) && navigator.onLine) for (const item of list) await save([item]);
      }
      return saved;
    },
  });

  const alone = (work) => (navigator.locks ? navigator.locks.request('clackety-sync', work) : work());

  async function once() {
    if (!user) return false;
    if (status !== 'locked') report('saving');
    try {
      const changed = await alone(async () => sync(store, storage, remote(await findKey()), user.id));
      if (changed) onPages();
      if (user) report('saved');
      return true;
    } catch (error) {
      if (error.code === 'other-account') {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        user = null;
        report('other-account');
      } else if (error.code === 'locked') {
        if (user) report('locked');
      } else if (user) {
        report('behind');
        clearTimeout(timer);
        timer = setTimeout(run, RETRY);
      }
      return false;
    }
  }

  // One at a time. A change made during a run gets a run of its own.
  function run() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      let ok;
      do {
        again = false;
        ok = await once();
      } while (again && user);
      return ok;
    })().finally(() => { running = null; });
    return running;
  }

  return {
    async start() {
      const query = new URLSearchParams(location.search);
      if (query.has('error')) {
        history.replaceState(null, '', location.pathname + location.hash);
        report('failed');
      }
      let hasSession = false;
      try { hasSession = Boolean(localStorage.getItem(SESSION)); } catch { return; }
      if (!hasSession && !query.has('code')) return;
      try { await load(); } catch { report('behind'); }
    },

    async signIn() {
      await load();
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw error;
    },

    changed() {
      if (!user) return;
      clearTimeout(timer);
      timer = setTimeout(run, 1500);
    },

    refresh() { if (user) run(); },

    // Takes the pages off this device, so it only goes ahead once they're saved.
    // Until a locked journal is opened there's no way to save them, so they stay.
    async signOut() {
      clearTimeout(timer);
      const { id } = user;
      const saved = await run();
      if (!saved && status !== 'locked') return false;
      await client.auth.signOut({ scope: 'local' });
      await keys.remove(id);
      if (!saved) return 'kept';
      store.clearPages();
      forget(storage);
      return true;
    },

    // Every page is replaced by a sealed one in a single step, or none are.
    async lockJournal(password) {
      if (!(await run())) throw new Error('Not everything is saved yet');
      // An earlier try may have gone through without its answer reaching us.
      if (lock) return changeLock((mine) => withPassword(lock, mine, password));
      const made = await createLock(password);
      await keys.set(user.id, made.mine);
      await alone(async () => {
        const rows = (await fetchRows()).filter((row) => !row.deleted);
        const sealed_pages = await Promise.all(rows.map(async (row) => ({
          day: row.day,
          updated_at: row.updated_at,
          sealed: await sealPage(made.mine, user.id, await readRow(row, null)),
        })));
        const { error } = await client.rpc('lock_journal', { new_lock: made.lock, sealed_pages });
        if (error) throw error;
      });
      return run();
    },

    async unlockJournal() {
      if (!(await run())) throw new Error('Not everything is saved yet');
      await alone(async () => {
        const key = await findKey();
        const rows = (await fetchRows()).filter((row) => !row.deleted);
        const open_pages = await Promise.all(rows.map(async (row) => {
          const page = await readRow(row, key);
          return { day: row.day, updated_at: row.updated_at, text: page.text, notes: page.notes, finished_at: page.finishedAt };
        }));
        const { error } = await client.rpc('unlock_journal', { open_pages });
        if (error) throw error;
      });
      await keys.remove(user.id);
      await run();
    },

    // Opens a locked journal on this device. Resolves to 'password' or
    // 'recovery', whichever fitted, or null.
    async openJournal(secret) {
      const found = await openLock(lock, secret);
      if (!found) return null;
      await keys.set(user.id, found.mine);
      run();
      return found.by;
    },

    // Both work on any device where the journal is open.
    choosePassword: (password) => changeLock((mine) => withPassword(lock, mine, password)),
    async makeSpareKey() {
      const code = newSpareKey();
      await changeLock((mine) => withSpareKey(lock, mine, code));
      return code;
    },

    // The pages on this device stay.
    async deleteAccount() {
      clearTimeout(timer);
      await running;
      const { id } = user;
      const { error } = await client.rpc('delete_account');
      if (error) throw error;
      await keys.remove(id);
      user = null;
      lock = null;
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      forget(storage);
      report('signed-out');
    },
  };
}
