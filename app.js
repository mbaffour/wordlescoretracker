{
const L = Logic, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PLAYERS = ['a', 'b'], other = p => (p === 'a' ? 'b' : 'a');
const local = { // one viewer's conveniences only
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const S = { results: new Map(), names: null, me: local.get('duel-me'), ready: false, canSave: false, demo: null,
  guess: null, range: 'all', show: 'all', limit: 20, open: new Set(), heroKey: '', undo: null };
let store = null;

/* ---------- storage: the artifact's shared database, or this browser when run on its own ---------- */
const keyOf = r => `${r.puzzle}-${r.player}`;
function dbStore(db) {
  const late = setTimeout(() => status('Can’t reach the shared scores yet. Still trying…'), 10000);
  const got = { results: false, names: false };
  const fail = () => { clearTimeout(late); S.canSave = false; status('Lost the connection to your shared scores. Reopen the page to reconnect.'); form(); };
  const seen = (part, snap) => {
    if (snap.metadata.fromCache) return;
    got[part] = true;
    if (got.results && got.names && !S.canSave) { clearTimeout(late); S.canSave = S.ready = true; status('Scores are shared live'); }
  };
  db.collection('results').onSnapshot(q => { S.results = new Map(q.docs.map(d => [d.id, d.data()])); seen('results', q); render(); }, fail);
  db.doc('settings/names').onSnapshot(d => { S.names = d.exists ? d.data() : null; seen('names', d); render(); }, fail);
  return {
    put: r => db.doc('results/' + keyOf(r)).set(r),
    del: k => db.doc('results/' + k).delete(),
    names: n => db.doc('settings/names').set(n),
  };
}
function browserStore() {
  let data = {}; try { data = JSON.parse(local.get('duel-data')) || {}; } catch {}
  S.results = new Map(Object.entries(data.results || {})); S.names = data.names || null;
  S.ready = S.canSave = true; status('Saved in this browser only');
  const save = () => { local.set('duel-data', JSON.stringify({ results: Object.fromEntries(S.results), names: S.names })); render(); };
  return {
    put: async r => { S.results.set(keyOf(r), r); save(); },
    del: async k => { S.results.delete(k); save(); },
    names: async n => { S.names = n; save(); },
  };
}
const status = t => { $('status').textContent = t; };
const why = e => e?.code === 'invalid_argument' ? 'You can view this page but not save to it. Ask its owner to invite you as an Editor.'
  : e?.code === 'quota_exceeded' ? 'The score database is full. Delete some old days first.' : 'That didn’t save. Check your connection and try again.';

/* ---------- data ---------- */
const names = () => {
  const n = S.demo ? { a: 'Robin', b: 'Sam' } : S.names || {};
  const ok = (v, d) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 16) : d);
  return { a: ok(n.a, 'Player 1'), b: ok(n.b, 'Player 2') };
};
const allDays = () => L.seal(L.toDays(S.demo || S.results.values()), S.demo ? 'a' : S.me, L.todayPuzzle());
function inRange(days) {
  const t = L.todayPuzzle();
  if (S.range === 'all') return days;
  if (S.range === 'month') { const m = L.isoDate(t).slice(0, 7); return days.filter(d => L.isoDate(d.n).startsWith(m)); }
  return days.filter(d => d.n > t - +S.range);
}
function sampleScores() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const t = L.todayPuzzle(), out = [];
  for (let n = t - 47; n <= t; n++) for (const p of PLAYERS) {
    if (n !== t && rnd() < 0.05) continue;
    const x = rnd() + (p === 'a' && n < t - 22 ? -0.07 : 0.03), guesses = x < .05 ? 2 : x < .29 ? 3 : x < .64 ? 4 : x < .85 ? 5 : x < .96 ? 6 : 7;
    const rows = Array.from({ length: Math.min(guesses, 6) }, (_, i) => guesses < 7 && i === guesses - 1 ? '22222'
      : Array.from({ length: 5 }, (_, c) => { const v = rnd() * (1.1 + i * .35); return c === i % 5 ? (v > 1 ? 1 : 0) : v < .62 ? 0 : v < .95 ? 1 : 2; }).join(''));
    out.push({ puzzle: n, player: p, guesses, hard: p === 'b' && rnd() < .4, grid: rows, note: '' });
  }
  return out;
}

