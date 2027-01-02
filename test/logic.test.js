const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../logic.js');
const r = (puzzle, player, guesses, x = {}) => ({ puzzle, player, guesses, ...x });

test('puzzle numbers match known dates', () => {
  assert.equal(L.toPuzzle(2021, 6, 19), 0);
  assert.equal(L.toPuzzle(2024, 1, 1), 926);
  assert.equal(L.isoDate(926), '2024-01-01');
  assert.equal(L.weekday(926), 0);
  assert.equal(L.todayPuzzle(new Date(2024, 0, 1, 23, 59)), 926);
});

test('parses shares: separators, hard mode, misses, contrast tiles', () => {
  const [a, b, c] = L.parseShares(`Ana: Wordle 1,234 3/6*\n\n⬛🟨⬛⬛🟩\n⬜⬜🟨🟩🟩\n🟩🟩🟩🟩🟩\nha!\nWordle 1.235 X/6\n${'⬛⬛⬛⬛🟦\n'.repeat(6)}Wordle 926 2/6`);
  assert.deepEqual(a, { puzzle: 1234, guesses: 3, hard: true, grid: ['01002', '00122', '22222'] });
  assert.equal(b.puzzle, 1235); assert.equal(b.guesses, 7); assert.equal(b.grid.length, 6);
  assert.deepEqual(c, { puzzle: 926, guesses: 2, hard: false, grid: null });
});

test('ignores junk and drops a grid that disagrees with its score', () => {
  assert.deepEqual(L.parseShares('I got it in 4/6'), []);
  assert.equal(L.parseShares('Wordle 10 4/6\n🟩🟩🟩🟩🟩')[0].grid, null);
  assert.equal(L.parseShares('Wordle 10 7/6').length, 0);
});

const AB = ['a', 'b'], ABC = ['a', 'b', 'c'];
const sum = (list, ids) => L.summarise(L.toDays(list, ids), ids);

test('six points for one attempt down to none for a miss; fewest guesses wins the day', () => {
  const s = sum([r(1, 'a', 3), r(1, 'b', 4), r(2, 'a', 7), r(2, 'b', 6), r(3, 'a', 4), r(3, 'b', 4), r(4, 'a', 1)], AB);
  assert.equal(s.p.a.points, 4 + 0 + 3 + 6); assert.equal(s.p.b.points, 3 + 1 + 3);
  assert.equal(s.p.a.got, 3); assert.equal(s.p.b.got, 3);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(L.pointsFor), [6, 5, 4, 3, 2, 1, 0]);
  assert.equal(s.p.a.wins, 1); assert.equal(s.p.b.wins, 1); assert.equal(s.ties, 1);
  assert.equal(s.duels.length, 3);
  assert.deepEqual(s.race.map(x => x.a.points), [4, 4, 7, 13]);
});

test('daily places share equal scores', () => {
  const [d] = L.toDays([r(1, 'a', 4), r(1, 'b', 3), r(1, 'c', 4), r(1, 'd', 7)], ['a', 'b', 'c', 'd']);
  assert.deepEqual(L.places(d), { a: 2, b: 1, c: 2, d: 4 });
  assert.equal(L.winner(d), 'b');
  assert.equal(L.winner(L.toDays([r(1, 'a', 3), r(1, 'b', 3), r(1, 'c', 5)], ABC)[0]), 'tie');
});

test('rankings by points, attempts and wins', () => {
  const s = sum([1, 2, 3, 4].flatMap(n => [r(n, 'a', 5), r(n, 'b', n === 1 ? 7 : 3)]).concat(r(4, 'c', 2)), ABC);
  assert.deepEqual(L.ranking(s, 'points').map(x => x.id), ['b', 'a', 'c']);
  const avg = L.ranking(s, 'avg'); // c has the best average but too few days
  assert.deepEqual(avg, [{ id: 'b', rank: 1 }, { id: 'a', rank: 2 }, { id: 'c', rank: null }]);
  assert.deepEqual(L.ranking(s, 'wins').map(x => x.id), ['b', 'c', 'a']);
  assert.deepEqual(L.ranking(sum([r(1, 'a', 3), r(1, 'b', 3)], AB), 'points').map(x => x.rank), [1, 1]);
});

