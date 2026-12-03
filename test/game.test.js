const test = require('node:test');
const assert = require('node:assert/strict');
const {
  checkAnswer,
  getAnswerMode,
  makeCard,
  bingoLines,
  textMatches
} = require('../game');

function round(color, level, track = {}) {
  return {
    color,
    level,
    track: {
      artist: 'ABBA',
      title: 'Dancing Queen',
      year: 1976,
      performerType: 'group',
      ...track
    }
  };
}

test('beginner button categories are checked exactly', () => {
  assert.equal(checkAnswer(round('green', 'beginner'), 'group'), true);
  assert.equal(checkAnswer(round('green', 'beginner'), 'solo'), false);
  assert.equal(checkAnswer(round('pink', 'beginner'), 'before'), true);
  assert.equal(checkAnswer(round('pink', 'beginner'), 'after'), false);
  assert.equal(checkAnswer(round('purple', 'beginner'), '1970'), true);
  assert.equal(checkAnswer(round('purple', 'beginner'), '1980'), false);
});

test('year margins match the approved rules', () => {
  assert.equal(checkAnswer(round('yellow', 'beginner'), '1972'), true);
  assert.equal(checkAnswer(round('yellow', 'beginner'), '1981'), false);
  assert.equal(checkAnswer(round('blue', 'beginner'), '1978'), true);
  assert.equal(checkAnswer(round('blue', 'beginner'), '1979'), false);
  assert.equal(checkAnswer(round('blue', 'expert'), '1979'), true);
});

test('titles and artists accept small spelling mistakes and aliases', () => {
  assert.equal(textMatches('Dancin Queen', 'Dancing Queen'), true);
  assert.equal(checkAnswer(round('green', 'expert'), 'Dancin Queen'), true);
  assert.equal(checkAnswer(round('yellow', 'expert', { artistAliases: 'ABBA|A B B A' }), 'A B B A'), true);
  assert.equal(checkAnswer(round('yellow', 'expert'), 'Queen'), false);
});

test('answer controls are button based for green, pink and purple', () => {
  assert.equal(getAnswerMode(round('green', 'beginner')), 'groupSolo');
  assert.equal(getAnswerMode(round('pink', 'beginner')), 'beforeAfter');
  assert.equal(getAnswerMode(round('purple', 'expert')), 'decade');
});

test('each card has 25 cells, five of each original color', () => {
  const card = makeCard('Arjan');
  assert.equal(card.length, 25);
  const counts = Object.groupBy ? Object.groupBy(card, (cell) => cell.color) : card.reduce((acc, cell) => ((acc[cell.color] ||= []).push(cell), acc), {});
  for (const color of ['green', 'pink', 'yellow', 'purple', 'blue']) assert.equal(counts[color].length, 5);
  assert.deepEqual(makeCard('Arjan'), card);
});

test('bingo detection supports rows, columns and diagonals', () => {
  const card = makeCard('test');
  card.filter((cell) => cell.id.startsWith('2-')).forEach((cell) => { cell.marked = true; });
  assert.equal(bingoLines(card).length, 1);
});
