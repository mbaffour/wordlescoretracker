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

test('fewest guesses wins, equal ties, unpaired days do not count', () => {
  const s = L.summarise(L.toDays([r(1, 'a', 3), r(1, 'b', 4), r(2, 'a', 7), r(2, 'b', 6), r(3, 'a', 4), r(3, 'b', 4), r(4, 'a', 1)]));
  assert.deepEqual(s.wins, { a: 1, b: 1, tie: 1 });
  assert.deepEqual(s.lead.map(x => x.lead), [1, 0, 0]);
  assert.equal(s.a.played, 4);
});

test('win runs survive ties; solve streaks need consecutive days', () => {
  const s = L.summarise(L.toDays([r(1, 'a', 2), r(1, 'b', 4), r(2, 'a', 4), r(2, 'b', 4), r(3, 'a', 3), r(3, 'b', 7), r(5, 'a', 3), r(5, 'b', 2)]));
  assert.equal(s.streak.a, 2);
  assert.deepEqual(s.cur, { who: 'b', len: 1 });
  assert.equal(s.a.best, 3); assert.equal(s.a.run, 1);
});

test("today's rival score is sealed until yours is in", () => {
  const days = L.toDays([r(9, 'b', 3), r(10, 'b', 2)]);
  const mine = L.seal(days, 'a', 10);
  assert.equal(mine[1].b, null); assert.equal(mine[1].sealed, 'b'); assert.equal(mine[0].b.guesses, 3);
  assert.equal(L.seal(days, 'b', 10)[1].b.guesses, 2);
  assert.equal(L.seal(L.toDays([r(10, 'a', 5), r(10, 'b', 2)]), 'a', 10)[0].b.guesses, 2);
});

test('malformed stored data is dropped', () => {
  assert.equal(L.toDays([null, r(1, 'c', 3), r(1, 'a', 9), r('1', 'a', 3), r(1, 'a', '<b>')]).length, 0);
});
