# Wordle duel

A Wordle score tracker for two to eight friends. Paste your Wordle share text each day and climb the ranking.

- **Points:** 6 for solving in 1 attempt, 5 in 2, 4 in 3, 3 in 4, 2 in 5, 1 in 6, and none for a miss.
- **Rankings:** by points, by fewest attempts (average, with a miss counted as 7, after 3 days played) or by days won outright.
- **Players:** add someone at any time. Removing a player hides their scores but keeps them, so they can come back.
- **The year:** a day-by-day calendar, monthly champions, a year-end pace, badges that reset each January, the letters you've met, and a recap to copy.
- **Words:** enter the words you played to put letters on the tiles and track your openers. Typed words are checked against the tiles.
- **Word shelf:** save each day's answer to see which kinds of word trip you up, then star, tag, annotate, search and sort. Answers are typed in by hand.
- **Undo:** step back through the last 50 changes, even after closing the app.
- **Season finale:** a slideshow of the year, ending with the champion. It opens as a preview after 7 days of scores.
- **Share a picture:** the day, month or year as an image, without the words.
- **Scores by link:** a friend opens the site, fills in their score and sends you a link to paste in. The score is inside the link itself; nothing is uploaded. It is encoded, not encrypted.
- **No spoilers:** today's word and everyone else's scores stay sealed until yours is in. This is a courtesy in the page, not a security feature.
- **History:** filter, edit, delete with undo, and copy as CSV. Paste several days at once to catch up.

## Files

| File | What it does |
|---|---|
| `logic.js` | Parsing, scoring and insights. No DOM, covered by `test/` |
| `app.js` | Storage, rendering and events |
| `index.html`, `style.css` | The page |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home screen app and offline use |

## Put it on your phone

1. Merge the code into `main`. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**. Each merge then runs the tests and publishes the site.
2. Open the site on your phone, then add it to your home screen. On iPhone use Safari: **Share → Add to Home Screen**. On Android use Chrome: **Install**.
3. Open it from the new icon **before** adding scores. On iPhone, the home screen app and Safari keep separate scores.

It works offline, and picks up new versions from `main` when it's online.

## Where scores live

Only on that device, inside the app. Nothing is uploaded, and phones don't sync. A friend can send you their score as a link. Deleting the app or clearing its website data deletes them, so use **Save or load** to keep a copy in a file now and then. Loading the file brings everything back, or moves it to a new phone.

Published as a Claude artifact instead, the same page uses the artifact's shared database.

## Test

    npm test