/* ---------- render ---------- */
const tiles = rows => `<div class="board" aria-hidden="true">${rows.flatMap(r => [...r]).map((c, i) => `<span class="t c${c}" style="--i:${i}"></span>`).join('')}</div>`;
const word = w => `<div class="board" aria-hidden="true">${[...w].map((c, i) => `<span class="t" style="--i:${i}">${c}</span>`).join('')}</div>`;

function render() {
  const n = names(), days = allDays(), all = L.summarise(days), today = L.todayPuzzle();
  document.querySelectorAll('[data-name]').forEach(e => { e.textContent = n[e.dataset.name]; });
  const gap = all.wins.a - all.wins.b, p = gap > 0 ? 'a' : 'b';
  $('headline').textContent = !all.duels.length ? 'Wordle duel' : gap ? `${n[p]} leads by ${Math.abs(gap)}` : `All square at ${all.wins.a} each`;
  $('sub').textContent = S.ready && !S.demo && !S.names ? 'Start with Edit names, then paste today’s result.'
    : !all.duels.length ? 'Paste your results each day. Fewest guesses wins.'
    : `${all.duels.length} ${all.duels.length === 1 ? 'duel' : 'duels'} played, ${all.wins.tie} tied. Fewest guesses wins the day.`;
  $('demobar').hidden = !S.demo;
  PLAYERS.forEach(x => { $('me-' + x).checked = (S.demo ? 'a' : S.me) === x; $('me-' + x).disabled = !!S.demo; });
  hero(n, all, days.find(d => d.n === today), today);
  insightsView(n, L.summarise(inRange(days)));
  history(n, days);
  form();
}

function hero(n, all, day, today) {
  const win = day && L.winner(day);
  const html = PLAYERS.map(p => {
    const r = day?.[p], sealed = day?.sealed === p;
    const got = r ? `${L.label(r.guesses)}/6${win === p ? ' wins' : win === 'tie' ? ' tie' : ''}` : sealed ? 'Sealed' : 'Not in yet';
    const art = r ? (r.grid ? tiles(r.grid) : word(r.guesses === 7 ? 'OUCH!' : 'DONE!')) : word(sealed ? 'SHHHH' : 'READY');
    return `<div class="side"><h2>${esc(n[p])}</h2><div class="score">${all.wins[p]}</div><p class="lab">${all.wins[p] === 1 ? 'day won' : 'days won'}</p>
      <p class="got">${got}</p>${art}${r?.note ? `<q>${esc(r.note)}</q>` : ''}${sealed ? `<p style="margin-top:14px">${S.me ? 'Add your score to reveal it' : 'Choose who you are, above, to see your own'}</p>` : ''}</div>`;
  }).join('') + `<p id="when">Today: Wordle ${today.toLocaleString()}, ${esc(L.fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>`;
  if (html === S.heroKey) return;
  const h = $('hero'); S.heroKey = html; h.innerHTML = html;
  const duel = all.wins.a + all.wins.b, share = duel ? 50 + 30 * (all.wins.a - all.wins.b) / Math.max(duel, 6) : 50;
  h.style.setProperty('--split', Math.min(58, Math.max(42, share)) + '%');
  h.classList.remove('fresh'); void h.offsetWidth; h.classList.add('fresh');
}