test('win runs survive ties; solve streaks need consecutive days', () => {
  const s = sum([r(1, 'a', 2), r(1, 'b', 4), r(2, 'a', 4), r(2, 'b', 4), r(3, 'a', 3), r(3, 'b', 7), r(5, 'a', 3), r(5, 'b', 2)], AB);
  assert.equal(s.p.a.streak, 2);
  assert.deepEqual(s.cur, { who: 'b', len: 1 });
  assert.equal(s.p.a.best, 3); assert.equal(s.p.a.run, 1);
});

test("today's word and other scores are sealed until yours is in", () => {
  const words = [{ puzzle: 10, word: 'crane' }, { puzzle: 9, word: 'slate' }];
  const days = L.toDays([r(9, 'b', 3), r(10, 'b', 2), r(10, 'c', 4)], ABC, words);
  const mine = L.seal(days, 'a', 10, ABC);
  assert.deepEqual(mine[1].r, {}); assert.deepEqual(mine[1].sealed, ['b', 'c']);
  assert.equal(mine[1].word, null); assert.equal(mine[1].wordSealed, true);
  assert.equal(mine[0].word.word, 'SLATE'); assert.equal(mine[0].r.b.guesses, 3);
  assert.equal(L.seal(days, 'b', 10, ABC)[1].word.word, 'CRANE');
  assert.equal(L.seal(days, null, 10, ['b', 'c'])[1].r.b.guesses, 2);
});

test('insights run for one, two and many players', () => {
  const n = Object.fromEntries(L.IDS.map(x => [x, x.toUpperCase()]));
  for (const ids of [['a'], AB, L.IDS]) {
    const s = sum(Array.from({ length: 30 }, (_, k) => ids.map((id, i) => r(k, id, 2 + (k * (i + 2)) % 6))).flat(), ids);
    for (const f of L.insights(s, n)) assert.doesNotMatch(f.title + f.body, /undefined|NaN/);
  }
});

test('words and tags are tidied; malformed data is dropped', () => {
  assert.equal(L.asWord(' crane '), 'CRANE'); assert.equal(L.asWord('cranes'), null);
  assert.deepEqual(L.parseTags('Nasty, nasty,  double  letter ,,'), ['Nasty', 'double letter']);
  assert.equal(L.cleanWord({ puzzle: 1, word: '<b>ab' }), null);
  assert.deepEqual(L.cleanWord({ puzzle: 1, word: 'slate', tags: 'x', star: 1 }), { puzzle: 1, word: 'SLATE', star: false, note: '', tags: [] });
  assert.equal(L.toDays([null, r(1, 'z', 3), r(1, 'a', 9), r('1', 'a', 3), r(1, 'a', '<b>')], ABC).length, 0);
});

test('months: champions, unfinished months and titles', () => {
  const at = (m, d) => L.toPuzzle(2027, m, d), today = at(2, 10);
  const days = L.toDays([r(at(1, 1), 'a', 3), r(at(1, 1), 'b', 4), r(at(1, 31), 'a', 3), r(at(2, 1), 'b', 2), r(L.toPuzzle(2026, 12, 31), 'b', 1)], AB);
  const m = L.months(days, AB, 2027, today);
  assert.deepEqual(m.map(x => [x.m, x.top, x.done]), [[0, ['a'], true], [1, ['b'], false]]);
  assert.deepEqual(L.titles(m, AB), { a: 1, b: 0 });
  assert.equal(L.inYear(days, 2026).length, 1);
  assert.equal(L.monthDays(2028, 1), 29);
});

test('year pace needs a week and only covers the current year', () => {
  const at = d => L.toPuzzle(2027, 1, d), ten = L.toDays(Array.from({ length: 10 }, (_, i) => [r(at(i + 1), 'a', 3), r(at(i + 1), 'b', i % 2 ? 7 : 4)]).flat(), AB);
  assert.deepEqual(L.pace(ten, AB, 2027, at(10)), { a: 4 * 365, b: 548 });
  assert.equal(L.pace(ten.slice(0, 3), AB, 2027, at(3)), null);
  assert.equal(L.pace(ten, AB, 2026, at(10)), null);
});

