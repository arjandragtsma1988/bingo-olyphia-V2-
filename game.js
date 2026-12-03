const COLORS = ['green', 'pink', 'yellow', 'purple', 'blue'];

const COLOR_META = {
  green: { label: 'Groen', hex: '#21a447' },
  pink: { label: 'Roze', hex: '#ed5aa5' },
  yellow: { label: 'Geel', hex: '#ffd23f' },
  purple: { label: 'Paars', hex: '#7f4ab8' },
  blue: { label: 'Blauw', hex: '#269fd1' }
};

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' en ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function levenshtein(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  const row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= y.length; j += 1) {
      const old = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (x[i - 1] === y[j - 1] ? 0 : 1)
      );
      prev = old;
    }
  }
  return row[y.length];
}

function textMatches(answer, expected) {
  const given = normalize(answer);
  if (!given) return false;
  const choices = String(expected ?? '')
    .split('|')
    .map(normalize)
    .filter(Boolean);
  return choices.some((choice) => {
    if (given === choice) return true;
    if (given.length >= 5 && (given.includes(choice) || choice.includes(given))) return true;
    const allowance = choice.length >= 12 ? 2 : choice.length >= 6 ? 1 : 0;
    return levenshtein(given, choice) <= allowance;
  });
}

function decadeOf(year) {
  const numeric = Number(year);
  return Number.isFinite(numeric) ? Math.floor(numeric / 10) * 10 : null;
}

function getQuestion(round) {
  const { color, level } = round;
  const questions = {
    green: {
      beginner: 'Hoor je een groep of een soloartiest?',
      expert: 'Wat is de titel van dit nummer?'
    },
    pink: {
      beginner: 'Is dit nummer van vóór of na 2000?',
      expert: 'Uit welk exact jaar komt dit nummer?'
    },
    yellow: {
      beginner: 'Uit welk jaar komt dit nummer? (± 4 jaar)',
      expert: 'Wie is de artiest of groep?'
    },
    purple: {
      beginner: 'Uit welk decennium komt dit nummer?',
      expert: 'Uit welk decennium komt dit nummer?'
    },
    blue: {
      beginner: 'Uit welk jaar komt dit nummer? (± 2 jaar)',
      expert: 'Uit welk jaar komt dit nummer? (± 3 jaar)'
    }
  };
  return questions[color]?.[level] || 'Geef je antwoord';
}

function getAnswerMode(round) {
  if (round.color === 'green' && round.level === 'beginner') return 'groupSolo';
  if (round.color === 'pink' && round.level === 'beginner') return 'beforeAfter';
  if (round.color === 'purple') return 'decade';
  if (
    (round.color === 'pink' && round.level === 'expert') ||
    round.color === 'yellow' && round.level === 'beginner' ||
    round.color === 'blue'
  ) return 'year';
  return 'text';
}

function checkAnswer(round, answer) {
  const year = Number(round.track.year);
  const numericAnswer = Number.parseInt(answer, 10);
  if (round.color === 'green' && round.level === 'beginner') {
    return normalize(answer) === normalize(round.track.performerType);
  }
  if (round.color === 'green' && round.level === 'expert') {
    return textMatches(answer, round.track.titleAliases || round.track.title);
  }
  if (round.color === 'pink' && round.level === 'beginner') {
    const expected = year < 2000 ? 'before' : 'after';
    return normalize(answer) === expected;
  }
  if (round.color === 'pink' && round.level === 'expert') {
    return numericAnswer === year;
  }
  if (round.color === 'yellow' && round.level === 'beginner') {
    return Number.isFinite(numericAnswer) && Math.abs(numericAnswer - year) <= 4;
  }
  if (round.color === 'yellow' && round.level === 'expert') {
    return textMatches(answer, round.track.artistAliases || round.track.artist);
  }
  if (round.color === 'purple') {
    return numericAnswer === decadeOf(year);
  }
  if (round.color === 'blue') {
    const margin = round.level === 'expert' ? 3 : 2;
    return Number.isFinite(numericAnswer) && Math.abs(numericAnswer - year) <= margin;
  }
  return false;
}