let leadData = [], leadNames = null;
function insightsView(n, s) {
  const none = !s.duels.length;
  $('empty').hidden = !none; $('charts').hidden = none; $('demo-on').hidden = !!S.demo || S.results.size > 0;
  $('emptytext').textContent = S.results.size || S.demo ? 'No day in this range has both your scores yet. Insights start with the first one.'
    : 'Once you’ve both logged a day, this fills with your lead over time, streaks, best weekdays and more.';
  if (none) return;
  document.querySelectorAll('.legend').forEach(l => { l.innerHTML = PLAYERS.map(p => `<span><i class="key ${p}"></i>${esc(n[p])}</span>`).join(''); });
  leadData = s.lead; leadNames = n; drawLead();
  $('facts').innerHTML = L.insights(s, n).map(f => `<li class="${f.who || ''}"><i></i><div><b>${esc(f.title)}</b><p>${esc(f.body)}</p></div></li>`).join('');
  const max = Math.max(1, ...s.a.dist, ...s.b.dist);
  $('dist').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(g => {
    const bar = p => `<span><i style="width:${78 * s[p].dist[g - 1] / max}%"></i>${s[p].dist[g - 1]}</span>`;
    return `<button class="d" data-g="${g}" aria-pressed="${S.show === 'g' + g}" aria-label="${g === 7 ? 'Missed' : g + ' guesses'}: ${esc(n.a)} ${s.a.dist[g - 1]}, ${esc(n.b)} ${s.b.dist[g - 1]}. Show these days">${bar('a')}<b>${L.label(g)}</b>${bar('b')}</button>`;
  }).join('');
  const wmax = Math.max(...s.week.map(w => w.a + w.b + w.tie));
  $('week').innerHTML = s.week.map((w, i) => { const t = w.a + w.b + w.tie;
    return `<div class="w" data-tip="${esc(`${L.WEEKDAYS[i]}\n${w.a} ${n.a}\n${w.b} ${n.b}\n${w.tie} tied`)}"><span>${L.WEEKDAYS[i]}</span><div>${t ? ['a', 'tie', 'b'].map(k => w[k] ? `<i class="${k}" style="width:${100 * w[k] / wmax}%"></i>` : '').join('') : '<i class="none"></i>'}</div><span>${t ? `${w.a}–${w.b}` : '–'}</span></div>`; }).join('');
  const today = L.todayPuzzle(), pct = v => (v == null ? '–' : Math.round(v * 100) + '%'), dec = v => (v == null ? '–' : v.toFixed(2));
  const run = p => (s[p].last >= today - 1 ? s[p].run : 0);
  const rows = [['Average guesses', p => s[p].avg, dec, -1], ['Solved', p => s[p].solved, pct, 1], ['Solved in 3 or fewer', p => s[p].quick, String, 1],
    ['Longest run of wins', p => s.streak[p], String, 1], ['Days solved in a row, now', run, String, 1], ['Most days solved in a row', p => s[p].best, String, 1],
    ['Coloured tiles on first guess', p => s[p].opening, dec, 1], ['Hard mode days', p => s[p].hard, String, 0]];
  $('tape').innerHTML = `<thead><tr><th>${esc(n.a)}</th><th aria-label="Measure"></th><th>${esc(n.b)}</th></tr></thead><tbody>` + rows.map(([t, f, show, dir]) => {
    const v = { a: f('a'), b: f('b') }, best = dir && v.a != null && v.b != null && show(v.a) !== show(v.b) ? ((v.a - v.b) * dir > 0 ? 'a' : 'b') : '';
    const td = p => `<td class="${best === p ? 'best' : ''}">${show(v[p])}</td>`;
    return `<tr>${td('a')}<th scope="row">${t}</th>${td('b')}</tr>`; }).join('') + '</tbody>';
}

