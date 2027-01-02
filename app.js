{
const L = Logic, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
const local = { // one viewer's conveniences only
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const S = { results: new Map(), players: new Map(), words: new Map(), me: local.get('duel-me'), ready: false, canSave: false, demo: null,
  guess: null, range: 'all', by: 'points', show: 'all', limit: 20, open: new Set(), heroKey: '', undo: null, tag: '', wordLimit: 24, editing: null, year: null, cal: 'win' };
const PARTS = ['results', 'players', 'words'];
let store = null, saving = false;

/* ---------- storage: the artifact's shared database, or this browser when run on its own ---------- */
function dbStore(db) {
  const late = setTimeout(() => status('Can’t reach the shared scores yet. Still trying…'), 10000), got = new Set();
  const fail = () => { clearTimeout(late); S.canSave = false; status('Lost the connection to your shared scores. Reopen the page to reconnect.'); form(); };
  for (const part of PARTS) db.collection(part).onSnapshot(q => {
    S[part] = new Map(q.docs.map(d => [d.id, d.data()]));
    if (!q.metadata.fromCache) got.add(part);
    if (got.size === PARTS.length && !S.ready) { clearTimeout(late); S.canSave = S.ready = true; status('Scores are shared live'); }
    render();
  }, fail);
  return { put: (path, v) => db.doc(path).set(v), del: path => db.doc(path).delete() };
}
function browserStore() {
  const read = () => {
    const text = localStorage.getItem('duel-data'); let data = {};
    try { data = JSON.parse(text) || {}; } catch { local.set('duel-data-damaged', text); } // never silently overwrite scores that can't be read
    for (const part of PARTS) S[part] = new Map(Object.entries(data[part] || {}));
  };
  try { read(); } catch { status('This browser is blocking storage, so scores can’t be saved here.'); return null; }
  S.ready = S.canSave = true; status('Saved on this device');
  // Written to the device first, shown second: a full or blocked store is reported, not lost.
  const write = next => { localStorage.setItem('duel-data', JSON.stringify(Object.fromEntries(PARTS.map(p => [p, Object.fromEntries(next[p])])))); Object.assign(S, next); render(); };
  const all = () => Object.fromEntries(PARTS.map(p => [p, S[p]]));
  // Every change is logged with what was there before, so mistakes can be undone later, newest first.
  const log = () => { try { const l = JSON.parse(local.get('duel-undo')); return Array.isArray(l) ? l : []; } catch { return []; } };
  const keep = l => { let t = JSON.stringify(l = l.slice(-50)); while (t.length > 1e6 && l.length > 1) t = JSON.stringify(l = l.slice(1)); local.set('duel-undo', t); };
  const commit = next => {
    const diff = PARTS.flatMap(p => [...new Set([...S[p].keys(), ...next[p].keys()])].filter(k => JSON.stringify(S[p].get(k)) !== JSON.stringify(next[p].get(k))).map(k => [`${p}/${k}`, S[p].get(k) || null, next[p].has(k)]));
    const l = log(); if (diff.length) keep([...l, { at: Date.now(), diff }]);
    try { write(next); } catch (e) { keep(l); throw e; }
  };
  const last = () => log().at(-1) || null;
  const undo = () => {
    const l = log(), top = l.pop(); if (!top) return null;
    const now = all(), next = Object.fromEntries(PARTS.map(p => [p, new Map(S[p])]));
    for (const [path, old] of top.diff) { const [part, k] = path.split('/'); old ? next[part].set(k, old) : next[part].delete(k); }
    keep(l); try { write(next); } catch (e) { keep([...l, top]); throw e; }
    return () => commit(now); // puts it back again
  };
  addEventListener('storage', e => { if (e.key === 'duel-data') { read(); render(); } });
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear this under pressure
  return { all, commit, undo, last };
}
const status = t => { $('status').textContent = t; };
const why = e => e?.code === 'invalid_argument' ? 'You can view this page but not save to it. Ask its owner to invite you as an Editor.'
  : e?.code === 'quota_exceeded' ? 'The score database is full. Delete some old days first.' : e?.name === 'QuotaExceededError' ? 'This device is out of space for scores. Save your data to a file, then free some space.' : 'That didn’t save. Please try again.';

/* ---------- data ---------- */
const DEMO = { a: 'Robin', b: 'Sam', c: 'Kit' };
const nameOf = v => (v && typeof v.name === 'string' ? v.name.trim().slice(0, 16) : '');
const ids = () => { // who is playing now; two open seats until names are added
  if (S.demo) return Object.keys(DEMO);
  const on = L.IDS.filter(p => nameOf(S.players.get(p)) && !S.players.get(p).out);
  return on.length ? on : ['a', 'b'];
};
const names = () => S.demo ? DEMO : Object.fromEntries(L.IDS.map((p, i) => [p, nameOf(S.players.get(p)) || `Player ${i + 1}`]));
const meNow = () => (S.demo ? 'a' : ids().includes(S.me) ? S.me : null);
const rawDays = () => L.toDays((S.demo ? S.demo.results : S.results).values(), ids(), (S.demo ? S.demo.words : S.words).values());
const allDays = () => L.seal(rawDays(), meNow(), L.todayPuzzle(), ids());
const played = d => Object.keys(d.r).length > 0;
function inRange(days) {
  const t = L.todayPuzzle();
  if (S.range === 'all') return days;
  if (S.range === 'year') { const y = L.isoDate(t).slice(0, 4); return days.filter(d => L.isoDate(d.n).startsWith(y)); }
  if (S.range === 'month') { const m = L.isoDate(t).slice(0, 7); return days.filter(d => L.isoDate(d.n).startsWith(m)); }
  return days.filter(d => d.n > t - +S.range);
}
function sample() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const t = L.todayPuzzle(), results = new Map(), words = new Map(), skill = { a: -.05, b: .02, c: .09 };
  for (let n = t - 47; n <= t; n++) for (const p of Object.keys(DEMO)) {
    if (n !== t && (rnd() < .06 || (p === 'c' && n < t - 30))) continue;
    const x = Math.max(0, rnd() + skill[p]), guesses = x < .05 ? 2 : x < .29 ? 3 : x < .64 ? 4 : x < .85 ? 5 : x < .96 ? 6 : 7;
    const grid = Array.from({ length: Math.min(guesses, 6) }, (_, i) => guesses < 7 && i === guesses - 1 ? '22222'
      : Array.from({ length: 5 }, (_, c) => { const v = rnd() * (1.1 + i * .35); return c === i % 5 ? (v > 1 ? 1 : 0) : v < .62 ? 0 : v < .95 ? 1 : 2; }).join(''));
    results.set(`${n}-${p}`, { puzzle: n, player: p, guesses, hard: p === 'b' && rnd() < .4, grid, note: '' });
  }
  const answers = [['PLUMB', ['silent letter'], 'The B got everyone', 1], ['OTTER', ['double letter'], '', 1], ['GLYPH', ['no vowels', 'nasty'], ''], ['MANGO', [], ''], ['KNACK', ['nasty', 'silent letter'], 'Two Ks and a silent one'], ['BERRY', ['double letter'], ''],
    ['OCEAN', [], ''], ['FLUTE', [], ''], ['JUMPY', ['nasty'], ''], ['HOUSE', [], ''], ['BRICK', [], ''], ['AGAIN', [], ''], ['SWEEP', ['double letter'], ''], ['POINT', [], '']];
  for (const [i, text, up] of [[5, 'Bow down', true], [8, 'This one’s mine', false]]) { // trash talk: one backed up, one not
    const on = Object.keys(DEMO).map(p => results.get(`${t - i}-${p}`)).filter(Boolean).sort((a, b) => a.guesses - b.guesses); (up ? on[0] : on.at(-1)).note = text;
  }
  const filler = ['SLOTH', 'PRIDE', 'CLOUD', 'MIGHT', 'BUNCH', 'GRAPE', 'DOILY', 'WOMEN'], first = { a: ['CRANE'], b: ['STARE', 'AUDIO'], c: ['ADIEU'] };
  answers.forEach(([word, tags, note, star], i) => {
    const k = t - i; words.set(String(k), { puzzle: k, word, tags, note, star: !!star });
    for (const p of Object.keys(DEMO)) { const r = results.get(`${k}-${p}`); if (!r) continue;
      const size = Math.min(r.guesses, 6), list = [first[p][i % first[p].length], ...Array.from({ length: 6 }, (_, x) => filler[(i + x) % filler.length])].slice(0, r.guesses === 7 ? 6 : size - 1);
      if (r.guesses < 7) list.push(word); r.words = list; r.grid = list.map(w => L.scoreGuess(w, word)); }
  });
  return { results, words };
}

/* ---------- render ---------- */
const tiles = (rows, words) => `<div class="board" ${words ? `role="img" aria-label="Played ${words.join(', ')}"` : 'aria-hidden="true"'}>${rows.flatMap((r, y) => [...r].map((c, x) => `<span class="t c${c}" style="--i:${y * 5 + x}">${words?.[y]?.[x] || ''}</span>`)).join('')}</div>`;
const letters = (w, say = false) => `<div class="board" ${say ? `role="img" aria-label="${w}"` : 'aria-hidden="true"'}>${[...w].map((c, i) => `<span class="t" style="--i:${i}">${c}</span>`).join('')}</div>`;
const radios = (box, group, list, n, now) => { // rebuild only when the players change, so focus survives
  const html = list.map(p => `<label><input type="radio" name="${group}" value="${p}" id="${group}-${p}"><span>${esc(n[p])}</span></label>`).join('');
  if (box.dataset.k !== html) { box.querySelectorAll('label').forEach(e => e.remove()); box.insertAdjacentHTML('beforeend', html); box.dataset.k = html; }
  box.querySelectorAll('input').forEach(i => { i.checked = i.value === now; });
};
const whoNow = () => document.querySelector('[name=who]:checked')?.value || null;

function render() {
  const n = names(), list = ids(), days = allDays(), all = L.summarise(days, list), today = L.todayPuzzle(), who = whoNow();
  radios($('me'), 'me', list, n, meNow()); $('me').disabled = !!S.demo;
  radios($('who'), 'who', list, n, list.includes(who) ? who : meNow() || list[0]);
  const top = L.ranking(all, 'points'), first = top.filter(x => x.rank === 1), gap = top.length > 1 ? all.p[top[0].id].points - all.p[top[1].id].points : 0;
  $('headline').textContent = !all.played.length ? 'Wordle duel' : first.length > 1 ? 'Dead level at the top'
    : gap || top.length < 2 ? `${n[top[0].id]} leads${gap ? ` by ${plural(gap, 'point')}` : ''}` : `${n[top[0].id]} leads on attempts`;
  $('sub').textContent = S.ready && !S.demo && !S.players.size ? 'Start with Players to add your names, then paste today’s result.'
    : all.played.length && !gap && first.length === 1 && top.length > 1 ? `Level with ${n[top[1].id]} on points, but needing fewer attempts.` : 'Solve in 1 for 6 points, in 6 for 1 point. The fewer attempts, the more you score.';
  $('demobar').hidden = !S.demo;
  hero(n, list, all, days.find(d => d.n === today), today);
  insightsView(n, L.summarise(inRange(days), list));
  yearView(n, list, days);
  wordsView(days);
  historyView(n, list, days);
  backupView();
  undoView();
  form();
}

function hero(n, list, all, day, today) {
  const win = day && L.winner(day), pl = day ? L.places(day) : {}, field = Object.keys(pl).length;
  const html = list.map(p => {
    const r = day?.r[p], sealed = day?.sealed.includes(p), s = all.p[p];
    const got = r ? `${L.label(r.guesses)}/6${field > 1 ? `, ${win !== p && pl[p] === 1 ? 'tied ' : ''}${ordinal(pl[p])}` : ''}` : sealed ? 'Sealed' : 'Not in yet';
    return `<div class="side p${p}"><h2>${esc(n[p])}</h2><div class="score${s.points > 999 ? ' long' : ''}">${s.points}</div><p class="lab">${s.points === 1 ? 'point' : 'points'}, ${plural(s.wins, 'day')} won</p>
      <p class="got">${got}</p>${r ? (r.grid ? tiles(r.grid, r.words) : letters(r.guesses === 7 ? 'OUCH!' : 'DONE!')) : letters(sealed ? 'SHHHH' : 'READY')}${r?.note ? `<q>${esc(r.note)}</q>` : ''}${sealed ? `<p class="tap">${meNow() ? 'Add your score to reveal it' : 'Choose who you are, above'}</p>` : ''}</div>`;
  }).join('') + `<p id="when">Wordle ${today.toLocaleString()}, ${esc(L.fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' }))}${day?.word ? `: the word was ${day.word.word}` : ''}</p>`;
  if (html === S.heroKey) return;
  const h = $('hero'), duo = list.length === 2; S.heroKey = html; h.innerHTML = html;
  h.classList.toggle('duo', duo);
  if (duo) {
    const gap = all.p[list[0]].points - all.p[list[1]].points || (all.p[list[0]].wins - all.p[list[1]].wins) / 2;
    h.style.setProperty('--split', Math.min(58, Math.max(42, 50 + gap * .5)) + '%');
    h.style.setProperty('--l', getComputedStyle(h.children[0]).getPropertyValue('--fill')); h.style.setProperty('--r', getComputedStyle(h.children[1]).getPropertyValue('--fill'));
  }
  h.classList.remove('fresh'); void h.offsetWidth; h.classList.add('fresh');
}

const MEASURE = {
  points: { rule: '6 points for solving in 1, then one fewer for each extra attempt, and none for a miss. Equal points are split by fewest attempts.', title: 'The race for points', sub: 'Points behind the leader, day by day' },
  avg: { rule: `Average attempts per day, lowest first. A miss counts as 7. You’re ranked after ${L.MIN_DAYS} days.`, title: 'Who needs fewer attempts', sub: 'Average attempts so far. Higher on the chart is better' },
  wins: { rule: 'A day is won by using the fewest attempts when at least two of you play. Shared first places don’t count.', title: 'The race for days won', sub: 'Days won behind the leader, day by day' },
};
let race = null;
function insightsView(n, s) {
  const none = !s.played.length, M = MEASURE[S.by], list = s.ids;
  $('empty').hidden = !none; $('charts').hidden = none; $('demo-on').hidden = !!S.demo || S.results.size > 0;
  $('emptytext').textContent = S.results.size || S.demo ? 'There are no scores to show in this range yet.' : 'Once scores come in, this fills with rankings, the race for the lead, streaks, best weekdays and more.';
  if (none) return;
  document.querySelectorAll('.legend').forEach(l => { l.innerHTML = list.map(p => `<span><i class="key p${p}"></i>${esc(n[p])}</span>`).join(''); });
  $('rule').textContent = M.rule; $('racetitle').textContent = M.title; $('racesub').textContent = M.sub;
  const today = L.todayPuzzle(), dec = v => (v == null ? '–' : v.toFixed(2)), pct = v => (v == null ? '–' : Math.round(v * 100) + '%');
  const cols = [['Points', x => x.points, 'points'], ['Average attempts', x => dec(x.avg), 'avg'], ['Days won', x => x.wins, 'wins'], ['Days played', x => x.played], ['Solved', x => pct(x.solved)], ['Solved in 3 or fewer', x => x.quick],
    ['Solve streak now', x => (x.last >= today - 1 ? x.run : 0)], ['Best solve streak', x => x.best], ['Best run of wins', x => x.streak], ['Coloured tiles, first guess', x => dec(x.opening)], ['Hard mode days', x => x.hard]];
  cols.sort((x, y) => (y[2] === S.by) - (x[2] === S.by));
  $('rank').innerHTML = `<thead><tr><th class="name" scope="col">Player</th>${cols.map(c => `<th scope="col"${c[2] === S.by ? ' aria-sort="' + (S.by === 'avg' ? 'ascending' : 'descending') + '"' : ''}>${c[0]}</th>`).join('')}</tr></thead><tbody>`
    + L.ranking(s, S.by).map(({ id, rank }) => `<tr><th class="name p${id}" scope="row"><b>${rank ?? '–'}</b><i class="key"></i>${esc(n[id])}</th>${cols.map(c => `<td class="${c[2] === S.by ? 'on' : ''}">${c[1](s.p[id])}</td>`).join('')}</tr>`).join('') + '</tbody>';
  race = { s, n }; drawRace();
  $('facts').innerHTML = L.insights(s, n).map(f => `<li class="${f.who ? 'p' + f.who : ''}"><i></i><div><b>${esc(f.title)}</b><p>${esc(f.body)}</p></div></li>`).join('');
  const tale = Object.fromEntries(list.map(p => [p, L.tileTales(s.played, p)])), some = f => list.some(p => f(tale[p]));
  $('talesbox').hidden = !some(t => t.grids);
  $('tales').innerHTML = `<thead><tr><th><span class="vh">Measure</span></th>${list.map(p => `<th scope="col"><i class="key p${p}"></i>${esc(n[p])}</th>`).join('')}</tr></thead><tbody>` + [
    ['One letter away', 'Guesses with four greens', t => t.near], ['Blank starts', 'First guess all grey', t => t.blank], ['Blank starts rescued', 'All grey, then solved', t => t.saved], ['Greens by guess two', 'Average on the second row', t => dec(t.second)],
    ...(some(t => t.typed) ? [['Ghost letters', 'Letters replayed after turning grey', t => (t.typed ? t.ghosts : '–')]] : []),
  ].map(([a, b, f]) => `<tr><th scope="row">${a}<small>${b}</small></th>${list.map(p => `<td>${tale[p].grids ? f(tale[p]) : '–'}</td>`).join('')}</tr>`).join('') + '</tbody>';
  const max = Math.max(1, ...list.flatMap(p => s.p[p].dist));
  $('dist').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(g => `<button class="d" data-g="${g}" aria-pressed="${S.show === 'g' + g}" aria-label="${g === 7 ? 'Missed' : plural(g, 'guess').replace('guesss', 'guesses')}: ${list.map(p => `${esc(n[p])} ${s.p[p].dist[g - 1]}`).join(', ')}. Show these days"><b>${L.label(g)}</b><span>${list.map(p => `<span class="p${p}"><i style="width:${86 * s.p[p].dist[g - 1] / max}%"></i>${s.p[p].dist[g - 1]}</span>`).join('')}</span></button>`).join('');
  const sum = w => list.reduce((t, p) => t + w[p], w.tie), wmax = Math.max(1, ...s.week.map(sum));
  $('week').innerHTML = s.week.map((w, i) => { const tip = `${list.map(p => `${n[p]} ${w[p]}`).join(', ')}, shared ${w.tie}`;
    return `<div class="w" tabindex="0" role="img" aria-label="${esc(`${L.WEEKDAYS[i]}: ${tip}`)}" data-tip="${esc(`${L.WEEKDAYS[i]}\n${tip.replaceAll(', ', '\n')}`)}"><span>${L.WEEKDAYS[i]}</span><div>${sum(w) ? [...list, 'tie'].map(k => w[k] ? `<i class="${k === 'tie' ? '' : 'p' + k}" style="width:${100 * w[k] / wmax}%"></i>` : '').join('') : '<i class="none"></i>'}</div></div>`; }).join('');
}

/* Race chart: the best score is always at the top, whichever measure is chosen. */
let geo = null, cursor = -1;
function drawRace() {
  const box = $('race'), W = box.clientWidth, H = box.clientHeight;
  if (!W || !race) return;
  const { s, n } = race, d = s.race, by = S.by, last = d.length - 1, l = 34, r = W - 14, t = 14, b = H - 34;
  const val = (p, i) => by === 'avg' ? d[i][p].avg : d[i][p][by] - Math.max(...s.ids.map(q => d[i][q][by]));
  const vals = s.ids.flatMap(p => d.map((_, i) => val(p, i))).filter(v => v != null);
  const lo = by === 'avg' ? Math.floor(Math.min(...vals)) : Math.min(-2, ...vals), hi = by === 'avg' ? Math.max(Math.floor(Math.min(...vals)) + 1, Math.ceil(Math.max(...vals))) : 0;
  const x = i => (last ? l + (r - l) * i / last : (l + r) / 2), y = v => by === 'avg' ? t + (v - lo) / (hi - lo) * (b - t) : t + v / lo * (b - t);
  const step = Math.max(1, Math.ceil((hi - lo) / 4)), ticks = []; for (let k = 0; k <= hi - lo; k += step) ticks.push(by === 'avg' ? lo + k : -k);
  const path = p => d.reduce((a, _, i) => { const v = val(p, i); return v == null ? a : a + (a ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); }, '');
  const say = (p, i) => by === 'avg' ? (d[i][p].avg == null ? '–' : d[i][p].avg.toFixed(2)) : d[i][p][by];
  box.setAttribute('aria-label', `${MEASURE[by].title}. Latest: ${s.ids.map(p => `${n[p]} ${say(p, last)}`).join(', ')}. Use left and right arrow keys to step through days.`);
  box.innerHTML = `<svg aria-hidden="true">${ticks.map(v => `<line x1="${l}" x2="${r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <line id="hair" y1="${t}" y2="${b}" stroke="var(--ink)" visibility="hidden"/>
    ${s.ids.map(p => `<path d="${path(p)}" fill="none" stroke="var(--${p})" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`).join('')}
    ${s.ids.map(p => val(p, last) == null ? '' : `<circle r="5" cx="${x(last)}" cy="${y(val(p, last))}" fill="var(--${p})" stroke="var(--alt)" stroke-width="2"/>`).join('')}
    <text x="${l}" y="${H - 6}">${esc(L.fmtDate(d[0].n))}</text>${last ? `<text x="${r}" y="${H - 6}" text-anchor="end">${esc(L.fmtDate(d[last].n))}</text>` : ''}</svg>`;
  geo = { x, l, r, last, say };
}
function pointRace(i) {
  if (!geo) return;
  cursor = Math.max(0, Math.min(geo.last, i));
  const { s, n } = race, d = s.race[cursor], x = geo.x(cursor), box = $('race').getBoundingClientRect(), hair = $('hair');
  hair.setAttribute('x1', x); hair.setAttribute('x2', x); hair.setAttribute('visibility', 'visible');
  tip(`${L.fmtDate(d.n)}\n${s.ids.map(p => `${n[p]}: ${geo.say(p, cursor)}${d.r[p] ? ` (got ${L.label(d.r[p].guesses)})` : ''}`).join('\n')}`, box.left + x, box.top + 20);
}
function leaveRace() { tip(); cursor = -1; $('hair')?.setAttribute('visibility', 'hidden'); }
function tip(text, x, y) {
  const t = $('tip'); t.hidden = !text; if (!text) return;
  t.textContent = text; const w = t.offsetWidth;
  t.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth ? x - w - 14 : x + 14)) + 'px'; t.style.top = Math.max(8, y) + 'px';
}

/* ---------- the year ---------- */
const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2024, m, 1)).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' }));
function yearData(list, days) {
  const today = L.todayPuzzle(), now = L.yearOf(today), years = [...new Set([now, ...days.filter(played).map(d => L.yearOf(d.n))])].sort((x, y) => y - x);
  if (!years.includes(S.year)) S.year = now;
  const mine = L.inYear(days, S.year), s = L.summarise(mine, list), mon = L.months(days, list, S.year, today);
  return { today, now, years, mine, s, mon, titles: L.titles(mon, list), pace: L.pace(s.played, list, S.year, today), badges: L.badges(mine, list) };
}
function yearView(n, list, days) {
  const Y = yearData(list, days), { s, today } = Y, live = S.year === Y.now, any = s.played.length > 0;
  const opts = Y.years.map(y => `<option>${y}</option>`).join(''); if ($('yearpick').dataset.k !== opts) { $('yearpick').innerHTML = opts; $('yearpick').dataset.k = opts; }
  $('yearpick').value = S.year; $('yearpick').hidden = Y.years.length < 2; $('copyyear').hidden = !any;
  const total = L.toPuzzle(S.year, 12, 31) - L.toPuzzle(S.year, 1, 1) + 1, gone = today - L.toPuzzle(S.year, 1, 1) + 1;
  $('yeartitle').textContent = live ? `Your ${S.year} so far` : `Your ${S.year}`;
  $('yearsub').textContent = live ? `Day ${gone} of ${total}. Every score you add fills in a square.` : 'The whole year, one square a day.';
  const sum = f => list.reduce((t, p) => t + f(s.p[p]), 0), stats = [];
  const top = L.ranking(s, 'points'), lead = top.filter(x => x.rank === 1).map(x => n[x.id]);
  if (any) {
    stats.push([live ? 'Leading the year' : 'Champion', lead.length === 1 ? lead[0] : 'Level', lead.length === 1 ? plural(s.p[top[0].id].points, 'point') : lead.join(' and ')]);
    stats.push(['Words solved', sum(x => x.got).toLocaleString(), `in ${plural(sum(x => x.dist.reduce((t, c, i) => t + c * Math.min(i + 1, 6), 0)), 'attempt')}`]);
    stats.push(['Days contested', s.duels.length.toLocaleString(), `${plural(s.ties, 'day')} shared`]);
    const won = list.filter(p => Y.titles[p] && Y.titles[p] === Math.max(...Object.values(Y.titles)));
    if (won.length) stats.push(['Most months won', won.length === 1 ? n[won[0]] : 'Level', list.map(p => `${n[p]} ${Y.titles[p]}`).join(', ')]);
    if (Y.pace) { const o = [...list].sort((x, y) => Y.pace[y] - Y.pace[x]); stats.push(['On pace for', `${Y.pace[o[0]]} points`, o.map(p => `${n[p]} ${Y.pace[p]}`).join(', ') + ' by 31 December']); }
  }
  $('yearstats').innerHTML = stats.map(x => `<div><dt>${esc(x[0])}</dt><dd>${esc(x[1])}<small>${esc(x[2])}</small></dd></div>`).join(''); $('yearstats').hidden = !any;

  if (S.cal !== 'win' && !list.includes(S.cal)) S.cal = 'win';
  radios($('calby'), 'calby', ['win', ...list], { ...n, win: 'Winners' }, S.cal);
  $('calkey').innerHTML = S.cal === 'win' ? `${list.map(p => `<span><i class="key p${p}"></i>${esc(n[p])} won</span>`).join(' ')} <span><i class="key"></i>Shared</span> <span>Outlined: only one played. Tap a day to see it.</span>` : `${esc(n[S.cal])}’s attempts each day. Stronger colour means fewer. Tap a day to see it.`;
  const by = new Map(Y.mine.map(d => [d.n, d]));
  const cell = (k, date) => {
    const d = by.get(k), on = k === today ? ' now' : '', r = d?.r[S.cal];
    if (!d || (S.cal === 'win' ? !played(d) : !r)) return `<span class="${on}">${S.cal === 'win' || k >= today ? date : '·'}</span>`;
    const w = L.winner(d), say = `${L.fmtDate(k, { day: 'numeric', month: 'long' })}: ${list.filter(p => d.r[p]).map(p => `${n[p]} ${L.label(d.r[p].guesses)}`).join(', ')}`;
    const look = S.cal === 'win' ? `class="${w === 'tie' ? 'tie' : w ? `win p${w}` : ''}${on}"` : `class="heat p${S.cal}${on}" style="--m:${[62, 62, 50, 38, 27, 16, 0][r.guesses - 1]}%"`;
    return `<button data-day="${k}" ${look} aria-label="${esc(say)}" title="${esc(say)}">${S.cal === 'win' ? date : L.label(r.guesses)}</button>`;
  };
  const html = MONTHS.map((name, m) => { const first = L.toPuzzle(S.year, m + 1, 1); return `<section class="mon"><h4>${esc(name)}</h4><div>${'<i></i>'.repeat(L.weekday(first))}${Array.from({ length: L.monthDays(S.year, m) }, (_, i) => cell(first + i, i + 1)).join('')}</div></section>`; }).join('');
  if ($('cal').dataset.k !== html) { $('cal').innerHTML = html; $('cal').dataset.k = html; }

  finaleView(days);
  $('champs').innerHTML = Y.mon.map(({ m, s: t, top: who, done }) => `<li><span>${esc(MONTHS[m])}</span><b>${who.length === 1 ? `<i class="key p${who[0]}"></i>${esc(n[who[0]])}` : 'Level'}${done ? '' : ' leads'}</b><small>${list.map(p => `${esc(n[p])} ${t.p[p].points}`).join(', ')}</small></li>`.replace('Level leads', 'Level so far')).join('') || '<li><span></span><span class="soft">No months played yet.</span></li>';
  const c = L.letterCounts(Y.mine), max = Math.max(...Object.values(c)), words = Y.mine.filter(d => d.word).length, often = Object.keys(c).filter(k => c[k] === max);
  $('lettersub').textContent = words ? `From ${plural(words, 'saved answer')}. ${often.length < 4 ? `Most common: ${often.join(', ')}.` : ''}` : 'Save each day’s answer and this keyboard lights up.';
  $('letters').innerHTML = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'].map(row => `<div>${[...row].map(k => `<span style="--m:${max ? Math.round(70 * c[k] / max) : 0}%">${k}<small>${c[k] || ''}</small></span>`).join('')}</div>`).join('');
  $('letters').setAttribute('aria-label', words ? Object.entries(c).filter(x => x[1]).sort((x, y) => y[1] - x[1]).map(x => `${x[0]} ${x[1]}`).join(', ') : 'No letters yet');

  const won = b => list.filter(p => b.by[p].earned), rows = [...Y.badges].sort((x, y) => (won(y).length > 0) - (won(x).length > 0));
  $('badgesub').textContent = `${rows.filter(b => won(b).length).length} of ${rows.length} won in ${S.year}. They start afresh every January.`;
  $('badges').innerHTML = rows.map(b => { const w = won(b), near = [...list].sort((x, y) => b.by[y].value / b.by[y].goal - b.by[x].value / b.by[x].goal)[0], x = b.by[near];
    return `<li class="${w.length ? 'got' : ''}"><b>${b.title}</b><p>${b.how}</p>${w.length ? `<p class="who">${w.map(p => `<span><i class="key p${p}"></i>${esc(n[p])}${b.by[p].times > 1 ? ` ×${b.by[p].times}` : ''}</span>`).join('')}</p>` : `<meter min="0" max="${x.goal}" value="${x.value}" aria-label="Progress"></meter><p>${x.value ? `Closest: ${esc(n[near])}, ${x.value} of ${x.goal}` : 'Nobody yet'}</p>`}</li>`; }).join('');
}
function recap() { // never mentions today's word
  const n = names(), list = ids(), Y = yearData(list, allDays()), s = Y.s, got = Y.badges.filter(b => list.some(p => b.by[p].earned));
  return [`Our Wordle ${S.year}${S.year === Y.now ? ' so far' : ''}`, ...L.ranking(s, 'points').map(({ id, rank }) => `${rank ?? '–'}. ${n[id]}: ${plural(s.p[id].points, 'point')}, ${s.p[id].avg ? s.p[id].avg.toFixed(2) + ' attempts, ' : ''}${plural(s.p[id].wins, 'day')} won${Y.titles[id] ? `, ${plural(Y.titles[id], 'month')} won` : ''}`),
    ...(got.length ? ['', 'Badges', ...got.map(b => `${b.title}: ${list.filter(p => b.by[p].earned).map(p => n[p]).join(', ')}`)] : [])].join('\n');
}

/* ---------- season finale ---------- */
let show = null; // {slides, i} while it plays
const finaleOf = (y, days = allDays()) => L.finale(days, ids(), y, L.todayPuzzle());
function sampleFinale() {
  const x = sample(), list = Object.keys(DEMO), t = L.todayPuzzle(), days = L.toDays(x.results.values(), list, x.words.values());
  const y = [L.yearOf(t), L.yearOf(t) - 1].sort((a, b) => L.inYear(days, b).length - L.inYear(days, a).length)[0];
  return L.finale(days, list, y, t);
}
function finaleView(days) {
  const now = L.yearOf(L.todayPuzzle()), m = L.monthOf(L.todayPuzzle()), F = finaleOf(S.year, days), count = L.inYear(days, S.year).filter(played).length;
  $('finalesub').textContent = F?.done ? `${S.year} is over. Gather everyone and see how it ended.` : F ? 'The full show is ready when the year ends. Watch how it looks so far.' : `Opens after ${L.FINALE_DAYS} days of scores. ${S.year} has ${count}.`;
  $('finale-play').textContent = F?.done ? 'Play the finale' : F ? 'Play the preview' : 'See a sample';
  // In December and January the finale also gets a button at the top
  const y = m === 11 ? now : m === 0 ? now - 1 : null, ready = y && finaleOf(y, days);
  $('finale-top').hidden = !ready; if (ready) { $('finale-top').dataset.y = y; $('finale-top').textContent = `Play the ${y} ${ready.done ? 'finale' : 'preview'}`; }
}
function finaleSlides(F, n, sample) {
  const out = [], add = (html, p = '') => out.push({ html, p }), say = list => list.map(p => esc(n[p])).join(', ').replace(/, ([^,]*)$/, ' and $1'), who = list => (list.length > 2 && list.length === F.s.ids.length ? 'Everyone' : say(list)), { s, y } = F, on = k => L.fmtDate(k, { day: 'numeric', month: 'long' });
  const one = w => letters(w, true).replace('class="board"', 'class="board one"'), got = g => (g === L.FAIL ? 'missed it' : `got it in ${g}`), big = v => `<div class="huge${String(v).length > 3 ? ' long' : ''}">${v.toLocaleString()}</div>`;
  add(`${one(String(y)).replace('one"', 'one four"')}<h2>${F.done ? 'The season finale' : 'The season so far'}</h2><p>${sample ? 'A sample, starring' : 'Starring'} ${say(s.ids)}</p>`);
  add(`<p>Together you solved</p>${big(F.solved)}<h2>${F.solved === 1 ? 'word' : 'words'}</h2><p>That took ${plural(F.attempts, 'guess').replace('guesss', 'guesses')} over ${plural(s.played.length, 'day')}.</p>`);
  if (F.mon.length > 1) add(`<h2>Month by month</h2><ul class="fmon">${MONTHS.map((name, m) => { const x = F.mon.find(z => z.m === m); return `<li class="${!x ? 'none' : x.top.length === 1 ? 'p' + x.top[0] : 'level'}"><small>${esc(name)}</small>${!x ? '–' : x.top.length === 1 ? esc(n[x.top[0]]) : 'Level'}</li>`; }).join('')}</ul><p>Most points in each month${F.mon.some(x => !x.done) ? ', so far' : ''}</p>`);
  if (F.run) add(`<p>Longest solving streak</p>${big(F.run.len)}<h2>${who(F.run.who)}</h2><p>${F.run.who.length > 1 ? 'Each went that many days' : 'That many days'} in a row without a miss.</p>`, F.run.who.length === 1 ? F.run.who[0] : '');
  if (F.openers.length) add(`<h2>Favourite openers</h2><div class="fopen">${F.openers.map(x => `<div><b>${esc(n[x.id])}</b>${letters(x.top.word, true)}<small>${plural(x.top.n, 'day')}, ${x.top.avg.toFixed(1)} attempts on average</small></div>`).join('')}</div>`);
  if (F.shot) { const { d, r } = F.shot; add(`<p>Shot of the year</p><h2>${esc(n[r.player])} ${got(r.guesses)}</h2>${r.grid ? tiles(r.grid, r.words) : big(`${r.guesses}/6`)}<p>${esc(on(d.n))}${d.word ? `. The word was ${d.word.word}` : ''}.</p>`, r.player); }
  if (F.hard) { const miss = F.hard.day ? Object.values(F.hard.day.r).filter(r => r.guesses === L.FAIL).map(r => r.player) : []; add(`<p>Toughest word of the year</p>${one(F.hard.w)}<h2>${F.hard.avg.toFixed(1)} attempts on average</h2><p>${miss.length ? `It beat ${who(miss)}.` : 'And still, nobody missed it.'}</p>`); }
  const talk = (x, head) => { const rest = Object.values(x.d.r).filter(r => r.player !== x.r.player).sort((a, b) => a.guesses - b.guesses)[0]; add(`<p>${head}</p><blockquote>“${esc(x.r.note)}”</blockquote><h2>${esc(n[x.r.player])}</h2><p>${esc(on(x.d.n))}: ${esc(n[x.r.player])} ${got(x.r.guesses)}. ${esc(n[rest.player])} ${got(rest.guesses)}.</p>`, x.r.player); };
  if (F.boast) talk(F.boast, 'Trash talk, backed up'); if (F.flop) talk(F.flop, 'Trash talk that aged badly');
  const sole = F.lead.length === 1, c = s.p[F.lead[0]];
  if (s.ids.length > 1) add(sole && F.margin ? `<p>First and second are separated by</p>${big(F.margin)}<h2>${F.margin === 1 ? 'point' : 'points'}</h2><p>${F.done ? 'Ready?' : 'For now.'}</p>` : `<h2>It’s level on points</h2><p>${sole ? 'So it comes down to who needed fewer attempts.' : 'And on everything else, too.'}</p>`);
  add(`<div class="confetti" aria-hidden="true">${Array.from({ length: 44 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${['#54a04d', '#c9b458', '#fff', '#3a3a3c'][i % 4]};animation-delay:${(i * 13 % 20) / 10}s;--r:${(i % 2 ? 1 : -1) * (200 + i * 9)}deg"></i>`).join('')}</div><p>${F.done ? `Wordle ${sole ? 'champion' : 'champions'} of ${y}` : 'In the lead'}</p><h2 class="huge long" style="font-size:min(${Math.min(24, 130 / Math.max(4, ...say(F.lead).split(' ').map(w => w.length)))}vw,${Math.round(1000 / Math.max(6, ...say(F.lead).split(' ').map(w => w.length)))}px)">${who(F.lead)}</h2><p>${plural(c.points, 'point')}${sole ? '' : ' each'}, ${c.avg.toFixed(2)} attempts on average${sole ? `, ${plural(c.wins, 'day')} won` : ''}.</p>`, sole ? F.lead[0] : '');
  add(`<h2>${F.done ? 'Final standings' : 'Standings so far'}</h2><ol class="ftable">${F.rank.map(({ id, rank }) => `<li class="p${id}"><span>${rank ?? '–'}</span><span>${esc(n[id])}</span><span>${s.p[id].points.toLocaleString()}</span><small>${s.p[id].avg ? `${s.p[id].avg.toFixed(2)} attempts, ` : ''}${plural(s.p[id].wins, 'day')} won</small></li>`).join('')}</ol><div class="tools">${sample ? '' : '<button type="button" class="main" data-fshare>Share the picture</button>'}<button type="button" data-fagain>Play again</button></div>`);
  return out;
}
function slide(i) {
  const last = show.slides.length - 1; show.i = Math.max(0, Math.min(last, i)); const { html, p } = show.slides[show.i];
  $('finale').className = p ? 'p' + p : ''; const fill = p ? fills(p) : ['#1a1523', '#fff']; $('finale').style.setProperty('--fill', fill[0]); $('finale').style.setProperty('--on', fill[1]);
  $('stage').innerHTML = `<div class="slide">${html}</div>`; $('stage').scrollTop = 0;
  $('fdots').innerHTML = show.slides.map((_, k) => `<i class="${k <= show.i ? 'on' : ''}"></i>`).join('');
  $('fcount').textContent = `${show.i + 1} of ${last + 1}`; $('fback').disabled = !show.i; $('fback').style.visibility = show.i ? '' : 'hidden'; $('fnext').textContent = show.i === last ? 'Finish' : 'Next';
  if (!$('finale').contains(document.activeElement) || document.activeElement === $('finale') || document.activeElement.disabled) $('fnext').focus(); // keeps the arrow keys working
}
function playFinale(y) {
  const F = finaleOf(y), demo = F ? null : sampleFinale(); if (!F && !demo) return;
  show = { y, slides: finaleSlides(F || demo, F ? names() : DEMO, !F) }; $('finale').showModal(); slide(0); $('fnext').focus();
}
const fstep = by => { if (by > 0 && show.i === show.slides.length - 1) return $('finale').close(); slide(show.i + by); };
$('finale-play').addEventListener('click', () => playFinale(S.year));
$('finale-top').addEventListener('click', e => playFinale(+e.currentTarget.dataset.y));
$('fclose').addEventListener('click', () => $('finale').close());
$('fnext').addEventListener('click', () => fstep(1)); $('fback').addEventListener('click', () => fstep(-1));
$('finale').addEventListener('keydown', e => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (by && show.i + by < show.slides.length) { e.preventDefault(); fstep(by); } });
$('finale').addEventListener('close', () => { $('stage').innerHTML = ''; show = null; });
$('stage').addEventListener('click', e => {
  if (e.target.closest('[data-fagain]')) return slide(0);
  if (e.target.closest('[data-fshare]')) { const y = show.y; $('finale').close(); return openCard(y); }
  if (e.target.closest('button') || getSelection().toString()) return;
  const by = e.clientX < innerWidth / 3 ? -1 : 1; if (show.i + by < show.slides.length) fstep(by); // a tap on the last slide never closes it
});

/* ---------- word shelf ---------- */
function wordsView(days) {
  const avg = d => { const v = Object.values(d.r); return v.length ? v.reduce((t, r) => t + r.guesses, 0) / v.length : null; };
  const have = days.filter(d => d.word), missing = days.filter(d => played(d) && !d.word && !d.wordSealed).length, hidden = days.some(d => d.wordSealed);
  $('wordsub').textContent = (have.length ? `${plural(have.length, 'word')} collected.` : 'Keep the answers you’ve played: star the good ones, tag the nasty ones.')
    + (missing ? ` ${plural(missing, 'day')} without a word.` : '') + (hidden ? ' Today’s is in, and hidden until you play.' : '');
  const n = names(), list2 = ids(), P = L.patterns(days), total = days.filter(played).length;
  $('wordstats').hidden = !P.n;
  $('wordstats').innerHTML = P.n ? [['Answers tracked', `${P.n} of ${total}`, 'days you’ve played'], ['Hardest so far', P.hard.w, `${P.hard.avg.toFixed(1)} attempts on average`], ['Easiest so far', P.easy.w, `${P.easy.avg.toFixed(1)} attempts on average`],
    ['Words that beat you', P.lost.length, P.lost.slice(-3).join(', ') || 'None yet']].map(x => `<div><dt>${x[0]}</dt><dd>${esc(x[1])}<small>${esc(x[2])}</small></dd></div>`).join('') : '';
  const open = list2.map(p => [p, L.openers(days, p)]).filter(x => x[1].length);
  $('opensub').textContent = open.length ? 'The first word you play, most used first' : 'Add the words you played with your score, and your favourite openers show up here.';
  $('openers').innerHTML = open.map(([p, o]) => `<h4><i class="key p${p}"></i>${esc(n[p])}</h4><table><thead><tr><th scope="col">Opener</th><th scope="col">Days</th><th scope="col">Average attempts</th><th scope="col">Tiles lit</th></tr></thead><tbody>${o.slice(0, 5).map(x => `<tr><th scope="row">${x.word}</th><td>${x.n}</td><td>${x.avg.toFixed(1)}</td><td>${x.tiles == null ? '–' : x.tiles.toFixed(1)}</td></tr>`).join('')}</tbody></table>`).join('');
  $('kindsub').textContent = P.kinds.length ? 'Average attempts by kind of answer. Longer is harder' : 'Save a few more answers to see which kinds of word cost you the most guesses.';
  $('kinds').innerHTML = [...P.kinds].sort((x, y) => y.avg - x.avg).map(k => `<div class="kind"><span>${k.name} <small>${plural(k.n, 'word')}</small></span><b>${k.avg.toFixed(1)}</b><i style="width:${100 * k.avg / 7}%"></i></div>`).join('');
  $('shelfhead').hidden = !have.length;
  $('wordtools').hidden = !have.length; $('addword').disabled = !!S.demo || !S.canSave;
  const counts = new Map(); have.forEach(d => d.word.tags.forEach(t => { const k = t.toLowerCase(), c = counts.get(k) || { t, n: 0 }; c.n++; counts.set(k, c); }));
  const tags = [...counts].sort((x, y) => y[1].n - x[1].n || x[0].localeCompare(y[0])), stars = have.filter(d => d.word.star).length;
  if (S.tag && S.tag !== '*' && !counts.has(S.tag)) S.tag = '';
  const html = (stars ? `<button data-tag="*" aria-pressed="${S.tag === '*'}">Favourites ${stars}</button>` : '') + tags.map(([k, c]) => `<button data-tag="${esc(k)}" aria-pressed="${S.tag === k}">${esc(c.t)} ${c.n}</button>`).join('');
  if ($('tags').dataset.k !== html) { const f = document.activeElement?.dataset?.tag; $('tags').innerHTML = html; $('tags').dataset.k = html; if (f) [...$('tags').children].find(b => b.dataset.tag === f)?.focus(); }
  const q = $('find').value.trim().toLowerCase(), sort = $('sort').value;
  const list = have.filter(d => (!S.tag || (S.tag === '*' ? d.word.star : d.word.tags.some(t => t.toLowerCase() === S.tag))) && (!q || [d.word.word, d.word.note, ...d.word.tags].join(' ').toLowerCase().includes(q)));
  const last = sort === 'hard' ? -1 : 99;
  list.sort((x, y) => sort === 'az' ? x.word.word.localeCompare(y.word.word) : sort === 'new' ? y.n - x.n : ((avg(x) ?? last) - (avg(y) ?? last)) * (sort === 'hard' ? -1 : 1) || y.n - x.n);
  $('morewords').hidden = list.length <= S.wordLimit;
  $('shelf').innerHTML = list.slice(0, S.wordLimit).map(d => { const w = d.word, v = avg(d);
    return `<li class="${w.star ? 'star' : ''}">${letters(w.word, true)}<p>${esc(L.fmtDate(d.n, { day: 'numeric', month: 'short', year: 'numeric' }))}${v ? `, ${v.toFixed(1)} attempts on average` : ''}${w.star ? ', favourite' : ''}</p>
      ${w.note ? `<p>${esc(w.note)}</p>` : ''}${w.tags.length ? `<p>${w.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</p>` : ''}${S.demo ? '' : `<div class="tools"><button class="quiet" data-star="${d.n}">${w.star ? 'Unstar' : 'Star'}</button><button class="quiet" data-word="${d.n}">Edit</button><button class="quiet" data-drop="${d.n}">Delete</button></div>`}</li>`; }).join('')
    || (have.length ? '<li>No words match that.</li>' : '');
}
function openWord(puzzle) {
  const day = allDays().find(d => d.n === puzzle), w = day?.word;
  $('w-date').max = L.isoDate(L.todayPuzzle()); $('w-date').value = L.isoDate(puzzle); $('w-word').value = w?.word || ''; $('w-star').checked = !!w?.star;
  $('w-tags').value = w?.tags.join(', ') || ''; $('w-note').value = w?.note || ''; S.editing = w ? puzzle : null; $('worderr').textContent = ''; suggest();
  if (!$('wordbox').open) $('wordbox').showModal();
}
function suggest() { // tags already in use, then a few starters
  const used = L.parseTags($('w-tags').value).map(t => t.toLowerCase()), all = new Map();
  [...allDays().flatMap(d => d.word?.tags || []), 'nasty', 'double letter', 'never heard of it', 'lovely'].forEach(t => { const k = t.toLowerCase(); if (!used.includes(k) && !all.has(k)) all.set(k, t); });
  $('suggest').innerHTML = [...all.values()].slice(0, 6).map(t => `<button type="button" data-t="${esc(t)}">${esc(t)}</button>`).join('');
}

/* ---------- history ---------- */
function historyView(n, list, days) {
  const opts = [['all', 'All days'], ...list.map(p => ['p' + p, `${n[p]} won`]), ['tie', 'First place shared'], ['wait', 'Missing a score'], ['noword', 'Missing the word'], ...[1, 2, 3, 4, 5, 6, 7].map(g => ['g' + g, g === 7 ? 'Someone missed (X)' : `Someone got ${g}`])];
  if (!opts.some(o => o[0] === S.show)) S.show = 'all';
  const html = opts.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  if ($('show').dataset.k !== html) { $('show').innerHTML = html; $('show').dataset.k = html; }
  $('show').value = S.show;
  const match = d => { const f = S.show; return f === 'all' || (f === 'wait' ? list.some(p => !d.r[p]) : f === 'noword' ? !d.word : f === 'tie' ? L.winner(d) === 'tie' : f[0] === 'g' ? list.some(p => d.r[p]?.guesses === +f[1]) : L.winner(d) === f[1]); };
  const rows = days.filter(match).reverse();
  $('more').hidden = rows.length <= S.limit;
  const act = document.activeElement?.closest?.('#days details')?.dataset.n;
  $('days').innerHTML = rows.slice(0, S.limit).map(d => {
    const w = L.winner(d), pl = L.places(d), res = w === 'tie' ? 'First shared' : w ? `${esc(n[w])} won` : d.sealed.length ? 'Sealed' : played(d) ? 'No contest' : 'No scores';
    const face = p => (d.r[p] ? L.label(d.r[p].guesses) : d.sealed.includes(p) ? '?' : '–');
    const side = p => { const r = d.r[p], k = `${d.n}-${p}`; return `<div><b>${esc(n[p])}</b>${r ? ` ${L.label(r.guesses)}/6${Object.keys(pl).length > 1 ? `, ${ordinal(pl[p])}` : ''}${r.hard ? ', hard mode' : ''}${r.grid ? tiles(r.grid, r.words) : `<br><small>${r.words ? `Played ${r.words.join(', ')}` : 'No tile grid saved'}</small>`}${r.note ? `<p><q>${esc(r.note)}</q></p>` : ''}${S.demo ? '' : `<div class="tools"><button class="quiet" data-edit="${k}">Edit</button><button class="quiet" data-del="${k}">Delete</button>${store?.commit ? `<button class="quiet" data-send="${k}">Send</button>` : ''}</div>`}`
      : d.sealed.includes(p) ? '<br><small>Sealed until you play</small>' : `<br><small>No score</small>${S.demo ? '' : `<br><button class="quiet" data-edit="${k}">Add it</button>`}`}</div>`; };
    return `<details data-n="${d.n}" ${S.open.has(d.n) ? 'open' : ''}><summary><span>${esc(L.fmtDate(d.n, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}<small>${d.word ? `<span class="word">${d.word.word}</span>` : `Wordle ${d.n.toLocaleString()}${d.wordSealed ? ', word hidden' : ''}`}</small></span>
      <span class="chips">${list.map(p => `<span class="p${p} ${w === p ? 'win' : ''}"><b>${face(p)}</b><em>${esc(n[p])}</em></span>`).join('')}</span><span>${res}</span></summary>
      <div class="open">${list.map(side).join('')}${S.demo || d.wordSealed ? '' : `<div class="tools"><button class="quiet" data-word="${d.n}">${d.word ? `Edit the word ${d.word.word}` : 'Add the word'}</button></div>`}</div></details>`;
  }).join('') || `<p class="none-yet">${days.length ? 'No days match that.' : 'No scores yet. Add the first one above.'}</p>`;
  if (act) $('days').querySelector(`[data-n="${act}"] summary`)?.focus({ preventScroll: true });
}

/* ---------- adding scores ---------- */
function draft() {
  if (/#s=/.test($('paste').value)) return linkDraft($('paste').value);
  const text = $('paste').value.trim(), today = L.todayPuzzle(), note = $('note').value.trim(), player = whoNow(), typed = $('word').value.trim(), said = L.splitWords($('played').value);
  let word = L.asWord(typed);
  let list;
  if (text) {
    list = L.parseShares(text);
    if (!list.length) return { error: notFound(text) };
    list = [...new Map(list.map(r => [r.puzzle, r])).values()].sort((x, y) => x.puzzle - y.puzzle);
  } else if (S.guess || said.length) {
    const v = $('day').value; let puzzle = today - +v;
    if (v === 'pick') { if (!$('date').value) return { error: 'Choose the date.' }; puzzle = L.toPuzzle(...$('date').value.split('-').map(Number)); }
    // Only count the guesses for them when the list plainly ends on the answer
    const guesses = S.guess || (word && said.length <= 6 && said.at(-1) === word ? said.length : null);
    if (!guesses) return { error: 'Tap the number of guesses too, or add the answer.' };
    const old = S.results.get(`${puzzle}-${player}`); // correcting hard mode or a note keeps the tile grid
    list = [{ puzzle, guesses, hard: $('hard').checked, grid: old?.guesses === guesses ? old.grid || null : null }];
  } else return { error: '' };
  const bad = list.find(r => r.puzzle > today + 1 || r.puzzle < 0);
  if (bad) return { error: `Wordle ${bad.puzzle.toLocaleString()} hasn’t happened yet. Check the number or date.` };
  if (typed && !word) return { error: 'The word needs five letters, A to Z.' };
  const newest = list.at(-1).puzzle, last = list.at(-1), before = L.clean(S.results.get(`${newest}-${player}`)), saved = L.cleanWord(S.words.get(String(newest)))?.word;
  let words = said;
  if (!words.length && text && before?.words && before.guesses === last.guesses) words = before.words; // pasting again keeps the words
  if (words.length) {
    const hiddenWord = !word && saved && allDays().find(d => d.n === newest)?.wordSealed;
    const got = L.checkWords({ words, guesses: last.guesses, grid: last.grid, answer: word || (hiddenWord ? null : saved) || null });
    // A grid worked out from words that have since changed is rebuilt rather than argued with
    const again = got.error && !text && before?.words && last.grid ? L.checkWords({ words, guesses: last.guesses, grid: null, answer: word || (hiddenWord ? null : saved) || null }) : got;
    if (again.error) return { error: again.error };
    last.grid = again.grid; last.words = words; if (!word && again.answer && again.answer !== saved) word = again.answer;
  }
  return { player, word, newest, words, list: list.map(r => ({ ...r, player, note: r.puzzle === newest ? note : '', at: Date.now() })) };
}
const keyOf = r => `${r.puzzle}-${r.player}`;
function form() {
  const d = draft(), n = names();
  document.querySelectorAll('#keys button').forEach(b => b.setAttribute('aria-pressed', !$('paste').value.trim() && +b.value === S.guess));
  const show = d.list && d.words?.length ? d.list.at(-1) : null;
  $('playedboard').innerHTML = show?.grid ? tiles(show.grid, d.words) : '';
  $('datebox').hidden = $('day').value !== 'pick'; $('date').max = L.isoDate(L.todayPuzzle());
  $('save').disabled = !!S.demo || !S.canSave || saving || !d.list;
  $('save').textContent = d.list?.length > 1 ? `Save ${d.list.length} scores` : 'Save score';
  $('rename').disabled = !!S.demo || !S.canSave;
  if (!d.list) return void ($('preview').textContent = S.demo ? 'Leave the sample scores to add your own.' : d.error || 'Paste a result or tap a number.');
  if (d.link) return void ($('preview').textContent = linkPreview(d, n));
  const swaps = d.list.filter(r => S.results.has(keyOf(r))).length, old = L.cleanWord(S.words.get(String(d.newest)));
  const hid = allDays().find(x => x.n === d.newest), sealed = swaps && hid?.sealed.includes(d.player);
  $('preview').textContent = (d.list.length > 1 ? `${d.list.length} days for ${n[d.player]}, ${L.fmtDate(d.list[0].puzzle)} to ${L.fmtDate(d.newest)}.`
    : `${n[d.player]}: ${L.label(d.list[0].guesses)}/6 on ${L.fmtDate(d.newest)}, Wordle ${d.newest.toLocaleString()}.`)
    + (sealed ? ' This replaces a score that’s still sealed.' : swaps ? ` Replaces ${swaps === 1 ? 'the score' : swaps + ' scores'} already saved.` : '')
    + (d.word && d.list.length > 1 ? ` ${d.word} goes with ${L.fmtDate(d.newest)}.` : '') + (d.word && old && old.word !== d.word ? (hid?.wordSealed ? ' This replaces a word that’s still hidden.' : ` ${d.word} replaces ${old.word}.`) : '');
}
// Applies a list of changes [path, value or null], and offers to undo them.
async function change(list, text, undoable = true) {
  if (saving || !S.canSave) return false;
  saving = true; form();
  const before = [], back = () => change([...before].reverse(), 'Undone.', false);
  try {
    if (store.commit) { // on this device: all in one go
      const next = Object.fromEntries(PARTS.map(p => [p, new Map(S[p])])), old = [];
      for (const [path, v] of list) { const [part, k] = path.split('/'); old.push([path, next[part].get(k) || null]); v ? next[part].set(k, v) : next[part].delete(k); }
      store.commit(next); before.push(...old);
    } else for (const [path, v] of list) { const [part, k] = path.split('/'), old = S[part].get(k) || null; await (v ? store.put(path, v) : store.del(path)); before.push([path, old]); }
    toast(text, store.commit ? undoLast : undoable ? back : null); return true;
  } catch (e) {
    toast(before.length ? `${before.length} of ${list.length} changes saved. ${why(e)}` : why(e), before.length ? back : null); return false;
  } finally { saving = false; form(); }
}
function verdict(r) {
  const d = allDays().find(x => x.n === r.puzzle), n = names(); if (!d?.r[r.player]) return 'Saved. It stays sealed until you play.';
  const point = r.guesses === L.FAIL ? 'no points this time' : `${plural(L.pointsFor(r.guesses), 'point')} for ${n[r.player]}`, left = ids().filter(p => !d.r[p]), w = L.winner(d);
  return `Saved: ${point}.${w === 'tie' ? ' First place is shared.' : w ? ` ${n[w]} ${left.length ? 'is ahead' : 'wins the day'}.` : ''}${left.length && r.puzzle >= L.todayPuzzle() ? ` Waiting for ${left.length > 2 ? left.length + ' more' : left.map(p => n[p]).join(' and ')}.` : ''}`;
}
let toastTimer;
function undoLast() {
  try { const redo = store.undo(); if (redo) toast('Undone.', () => { redo(); toast('Put back.'); }, 'Redo'); } catch (e) { toast(why(e)); }
}
function undoView() {
  const c = store?.last && !S.demo ? store.last() : null; $('undobar').hidden = !c; if (!c) return;
  const n = names(), of = p => c.diff.filter(d => d[0].startsWith(p + '/')), res = of('results'), words = of('words'), [path, old, kept] = res[0] || words[0] || of('players')[0], k = path.split('/')[1];
  const verb = !old ? 'added' : kept ? 'changed' : 'deleted', day = L.fmtDate(parseInt(k, 10) || 0); // says which day, never the score or word
  $('undobar').firstElementChild.textContent = `Last change: ${res.length > 1 ? `${verb} ${res.length} scores` : res.length ? `${verb} ${n[k.split('-')[1]]}’s score for ${day}` : words.length > 1 ? `${verb} ${words.length} words` : words.length ? `${verb} the word for ${day}` : 'edited the players'}.`;
}
function toast(text, undo, label = 'Undo') {
  const t = $('toast'); t.firstElementChild.textContent = text; S.undo = undo || null; $('undo').hidden = !undo; $('undo').textContent = label; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 8000);
}
function setMe(p) { S.me = p; local.set('duel-me', p); const w = $('who-' + p); if (w) w.checked = true; }
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Your browser blocked copying.'); } }

/* ---------- players ---------- */
let roster = []; // [{id, name, out}] while the dialog is open
function openPlayers(kept) {
  roster = kept || L.IDS.filter(p => S.players.has(p)).map(id => ({ id, name: nameOf(S.players.get(id)), out: !!S.players.get(id).out }));
  while (roster.length < 2) roster.push({ id: L.IDS.find(p => !roster.some(x => x.id === p)), name: '', out: false });
  $('nameerr').textContent = ''; drawRoster(); if (!$('names').open) $('names').showModal();
}
function drawRoster() {
  const on = roster.filter(x => !x.out), off = roster.filter(x => x.out);
  $('namerows').innerHTML = on.map((x, i) => `<div class="pl p${x.id}"><i class="key"></i><input id="name-${x.id}" data-id="${x.id}" maxlength="16" autocomplete="off" aria-label="Player ${i + 1} name" placeholder="Player ${i + 1}" value="${esc(x.name)}">${on.length > 1 ? `<button type="button" class="quiet" data-bench="${x.id}">Remove</button>` : ''}</div>`).join('');
  $('benched').innerHTML = off.length ? `<p class="soft">Removed. Their scores are kept but not shown.</p>${off.map(x => `<div class="pl p${x.id}"><i class="key"></i><span class="grow">${esc(x.name)}</span><button type="button" class="quiet" data-back="${x.id}">Bring back</button></div>`).join('')}` : '';
  $('addplayer').hidden = roster.length >= L.IDS.length;
}
const readRoster = () => $('namerows').querySelectorAll('input').forEach(i => { roster.find(x => x.id === i.dataset.id).name = i.value; });

/* ---------- home screen app and backups, when the page runs on its own ---------- */
function backupView() {
  $('sharebar').hidden = !allDays().some(played);
  $('links').hidden = !store?.commit || !!S.demo;
  $('backup').hidden = $('data').hidden = !store?.commit || !!S.demo; if ($('backup').hidden) return;
  const at = +local.get('duel-backup'), days = Math.floor((Date.now() - at) / 864e5), any = S.results.size > 0, due = any && (!at || days >= 30);
  $('backupwhen').className = due ? 'due' : '';
  $('backupwhen').textContent = !any ? '' : !at ? 'Not saved to a file yet.' : `Last saved to a file: ${days < 1 ? 'today' : plural(days, 'day') + ' ago'}.${due ? ' Time to save a new one.' : ''}`;
  $('save-file').disabled = !any;
}
async function saveBackup() {
  const body = { app: 'wordle-duel', version: 1, saved: new Date().toISOString(), ...Object.fromEntries(PARTS.map(p => [p, Object.fromEntries(S[p])])) };
  const file = new File([JSON.stringify(body)], `wordle-duel-${L.isoDate(L.todayPuzzle())}.json`, { type: 'application/json' });
  try {
    if (touch() && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else download(file);
  } catch (e) { if (e.name !== 'AbortError') toast('The file couldn’t be saved.'); return; }
  local.set('duel-backup', Date.now()); backupView(); toast('File ready. Keep it somewhere safe, such as Files or your email.');
}
// Adds the backup to what's here. Where both have the same day, the backup wins.
async function loadBackup(file) {
  let data; try { data = JSON.parse(await file.text()); } catch {}
  if (data?.app !== 'wordle-duel') return toast('That isn’t a file saved from Wordle duel.');
  const before = store.all(), next = Object.fromEntries(PARTS.map(p => [p, new Map(before[p])])), vals = o => Object.values(o && typeof o === 'object' ? o : {});
  let count = 0;
  for (const v of vals(data.results)) { const r = L.clean(v); if (r) { next.results.set(keyOf(r), r); count++; } }
  for (const v of vals(data.words)) { const w = L.cleanWord(v); if (w) next.words.set(String(w.puzzle), w); }
  for (const p of L.IDS) { const v = data.players?.[p], name = nameOf(v); if (name) next.players.set(p, { name, out: v.out === true }); }
  try { store.commit(next); toast(`Loaded ${plural(count, 'score')}. Carry on where you left off.`, undoLast); } catch (e) { toast(why(e)); }
}
const installed = () => matchMedia('(display-mode:standalone)').matches || navigator.standalone === true;
function appSetup() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (installed()) return;
  const hint = t => { $('install').firstElementChild.textContent = t; $('install').hidden = false; };
  if ('standalone' in navigator && navigator.maxTouchPoints) hint('Before adding scores, put this on your Home Screen: tap Share, then Add to Home Screen, and open it from there. The app keeps its own scores, separate from Safari.');
  let ask;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; hint('Keep this on your home screen and it opens like an app, even offline.'); $('installnow').hidden = false; });
  $('installnow').addEventListener('click', () => ask?.prompt());
  addEventListener('appinstalled', () => { $('install').hidden = true; });
}
$('data').addEventListener('click', () => { $('backup').scrollIntoView({ block: 'center' }); $('save-file').focus({ preventScroll: true }); });
$('save-file').addEventListener('click', saveBackup);
$('load-file').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => { const f = $('file').files[0]; $('file').value = ''; if (f) await loadBackup(f); });

/* ---------- picture of the standings ---------- */
let picture = null, drawing = 0, cardYear = null; // cardYear: set when sharing one particular year
const fills = p => { const e = document.createElement('i'); e.className = 'p' + p; e.hidden = true; document.body.append(e); const c = getComputedStyle(e), v = [c.getPropertyValue('--fill').trim(), c.getPropertyValue('--on').trim()]; e.remove(); return v; };
async function drawCard() {
  const turn = ++drawing, by = document.querySelector('[name=cardby]:checked').value, n = names(), list = ids(), days = allDays().filter(d => played(d) && (!cardYear || L.yearOf(d.n) === cardYear)), d = days.at(-1); if (!d) return;
  picture = null; $('cardsend').disabled = true;
  try { await Promise.all(['800 90px "Roboto Slab"', '700 40px "Libre Franklin"'].map(f => document.fonts.load(f))); } catch {}
  if (turn !== drawing) return;
  const g = $('canvas').getContext('2d'), W = 1080, H = 1350, slab = '"Roboto Slab",Rockwell,Georgia,serif', sans = '"Libre Franklin",Arial,sans-serif';
  const text = (t, x, y, size, font, colour, max, align = 'center') => { // shrinks to fit
    let z = size; do { g.font = `${font === slab ? 800 : 700} ${z}px ${font}`; z -= 2; } while (g.measureText(t).width > max && z > 14);
    g.fillStyle = colour; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(t, x, y);
  };
  g.fillStyle = '#1a1523'; g.fillRect(0, 0, W, H);
  const long = (o) => L.fmtDate(d.n, o), mine = by === 'day' ? days : days.filter(x => L.yearOf(x.n) === L.yearOf(d.n) && (by === 'year' || L.monthOf(x.n) === L.monthOf(d.n))), s = L.summarise(mine, list), rank = L.ranking(s, 'points');
  text(by === 'day' ? `Wordle ${d.n.toLocaleString()}` : by === 'month' ? long({ month: 'long', year: 'numeric' }) : `Our ${L.yearOf(d.n)} in Wordle`, W / 2, 112, 76, slab, '#fff', 980);
  text(by === 'day' ? long({ weekday: 'long', day: 'numeric', month: 'long' }) : `${plural(s.played.length, 'day')} played`, W / 2, 168, 34, sans, '#cfc8e0', 980);
  const top = 210, low = H - 110, pl = L.places(d);
  if (by === 'day') {
    const cols = list.length < 4 ? list.length : list.length === 4 ? 2 : list.length < 7 ? 3 : 4, rows = Math.ceil(list.length / cols), h = (low - top) / rows;
    list.forEach((p, i) => {
      const row = Math.floor(i / cols), across = row === rows - 1 ? list.length - row * cols : cols, w = W / across, x = (i % cols) * w, y = top + row * h, [bg, on] = fills(p), r = d.r[p], k = Math.min(1, h / 700), mid = x + w / 2;
      g.fillStyle = bg; g.fillRect(x, y, w + 1, h + 1);
      text(n[p], mid, y + 100 * k, 62 * k + 8, slab, on, w - 48);
      text(r ? `${L.label(r.guesses)}/6` : '–', mid, y + 270 * k, 170 * k, slab, on, w - 40);
      text(r ? (Object.keys(pl).length > 1 ? ordinal(pl[p]) : '') : d.sealed?.includes(p) ? 'Hidden for now' : 'Not in yet', mid, y + 335 * k, 40 * k + 4, sans, on, w - 40);
      if (r?.grid) { const c = Math.min((w - 60) / 5.3, (h - 400 * k) / 6.6, 74), gap = c * .08, left = mid - (5 * c + 4 * gap) / 2;
        r.grid.forEach((line, a) => [...line].forEach((v, b) => { g.fillStyle = ['#3a3a3c', '#c9b458', '#54a04d'][v]; g.fillRect(left + b * (c + gap), y + 375 * k + a * (c + gap), c, c); })); }
    });
  } else {
    const h = (low - top) / rank.length;
    rank.forEach(({ id, rank: at }, i) => { const y = top + i * h, [bg, on] = fills(id), x = s.p[id], k = Math.min(1, h / 340), mid = y + h / 2;
      g.fillStyle = bg; g.fillRect(0, y, W, h + 1);
      text(String(at ?? '–'), 90, mid + 34 * k, 96 * k, slab, on, 100);
      text(n[id], 170, mid + 4 * k, 78 * k + 6, slab, on, 520, 'left');
      text(`${x.avg ? x.avg.toFixed(2) + ' attempts, ' : ''}${plural(x.wins, 'day')} won`, 172, mid + 62 * k, 32 * k + 4, sans, on, 520, 'left');
      text(String(x.points), 1020, mid + 40 * k, 170 * k, slab, on, 300, 'right'); text(x.points === 1 ? 'point' : 'points', 1020, mid + 92 * k, 32 * k + 4, sans, on, 300, 'right'); });
  }
  const all = by === 'day' ? rank.map(x => `${n[x.id]} ${s.p[x.id].points}`).join('   ') : 'Wordle duel';
  text(by === 'day' ? `Points: ${all}` : all, W / 2, H - 42, 38, sans, '#fff', 1000);
  $('canvas').setAttribute('aria-label', by === 'day' ? `Wordle ${d.n}: ${list.map(p => `${n[p]} ${d.r[p] ? L.label(d.r[p].guesses) + '/6' : 'not in yet'}`).join(', ')}` : rank.map(x => `${n[x.id]} ${plural(s.p[x.id].points, 'point')}`).join(', '));
  // Made ready now, because phones only allow sharing straight after a tap
  $('canvas').toBlob(b => { if (turn !== drawing || !b) return; picture = new File([b], `wordle-${by}-${L.isoDate(d.n)}.png`, { type: 'image/png' }); $('cardsend').disabled = false; }, 'image/png');
}
const touch = () => matchMedia('(pointer:coarse)').matches;
function download(file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
function openCard(y) {
  cardYear = y; $('cardby').hidden = !!y; if (y) $('card-year').checked = true;
  $('cardsend').textContent = touch() && navigator.canShare ? 'Share' : 'Save the picture'; $('carddlg').showModal(); drawCard();
}
$('card').addEventListener('click', () => openCard(null));
$('cardby').addEventListener('change', drawCard);
$('cardsend').addEventListener('click', async () => {
  if (!picture) return;
  try { if (touch() && navigator.canShare?.({ files: [picture] })) await navigator.share({ files: [picture] }); else { download(picture); toast('Picture saved.'); $('carddlg').close(); } }
  catch (e) { if (e.name !== 'AbortError') { download(picture); } }
});

/* ---------- scores sent by link ---------- */
const site = () => location.href.split('#')[0].split('?')[0];
async function sendLink(url, text, done) {
  if (touch() && navigator.share) { try { await navigator.share({ text, url }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  try { await navigator.clipboard.writeText(url); toast(done); return true; } catch { toast('Your browser blocked copying.'); return false; }
}
const sendText = puzzle => `My Wordle ${puzzle.toLocaleString()} score is in.`;
function openSend() { $('send-name').value ||= local.get('duel-sender') || (meNow() && S.players.has(S.me) ? names()[S.me] : ''); $('senderr').textContent = ''; if (!$('senddlg').open) $('senddlg').showModal(); }
$('sendmine').addEventListener('click', openSend);
$('invite').addEventListener('click', () => sendLink(site() + '#send', 'Wordle duel! Send me your score here each day.', 'Invite copied. Text it to your friend.'));
$('sendform').addEventListener('submit', async e => {
  e.preventDefault(); const err = t => { $('senderr').textContent = t; }, name = $('send-name').value.trim(), list = L.parseShares($('send-paste').value); err('');
  if (!name) return err('Add your name so your friend knows who it’s from.');
  if (!list.length) return err(notFound($('send-paste').value));
  if (list.length > 1) return err('Send one day at a time.');
  const r = list[0], words = L.splitWords($('send-played').value), got = L.checkWords({ words, guesses: r.guesses, grid: r.grid, answer: null });
  if (r.puzzle > L.todayPuzzle() + 1) return err('That puzzle hasn’t happened yet.');
  if (got.error) return err(got.error);
  local.set('duel-sender', name);
  if (await sendLink(`${site()}#s=${L.encodeScore({ name, ...r, grid: got.grid, words, answer: got.answer, note: $('send-note').value.trim() })}`, sendText(r.puzzle), 'Link copied. Text it to your friend.')) { $('send-paste').value = $('send-played').value = $('send-note').value = ''; $('senddlg').close(); }
});
const playerNamed = name => { const n = names(); return ids().find(p => n[p].toLowerCase() === name.toLowerCase()) || null; };
// Scores pasted as links. Each goes to the player with that name, or to whoever is selected.
function linkDraft(text) {
  const found = L.findLinks(text), today = L.todayPuzzle();
  if (found.some(x => !x)) return { error: 'That link is damaged or incomplete. Ask for it again.' };
  if (found.some(x => x.puzzle > today + 1)) return { error: 'That link is for a puzzle that hasn’t happened yet.' };
  const strangers = [...new Set(found.filter(x => !playerNamed(x.name)).map(x => x.name))];
  if (strangers.length > 1) return { error: `I don’t know ${strangers.join(' or ')}. Add them with Players, or paste one link at a time.` };
  const map = new Map(found.map(({ name, answer, words, ...r }) => { const player = playerNamed(name) || whoNow(); return [`${r.puzzle}-${player}`, { r: { ...r, player, ...(words ? { words } : {}), at: Date.now() }, answer }]; }));
  const rows = [...map.values()].sort((x, y) => x.r.puzzle - y.r.puzzle);
  return { link: true, stranger: strangers[0], player: rows[0].r.player, newest: rows.at(-1).r.puzzle, list: rows.map(x => x.r), answers: rows.filter(x => x.answer && !S.words.has(String(x.r.puzzle))).map(x => [x.r.puzzle, x.answer]) };
}
function linkPreview(d, n) {
  const days = allDays(), today = L.todayPuzzle(), swaps = d.list.filter(r => S.results.has(keyOf(r))).length;
  const hide = r => r.puzzle >= today && r.player !== meNow() && !days.find(x => x.n === r.puzzle)?.r[meNow()];
  const one = d.list[0];
  return (d.list.length > 1 ? `${d.list.length} scores sent by link.` : `${n[one.player]}’s score for ${L.fmtDate(one.puzzle)}${hide(one) ? ', hidden until you play' : `: ${L.label(one.guesses)}/6`}.`)
    + (d.stranger ? ` It’s from “${d.stranger}”. Check “Whose score” above.` : '') + (swaps ? ` Replaces ${swaps === 1 ? 'the score' : swaps + ' scores'} already saved.` : '');
}
let arrived = '';
function readHash() {
  const hash = location.hash; if (!/^#(s=|send$)/.test(hash) || !store?.commit) return;
  arrived = site() + hash; window.history.replaceState(null, '', site());
  if (hash === '#send') return openSend();
  const x = L.findLinks(hash)[0], here = installed() || S.results.size > 0;
  $('in-h').textContent = x ? `${x.name || 'A friend'} sent a score` : 'That link didn’t work';
  $('intext').textContent = !x ? 'It’s damaged or incomplete. Ask your friend to send it again.'
    : `It’s for Wordle ${x.puzzle.toLocaleString()}, ${L.fmtDate(x.puzzle)}. ${here ? 'Add it here, or copy it to paste into the app elsewhere.' : 'If you use Wordle duel from your home screen, copy it, open the app and paste it under Add a score.'}`;
  $('incopy').hidden = $('inadd').hidden = !x; $('incopy').className = here ? '' : 'go'; $('inadd').className = here ? 'go' : '';
  if (!$('indlg').open) $('indlg').showModal();
}
$('incopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(arrived); $('intext').textContent = 'Copied. Now open Wordle duel from your home screen and paste it under Add a score.'; $('incopy').hidden = true; } catch { $('intext').textContent = 'Your browser blocked copying. Go back to the message, press and hold the link, and copy it from there.'; } });
$('inadd').addEventListener('click', () => { $('indlg').close(); if (S.demo) demo(false); $('paste').value = arrived; pasted(); $('log').scrollIntoView(); $('save').focus({ preventScroll: true }); });
addEventListener('hashchange', readHash);
function pasted() { const x = L.findLinks($('paste').value)[0], p = x && playerNamed(x.name); if (p) $('who-' + p).checked = true; form(); }
$('paste').addEventListener('input', pasted);
// Wordle's Share button makes text, not a link, so a New York Times link has no score inside it
const notFound = text => (/nytimes\.com|nyti\.ms/i.test(text) ? 'New York Times links don’t contain a score. In Wordle, tap Share, choose Copy, then paste that here.' : 'I can’t find a Wordle result in that. It should include a line like “Wordle 1,234 4/6”.');
for (const b of document.querySelectorAll('[data-paste]')) {
  b.hidden = !navigator.clipboard?.readText;
  b.addEventListener('click', async () => {
    const box = $(b.dataset.paste); let text = '';
    try { text = await navigator.clipboard.readText(); } catch { box.focus(); return toast('Your browser blocked that. Press and hold in the box, then tap Paste.'); }
    if (!text.trim()) return toast('Nothing copied yet. In Wordle, tap Share, then Copy.');
    box.value = text; box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/* ---------- events ---------- */
$('keys').insertAdjacentHTML('beforeend', [1, 2, 3, 4, 5, 6, 7].map(g => `<button type="button" value="${g}" aria-label="${g === 7 ? 'X, didn’t get it' : g}">${L.label(g)}</button>`).join(''));
$('keys').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.guess = +b.value; $('paste').value = ''; form(); });
$('form').addEventListener('input', form);
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const d = draft(); if (!d.list || S.demo || !S.canSave) return;
  if (!meNow() && !d.link) setMe(d.player);
  const list = d.list.map(r => ['results/' + keyOf(r), r]), old = L.cleanWord(S.words.get(String(d.newest)));
  if (d.word && old?.word !== d.word) list.push(['words/' + d.newest, { star: false, tags: [], note: '', ...old, puzzle: d.newest, word: d.word }]);
  for (const [k, word] of d.answers || []) list.push(['words/' + k, { puzzle: k, word, star: false, tags: [], note: '' }]);
  if (await change(list, 'Saved.')) {
    $('paste').value = $('note').value = $('date').value = $('word').value = $('played').value = ''; S.guess = null; $('day').value = '0'; $('hard').checked = false; if (meNow()) $('who-' + meNow()).checked = true;
    render(); $('toast').firstElementChild.textContent = d.list.length > 1 ? `Saved ${d.list.length} scores.` : verdict(d.list[0]);
    if (d.newest === L.todayPuzzle()) $('hero').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }
});
$('me').addEventListener('change', e => { setMe(e.target.value); render(); });
$('calby').addEventListener('change', e => { S.cal = e.target.value; render(); });
$('yearpick').addEventListener('change', e => { S.year = +e.target.value; render(); });
$('copyyear').addEventListener('click', () => copy(recap(), 'Recap copied.'));
$('cal').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const k = +b.dataset.day;
  S.show = 'all'; S.open.add(k); S.limit = Math.max(S.limit, allDays().filter(d => d.n >= k).length); render();
  const row = $('days').querySelector(`[data-n="${k}"]`); row.scrollIntoView({ block: 'center' }); row.querySelector('summary').focus({ preventScroll: true }); });
$('range').addEventListener('change', e => { S.range = e.target.value; render(); });
$('by').addEventListener('change', e => { S.by = e.target.value; render(); });
$('show').addEventListener('change', e => { S.show = e.target.value; S.limit = 20; render(); });
$('dist').addEventListener('click', e => { const b = e.target.closest('.d'); if (!b) return; const v = 'g' + b.dataset.g, on = S.show !== v; S.show = on ? v : 'all'; S.limit = 20; render(); if (on) $('history').scrollIntoView(); });
$('more').addEventListener('click', () => { S.limit += 30; render(); });
$('days').addEventListener('toggle', e => { const n = +e.target.dataset.n; e.target.open ? S.open.add(n) : S.open.delete(n); }, true);
$('days').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.word) return openWord(+b.dataset.word);
  if (b.dataset.send) { const r = L.clean(S.results.get(b.dataset.send)); return void sendLink(`${site()}#s=${L.encodeScore({ ...r, name: names()[r.player], answer: L.cleanWord(S.words.get(String(r.puzzle)))?.word })}`, sendText(r.puzzle), 'Link copied. Text it to your friend.'); }
  const key = b.dataset.edit || b.dataset.del, [n, p] = key.split('-');
  if (b.dataset.del) { change([['results/' + key, null]], `Deleted ${names()[p]}’s score for ${L.fmtDate(+n)}.`); return; }
  const r = L.clean(S.results.get(key));
  $('who-' + p).checked = true; $('paste').value = $('word').value = ''; S.guess = r?.guesses || null; $('hard').checked = !!r?.hard; $('note').value = r?.note || ''; $('played').value = (r?.words || []).join(' ');
  $('day').value = 'pick'; $('date').value = L.isoDate(+n); form(); $('log').scrollIntoView(); $('keys').querySelector('button').focus({ preventScroll: true });
});
$('undolast').addEventListener('click', undoLast);
$('undo').addEventListener('click', () => { const u = S.undo; $('toast').hidden = true; u?.(); });
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

$('rename').addEventListener('click', () => openPlayers());
$('addplayer').addEventListener('click', () => { readRoster(); const id = L.IDS.find(p => !roster.some(x => x.id === p)); roster.push({ id, name: '', out: false }); drawRoster(); $('name-' + id).focus(); });
$('names').addEventListener('click', e => { const b = e.target.closest('[data-bench],[data-back]'); if (!b) return; readRoster();
  const x = roster.find(y => y.id === (b.dataset.bench || b.dataset.back)); if (b.dataset.back) x.out = false; else if (S.players.has(x.id)) { x.out = true; x.name = x.name.trim() || nameOf(S.players.get(x.id)); } else roster = roster.filter(y => y !== x); drawRoster(); });
$('namesform').addEventListener('submit', async e => {
  e.preventDefault(); readRoster(); roster.forEach(x => { x.name = x.name.trim(); });
  const on = roster.filter(x => !x.out).map(x => x.name.toLowerCase());
  if (on.some(x => !x)) return void ($('nameerr').textContent = 'Every player needs a name. Remove any you don’t need.');
  if (new Set(on).size < on.length) return void ($('nameerr').textContent = 'Two players have the same name.');
  const list = roster.filter(x => { const o = S.players.get(x.id); return !o || nameOf(o) !== x.name || !!o.out !== x.out; }).map(x => ['players/' + x.id, { name: x.name, out: x.out }]);
  if (!list.length || await change(list, 'Players saved.')) $('names').close(); else $('nameerr').textContent = $('toast').firstElementChild.textContent;
});

$('addword').addEventListener('click', () => { let n = L.todayPuzzle(); const gap = allDays().filter(d => played(d) && !d.word).at(-1); while (S.words.has(String(n)) && n > 0) n--; openWord(gap ? gap.n : n); });
$('w-tags').addEventListener('input', suggest);
$('suggest').addEventListener('click', e => { const t = e.target.dataset.t; if (!t) return; $('w-tags').value = [...L.parseTags($('w-tags').value), t].join(', '); suggest(); $('w-tags').focus(); });
$('wordform').addEventListener('submit', async e => {
  e.preventDefault(); const err = t => { $('worderr').textContent = t; }, word = L.asWord($('w-word').value);
  if (!word) return err('The word needs five letters, A to Z.');
  const n = L.toPuzzle(...$('w-date').value.split('-').map(Number));
  if (n > L.todayPuzzle() || n < 0) return err('Choose today or an earlier date.');
  if (n !== S.editing && S.words.has(String(n))) return err(allDays().find(d => d.n === n)?.wordSealed ? 'Someone has added that day’s word. It’s hidden until you play.' : 'That day already has a word. Edit it on the shelf instead.');
  const list = [['words/' + n, { puzzle: n, word, star: $('w-star').checked, tags: L.parseTags($('w-tags').value), note: $('w-note').value.trim() }]];
  if (S.editing != null && S.editing !== n) list.push(['words/' + S.editing, null]);
  if (await change(list, `Saved ${word}.`)) $('wordbox').close(); else err($('toast').firstElementChild.textContent);
});
$('shelf').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const { star, word, drop } = b.dataset;
  if (word) return openWord(+word);
  const k = star || drop, w = L.cleanWord(S.words.get(k)); if (!w) return;
  change([['words/' + k, star ? { ...w, star: !w.star } : null]], star ? `${w.word} ${w.star ? 'is no longer a favourite' : 'is a favourite'}.` : `Deleted ${w.word}.`); });
