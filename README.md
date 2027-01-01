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
| `config.js` | The Supabase project to use |
| `supabase/setup.sql` | Creates the database |
| `index.html`, `style.css` | The page |

## Put it online with GitHub Pages and Supabase

1. Merge the code into `main`. In the repo, open **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
2. Create a free project at [supabase.com](https://supabase.com). Open its **SQL Editor**, paste all of `supabase/setup.sql` and press **Run**.
3. Copy the project URL and the **publishable** key into `config.js` and commit. Never use the secret or `service_role` key: this repo and the page are public.

Every change merged into `main` then updates the site within a few minutes. Scores are not affected.

**Who can change scores:** anyone who finds the page, unless you set a passcode. To require one, run this in the SQL Editor:

    select duel_private.set_passcode('four words you all know');

Each player enters it once per device. Run it with `null` to remove it.

Supabase pauses free projects that go a week with too little activity. Scores are kept, and you can resume it from the dashboard.

## Where scores live

- **With `config.js` filled in:** in your Supabase project. Other players' changes appear within about 15 seconds.
- **With `config.js` empty:** in each visitor's own browser, not shared.
- **As a Claude artifact:** in the artifact's own database, whatever `config.js` says.

## Test

    npm test
