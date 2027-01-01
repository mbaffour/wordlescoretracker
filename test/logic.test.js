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

test('one point per solve, none for a miss; fewest guesses wins the day', () => {
  const s = sum([r(1, 'a', 3), r(1, 'b', 4), r(2, 'a', 7), r(2, 'b', 6), r(3, 'a', 4), r(3, 'b', 4), r(4, 'a', 1)], AB);
  assert.equal(s.p.a.points, 3); assert.equal(s.p.b.points, 3);
  assert.equal(s.p.a.wins, 1); assert.equal(s.p.b.wins, 1); assert.equal(s.ties, 1);
  assert.equal(s.duels.length, 3);
  assert.deepEqual(s.race.map(x => x.a.points), [1, 1, 2, 3]);
});

test('daily places share equal scores', () => {
  const [d] = L.toDays([r(1, 'a', 4), r(1, 'b', 3), r(1, 'c', 4), r(1, 'd', 7)], ['a', 'b', 'c', 'd']);
  assert.deepEqual(L.places(d), { a: 2, b: 1, c: 2, d: 4 });
  assert.equal(L.winner(d), 'b');
  assert.equal(L.winner(L.toDays([r(1, 'a', 3), r(1, 'b', 3), r(1, 'c', 5)], ABC)[0]), 'tie');
});

test('rankings by points, attempts and wins', () => {
  const s = sum([1, 2, 3, 4].flatMap(n => [r(n, 'a', 5), r(n, 'b', n === 1 ? 7 : 3)]).concat(r(4, 'c', 2)), ABC);
  assert.deepEqual(L.ranking(s, 'points').map(x => x.id), ['a', 'b', 'c']);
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
