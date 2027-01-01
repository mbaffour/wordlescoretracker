# Wordle duel

A Wordle score tracker for two to eight friends. Paste your Wordle share text each day and climb the ranking.

- **Points:** one for every word you get, none for a miss.
- **Rankings:** by points, by fewest attempts (average, with a miss counted as 7, after 3 days played) or by days won outright.
- **Players:** add someone at any time. Removing a player hides their scores but keeps them, so they can come back.
- **Word shelf:** save each day's answer, then star, tag, annotate, search and sort. Answers are typed in by hand.
- **No spoilers:** today's word and everyone else's scores stay sealed until yours is in. This is a courtesy in the page, not a security feature.
- **History:** filter, edit, delete with undo, and copy as CSV. Paste several days at once to catch up.

## Files

| File | What it does |
|---|---|
| `logic.js` | Parsing, scoring and insights. No DOM, covered by `test/` |
| `app.js` | Storage, rendering and events |
| `index.html`, `style.css` | The page |

## Put it online with GitHub Pages

Merge the code into `main`. In the repo, open **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. Every change merged into `main` then updates the site within a few minutes.

## Where scores live

- **On GitHub Pages, or opened locally:** in that browser only. Scores are not shared between people or devices, and clearing the browser's site data deletes them.
- **As a Claude artifact:** in the artifact's own database, synced live between everyone who can open it.

## Test

    npm test
