/* Pure scoring logic: no DOM, no storage. Shared by the page and the Node tests. */
(function (root) {
  const DAY = 864e5, EPOCH = Date.UTC(2021, 5, 19); // Wordle 0 was 19 June 2021
  const FAIL = 7; // stored value of an X/6
  const IDS = [...'abcdefgh']; // player slots; each keeps its own colour for good
  const MIN_DAYS = 3; // days needed before an average is ranked
  const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const toPuzzle = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY);
  const todayPuzzle = (now = new Date()) => toPuzzle(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const puzzleDate = n => new Date(EPOCH + n * DAY); // read it back in UTC
  const weekday = n => (puzzleDate(n).getUTCDay() + 6) % 7; // Monday = 0
  const isoDate = n => puzzleDate(n).toISOString().slice(0, 10);
  const fmtDate = (n, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
    puzzleDate(n).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
  const label = g => (g === FAIL ? 'X' : String(g));

  const TILE = { '⬛': 0, '⬜': 0, '🟨': 1, '🟦': 1, '🟩': 2, '🟧': 2 };

  // Reads every Wordle share in a block of text, such as a pasted chat.
  function parseShares(text) {
    const re = /Wordle\s+#?(\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+|\d+)\s+([1-6X])\/6(\*?)/gi;
    const found = [...String(text).matchAll(re)];
    return found.map((m, i) => {
      const guesses = /x/i.test(m[2]) ? FAIL : +m[2];
      const body = text.slice(m.index + m[0].length, found[i + 1]?.index);
      const rows = [];
      for (const line of body.split(/\r?\n/)) {
        const cells = [...line.replace(/[\ufe0f\s]/g, '')];
        if (cells.length === 5 && cells.every(c => c in TILE)) rows.push(cells.map(c => TILE[c]).join(''));
        else if (rows.length) break;
      }
      const whole = rows.length === Math.min(guesses, 6) && (rows.at(-1) === '22222') === (guesses !== FAIL);
      return { puzzle: +m[1].replace(/\D/g, ''), guesses, hard: !!m[3], grid: whole ? rows : null };
    });
  }

  // Shared data is untrusted: keep only well-formed results and words.
  function clean(r) {
    if (!r || !Number.isInteger(r.puzzle) || r.puzzle < 0 || !IDS.includes(r.player)) return null;
    if (!Number.isInteger(r.guesses) || r.guesses < 1 || r.guesses > FAIL) return null;
    const grid = Array.isArray(r.grid) && r.grid.length <= 6 && r.grid.every(x => /^[012]{5}$/.test(x)) ? r.grid : null;
    const words = Array.isArray(r.words) && r.words.length && r.words.length <= Math.min(r.guesses, 6) && r.words.every(asWord) ? r.words.map(asWord) : null;
    return { puzzle: r.puzzle, player: r.player, guesses: r.guesses, hard: r.hard === true, grid, words,
      note: typeof r.note === 'string' ? r.note.slice(0, 120) : '' };
  }
  const asWord = s => { const w = String(s ?? '').trim().toUpperCase(); return /^[A-Z]{5}$/.test(w) ? w : null; };
  // 6 points for solving in one, down to 1 for solving in six, and none for a miss.
  const pointsFor = guesses => FAIL - guesses;
  const splitWords = text => String(text).trim().toUpperCase().split(/[^A-Z]+/).filter(Boolean);

  // Colours a guess as Wordle does: greens first, then yellows while that letter lasts.
  function scoreGuess(guess, answer) {
    const out = Array(5).fill(0), left = {};
    [...answer].forEach((c, i) => { if (guess[i] === c) out[i] = 2; else left[c] = (left[c] || 0) + 1; });
    [...guess].forEach((c, i) => { if (!out[i] && left[c]) { out[i] = 1; left[c]--; } });
    return out.join('');
  }
  // Checks typed guesses against the score, the tiles and the answer, and fills in whichever can be worked out.
  function checkWords({ words, guesses, grid, answer }) {
    const rows = Math.min(guesses, 6), solved = guesses !== FAIL, bad = words.find(w => !asWord(w));
    if (bad) return { error: `“${bad}” isn’t five letters.` };
    if (words.length > rows) return { error: `That’s ${words.length} words for ${label(guesses)}/6.` };
    const last = words.length === rows ? words[rows - 1] : null;
    if (solved && last) { if (answer && last !== answer) return { error: `The last word you played should be the answer, ${answer}.` }; answer = last; }
    if (answer && (solved ? words.slice(0, rows - 1) : words).includes(answer)) return { error: `${answer} is the answer, so it can’t come earlier in the list.` };
    if (answer && words.length) {
      const made = words.map(w => scoreGuess(w, answer)), off = grid ? made.findIndex((x, i) => x !== grid[i]) : -1;
      if (off >= 0) return { error: `${words[off]} doesn’t match the tiles in row ${off + 1}. Check the spelling and the answer.` };
      if (!grid && words.length === rows) grid = made;
    }
    return { answer: answer || null, grid };
  }
  function parseTags(text) {
    const seen = new Map();
    for (const t of String(text).split(',')) { const v = t.trim().replace(/\s+/g, ' ').slice(0, 24); if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v); }
    return [...seen.values()].slice(0, 6);
  }
  function cleanWord(w) {
    if (!w || !Number.isInteger(w.puzzle) || w.puzzle < 0 || !asWord(w.word)) return null;
    return { puzzle: w.puzzle, word: asWord(w.word), star: w.star === true, note: typeof w.note === 'string' ? w.note.slice(0, 160) : '',
      tags: Array.isArray(w.tags) ? parseTags(w.tags.filter(t => typeof t === 'string').join(',')) : [] };
  }

  // [{n, r: {player: result}, sealed: [], word}], oldest first. Only the given players count.
  function toDays(results, ids, words = []) {
    const map = new Map(), day = n => { if (!map.has(n)) map.set(n, { n, r: {}, sealed: [], word: null }); return map.get(n); };
    for (const raw of results) { const r = clean(raw); if (r && ids.includes(r.player)) day(r.puzzle).r[r.player] = r; }
    for (const raw of words) { const w = cleanWord(raw); if (w) day(w.puzzle).word = w; }
    return [...map.values()].sort((x, y) => x.n - y.n);
  }

  // Today's word and everyone else's scores stay sealed until yours is in, so nothing on the page leaks them.
  function seal(days, me, today, ids) {
    return days.map(d => {
      if (d.n < today || d.r[me] || (ids.length && ids.every(p => d.r[p]))) return d;
      return { n: d.n, r: {}, sealed: Object.keys(d.r), word: null, wordSealed: !!d.word };
    });
  }

  // 1, 2, 2, 4: equal guesses share a place
  function places(d) {
    const got = Object.values(d.r), out = {};
    for (const r of got) out[r.player] = 1 + got.filter(x => x.guesses < r.guesses).length;
    return out;
  }
  // A day is won outright by the fewest guesses, once at least two people have played it.
  function winner(d) {
    const pl = places(d), ids = Object.keys(pl), top = ids.filter(p => pl[p] === 1);
    return ids.length < 2 ? null : top.length === 1 ? top[0] : 'tie';
  }

  function playerStats(days, p) {
    const got = days.filter(d => d.r[p]).map(d => d.r[p]);
    const dist = Array(7).fill(0);
    let sum = 0, hard = 0, open = 0, grids = 0, run = 0, best = 0, prev = null;
    for (const r of got) {
      dist[r.guesses - 1]++; sum += r.guesses; if (r.hard) hard++;
      if (r.grid) { grids++; open += [...r.grid[0]].filter(c => c !== '0').length; }
      run = r.guesses === FAIL ? 0 : prev === r.puzzle - 1 ? run + 1 : 1;
      prev = r.puzzle; best = Math.max(best, run);
    }
    const n = got.length;
    return { played: n, points: n * FAIL - sum, got: n - dist[6], dist, avg: n ? sum / n : null, solved: n ? (n - dist[6]) / n : null,
      quick: dist[0] + dist[1] + dist[2], run, last: prev, best, hard, grids, opening: grids ? open / grids : null };
  }

  function summarise(days, ids) {
    const each = f => Object.fromEntries(ids.map(p => [p, f(p)]));
    const played = days.filter(d => Object.keys(d.r).length), duels = played.filter(winner);
    const wins = each(() => 0), streak = each(() => 0), week = WEEKDAYS.map(() => ({ ...each(() => 0), tie: 0 }));
    let ties = 0, cur = { who: null, len: 0 }; // a run of wins; ties neither extend nor end one
    const tot = each(() => ({ points: 0, wins: 0, sum: 0, played: 0 }));
    const race = played.map(d => {
      const w = winner(d);
      if (w) week[weekday(d.n)][w]++;
      if (w === 'tie') ties++;
      else if (w) { wins[w]++; cur = cur.who === w ? { who: w, len: cur.len + 1 } : { who: w, len: 1 }; streak[w] = Math.max(streak[w], cur.len); }
      for (const r of Object.values(d.r)) { const t = tot[r.player]; t.played++; t.sum += r.guesses; t.points += pointsFor(r.guesses); if (r.player === w) t.wins++; }
      return { n: d.n, r: d.r, ...each(p => ({ points: tot[p].points, wins: tot[p].wins, avg: tot[p].played ? tot[p].sum / tot[p].played : null })) };
    });
    const p = each(id => ({ ...playerStats(played, id), wins: wins[id], streak: streak[id] }));
    return { ids, played, duels, ties, week, race, cur, p };
  }

  // Standings by 'points', 'avg' (fewest attempts) or 'wins'. True ties share a rank.
  function ranking(s, by) {
    const avg = id => s.p[id].avg ?? 99, enough = s.ids.some(id => s.p[id].played >= MIN_DAYS);
    const short = id => (by === 'avg' ? enough && s.p[id].played < MIN_DAYS : false) || !s.p[id].played;
    const keys = { points: id => [-s.p[id].points, avg(id), -s.p[id].wins], avg: id => [avg(id), -s.p[id].points, -s.p[id].wins], wins: id => [-s.p[id].wins, avg(id), -s.p[id].points] }[by];
    const cmp = (x, y) => { if (short(x) !== short(y)) return short(x) ? 1 : -1; const a = keys(x), b = keys(y); for (let i = 0; i < 3; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] - b[i]; return 0; };
    const order = [...s.ids].sort(cmp);
    return order.map(id => ({ id, rank: short(id) ? null : 1 + order.filter(o => cmp(o, id) < 0).length }));
  }

  // Plain-language findings. Each one only appears once there is enough play behind it.
  function insights(s, names) {
    const out = [], { duels, p } = s, add = (who, title, body) => out.push({ who, title, body });
    if (!duels.length) return out;
    if (s.cur.len >= 2) add(s.cur.who, `${names[s.cur.who]} is on a ${s.cur.len}-win run`,
      p[s.cur.who].streak > s.cur.len ? `Their longest is ${p[s.cur.who].streak}. Ties don't break a run.` : `Their best in this stretch. Ties don't break a run.`);
    const regular = s.ids.filter(id => p[id].played >= 5).sort((x, y) => p[x].avg - p[y].avg);
    if (regular.length >= 2) {
      const [x, y] = regular, gap = p[y].avg - p[x].avg;
      if (gap < 0.05) add(null, 'Almost nothing in it', `${names[x]} and ${names[y]} both average about ${p[x].avg.toFixed(1)} attempts.`);
      else add(x, `${names[x]} needs the fewest attempts`, `${p[x].avg.toFixed(2)} a day, ahead of ${names[y]} on ${p[y].avg.toFixed(2)}. A miss counts as 7.`);
    }
    if (duels.length >= 15) {
      const recent = duels.slice(-10), count = id => recent.filter(d => winner(d) === id).length;
      const o = [...s.ids].sort((x, y) => count(y) - count(x));
      if (count(o[0]) > count(o[1])) add(o[0], `${names[o[0]]} has the best form`, `Won ${count(o[0])} of the last 10 contests. ${names[o[1]]} won ${count(o[1])}.`);
    }
    let day = null;
    s.week.forEach((w, i) => { const o = [...s.ids].sort((x, y) => w[y] - w[x]), gap = w[o[0]] - (w[o[1]] || 0); if (gap >= 2 && (!day || gap > day.gap)) day = { i, gap, who: o[0], w }; });
    if (day) { const total = s.ids.reduce((t, id) => t + day.w[id], day.w.tie); add(day.who, `${WEEKDAYS[day.i]}s belong to ${names[day.who]}`, `Won ${day.w[day.who]} of ${total} ${WEEKDAYS[day.i]}s.`); }
    const open = s.ids.filter(id => p[id].grids >= 3).sort((x, y) => p[y].opening - p[x].opening);
    if (open.length >= 2 && p[open[0]].opening - p[open[1]].opening >= 0.1) add(open[0], `${names[open[0]]} opens best`, `${p[open[0]].opening.toFixed(1)} coloured tiles on the first guess. Next is ${names[open[1]]} with ${p[open[1]].opening.toFixed(1)}.`);
    const order = d => Object.values(d.r).sort((x, y) => x.guesses - y.guesses), gapOf = d => { const o = order(d); return o[1].guesses - o[0].guesses; };
    const big = duels.reduce((m, d) => (gapOf(d) >= gapOf(m) ? d : m));
    if (gapOf(big) >= 2) { const o = order(big); add(o[0].player, `Biggest win: ${names[o[0].player]}, by ${gapOf(big)}`, `${label(o[0].guesses)} against ${label(o[1].guesses)} from ${names[o[1].player]} on ${fmtDate(big.n)}.`); }
    const mean = d => { const v = Object.values(d.r); return v.reduce((t, r) => t + r.guesses, 0) / v.length; }, hard = duels.reduce((m, d) => (mean(d) >= mean(m) ? d : m));
    if (duels.length >= 5 && mean(hard) >= 5) add(null, `Toughest word: ${hard.word ? hard.word.word : fmtDate(hard.n)}`, `${mean(hard).toFixed(1)} attempts on average${hard.word ? ` on ${fmtDate(hard.n)}` : `, Wordle ${hard.n.toLocaleString()}`}.`);
    const spread = id => { const d = p[id].dist, m = p[id].avg; return Math.sqrt(d.reduce((t, c, i) => t + c * (i + 1 - m) ** 2, 0) / p[id].played); };
    const steady = s.ids.filter(id => p[id].played >= 10).sort((x, y) => spread(x) - spread(y));
    if (steady.length >= 2 && spread(steady.at(-1)) - spread(steady[0]) >= 0.15) add(steady[0], `${names[steady[0]]} is the steady one`, `Scores stay closest to their own average. ${names[steady.at(-1)]} swings the most.`);
    const split = id => { const t = [[0, 0], [0, 0]]; s.played.forEach(d => { if (d.r[id]) { const k = weekday(d.n) > 4 ? 1 : 0; t[k][0] += d.r[id].guesses; t[k][1]++; } }); return t[0][1] >= 5 && t[1][1] >= 4 ? t[0][0] / t[0][1] - t[1][0] / t[1][1] : 0; };
    const wk = [...s.ids].sort((x, y) => Math.abs(split(y)) - Math.abs(split(x)))[0];
    if (Math.abs(split(wk)) >= 0.3) add(wk, `${names[wk]} is ${split(wk) > 0 ? 'a weekend player' : 'sharper on weekdays'}`, `${Math.abs(split(wk)).toFixed(1)} fewer attempts on ${split(wk) > 0 ? 'Saturdays and Sundays' : 'weekdays than at weekends'}.`);
    const near = [...s.ids].map(id => [id, tileTales(s.played, id).near]).sort((x, y) => y[1] - x[1]);
    if (near[0][1] >= 3 && near[0][1] > (near[1]?.[1] ?? 0)) add(near[0][0], `So close, ${names[near[0][0]]}`, `${near[0][1]} guesses with four greens and one letter wrong.`);
    const op = s.ids.flatMap(id => openers(s.played, id).filter(o => o.n >= 3).map(o => ({ id, ...o }))).sort((x, y) => x.avg - y.avg)[0];
    if (op) add(op.id, `${op.word} works for ${names[op.id]}`, `${op.avg.toFixed(1)} attempts on average over ${op.n} days opening with it.`);
    const six = [...s.ids].sort((x, y) => p[y].dist[5] - p[x].dist[5]);
    if (p[six[0]].dist[5] >= 2 && p[six[0]].dist[5] > (six[1] ? p[six[1]].dist[5] : 0)) add(six[0], `${names[six[0]]} lives dangerously`, `Saved by the sixth guess ${p[six[0]].dist[5]} times.`);
    if (duels.length >= 5 && s.ties / duels.length >= 0.25) add(null, 'Great minds', `${Math.round(100 * s.ties / duels.length)}% of contests end with first place shared.`);
    return out;
  }

  /* ---------- scores sent as a link ---------- */
  // Everything travels after the #, which browsers never send to the website.
  function encodeScore({ name, puzzle, guesses, hard, grid, words, answer, note }) {
    const text = JSON.stringify([1, name, puzzle, guesses, hard ? 1 : 0, (grid || []).join(''), (words || []).join(''), answer || '', note || '']);
    return btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Links come from outside, so each one is checked like any other stored score. Returns null if it isn't sound.
  function decodeScore(code) {
    try {
      const a = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
      if (!Array.isArray(a) || a[0] !== 1 || [1, 5, 6, 7, 8].some(i => typeof a[i] !== 'string')) return null;
      const fives = t => (t ? t.match(/.{1,5}/g) : null), rows = Math.min(a[3], 6);
      const r = clean({ puzzle: a[2], player: 'a', guesses: a[3], hard: a[4] === 1, grid: fives(a[5]), words: fives(a[6]), note: a[8] });
      if (!r || (a[5] && (r.grid?.length !== rows || (r.grid.at(-1) === '22222') !== (r.guesses !== FAIL))) || (a[6] && !r.words) || (a[7] && !asWord(a[7]))) return null;
      const got = checkWords({ words: r.words || [], guesses: r.guesses, grid: r.grid, answer: asWord(a[7]) });
      if (got.error) return null;
      return { name: a[1].trim().slice(0, 16), puzzle: r.puzzle, guesses: r.guesses, hard: r.hard, grid: got.grid, words: r.words, answer: got.answer, note: r.note };
    } catch { return null; }
  }
  const findLinks = text => [...String(text).matchAll(/#s=([\w-]+)/g)].map(m => decodeScore(m[1]));

  /* ---------- the year ---------- */
  const yearOf = n => puzzleDate(n).getUTCFullYear(), monthOf = n => puzzleDate(n).getUTCMonth();
  const inYear = (days, y) => days.filter(d => yearOf(d.n) === y);
  const monthDays = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

  // One entry per month played: who led on points, and whether the month is over.
  function months(days, ids, y, today) {
    return Array.from({ length: 12 }, (_, m) => {
      const s = summarise(inYear(days, y).filter(d => monthOf(d.n) === m), ids);
      if (!s.played.length) return null;
      const top = ranking(s, 'points').filter(x => x.rank === 1).map(x => x.id);
      return { m, s, top, done: toPuzzle(y, m + 1, monthDays(y, m)) < today };
    }).filter(Boolean);
  }
  function titles(list, ids) {
    return Object.fromEntries(ids.map(p => [p, list.filter(x => x.done && x.top.length === 1 && x.top[0] === p).length]));
  }

  // Where each player finishes if they carry on like this. Null until there is a week to go on.
  function pace(days, ids, y, today) {
    if (yearOf(today) !== y || !days.length) return null;
    const first = Math.min(...days.map(d => d.n)), gone = today - first + 1, left = toPuzzle(y, 12, 31) - today;
    if (gone < 7) return null;
    const s = summarise(days, ids);
    return Object.fromEntries(ids.map(p => [p, Math.round(s.p[p].points + left * s.p[p].points / gone)]));
  }

  // Badges: value is how far a player has got, goal is what earns it.
  function badges(days, ids) {
    const s = summarise(days, ids), solved = p => days.filter(d => d.r[p] && d.r[p].guesses < FAIL).map(d => d.n);
    const full = (list, key, size) => { const c = new Map(); list.forEach(n => c.set(key(n), (c.get(key(n)) || 0) + 1)); return [...c].map(([k, v]) => [v, size(k)]); };
    const best = rows => rows.reduce((m, x) => (x[0] / x[1] > m[0] / m[1] ? x : m), [0, 1]);
    const margin = p => Math.max(0, ...s.duels.filter(d => winner(d) === p).map(d => Math.min(...Object.values(d.r).filter(x => x.player !== p).map(x => x.guesses)) - d.r[p].guesses));
    const weeks = p => full(solved(p), n => n - weekday(n), () => 7), cal = p => full(solved(p), n => yearOf(n) * 12 + monthOf(n), k => monthDays(Math.floor(k / 12), k % 12));
    const times = rows => rows.filter(x => x[0] === x[1]).length;
    const row = (id, title, how, f, goal, count) => ({ id, title, how, by: Object.fromEntries(ids.map(p => { const v = f(p), g = goal ?? best(cal(p))[1]; return [p, { value: v, goal: g, earned: v >= g, times: v >= g && count ? count(p) : 1 }]; })) });
    return [
      row('ace', 'Hole in one', 'Solve it on the first guess', p => s.p[p].dist[0], 1, p => s.p[p].dist[0]),
      row('two', 'Mind reader', 'Solve it in two', p => s.p[p].dist[1], 1, p => s.p[p].dist[1]),
      row('hat', 'Hat-trick', 'Win three contests in a row', p => s.p[p].streak, 3),
      row('big', 'Landslide', 'Win a day by three guesses or more', margin, 3),
      row('week', 'Perfect week', 'Solve every day, Monday to Sunday', p => best(weeks(p))[0], 7, p => times(weeks(p))),
      row('month', 'Flawless month', 'Solve every day of a calendar month', p => best(cal(p))[0], null, p => times(cal(p))),
      row('six', 'Escape artist', 'Scrape home on the sixth guess five times', p => s.p[p].dist[5], 5),
      row('hard', 'Hard-mode hero', 'Play 25 days in hard mode', p => s.p[p].hard, 25),
      row('fifty', 'Half-century', 'Solve 50 words in the year', p => s.p[p].got, 50),
      row('hundred', 'Century', 'Solve 100 words in the year', p => s.p[p].got, 100),
      row('run', 'Unbroken', 'Solve 30 days in a row', p => s.p[p].best, 30),
      row('all', 'The full year', 'Solve 365 words in the year', p => s.p[p].got, 365),
    ];
  }

  // The story of one year, for the season finale. Parts without enough behind them are null.
  const FINALE_DAYS = 7;
  function finale(all, ids, y, today) {
    const days = inYear(all, y), s = summarise(days, ids), end = toPuzzle(y, 12, 31), last = days.find(d => d.n === end);
    if (s.played.length < FINALE_DAYS) return null;
    const rank = ranking(s, 'points'), lead = rank.filter(x => x.rank === 1).map(x => x.id), P = patterns(days), mon = months(days, ids, y, today);
    const most = Math.max(...ids.map(p => s.p[p].best)), turns = [];
    for (const d of s.duels) for (const r of Object.values(d.r)) { // gap: how far behind the best of the others
      const gap = r.guesses - Math.min(...Object.values(d.r).filter(x => x.player !== r.player).map(x => x.guesses));
      turns.push({ d, r, gap });
    }
    const pick = (list, less) => list.reduce((m, x) => (!m || less(x, m) ? x : m), null), notes = turns.filter(x => x.r.note);
    const solo = s.played.flatMap(d => Object.values(d.r).map(r => turns.find(t => t.r === r) || { d, r, gap: 0 }));
    const shot = pick(solo.filter(x => x.r.guesses <= 3), (x, m) => x.r.guesses < m.r.guesses || (x.r.guesses === m.r.guesses && x.gap < m.gap));
    return {
      y, s, rank, lead, mon, shot, done: today > end || (today === end && ids.every(p => last?.r[p])),
      margin: lead.length === 1 && rank[1]?.rank ? s.p[lead[0]].points - s.p[rank[1].id].points : 0,
      attempts: s.played.reduce((t, d) => t + Object.values(d.r).reduce((u, r) => u + Math.min(r.guesses, 6), 0), 0), solved: ids.reduce((t, p) => t + s.p[p].got, 0),
      run: most >= 3 ? { len: most, who: ids.filter(p => s.p[p].best === most) } : null,
      hard: P.n >= 3 ? { ...P.hard, day: days.find(d => d.word?.word === P.hard.w) } : null,
      flop: pick(notes.filter(x => x.gap > 0), (x, m) => x.gap > m.gap), boast: pick(notes.filter(x => x.gap < 0), (x, m) => x.gap < m.gap),
      openers: ids.map(p => ({ id: p, top: openers(days, p)[0] })).filter(x => x.top?.n >= 2),
    };
  }

  /* ---------- openers, tiles and answers ---------- */
  function openers(days, p) {
    const map = new Map();
    for (const d of days) {
      const r = d.r[p], w = r?.words?.[0]; if (!w) continue;
      const row = r.grid?.[0] || (d.word ? scoreGuess(w, d.word.word) : null), o = map.get(w) || { word: w, n: 0, sum: 0, tiles: 0, rows: 0 };
      o.n++; o.sum += r.guesses; if (row) { o.rows++; o.tiles += [...row].filter(c => c !== '0').length; } map.set(w, o);
    }
    return [...map.values()].map(o => ({ word: o.word, n: o.n, avg: o.sum / o.n, tiles: o.rows ? o.tiles / o.rows : null })).sort((x, y) => y.n - x.n || x.avg - y.avg);
  }

  function tileTales(days, p) {
    const t = { grids: 0, near: 0, blank: 0, saved: 0, second: 0, seconds: 0, typed: 0, ghosts: 0 }, green = row => [...row].filter(c => c === '2').length;
    for (const { r: { [p]: r } } of days) {
      if (!r?.grid) continue;
      t.grids++;
      t.near += r.grid.filter(row => green(row) === 4).length;
      if (r.grid[0] === '00000') { t.blank++; if (r.guesses !== FAIL) t.saved++; }
      if (r.grid.length > 1) { t.seconds++; t.second += green(r.grid[1]); }
      if (r.words?.length > 1) { // letters played again after they had already come up grey
        t.typed++; const dead = new Set(), live = new Set();
        r.words.forEach((w, i) => { t.ghosts += new Set([...w].filter(c => dead.has(c) && !live.has(c))).size; [...w].forEach((c, k) => (r.grid[i][k] === '0' ? dead : live).add(c)); });
      }
    }
    return { ...t, second: t.seconds ? t.second / t.seconds : null };
  }

  // What kind of answer gives the group trouble. Only kinds with at least three words are shown.
  function patterns(days) {
    const rows = days.filter(d => d.word && Object.keys(d.r).length).map(d => { const v = Object.values(d.r); return { w: d.word.word, avg: v.reduce((t, r) => t + r.guesses, 0) / v.length, lost: v.some(r => r.guesses === FAIL) }; });
    const vowels = w => [...w].filter(c => 'AEIOU'.includes(c)).length, twin = w => new Set(w).size < 5;
    const kinds = [['A repeated letter', x => twin(x.w)], ['Five different letters', x => !twin(x.w)], ['One vowel or none', x => vowels(x.w) < 2], ['Two vowels', x => vowels(x.w) === 2], ['Three vowels or more', x => vowels(x.w) > 2], ['Starts with a vowel', x => vowels(x.w[0]) === 1], ['Has a J, Q, X or Z', x => /[JQXZ]/.test(x.w)]]
      .map(([name, f]) => { const g = rows.filter(f); return { name, n: g.length, avg: g.reduce((t, x) => t + x.avg, 0) / g.length }; }).filter(k => k.n >= 3);
    const order = [...rows].sort((x, y) => x.avg - y.avg);
    return { n: rows.length, kinds, easy: order[0] || null, hard: order.at(-1) || null, lost: rows.filter(x => x.lost).map(x => x.w) };
  }

  // How often each letter has turned up in the answers you've saved
  function letterCounts(days) {
    const out = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => [c, 0]));
    days.forEach(d => { if (d.word) [...d.word.word].forEach(c => { out[c]++; }); });
    return out;
  }

  const api = { FINALE_DAYS, finale, pointsFor, encodeScore, decodeScore, findLinks, splitWords, scoreGuess, checkWords, openers, tileTales, patterns, yearOf, monthOf, inYear, monthDays, months, titles, pace, badges, letterCounts, FAIL, IDS, MIN_DAYS, WEEKDAYS, toPuzzle, todayPuzzle, puzzleDate, weekday, isoDate, fmtDate, label, parseShares, clean, asWord, parseTags, cleanWord, toDays, seal, places, winner, summarise, ranking, insights };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(this);