$('tags').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.tag = S.tag === b.dataset.tag ? '' : b.dataset.tag; render(); });
$('find').addEventListener('input', () => wordsView(allDays())); $('sort').addEventListener('change', () => wordsView(allDays()));
$('morewords').addEventListener('click', () => { S.wordLimit += 24; render(); });

const demo = on => { S.demo = on ? sample() : null; S.show = 'all'; S.tag = ''; S.cal = 'win'; S.year = on ? L.yearOf(L.todayPuzzle() - 24) : null; $('find').value = ''; S.open.clear(); render(); };
$('demo-on').addEventListener('click', () => { demo(true); scrollTo(0, 0); });
$('demo-off').addEventListener('click', () => demo(false));
$('copy').addEventListener('click', () => { const n = names(), days = allDays(), s = L.summarise(days, ids()), d = days.find(x => x.n === L.todayPuzzle());
  const today = d && played(d) ? `\n\nWordle ${d.n.toLocaleString()}\n${ids().filter(p => d.r[p]).sort((x, y) => d.r[x].guesses - d.r[y].guesses).map(p => `${n[p]} ${L.label(d.r[p].guesses)}/6`).join('\n')}` : ''; // never the word
  copy(`Wordle duel\n${L.ranking(s, 'points').map(({ id, rank }) => `${rank ?? '–'}. ${n[id]}: ${plural(s.p[id].points, 'point')}${s.p[id].avg ? `, ${s.p[id].avg.toFixed(2)} attempts` : ''}`).join('\n')}${today}`, 'Scoreboard copied.'); });
