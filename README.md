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

## Where scores live

Published as a Claude artifact with the `db` capability, scores sync live between everyone:
`results/<puzzle>-<player>` holds one score, `players/<a to h>` a name, and `words/<puzzle>` an answer with its tags and note.

Opened anywhere else, such as `npm start`, the page saves to that browser only and does not sync.

## Test

    npm test