/* Lead chart: one signed line, filled with the colour of whoever is ahead. */
let geo = null, cursor = -1;
function drawLead() {
  const box = $('lead'), W = box.clientWidth, H = box.clientHeight;
  if (!W || !leadData.length) return;
  const d = leadData, m = Math.max(2, ...d.map(x => Math.abs(x.lead))), l = 30, r = W - 14, t = 30, b = H - 48, mid = (t + b) / 2;
  const x = i => l + (r - l) * (i + 1) / d.length, y = v => mid - v * (b - t) / 2 / m;
  let path = `M${l},${mid}`; d.forEach((p, i) => { path += `H${x(i)}V${y(p.lead)}`; });
  const last = d.length - 1, n = leadNames, now = d[last].lead;
  box.setAttribute('aria-label', `Lead over ${d.length} duels. Now ${now ? `${n[now > 0 ? 'a' : 'b']} by ${Math.abs(now)}` : 'level'}. Use left and right arrow keys to step through days.`);
  const tick = v => `<line x1="${l}" x2="${r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${Math.abs(v)}</text>`;
  const area = (p, top, h) => `<clipPath id="clip-${p}"><rect x="0" y="${top}" width="${W}" height="${h}"/></clipPath><g clip-path="url(#clip-${p})"><path d="${path}V${mid}H${l}Z" fill="var(--${p})" opacity=".18"/><path d="${path}" fill="none" stroke="var(--${p})" stroke-width="2.5" stroke-linejoin="round"/></g>`;
  box.innerHTML = `<svg aria-hidden="true">${[m, 0, -m].map(tick).join('')}
    <text class="who" x="${l}" y="16">${esc(n.a)} ahead</text><text class="who" x="${l}" y="${b + 20}">${esc(n.b)} ahead</text>
    ${area('a', 0, mid + 1)}${area('b', mid + 1, H)}
    <line id="hair" y1="${t}" y2="${b}" stroke="var(--ink)" visibility="hidden"/>
    <circle id="dot" r="5" cx="${x(last)}" cy="${y(now)}" fill="var(--${now > 0 ? 'a' : now < 0 ? 'b' : 'tie'})" stroke="var(--alt)" stroke-width="2"/>
    <text x="${l}" y="${H - 6}">${esc(L.fmtDate(d[0].n))}</text>${d.length > 1 ? `<text x="${r}" y="${H - 6}" text-anchor="end">${esc(L.fmtDate(d[last].n))}</text>` : ''}</svg>`;
  geo = { x, y, l, r, last };
}
function pointLead(i) {
  if (!geo) return;
  cursor = Math.max(0, Math.min(geo.last, i));
  const p = leadData[cursor], n = leadNames, x = geo.x(cursor), box = $('lead').getBoundingClientRect(), hair = $('hair');
  hair.setAttribute('x1', x); hair.setAttribute('x2', x); hair.setAttribute('visibility', 'visible');
  $('dot').setAttribute('cx', x); $('dot').setAttribute('cy', geo.y(p.lead));
  tip(`${p.lead ? `${n[p.lead > 0 ? 'a' : 'b']} leads by ${Math.abs(p.lead)}` : 'Level'}\n${L.fmtDate(p.n)}\n${n.a} ${L.label(p.a)}, ${n.b} ${L.label(p.b)}`, box.left + x, box.top + 20);
}
function leaveLead() { tip(); cursor = -1; if (geo && $('hair')) drawLead(); }
function tip(text, x, y) {
  const t = $('tip'); t.hidden = !text; if (!text) return;
  t.textContent = text; const w = t.offsetWidth;
  t.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth ? x - w - 14 : x + 14)) + 'px'; t.style.top = Math.max(8, y) + 'px';
}

const shows = n => [['all', 'All days'], ['a', `${n.a} won`], ['b', `${n.b} won`], ['tie', 'Ties'], ['wait', 'Missing a score'], ...[1, 2, 3, 4, 5, 6, 7].map(g => ['g' + g, g === 7 ? 'Someone missed (X)' : `Someone got ${g}`])];
function history(n, days) {
  const opts = shows(n).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  if ($('show').dataset.k !== opts) { $('show').innerHTML = opts; $('show').dataset.k = opts; }
  $('show').value = S.show;
  const match = d => S.show === 'all' || (S.show === 'wait' ? !L.winner(d) : S.show[0] === 'g' ? PLAYERS.some(p => d[p]?.guesses === +S.show[1]) : L.winner(d) === S.show);
  const list = days.filter(match).reverse();
  $('more').hidden = list.length <= S.limit;
  const focused = document.activeElement?.closest?.('#days details')?.dataset.n;
  $('days').innerHTML = list.slice(0, S.limit).map(d => {
    const w = L.winner(d), res = w === 'tie' ? 'Tie' : w ? `${esc(n[w])} won` : 'Waiting';
    const chip = p => `<span class="n ${w === p ? p : ''}" aria-label="${esc(n[p])}: ${d[p] ? L.label(d[p].guesses) : d.sealed === p ? 'sealed' : 'no score'}">${d[p] ? L.label(d[p].guesses) : d.sealed === p ? '?' : '–'}</span>`;
    const side = p => { const r = d[p]; return `<div><b>${esc(n[p])}</b>${r ? ` ${L.label(r.guesses)}/6${r.hard ? ', hard mode' : ''}${r.grid ? tiles(r.grid) : '<br><small>No tile grid saved</small>'}${r.note ? `<p><q>${esc(r.note)}</q></p>` : ''}${S.demo ? '' : `<div class="tools"><button class="quiet" data-edit="${d.n}-${p}">Edit</button><button class="quiet" data-del="${d.n}-${p}">Delete</button></div>`}`
      : d.sealed === p ? '<br><small>Sealed until you both play</small>' : `<br><small>No score</small>${S.demo ? '' : `<br><button class="quiet" data-edit="${d.n}-${p}">Add it</button>`}`}</div>`; };
    return `<details data-n="${d.n}" ${S.open.has(d.n) ? 'open' : ''}><summary><span>${esc(L.fmtDate(d.n, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}<small>Wordle ${d.n.toLocaleString()}</small></span>${chip('a')}${chip('b')}<span>${res}</span></summary><div class="open">${side('a')}${side('b')}</div></details>`;
  }).join('') || `<p class="none-yet">${days.length ? 'No days match that.' : 'No scores yet. Add the first one above.'}</p>`;
  if (focused) $('days').querySelector(`[data-n="${focused}"] summary`)?.focus({ preventScroll: true });
}