$('csv').addEventListener('click', () => { const n = names(), list = ids(), q = v => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  copy([['Date', 'Puzzle', 'Word', ...list.map(p => n[p]), 'Winner'], ...allDays().map(d => { const w = L.winner(d); return [L.isoDate(d.n), d.n, d.word?.word || '', ...list.map(p => (d.r[p] ? L.label(d.r[p].guesses) : '')), w === 'tie' ? 'Shared' : w ? n[w] : '']; })].map(r => r.map(q).join(',')).join('\n'), 'Every day copied as CSV.'); });

const chart = $('race');
chart.addEventListener('pointermove', e => { if (!geo) return; const x = e.clientX - chart.getBoundingClientRect().left; pointRace(Math.round((x - geo.l) / (geo.r - geo.l) * geo.last)); });
chart.addEventListener('pointerleave', leaveRace); chart.addEventListener('blur', leaveRace);
chart.addEventListener('keydown', e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!s || !geo) return; e.preventDefault(); pointRace(cursor < 0 ? geo.last : cursor + s); });
$('week').addEventListener('pointermove', e => { const w = e.target.closest('.w'); w ? tip(w.dataset.tip, e.clientX, e.clientY + 12) : tip(); });
$('week').addEventListener('pointerleave', () => tip());
$('week').addEventListener('focusin', e => { const r = e.target.getBoundingClientRect(); tip(e.target.dataset.tip, r.left + 90, r.bottom); }); $('week').addEventListener('focusout', () => tip());
const raceSize = new ResizeObserver(drawRace); raceSize.observe(chart);
let shownDay = L.todayPuzzle(); // a page left open overnight moves on to the new puzzle
const newDay = () => { if (L.todayPuzzle() !== shownDay) { shownDay = L.todayPuzzle(); render(); } };
setInterval(newDay, 30000); document.addEventListener('visibilitychange', newDay);

