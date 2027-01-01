/* Pure scoring logic: no DOM, no storage. Shared by the page and the Node tests. */
(function (root) {
  const DAY = 864e5, EPOCH = Date.UTC(2021, 5, 19); // Wordle 0 was 19 June 2021
  const FAIL = 7; // stored value of an X/6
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

  // Shared data is untrusted: keep only well-formed results.
  function clean(r) {
    if (!r || !Number.isInteger(r.puzzle) || r.puzzle < 0 || !['a', 'b'].includes(r.player)) return null;
    if (!Number.isInteger(r.guesses) || r.guesses < 1 || r.guesses > FAIL) return null;
    const grid = Array.isArray(r.grid) && r.grid.length <= 6 && r.grid.every(x => /^[012]{5}$/.test(x)) ? r.grid : null;
    return { puzzle: r.puzzle, player: r.player, guesses: r.guesses, hard: r.hard === true, grid,
      note: typeof r.note === 'string' ? r.note.slice(0, 120) : '' };
  }

  // [{n, a, b}], oldest first
  function toDays(results) {
    const map = new Map();
    for (const raw of results) {
      const r = clean(raw);
      if (!r) continue;
      if (!map.has(r.puzzle)) map.set(r.puzzle, { n: r.puzzle, a: null, b: null });
      map.get(r.puzzle)[r.player] = r;
    }
    return [...map.values()].sort((x, y) => x.n - y.n);
  }

  // Today's rival score stays sealed until yours is in, so nothing on the page leaks it.
  function seal(days, me, today) {
    return days.map(d => {
      if (d.n < today || (d.a && d.b)) return d;
      const out = { ...d };
      for (const p of ['a', 'b']) if (d[p] && p !== me) { out[p] = null; out.sealed = p; }
      return out;
    });
  }

  const winner = d => (!d.a || !d.b ? null : d.a.guesses < d.b.guesses ? 'a' : d.b.guesses < d.a.guesses ? 'b' : 'tie');

  function playerStats(days, p) {
    const got = days.filter(d => d[p]).map(d => d[p]);
    const dist = Array(7).fill(0);
    let sum = 0, hard = 0, open = 0, grids = 0, run = 0, best = 0, prev = null;
    for (const r of got) {
      dist[r.guesses - 1]++; sum += r.guesses; if (r.hard) hard++;
      if (r.grid) { grids++; open += [...r.grid[0]].filter(c => c !== '0').length; }
      run = r.guesses === FAIL ? 0 : prev === r.puzzle - 1 ? run + 1 : 1;
      prev = r.puzzle; best = Math.max(best, run);
    }
    const n = got.length;
    return { played: n, dist, avg: n ? sum / n : null, solved: n ? (n - dist[6]) / n : null,
      quick: dist[0] + dist[1] + dist[2], run, last: prev, best, hard, grids, opening: grids ? open / grids : null };
  }

  function summarise(days) {
    const duels = days.filter(winner);
    const wins = { a: 0, b: 0, tie: 0 }, week = WEEKDAYS.map(() => ({ a: 0, b: 0, tie: 0 }));
    const streak = { a: 0, b: 0 }; // longest run of wins; ties neither extend nor end one
    let cur = { who: null, len: 0 };
    const lead = duels.map(d => {
      const w = winner(d);
      wins[w]++; week[weekday(d.n)][w]++;
      if (w !== 'tie') {
        cur = cur.who === w ? { who: w, len: cur.len + 1 } : { who: w, len: 1 };
        streak[w] = Math.max(streak[w], cur.len);
      }
      return { n: d.n, w, lead: wins.a - wins.b, a: d.a.guesses, b: d.b.guesses };
    });
    return { duels, wins, week, lead, streak, cur, a: playerStats(days, 'a'), b: playerStats(days, 'b') };
  }

  // Plain-language findings. Each one only appears once there is enough play behind it.
  function insights(s, names) {
    const out = [], { duels, wins } = s, other = p => (p === 'a' ? 'b' : 'a');
    const add = (who, title, body) => out.push({ who, title, body });
    const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    if (!duels.length) return out;
    if (s.cur.len >= 2) add(s.cur.who, `${names[s.cur.who]} is on a ${s.cur.len}-win run`,
      s.streak[s.cur.who] > s.cur.len ? `Their longest is ${s.streak[s.cur.who]}. Ties don't break a run.` : `Their best in this stretch. Ties don't break a run.`);
    if (duels.length >= 5) {
      const avg = p => duels.reduce((t, d) => t + d[p].guesses, 0) / duels.length, gap = avg('b') - avg('a');
      const p = gap > 0 ? 'a' : 'b';
      if (Math.abs(gap) < 0.05) add(null, 'Almost nothing between you', `On days you both played, you each average about ${avg('a').toFixed(1)} guesses.`);
      else add(p, `${names[p]} is ${Math.abs(gap).toFixed(1)} guesses quicker`, `${avg(p).toFixed(1)} a day against ${avg(other(p)).toFixed(1)}, on days you both played. A miss counts as 7.`);
    }
    if (duels.length >= 15) {
      const f = { a: 0, b: 0, tie: 0 }; duels.slice(-10).forEach(d => f[winner(d)]++);
      const p = f.a > f.b ? 'a' : 'b';
      const leader = wins.a > wins.b ? 'a' : wins.b > wins.a ? 'b' : null;
      if (f.a !== f.b) add(p, leader && leader !== p ? `${names[p]} is closing in` : `${names[p]} has the better form`, `${f[p]}–${f[other(p)]} over the last 10 duels${f.tie ? `, with ${pl(f.tie, 'tie')}` : ''}.`);
    }
    let day = null;
    s.week.forEach((w, i) => { const gap = w.a - w.b; if (w.a + w.b + w.tie >= 3 && Math.abs(gap) >= 2 && (!day || Math.abs(gap) > Math.abs(day.gap))) day = { i, gap, w }; });
    if (day) { const p = day.gap > 0 ? 'a' : 'b'; add(p, `${WEEKDAYS[day.i]}s belong to ${names[p]}`, `${day.w[p]}–${day.w[other(p)]} on ${WEEKDAYS[day.i]}s.`); }
    if (s.a.grids >= 3 && s.b.grids >= 3 && Math.abs(s.a.opening - s.b.opening) >= 0.1) {
      const p = s.a.opening > s.b.opening ? 'a' : 'b';
      add(p, `${names[p]} opens better`, `${s[p].opening.toFixed(1)} coloured tiles on the first guess, against ${s[other(p)].opening.toFixed(1)}.`);
    }
    const gapOf = d => Math.abs(d.a.guesses - d.b.guesses), big = duels.reduce((m, d) => (gapOf(d) >= gapOf(m) ? d : m));
    if (gapOf(big) >= 2) { const p = winner(big); add(p, `Biggest win: ${names[p]}, by ${gapOf(big)}`, `${label(big[p].guesses)} against ${label(big[other(p)].guesses)} on ${fmtDate(big.n)}.`); }
    const sum = d => d.a.guesses + d.b.guesses, hard = duels.reduce((m, d) => (sum(d) >= sum(m) ? d : m));
    if (duels.length >= 5 && sum(hard) >= 10) add(null, `Toughest word: ${fmtDate(hard.n)}`, `${label(hard.a.guesses)} and ${label(hard.b.guesses)} between you on Wordle ${hard.n.toLocaleString()}.`);
    const six = s.a.dist[5] === s.b.dist[5] ? null : s.a.dist[5] > s.b.dist[5] ? 'a' : 'b';
    if (six && s[six].dist[5] >= 2) add(six, `${names[six]} lives dangerously`, `Saved by the sixth guess ${s[six].dist[5]} times.`);
    if (duels.length >= 5 && wins.tie / duels.length >= 0.25) add(null, 'You think alike', `${Math.round(100 * wins.tie / duels.length)}% of duels end level.`);
    return out;
  }

  const api = { FAIL, WEEKDAYS, toPuzzle, todayPuzzle, puzzleDate, weekday, isoDate, fmtDate, label, parseShares, clean, toDays, seal, winner, summarise, insights };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logic = api;
})(this);
