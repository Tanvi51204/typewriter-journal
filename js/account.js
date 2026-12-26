// Signing in with Google, and saving pages to the account.

import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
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

  function report(next) {
    status = next;
    onStatus({ status, email: user?.email ?? '' });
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
        if (!user) report('signed-out');
        // Supabase asks that its own calls not be made from inside this callback.
        else if (user.id !== before) setTimeout(run, 0);
      });
    });
    return loading;
  }

  const remote = {
    async pull(since) {
      const found = [];
      for (let from = 0; ; from += 500) {
        let query = client.from('pages').select('day,text,notes,finished_at,deleted,updated_at')
          .order('updated_at').order('day').range(from, from + 499);
        if (since) query = query.gte('updated_at', since);
        const { data, error } = await query;
        if (error) throw error;
        found.push(...data);
        if (data.length < 500) break;
      }
      return found.map((row) => ({
        day: row.day,
        updatedAt: row.updated_at,
        page: row.deleted ? null : { day: row.day, text: row.text, notes: row.notes, finishedAt: row.finished_at },
      }));
    },
    async push(items) {
      const saved = [];
      const save = async (list) => {
        const { error } = await client.from('pages').upsert(list.map(({ day, page }) => ({
          user_id: user.id,
          day,
          text: page?.text ?? '',
          notes: page?.notes ?? [],
          finished_at: page?.finishedAt ?? 0,
          deleted: !page,
        })));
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
  };

  async function once() {
    if (!user) return false;
    report('saving');
    try {
      const work = () => sync(store, storage, remote, user.id);
      const changed = await (navigator.locks ? navigator.locks.request('clackety-sync', work) : work());
      if (changed) onPages();
      if (user) report('saved');
      return true;
    } catch (error) {
      if (error.code === 'other-account') {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        user = null;
        report('other-account');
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
    async signOut() {
      clearTimeout(timer);
      if (!(await run())) return false;
      await client.auth.signOut({ scope: 'local' });
      store.clearPages();
      forget(storage);
      return true;
    },

    // The pages on this device stay.
    async deleteAccount() {
      clearTimeout(timer);
      await running;
      const { error } = await client.rpc('delete_account');
      if (error) throw error;
      user = null;
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      forget(storage);
      report('signed-out');
    },
  };
}