/* ---------- adding scores ---------- */
const whoNow = () => ($('who-b').checked ? 'b' : 'a');
function draft() {
  const text = $('paste').value.trim(), today = L.todayPuzzle(), note = $('note').value.trim(), player = whoNow();
  let list;
  if (text) {
    list = L.parseShares(text);
    if (!list.length) return { error: 'I can’t find a Wordle result in that. It should include a line like “Wordle 1,234 4/6”.' };
    list = [...new Map(list.map(r => [r.puzzle, r])).values()];
  } else if (S.guess) {
    const v = $('day').value; let puzzle = today - +v;
    if (v === 'pick') { if (!$('date').value) return { error: 'Choose the date.' }; puzzle = L.toPuzzle(...$('date').value.split('-').map(Number)); }
    const old = S.results.get(`${puzzle}-${player}`); // correcting hard mode or a note keeps the tile grid
    list = [{ puzzle, guesses: S.guess, hard: $('hard').checked, grid: old?.guesses === S.guess ? old.grid || null : null }];
  } else return { error: '' };
  const bad = list.find(r => r.puzzle > today + 1 || r.puzzle < 0);
  if (bad) return { error: `Wordle ${bad.puzzle.toLocaleString()} hasn’t happened yet. Check the number or date.` };
  const newest = Math.max(...list.map(r => r.puzzle));
  return { list: list.map(r => ({ ...r, player, note: r.puzzle === newest ? note : '', at: Date.now() })) };
}
function form() {
  const d = draft(), n = names();
  document.querySelectorAll('#keys button').forEach(b => b.setAttribute('aria-pressed', !$('paste').value.trim() && +b.value === S.guess));
  $('datebox').hidden = $('day').value !== 'pick'; $('date').max = L.isoDate(L.todayPuzzle());
  const off = !!S.demo || !S.canSave || saving;
  $('save').disabled = off || !d.list;
  $('save').textContent = d.list?.length > 1 ? `Save ${d.list.length} scores` : 'Save score';
  $('rename').disabled = !!S.demo || !S.canSave;
  if (!d.list) return void ($('preview').textContent = S.demo ? 'Leave the sample scores to add your own.' : d.error || 'Paste a result or tap a number.');
  const p = d.list[0].player, swaps = d.list.filter(r => S.results.has(keyOf(r))).length;
  const sealed = swaps && allDays().some(x => x.sealed === p && d.list.some(r => r.puzzle === x.n));
  $('preview').textContent = (d.list.length > 1 ? `${d.list.length} days for ${n[p]}, ${L.fmtDate(Math.min(...d.list.map(r => r.puzzle)))} to ${L.fmtDate(Math.max(...d.list.map(r => r.puzzle)))}.`
    : `${n[p]}: ${L.label(d.list[0].guesses)}/6 on ${L.fmtDate(d.list[0].puzzle)}, Wordle ${d.list[0].puzzle.toLocaleString()}.`) + (sealed ? ' This replaces a score that’s still sealed.' : swaps ? ` Replaces ${swaps === 1 ? 'the score' : swaps + ' scores'} already saved.` : '');
}
let saving = false;
// Applies a list of changes [key, result or null], and offers to undo them.
async function change(list, text, undoable = true) {
  if (saving) return false;
  saving = true; form();
  const before = [];
  try {
    for (const [k, r] of list) { const old = S.results.get(k) || null; await (r ? store.put(r) : store.del(k)); before.push([k, old]); }
    toast(text, undoable ? () => change(before.reverse(), 'Undone', false) : null); return true;
  } catch (e) {
    toast(before.length ? `${before.length} of ${list.length} saved. ${why(e)}` : why(e), before.length ? () => change(before.reverse(), 'Undone', false) : null); return false;
  } finally { saving = false; form(); }
}
function verdict(r) {
  const d = L.toDays(S.results.values()).find(x => x.n === r.puzzle), n = names(), w = d && L.winner(d);
  return !w ? `Saved. Waiting for ${n[other(r.player)]}.` : w === 'tie' ? 'Saved. That day is a tie.' : `Saved. ${n[w]} wins ${r.puzzle === L.todayPuzzle() ? 'today' : 'that day'}.`;
}
let toastTimer;
function toast(text, undo) {
  const t = $('toast'); t.firstElementChild.textContent = text; S.undo = undo || null; $('undo').hidden = !undo; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 8000);
}
function setMe(p) { S.me = p; local.set('duel-me', p); $('who-' + p).checked = true; }
function openNames() {
  const n = S.names || {}; $('name-a').value = typeof n.a === 'string' ? n.a : ''; $('name-b').value = typeof n.b === 'string' ? n.b : ''; $('nameerr').textContent = '';
  if (!$('names').open) $('names').showModal();
}
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Your browser blocked copying.'); } }

