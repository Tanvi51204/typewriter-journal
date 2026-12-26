# Clackety

A daily journal you write on a typewriter. One day, one page: when you're done, pull the page out and it joins the others on your landing page.

- Finished pages are locked. You can reread them, add dated margin notes or throw them away, but not rewrite them.
- A page left in the typewriter overnight is filed under its own day the next time you visit.
- Without signing in, pages stay in your browser's storage. Signing in with Google also saves finished pages to an account, so they open on any device.

**Not signed in? Back up your pages.** Clearing browser data erases them, and Safari can delete a site's data if you don't visit for a week. The landing page has links to download your pages and restore them.

## Run it

It's plain HTML, CSS and JavaScript, with nothing to install or build. It has to be served rather than opened as a file:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Any static host works for putting it online.

## Accounts

Accounts use [Supabase](https://supabase.com). To set up a new project, run `supabase/schema.sql` in its SQL Editor, turn on Google sign-in, and put the project's URL and publishable key in `js/config.js`. The URL also appears in the security policy at the top of `index.html`. Never add a secret key: everything in this repo is public.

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
| `js/sync.js` | Keeping this device and the account the same |
| `js/sound.js` | Typewriter sounds, generated in the browser |
| `js/sketch.js` | The hand-drawn typewriter |
| `js/ink.js` | Uneven ink |
| `js/main.js` | The landing page, the reading page and everything in between |

Fonts are Courier Prime, Patrick Hand, Poppins and Shrikhand, all under the SIL Open Font License (see `fonts/`).