test('badges: earned, counted and in progress', () => {
  const s0 = L.toPuzzle(2027, 2, 1); // a Monday; February 2027 is exactly four weeks
  const list = Array.from({ length: 28 }, (_, i) => r(s0 + i, 'a', i ? 3 : 1)).concat(Array.from({ length: 6 }, (_, i) => r(s0 + i, 'b', 6)));
  const b = Object.fromEntries(L.badges(L.toDays(list, AB), AB).map(x => [x.id, x.by]));
  assert.equal(b.ace.a.earned, true); assert.equal(b.ace.b.earned, false);
  assert.equal(b.week.a.times, 4); assert.deepEqual([b.week.b.value, b.week.b.earned], [6, false]);
  assert.equal(b.month.a.earned, true); assert.deepEqual([b.month.b.value, b.month.b.goal], [6, 28]);
  assert.equal(b.hat.a.earned, true); assert.equal(b.big.a.value, 5); assert.equal(b.six.b.earned, true);
  assert.deepEqual([b.fifty.a.value, b.fifty.a.earned], [28, false]); // counts words solved, not points
  for (const x of L.badges([], ABC)) for (const p of ABC) assert.equal(x.by[p].earned, false);
});

test('letters are counted from saved answers', () => {
  const c = L.letterCounts(L.toDays([], AB, [{ puzzle: 1, word: 'otter' }, { puzzle: 2, word: 'slate' }]));
  assert.equal(c.T, 3); assert.equal(c.Z, 0);
});

test('guesses are coloured as Wordle does, including repeats', () => {
  assert.equal(L.scoreGuess('CRANE', 'CRANE'), '22222');
  assert.equal(L.scoreGuess('SPEED', 'ABIDE'), '00101');
  assert.equal(L.scoreGuess('ALLOY', 'LLAMA'), '12100');
  assert.equal(L.scoreGuess('OTTER', 'TROUT'), '11101');
});

test('typed words are checked and fill in the gaps', () => {
  const c = x => L.checkWords({ grid: null, answer: null, ...x });
  assert.deepEqual(c({ words: ['CRANE', 'SLATE'], guesses: 2 }), { answer: 'SLATE', grid: ['00202', '22222'] });
  assert.deepEqual(c({ words: ['CRANE'], guesses: 4 }), { answer: null, grid: null });
  assert.match(c({ words: ['CRAN'], guesses: 4 }).error, /five letters/);
  assert.match(c({ words: ['CRANE', 'SLATE'], guesses: 1 }).error, /2 words for 1/);
  assert.match(c({ words: ['CRANE', 'SLATE'], guesses: 2, answer: 'PLATE' }).error, /should be the answer/);
  assert.match(c({ words: ['SLATE'], guesses: 3, answer: 'SLATE' }).error, /earlier/);
  assert.match(c({ words: ['CRANE'], guesses: 2, answer: 'SLATE', grid: ['00000', '22222'] }).error, /row 1/);
  assert.equal(c({ words: ['A', 'B', 'C', 'D', 'E', 'F'].map(x => x.repeat(5)), guesses: 7, answer: 'SLATE' }).grid.length, 6);
});

test('openers, tile tales and answer patterns', () => {
  const day = (n, g, words, w) => [r(n, 'a', g, { words, grid: words.map(x => L.scoreGuess(x, w)) })];
  const days = L.toDays([...day(1, 3, ['CRANE', 'PLATE', 'SLATE'], 'SLATE'), ...day(2, 2, ['CRANE', 'MOIST'], 'MOIST'), ...day(3, 3, ['STARE', 'CLOCK', 'MUMMY'], 'MUMMY')], AB,
    [{ puzzle: 1, word: 'SLATE' }, { puzzle: 2, word: 'MOIST' }, { puzzle: 3, word: 'MUMMY' }]);
  assert.deepEqual(L.openers(days, 'a')[0], { word: 'CRANE', n: 2, avg: 2.5, tiles: 1 });
  const t = L.tileTales(days, 'a');
  assert.equal(t.near, 1); assert.equal(t.blank, 2); assert.equal(t.saved, 2); assert.equal(t.ghosts, 0);
  const p = L.patterns(days);
  assert.equal(p.n, 3); assert.equal(p.easy.w, 'MOIST'); assert.deepEqual(p.lost, []);
  assert.equal(L.patterns([]).hard, null);
  assert.deepEqual(L.clean(r(1, 'a', 2, { words: ['crane', 'SLATE'] })).words, ['CRANE', 'SLATE']);
  assert.equal(L.clean(r(1, 'a', 2, { words: ['<b>'] })).words, null);
});

