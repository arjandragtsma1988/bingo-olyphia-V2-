const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const {
  COLORS,
  checkAnswer,
  makeCard,
  bingoLines,
  safePlayer,
  publicState
} = require('./game');

const PORT = Number(process.env.PORT || 3000);
const HOST_PIN = String(process.env.HOST_PIN || 'test-olyphia');
const ANSWER_SECONDS = Math.max(5, Number(process.env.ANSWER_SECONDS || 30));
const RESULT_SECONDS = Math.max(2, Number(process.env.RESULT_SECONDS || 7));
const MARK_SECONDS = Math.max(5, Number(process.env.MARK_SECONDS || 30));

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingTimeout: 20000, pingInterval: 10000 });

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '10m' : 0
}));
app.get('/health', (_req, res) => res.json({ ok: true, phase: game.phase, players: game.players.size }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const game = {
  phase: 'idle',
  phaseEndsAt: null,
  round: null,
  roundNumber: 0,
  players: new Map(),
  answers: new Map(),
  winners: [],
  timer: null
};

function cleanText(value, max = 120) {
  return String(value ?? '').trim().slice(0, max);
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function validateTrack(input) {
  const year = Number.parseInt(input?.year, 10);
  const artist = cleanText(input?.artist);
  const title = cleanText(input?.title);
  if (!artist || !title || !Number.isFinite(year) || year < 1900 || year > 2100) {
    throw new Error('Vul artiest, titel en een geldig jaar in.');
  }
  return {
    artist,
    title,
    year,
    performerType: input?.performerType === 'group' ? 'group' : 'solo',
    artistAliases: cleanText(input?.artistAliases, 300),
    titleAliases: cleanText(input?.titleAliases, 300),
    image: /^https:\/\//.test(String(input?.image || '')) ? cleanText(input.image, 500) : ''
  };
}

function clearPhaseTimer() {
  if (game.timer) clearTimeout(game.timer);
  game.timer = null;
}

function emitState() {
  io.emit('game:state', publicState(game));
  for (const player of game.players.values()) {
    const socket = io.sockets.sockets.get(player.socketId);
    if (socket) socket.emit('player:state', safePlayer(player, game));
  }
}

function schedulePhase(seconds, next) {
  clearPhaseTimer();
  game.phaseEndsAt = Date.now() + seconds * 1000;
  game.timer = setTimeout(next, seconds * 1000 + 100);
}

function finishAnswerPhase() {
  if (game.phase !== 'answer' || !game.round) return;
  for (const player of game.players.values()) {
    const row = game.answers.get(player.id);
    player.lastResult = row ? row.correct : false;
    if (row?.correct) player.earnedRoundId = game.round.id;
  }
  game.phase = 'result';
  schedulePhase(RESULT_SECONDS, beginMarkPhase);
  emitState();
}

function beginMarkPhase() {
  if (!game.round || game.phase !== 'result') return;
  game.phase = 'mark';
  schedulePhase(MARK_SECONDS, finishRound);
  emitState();
}

function finishRound() {
  if (!game.round) return;
  for (const player of game.players.values()) {
    if (player.earnedRoundId === game.round.id && player.markedRoundId !== game.round.id) {
      player.earnedRoundId = null;
    }
    player.lastResult = null;
  }
  game.phase = 'idle';
  game.phaseEndsAt = null;
  clearPhaseTimer();
  emitState();
}

function hostAuthorized(socket) {
  return socket.data.isHost === true;
}

io.on('connection', (socket) => {
  socket.emit('game:state', publicState(game));

  socket.on('host:login', (pin, reply = () => {}) => {
    if (String(pin || '') !== HOST_PIN) return reply({ ok: false, message: 'Onjuiste quizmastercode.' });
    socket.data.isHost = true;
    socket.join('hosts');
    reply({ ok: true, durations: { answer: ANSWER_SECONDS, result: RESULT_SECONDS, mark: MARK_SECONDS } });
  });

  socket.on('player:join', (payload, reply = () => {}) => {
    const name = cleanText(payload?.name, 32);
    if (name.length < 2) return reply({ ok: false, message: 'Vul een naam van minimaal 2 tekens in.' });
    let id = cleanText(payload?.playerId, 80);
    let player = id ? game.players.get(id) : null;
    if (!player) {
      id = newId('player');
      player = {
        id,
        name,
        card: makeCard(`${id}:${name}`),
        socketId: socket.id,
        joinedAt: Date.now(),
        lastResult: null,
        earnedRoundId: null,
        markedRoundId: null
      };
      game.players.set(id, player);
    } else {
      player.name = name;
      player.socketId = socket.id;
    }
    socket.data.playerId = id;
    socket.join(`player:${id}`);
    reply({ ok: true, playerId: id, player: safePlayer(player, game) });
    emitState();
  });

  socket.on('player:answer', (payload, reply = () => {}) => {
    const player = game.players.get(socket.data.playerId);
    if (!player) return reply({ ok: false, message: 'Meld je eerst opnieuw aan.' });
    if (game.phase !== 'answer' || !game.round || Date.now() >= game.phaseEndsAt) {
      return reply({ ok: false, message: 'De antwoordtijd is voorbij.' });
    }
    if (game.answers.has(player.id)) return reply({ ok: false, message: 'Je antwoord is al ontvangen.' });
    const answer = cleanText(payload?.answer, 120);
    if (!answer) return reply({ ok: false, message: 'Kies of vul eerst een antwoord in.' });
    const correct = checkAnswer(game.round, answer);
    game.answers.set(player.id, { playerId: player.id, answer, displayAnswer: cleanText(payload?.displayAnswer || answer), correct });
    reply({ ok: true });
    emitState();
  });

  socket.on('player:mark', (payload, reply = () => {}) => {
    const player = game.players.get(socket.data.playerId);
    if (!player || !game.round) return reply({ ok: false, message: 'Speler of ronde niet gevonden.' });
    if (game.phase !== 'mark' || Date.now() >= game.phaseEndsAt) return reply({ ok: false, message: 'De aankruistijd is voorbij.' });
    if (player.earnedRoundId !== game.round.id) return reply({ ok: false, message: 'Je hebt deze ronde geen vakje verdiend.' });
    if (player.markedRoundId === game.round.id) return reply({ ok: false, message: 'Je hebt deze ronde al een vakje gekozen.' });
    const cell = player.card.find((item) => item.id === payload?.cellId);
    if (!cell || cell.color !== game.round.color || cell.marked) return reply({ ok: false, message: 'Dit vakje kun je nu niet kiezen.' });
    cell.marked = true;
    player.markedRoundId = game.round.id;
    player.earnedRoundId = null;
    const hasBingo = bingoLines(player.card).length > 0;
    reply({ ok: true, hasBingo });
    emitState();
  });

  socket.on('player:bingo', (_payload, reply = () => {}) => {
    const player = game.players.get(socket.data.playerId);
    if (!player) return reply({ ok: false, message: 'Speler niet gevonden.' });
    const valid = bingoLines(player.card).length > 0;
    if (valid && !game.winners.some((winner) => winner.playerId === player.id)) {
      game.winners.push({ playerId: player.id, name: player.name, at: Date.now() });
      emitState();
    }
    reply({ ok: valid, message: valid ? 'BINGO! De quizmaster ziet je melding.' : 'Nog geen volledige lijn. Ga door!' });
  });

  socket.on('host:start', (payload, reply = () => {}) => {
    if (!hostAuthorized(socket)) return reply({ ok: false, message: 'Log eerst in als quizmaster.' });
    if (game.phase !== 'idle') return reply({ ok: false, message: 'Rond eerst de huidige ronde af.' });
    try {
      const color = COLORS.includes(payload?.color) ? payload.color : null;
      const level = ['beginner', 'expert'].includes(payload?.level) ? payload.level : null;
      if (!color || !level) throw new Error('Kies een kleur en een niveau.');
      const track = validateTrack(payload.track);
      if (payload?.trackConfirmed !== true) throw new Error('Controleer de Spotify-gegevens en zet het vinkje.');
      game.roundNumber += 1;
      game.round = { id: newId('round'), number: game.roundNumber, color, level, track };
      game.answers.clear();
      for (const player of game.players.values()) {
        player.lastResult = null;
        player.earnedRoundId = null;
        player.markedRoundId = null;
      }
      game.phase = 'answer';
      schedulePhase(ANSWER_SECONDS, finishAnswerPhase);
      emitState();
      reply({ ok: true });
    } catch (error) {
      reply({ ok: false, message: error.message });
    }
  });

  socket.on('host:next', (_payload, reply = () => {}) => {
    if (!hostAuthorized(socket)) return reply({ ok: false, message: 'Niet bevoegd.' });
    if (game.phase === 'answer') finishAnswerPhase();
    else if (game.phase === 'result') beginMarkPhase();
    else if (game.phase === 'mark') finishRound();
    else return reply({ ok: false, message: 'Er is geen actieve fase om door te gaan.' });
    reply({ ok: true });
  });

  socket.on('host:reset', (_payload, reply = () => {}) => {
    if (!hostAuthorized(socket)) return reply({ ok: false, message: 'Niet bevoegd.' });
    clearPhaseTimer();
    game.phase = 'idle';
    game.phaseEndsAt = null;
    game.round = null;
    game.roundNumber = 0;
    game.answers.clear();
    game.winners = [];
    game.players.clear();
    emitState();
    reply({ ok: true });
  });

  socket.on('disconnect', () => {
    const player = game.players.get(socket.data.playerId);
    if (player && player.socketId === socket.id) player.socketId = null;
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Nieuwjaars Hister Bingo draait op poort ${PORT}`);
  if (HOST_PIN === 'test-olyphia') console.warn('Waarschuwing: gebruik op Render een eigen HOST_PIN.');
});

module.exports = { app, server, game };