function getCorrectAnswer(round) {
  const { track, color, level } = round;
  if (color === 'green' && level === 'beginner') {
    return normalize(track.performerType) === 'group' ? 'Groep' : 'Soloartiest';
  }
  if (color === 'green') return track.title;
  if (color === 'pink' && level === 'beginner') return Number(track.year) < 2000 ? 'Vóór 2000' : 'Na 2000';
  if (color === 'yellow' && level === 'expert') return track.artist;
  if (color === 'purple') return `${decadeOf(track.year)}–${decadeOf(track.year) + 9}`;
  return String(track.year);
}

function makeCard(seed = '') {
  let state = [...String(seed)].reduce((sum, char) => ((sum * 31) + char.charCodeAt(0)) >>> 0, 2166136261);
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const cells = [];
  for (let row = 0; row < 5; row += 1) {
    const rowColors = [...COLORS];
    for (let i = rowColors.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [rowColors[i], rowColors[j]] = [rowColors[j], rowColors[i]];
    }
    rowColors.forEach((color, col) => cells.push({ id: `${row}-${col}`, color, marked: false }));
  }
  return cells;
}

function bingoLines(cells) {
  const marked = new Set(cells.filter((cell) => cell.marked).map((cell) => cell.id));
  const lines = [];
  for (let i = 0; i < 5; i += 1) {
    lines.push(Array.from({ length: 5 }, (_, col) => `${i}-${col}`));
    lines.push(Array.from({ length: 5 }, (_, row) => `${row}-${i}`));
  }
  lines.push(Array.from({ length: 5 }, (_, i) => `${i}-${i}`));
  lines.push(Array.from({ length: 5 }, (_, i) => `${i}-${4 - i}`));
  return lines.filter((line) => line.every((id) => marked.has(id)));
}

function safePlayer(player, game) {
  const submitted = game.answers.get(player.id);
  return {
    id: player.id,
    name: player.name,
    card: player.card,
    joinedAt: player.joinedAt,
    hasSubmitted: submitted !== undefined,
    lastResult: player.lastResult ?? null,
    canMark: game.phase === 'mark' && player.earnedRoundId === game.round?.id && !player.markedRoundId,
    bingo: bingoLines(player.card).length > 0
  };
}

function publicState(game) {
  const answerRows = [...game.answers.values()];
  const correct = answerRows.filter((item) => item.correct).length;
  const wrong = answerRows.length - correct;
  const wrongAnswers = {};
  answerRows.filter((item) => !item.correct).forEach((item) => {
    const key = String(item.displayAnswer || 'Geen antwoord').trim() || 'Geen antwoord';
    wrongAnswers[key] = (wrongAnswers[key] || 0) + 1;
  });
  return {
    phase: game.phase,
    phaseEndsAt: game.phaseEndsAt,
    round: game.round ? {
      id: game.round.id,
      number: game.round.number,
      color: game.round.color,
      colorMeta: COLOR_META[game.round.color],
      level: game.round.level,
      question: getQuestion(game.round),
      answerMode: getAnswerMode(game.round),
      correctAnswer: game.phase === 'answer' ? null : getCorrectAnswer(game.round),
      track: game.phase === 'answer' ? null : {
        artist: game.round.track.artist,
        title: game.round.track.title,
        year: game.round.track.year,
        image: game.round.track.image || ''
      }
    } : null,
    counts: {
      players: game.players.size,
      answered: answerRows.length,
      correct,
      wrong,
      missing: Math.max(0, game.players.size - answerRows.length)
    },
    wrongAnswers: Object.entries(wrongAnswers)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([answer, count]) => ({ answer, count })),
    winners: game.winners.slice(-5)
  };
}

module.exports = {
  COLORS,
  COLOR_META,
  normalize,
  textMatches,
  decadeOf,
  getQuestion,
  getAnswerMode,
  checkAnswer,
  getCorrectAnswer,
  makeCard,
  bingoLines,
  safePlayer,
  publicState
};
