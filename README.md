# Clackety

A daily journal you write on a typewriter. One day, one page: when you're done, pull the page out and it joins the others on My pages.

- Finished pages are locked. You can reread them, add dated margin notes or throw them away, but not rewrite them.
- A page left in the typewriter overnight is filed under its own day the next time you visit.
- Without signing in, pages stay in your browser's storage. Signing in with Google also saves finished pages to an account, so they open on any device.

**Not signed in? Back up your pages.** Clearing browser data erases them, and Safari can delete a site's data if you don't visit for a week. My pages has links to download your pages and restore them.

## Run it

It's plain HTML, CSS and JavaScript, with nothing to install or build. It has to be served rather than opened as a file:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Any static host works for putting it online.

## Accounts

Accounts use [Supabase](https://supabase.com). To set up a new project, run `supabase/schema.sql` in its SQL Editor, turn on Google sign-in, and put the project's URL and publishable key in `js/config.js`. The URL also appears in the security policy at the top of `index.html`. Never add a secret key: everything in this repo is public.

### Lock my journal

Optional end-to-end encryption for saved pages, using the browser's own Web Crypto.

- Each locked journal has a random AES-256-GCM key. The database holds it only in wrapped form, under keys stretched with PBKDF2 from the journal password and an optional spare key. Neither secret leaves the browser.
- Page text, margin notes and finishing times are encrypted. The database still shows the owner, the date, when it was saved and the rough length.
- `lock_journal` and `unlock_journal` in `supabase/schema.sql` replace every page in one transaction, and a trigger refuses unencrypted pages from a locked journal.
- A device where the journal is open keeps the key in IndexedDB until sign-out. It can set a new password or spare key without the old one.
- Pages on a signed-in device aren't encrypted there, and neither are downloads.

## Tests

```bash
npm test
```

## Where things are

| File | What it does |
|---|---|
| `js/typewriter.js` | The writing page: paper, carriage, keys |
| `js/layout.js` | Breaking text into lines |
| `js/store.js` | Saving, locking, notes, backups |
| `js/account.js` | Signing in, and talking to Supabase |
| `js/lock.js` | "Lock my journal": encrypting pages before they're saved to an account |
| `js/sync.js` | Keeping this device and the account the same |
| `js/sound.js` | Typewriter sounds, generated in the browser |
| `js/sketch.js` | The hand-drawn typewriter |
| `js/ink.js` | Uneven ink |
| `js/main.js` | The landing page, My pages, the reading page and everything in between |

Fonts are Courier Prime, Patrick Hand, Poppins and Shrikhand, all under the SIL Open Font License (see `fonts/`).
