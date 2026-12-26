# Clackety

A daily journal you write on a typewriter. One day, one page: when you're done, pull the page out and it joins the others on your landing page.

- Finished pages are locked. You can reread them, add dated margin notes or throw them away, but not rewrite them.
- A page left in the typewriter overnight is filed under its own day the next time you visit.
- There are no accounts and no server. Pages stay in your browser's storage, and the site's security policy blocks it from sending data anywhere.

**Back up your pages.** Clearing browser data erases them, and Safari can delete a site's data if you don't visit for a week. The landing page has buttons to download a backup and restore it.

## Run it

It's plain HTML, CSS and JavaScript, with nothing to install or build. It has to be served rather than opened as a file:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Any static host works for putting it online.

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
| `js/sound.js` | Typewriter sounds, generated in the browser |
| `js/sketch.js` | The hand-drawn typewriter |
| `js/ink.js` | Uneven ink |
| `js/main.js` | The landing page, the reading page and everything in between |

Fonts are Courier Prime, Patrick Hand, Poppins and Shrikhand, all under the SIL Open Font License (see `fonts/`).