/* ---------- events ---------- */
$('keys').insertAdjacentHTML('beforeend', [1, 2, 3, 4, 5, 6, 7].map(g => `<button type="button" value="${g}" aria-label="${g === 7 ? 'X, didn’t get it' : g}">${L.label(g)}</button>`).join(''));
$('keys').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.guess = +b.value; $('paste').value = ''; form(); });
$('form').addEventListener('input', form);
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const d = draft(); if (!d.list || S.demo || !S.canSave) return;
  if (!S.me) setMe(d.list[0].player);
  const last = d.list.at(-1);
  if (await change(d.list.map(r => [keyOf(r), r]), '')) {
    $('paste').value = $('note').value = $('date').value = ''; S.guess = null; $('day').value = '0'; $('hard').checked = false; if (S.me) $('who-' + S.me).checked = true;
    $('toast').firstElementChild.textContent = d.list.length > 1 ? `Saved ${d.list.length} scores.` : verdict(last);
    render();
    if (last.puzzle === L.todayPuzzle()) $('hero').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }
});
$('me').addEventListener('change', e => { setMe(e.target.value); render(); });
$('range').addEventListener('change', e => { S.range = e.target.value; render(); });
$('show').addEventListener('change', e => { S.show = e.target.value; S.limit = 20; render(); });
$('dist').addEventListener('click', e => { const b = e.target.closest('.d'); if (!b) return; const v = 'g' + b.dataset.g, on = S.show !== v; S.show = on ? v : 'all'; S.limit = 20; render(); if (on) $('history').scrollIntoView({ behavior: 'auto' }); });
$('more').addEventListener('click', () => { S.limit += 30; render(); });
$('days').addEventListener('toggle', e => { const n = +e.target.dataset.n; e.target.open ? S.open.add(n) : S.open.delete(n); }, true);
$('days').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const key = b.dataset.edit || b.dataset.del, [n, p] = key.split('-');
  if (b.dataset.del) { if (S.canSave) change([[key, null]], `Deleted ${names()[p]}’s score for ${L.fmtDate(+n)}.`); return; }
  const r = L.clean(S.results.get(key));
  $('who-' + p).checked = true; $('paste').value = ''; S.guess = r?.guesses || null; $('hard').checked = !!r?.hard; $('note').value = r?.note || '';
  $('day').value = 'pick'; $('date').value = L.isoDate(+n); form(); $('log').scrollIntoView(); $('keys').querySelector('button').focus({ preventScroll: true });
});
$('undo').addEventListener('click', () => { const u = S.undo; $('toast').hidden = true; u?.(); });
$('rename').addEventListener('click', openNames);
$('names-cancel').addEventListener('click', () => $('names').close());
$('namesform').addEventListener('submit', async e => {
  e.preventDefault(); const n = { a: $('name-a').value.trim(), b: $('name-b').value.trim() };
  if (!n.a || !n.b) return void ($('nameerr').textContent = 'Both players need a name.');
  if (n.a.toLowerCase() === n.b.toLowerCase()) return void ($('nameerr').textContent = 'Use two different names.');
  try { await store.names(n); $('names').close(); } catch (x) { $('nameerr').textContent = why(x); }
});
$('demo-on').addEventListener('click', () => { S.demo = sampleScores(); S.show = 'all'; render(); scrollTo(0, 0); });
$('demo-off').addEventListener('click', () => { S.demo = null; S.show = 'all'; S.open.clear(); render(); });
$('copy').addEventListener('click', () => { const n = names(), s = L.summarise(allDays()), d = allDays().find(x => x.n === L.todayPuzzle());
  const today = d && L.winner(d) ? `\nWordle ${d.n.toLocaleString()}: ${n.a} ${L.label(d.a.guesses)}/6, ${n.b} ${L.label(d.b.guesses)}/6` : '';
  copy(`Wordle duel\n${n.a} ${s.wins.a} – ${s.wins.b} ${n.b} (${s.wins.tie} tied)${today}`, 'Scoreboard copied.'); });
