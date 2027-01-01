# Wordle duel

A head-to-head Wordle score tracker for two friends. Paste your Wordle share text each day; whoever used fewer guesses wins the day.

- **Scoring:** fewest guesses wins, equal guesses tie, and X/6 counts as 7. A day counts once both scores are in.
- **No spoilers:** your friend's score for today stays sealed until yours is in. This is a courtesy in the page, not a security feature.
- **Insights:** lead over time, guess distribution, weekday records, streaks, opening guesses, toughest words.
- **History:** filter, edit, delete with undo, and copy as CSV. Paste several days at once to catch up.

## Files

| File | What it does |
|---|---|
| `logic.js` | Parsing, scoring and insights. No DOM, covered by `test/` |
| `app.js` | Storage, rendering and events |
| `index.html`, `style.css` | The page |

## Where scores live

Published as a Claude artifact with the `db` capability, scores sync live between both players:
`results/<puzzle>-<a|b>` holds one score and `settings/names` holds the names.

Opened anywhere else, such as `npm start`, the page saves to that browser only and does not sync.

## Test

    npm test