/* ---------- start, putting back anything half-typed if a new version reloaded the page ---------- */
const FIELDS = ['paste', 'day', 'date', 'word', 'played', 'note', 'find', 'sort', 'w-date', 'w-word', 'w-tags', 'w-note'];
const hot = window.claude?.hot;
hot?.snapshot?.(() => { if ($('names').open) readRoster(); return { v: 3, f: FIELDS.map(i => $(i).value), hard: $('hard').checked, star: $('w-star').checked, who: whoNow(), guess: S.guess, range: S.range, by: S.by, show: S.show, tag: S.tag, year: S.year, cal: S.cal, editing: S.editing, wording: $('wordbox').open, roster: $('names').open ? roster : null }; });
async function start(d) {
  render();
  if (d?.v === 3) {
    Object.assign(S, { guess: d.guess, range: d.range, by: d.by, tag: d.tag, year: d.year ?? null, cal: d.cal || 'win', editing: d.editing });
    FIELDS.forEach((i, k) => { $(i).value = d.f[k]; }); $('hard').checked = d.hard; $('w-star').checked = d.star;
    for (const k of ['range', 'by']) document.querySelector(`[name=${k}][value="${d[k]}"]`).checked = true;
    if (d.wording) { suggest(); $('wordbox').showModal(); } if (d.roster) openPlayers(d.roster);
  }
  if (!window.claude?.use) { store = browserStore(); appSetup(); render(); return readHash(); }
  const db = await window.claude.use('db');
  if (!db) return status('Sign in to Claude to load your shared scores.');
  store = dbStore(db);
}
hot?.ready ? hot.ready(start) : start(hot?.data);
}