$('csv').addEventListener('click', () => { const n = names(), q = v => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  copy([['Date', 'Puzzle', n.a, n.b, 'Winner'].map(q).join(','), ...allDays().map(d => { const w = L.winner(d); return [L.isoDate(d.n), d.n, d.a ? L.label(d.a.guesses) : '', d.b ? L.label(d.b.guesses) : '', w === 'tie' ? 'Tie' : w ? n[w] : ''].map(q).join(','); })].join('\n'), 'Every day copied as CSV.'); });
const lead = $('lead');
lead.addEventListener('pointermove', e => { if (!geo) return; const x = e.clientX - lead.getBoundingClientRect().left; pointLead(Math.round((x - geo.l) / (geo.r - geo.l) * leadData.length) - 1); });
lead.addEventListener('pointerleave', leaveLead); lead.addEventListener('blur', leaveLead);
lead.addEventListener('keydown', e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!s || !geo) return; e.preventDefault(); pointLead(cursor < 0 ? geo.last : cursor + s); });
$('week').addEventListener('pointermove', e => { const w = e.target.closest('.w'); w ? tip(w.dataset.tip, e.clientX, e.clientY + 12) : tip(); });
$('week').addEventListener('pointerleave', () => tip());
const leadSize = new ResizeObserver(drawLead); leadSize.observe(lead);
let shownDay = L.todayPuzzle(); // a page left open overnight moves on to the new puzzle
setInterval(() => { if (L.todayPuzzle() !== shownDay) { shownDay = L.todayPuzzle(); render(); } }, 30000);

/* ---------- start, putting back anything half-typed if a new version reloaded the page ---------- */
const FIELDS = ['paste', 'day', 'date', 'note', 'name-a', 'name-b'];
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ f: FIELDS.map(i => $(i).value), hard: $('hard').checked, who: whoNow(), guess: S.guess, range: S.range, show: S.show, naming: $('names').open }));
async function start(d) {
  if (!PLAYERS.includes(S.me)) S.me = null;
  if (S.me) $('who-' + S.me).checked = true;
  if (d?.f) { if (d.naming) openNames(); FIELDS.forEach((i, k) => { $(i).value = d.f[k]; }); $('hard').checked = d.hard; $('who-' + d.who).checked = true; S.guess = d.guess; S.range = d.range; S.show = d.show; const r = document.querySelector(`[name=range][value="${d.range}"]`); if (r) r.checked = true; }
  render();
  if (!window.claude?.use) { store = browserStore(); return render(); }
  const db = await window.claude.use('db');
  if (!db) return status('Sign in to Claude to load your shared scores.');
  store = dbStore(db);
}
hot?.ready ? hot.ready(start) : start(hot?.data);
}