test('scores survive a trip through a link', () => {
  const x = { name: 'Zoë', puzzle: 2023, guesses: 3, hard: true, grid: ['00202', '02222', '22222'], words: ['CRANE', 'PLATE', 'SLATE'], answer: 'SLATE', note: 'ha 😀 <b>' };
  const code = L.encodeScore(x);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(L.decodeScore(code), x);
  assert.deepEqual(L.findLinks(`hi https://x.io/#s=${code}\nbye #s=zzz`), [x, null]);
  const bare = L.decodeScore(L.encodeScore({ name: 'B', puzzle: 5, guesses: 7 }));
  assert.deepEqual([bare.grid, bare.words, bare.answer, bare.guesses], [null, null, null, 7]);
});

test('unsound links are refused', () => {
  const bad = x => assert.equal(L.decodeScore(L.encodeScore({ name: 'B', puzzle: 5, guesses: 3, ...x })), null);
  bad({ guesses: 9 }); bad({ puzzle: -1 }); bad({ puzzle: '5' }); bad({ name: 5 }); bad({ grid: ['22222'] }); bad({ grid: ['00000', '00000', '00000'] });
  bad({ words: ['CRANE', 'SLATE', 'PLATE'], answer: 'SLATE' }); bad({ answer: '<img>' });
  for (const c of ['', 'AAAA', 'bnVsbA', 'W10']) assert.equal(L.decodeScore(c), null);
});

test('reads the exact text the Wordle site shares, including the archive and high contrast', () => {
  const [x] = L.parseShares('Archive January 1, 2027\nWordle 2,022 2/6*\n\n⬜🟦⬜⬜🟧\n🟧🟧🟧🟧🟧');
  assert.deepEqual(x, { puzzle: 2022, guesses: 2, hard: true, grid: ['01002', '22222'] });
});

test('a real shared result', () => {
  const [x] = L.parseShares('Wordle 2,022 5/6\n\n⬛🟨⬛⬛⬛\n🟨⬛🟨⬛⬛\n⬛🟨🟩🟨⬛\n⬛⬛🟩🟩🟩\n🟩🟩🟩🟩🟩');
  assert.deepEqual(x, { puzzle: 2022, guesses: 5, hard: false, grid: ['01000', '10100', '01210', '00222', '22222'] });
  assert.equal(L.isoDate(x.puzzle), '2027-01-01'); assert.equal(L.pointsFor(x.guesses), 2);
});

test('season finale tells the story of one year', () => {
  const at = (m, d) => L.toPuzzle(2027, m, d), list = [];
  for (let i = 1; i <= 8; i++) list.push(r(at(1, i), 'a', 3), r(at(1, i), 'b', i === 4 ? 7 : 4));
  list.push(r(at(2, 1), 'a', 6, { note: 'Too easy' }), r(at(2, 1), 'b', 2, { note: 'Watch this' }), r(L.toPuzzle(2026, 12, 31), 'b', 1));
  const words = [1, 2, 3, 4].map((d, i) => ({ puzzle: at(1, d), word: ['CRANE', 'SLATE', 'MOIST', 'NINNY'][i] })), days = L.toDays(list, AB, words);
  const f = L.finale(days, AB, 2027, at(2, 1));
  assert.deepEqual(f.lead, ['a']); assert.equal(f.s.p.a.points, 8 * 4 + 1); assert.equal(f.margin, 33 - (7 * 3 + 5)); assert.equal(f.done, false);
  assert.deepEqual(f.run, { len: 8, who: ['a'] }); assert.equal(f.solved, 17); assert.equal(f.attempts, 24 + 28 + 6 + 8);
  assert.equal(f.hard.w, 'NINNY'); assert.equal(f.shot.r.player, 'b'); assert.equal(f.shot.r.guesses, 2); // last year's 1 is not this season's
  assert.equal(f.flop.r.note, 'Too easy'); assert.equal(f.boast.r.note, 'Watch this');
  assert.equal(L.finale(days, AB, 2026, at(2, 1)), null);
  assert.equal(L.finale(days, AB, 2027, at(12, 31)).done, false); assert.equal(L.finale(days, AB, 2027, at(12, 31) + 1).done, true);
  const end = [...list, r(at(12, 31), 'a', 3), r(at(12, 31), 'b', 3)];
  assert.equal(L.finale(L.toDays(end, AB), AB, 2027, at(12, 31)).done, true);
});
