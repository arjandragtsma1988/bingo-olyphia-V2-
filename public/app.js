/* global io */
'use strict';

const socket = io({ transports: ['websocket', 'polling'] });
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const params = new URLSearchParams(location.search);
const view = ['host', 'screen'].includes(params.get('view')) ? params.get('view') : 'player';

const COLOR_META = {
  green: { label: 'Groen', hex: '#21a447' },
  pink: { label: 'Roze', hex: '#ed5aa5' },
  yellow: { label: 'Geel', hex: '#ffd23f' },
  purple: { label: 'Paars', hex: '#7f4ab8' },
  blue: { label: 'Blauw', hex: '#269fd1' }
};

let gameState = { phase: 'idle', counts: {}, winners: [] };
let playerState = null;
let joined = false;
let selectedAnswer = '';
let selectedAnswerLabel = '';
let renderedRoundId = null;
let selectedColor = null;
let selectedLevel = 'beginner';
let hostReady = sessionStorage.getItem('olyphiaHostReady') === 'yes';
let lastWinnerCount = 0;
let timerHandle = null;

function show(selector, visible) {
  const el = typeof selector === 'string' ? $(selector) : selector;
  if (el) el.hidden = !visible;
}

function setMessage(selector, text = '', success = false) {
  const el = $(selector);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('success', success);
}

function secondsLeft(endsAt) {
  if (!endsAt) return 0;
  return Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
}

function phaseLabel(phase) {
  return { idle: 'Wachten', answer: 'Antwoorden', result: 'Uitslag', mark: 'Vakje kiezen' }[phase] || phase;
}

function questionFor(color, level) {
  const questions = {
    green: { beginner: 'Hoor je een groep of een soloartiest?', expert: 'Wat is de titel van dit nummer?' },
    pink: { beginner: 'Is dit nummer van vóór of na 2000?', expert: 'Uit welk exact jaar komt dit nummer?' },
    yellow: { beginner: 'Uit welk jaar komt dit nummer? (± 4 jaar)', expert: 'Wie is de artiest of groep?' },
    purple: { beginner: 'Uit welk decennium komt dit nummer?', expert: 'Uit welk decennium komt dit nummer?' },
    blue: { beginner: 'Uit welk jaar komt dit nummer? (± 2 jaar)', expert: 'Uit welk jaar komt dit nummer? (± 3 jaar)' }
  };
  return questions[color]?.[level] || 'Kies eerst een kleur';
}

function setView() {
  show('#playerView', view === 'player');
  show('#hostView', view === 'host');
  show('#screenView', view === 'screen');
  $$('.role-nav a').forEach((link) => link.classList.toggle('active', link.dataset.viewLink === view));
  if (view === 'screen') {
    $('.site-header').hidden = true;
    $('.role-nav').hidden = true;
    $('main').style.padding = '0';
  }
}

function emitWithReply(event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function joinPlayer() {
  const name = $('#playerName').value.trim();
  setMessage('#joinMessage');
  emitWithReply('player:join', { name, playerId: localStorage.getItem('olyphiaPlayerId') || '' }).then((reply) => {
    if (!reply?.ok) return setMessage('#joinMessage', reply?.message || 'Aanmelden mislukt.');
    joined = true;
    playerState = reply.player;
    localStorage.setItem('olyphiaPlayerId', reply.playerId);
    localStorage.setItem('olyphiaPlayerName', name);
    $('#playerDisplayName').textContent = name;
    show('#joinPanel', false);
    show('#participantApp', true);
    renderPlayer();
  });
}

function renderCard() {
  const card = $('#bingoCard');
  if (!playerState?.card || !card) return;
  const canMark = playerState.canMark && gameState.phase === 'mark';
  card.innerHTML = '';
  playerState.card.forEach((cell) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `bingo-cell ${cell.color}${cell.marked ? ' marked' : ''}`;
    const eligible = canMark && !cell.marked && cell.color === gameState.round?.color;
    if (eligible) button.classList.add('eligible');
    button.disabled = !eligible;
    button.setAttribute('aria-label', `${COLOR_META[cell.color].label} vakje${cell.marked ? ', aangekruist' : ''}`);
    button.addEventListener('click', () => markCell(cell.id));
    card.appendChild(button);
  });
}

async function markCell(cellId) {
  const reply = await emitWithReply('player:mark', { cellId });
  setMessage('#cardMessage', reply?.message || (reply?.ok ? 'Vakje vastgezet. Dit kan niet meer ongedaan.' : ''), Boolean(reply?.ok));
  if (reply?.ok && reply.hasBingo) setMessage('#cardMessage', 'Je hebt een volledige lijn. Druk op BINGO!', true);
}

function createChoice(value, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'answer-choice';
  button.textContent = label;
  button.addEventListener('click', () => {
    selectedAnswer = String(value);
    selectedAnswerLabel = label;
    $$('.answer-choice').forEach((item) => item.classList.toggle('selected', item === button));
    setMessage('#answerMessage');
  });
  return button;
}

function buildAnswerControls(round) {
  const controls = $('#answerControls');
  controls.innerHTML = '';
  controls.className = 'answer-controls';
  selectedAnswer = '';
  selectedAnswerLabel = '';
  if (round.answerMode === 'groupSolo') {
    controls.append(createChoice('group', 'Groep'), createChoice('solo', 'Soloartiest'));
  } else if (round.answerMode === 'beforeAfter') {
    controls.append(createChoice('before', 'Vóór 2000'), createChoice('after', 'Na 2000'));
  } else if (round.answerMode === 'decade') {
    controls.classList.add('decade');
    for (let decade = 1950; decade <= 2020; decade += 10) controls.append(createChoice(decade, `${decade}–${decade + 9}`));
  } else {
    const input = document.createElement('input');
    input.id = 'freeAnswer';
    input.autocomplete = 'off';
    input.placeholder = round.answerMode === 'year' ? 'Vul een jaartal in' : 'Typ je antwoord';
    input.inputMode = round.answerMode === 'year' ? 'numeric' : 'text';
    input.type = round.answerMode === 'year' ? 'number' : 'text';
    input.addEventListener('input', () => {
      selectedAnswer = input.value;
      selectedAnswerLabel = input.value;
    });
    controls.appendChild(input);
    setTimeout(() => input.focus({ preventScroll: true }), 100);
  }
}

async function submitAnswer() {
  if (!selectedAnswer.trim()) return setMessage('#answerMessage', 'Kies of vul eerst een antwoord in.');
  const reply = await emitWithReply('player:answer', { answer: selectedAnswer, displayAnswer: selectedAnswerLabel || selectedAnswer });
  if (!reply?.ok) return setMessage('#answerMessage', reply?.message || 'Versturen mislukt.');
  show('#answerControls', false);
  show('#submitAnswer', false);
  show('#answerReceived', true);
  setMessage('#answerMessage');
}

function renderPlayer() {
  if (!joined || !playerState) return;
  $('#playerDisplayName').textContent = playerState.name;
  $('#playerPhaseBadge').textContent = phaseLabel(gameState.phase);
  const inAnswerPhase = gameState.phase === 'answer' && gameState.round;
  show('#answerScreen', inAnswerPhase);
  show('#cardScreen', !inAnswerPhase);

  if (inAnswerPhase) {
    const round = gameState.round;
    $('#answerScreen').dataset.color = round.color;
    $('#answerColorPill').textContent = COLOR_META[round.color].label;
    $('#answerRoundNumber').textContent = round.number;
    $('#answerQuestion').textContent = round.question;
    if (renderedRoundId !== round.id) {
      renderedRoundId = round.id;
      buildAnswerControls(round);
      show('#answerControls', true);
      show('#submitAnswer', true);
      show('#answerReceived', false);
      setMessage('#answerMessage');
    }
    if (playerState.hasSubmitted) {
      show('#answerControls', false);
      show('#submitAnswer', false);
      show('#answerReceived', true);
    }
  }

  show('#resultNotice', gameState.phase === 'result');
  if (gameState.phase === 'result') {
    const good = playerState.lastResult === true;
    $('#resultNotice').className = `result-notice ${good ? 'good' : 'bad'}`;
    $('#resultNotice').textContent = good ? '✓ Goed antwoord! Zo mag je één vakje kiezen.' : 'Helaas, dit antwoord was niet goed.';
  }

  show('#markNotice', gameState.phase === 'mark' && playerState.canMark);
  if (gameState.phase === 'mark' && playerState.canMark && gameState.round) {
    $('#markColorName').textContent = COLOR_META[gameState.round.color].label.toLowerCase();
  }
  renderCard();
}

function loginHost() {
  emitWithReply('host:login', $('#hostPin').value).then((reply) => {
    if (!reply?.ok) return setMessage('#hostLoginMessage', reply?.message || 'Inloggen mislukt.');
    hostReady = true;
    sessionStorage.setItem('olyphiaHostReady', 'yes');
    show('#hostLogin', false);
    show('#hostDashboard', true);
    setMessage('#hostLoginMessage');
  });
}

function trackPayload() {
  return {
    artist: $('#trackArtist').value,
    title: $('#trackTitle').value,
    year: $('#trackYear').value,
    performerType: $('#performerType').value,
    image: $('#trackImage')?.value || ''
  };
}

async function startRound() {
  setMessage('#hostMessage');
  const reply = await emitWithReply('host:start', {
    color: selectedColor,
    level: selectedLevel,
    track: trackPayload(),
    trackConfirmed: $('#trackConfirmed').checked
  });
  setMessage('#hostMessage', reply?.message || (reply?.ok ? 'Ronde gestart.' : ''), Boolean(reply?.ok));
  if (reply?.ok) $('#trackConfirmed').checked = false;
}

function updateQuestionPreview() {
  $('#hostQuestionPreview').textContent = questionFor(selectedColor, selectedLevel);
}

function renderHost() {
  if (!hostReady) return;
  $('#hostPhaseBadge').textContent = phaseLabel(gameState.phase);
  $('#hostPlayers').textContent = gameState.counts?.players || 0;
  $('#hostAnswered').textContent = gameState.counts?.answered || 0;
  $('#hostCorrect').textContent = gameState.counts?.correct || 0;
  $('#hostWrong').textContent = gameState.counts?.wrong || 0;
  $('#startRound').disabled = gameState.phase !== 'idle';
  $('#startRound').textContent = gameState.phase === 'idle' ? 'Start ronde · 30 seconden' : `Ronde bezig · ${phaseLabel(gameState.phase)}`;
  const winners = $('#hostWinners');
  winners.innerHTML = gameState.winners?.length ? gameState.winners.map((winner) => `<strong>🏆 ${escapeHtml(winner.name)}</strong>`).join('') : '<p>Nog geen bingo gemeld.</p>';
}

function renderPresentation() {
  const phase = gameState.phase || 'idle';
  const stage = $('#presentationStage');
  stage.className = `presentation-stage phase-${phase}`;
  show('#screenIdle', phase === 'idle');
  show('#screenAnswer', phase === 'answer');
  show('#screenResult', phase === 'result');
  show('#screenMark', phase === 'mark');
  $('#screenPlayers').textContent = gameState.counts?.players || 0;
  if (!gameState.round) return;
  const round = gameState.round;
  if (phase === 'answer') {
    $('#screenColorPill').textContent = COLOR_META[round.color].label;
    $('#screenRoundNumber').textContent = round.number;
    $('#screenQuestion').textContent = round.question;
    $('#screenAnswered').textContent = gameState.counts?.answered || 0;
    $('#screenTotal').textContent = gameState.counts?.players || 0;
  }
  if (phase === 'result') {
    $('#screenArtist').textContent = round.track?.artist || '';
    $('#screenTitle').textContent = round.track?.title || '';
    $('#screenCorrectAnswer').textContent = round.correctAnswer || '';
    $('#screenCorrect').textContent = gameState.counts?.correct || 0;
    $('#screenWrong').textContent = gameState.counts?.wrong || 0;
    $('#screenMissing').textContent = gameState.counts?.missing || 0;
    const panel = $('#wrongAnswersPanel');
    panel.innerHTML = gameState.wrongAnswers?.length ? `<strong>Veelgekozen foute antwoorden:</strong> ${gameState.wrongAnswers.map((row) => `<span>${escapeHtml(row.answer)} · ${row.count}×</span>`).join('')}` : '';
  }
  if (phase === 'mark') {
    stage.style.setProperty('--phase-color', COLOR_META[round.color].hex);
    $('#screenMarkInstruction').textContent = `Kruis binnen 30 seconden één ${COLOR_META[round.color].label.toLowerCase()} vakje aan.`;
  }
  if ((gameState.winners?.length || 0) > lastWinnerCount) {
    const winner = gameState.winners.at(-1);
    $('#winnerName').textContent = winner.name;
    show('#winnerOverlay', true);
    setTimeout(() => show('#winnerOverlay', false), 8000);
  }
  lastWinnerCount = gameState.winners?.length || 0;
}

function renderAll() {
  renderPlayer();
  renderHost();
  renderPresentation();
}

function tick() {
  const seconds = secondsLeft(gameState.phaseEndsAt);
  if ($('#answerTimer')) $('#answerTimer').textContent = seconds;
  if ($('#markTimer')) $('#markTimer').textContent = seconds;
  if ($('#screenAnswerTimer')) $('#screenAnswerTimer').textContent = seconds;
  if ($('#screenMarkTimer')) $('#screenMarkTimer').textContent = seconds;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
}

async function bingo() {
  const reply = await emitWithReply('player:bingo', {});
  setMessage('#cardMessage', reply?.message || '', Boolean(reply?.ok));
}

function fillDemoTrack() {
  const demo = [
    { artist: 'ABBA', title: 'Dancing Queen', year: 1976, performerType: 'group' },
    { artist: 'Queen', title: "Don't Stop Me Now", year: 1978, performerType: 'group' },
    { artist: 'Adele', title: 'Rolling in the Deep', year: 2010, performerType: 'solo' }
  ][Math.floor(Math.random() * 3)];
  $('#trackArtist').value = demo.artist;
  $('#trackTitle').value = demo.title;
  $('#trackYear').value = demo.year;
  $('#performerType').value = demo.performerType;
  $('#trackConfirmed').checked = false;
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(value) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
}

function randomVerifier() {
  const bytes = crypto.getRandomValues(new Uint8Array(64));
  return base64Url(bytes);
}

function spotifyRedirectUri() {
  return `${location.origin}/?view=host&spotify=callback`;
}

async function connectSpotify() {
  const clientId = $('#spotifyClientId').value.trim();
  if (!clientId) return setMessage('#spotifyMessage', 'Vul eerst de Spotify Client ID in.');
  localStorage.setItem('spotifyClientId', clientId);
  const verifier = randomVerifier();
  sessionStorage.setItem('spotifyVerifier', verifier);
  const challenge = base64Url(await sha256(verifier));
  const auth = new URL('https://accounts.spotify.com/authorize');
  auth.searchParams.set('client_id', clientId);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('redirect_uri', spotifyRedirectUri());
  auth.searchParams.set('scope', 'user-read-currently-playing user-read-playback-state');
  auth.searchParams.set('code_challenge_method', 'S256');
  auth.searchParams.set('code_challenge', challenge);
  location.assign(auth.toString());
}

async function handleSpotifyCallback() {
  if (params.get('spotify') !== 'callback' || !params.get('code')) return;
  const clientId = localStorage.getItem('spotifyClientId');
  const verifier = sessionStorage.getItem('spotifyVerifier');
  if (!clientId || !verifier) return setMessage('#spotifyMessage', 'Spotify-aanmelding kon niet worden afgerond. Probeer opnieuw.');
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code: params.get('code'),
    redirect_uri: spotifyRedirectUri(),
    code_verifier: verifier
  });
  try {
    const response = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!response.ok) throw new Error('Spotify gaf geen toegang. Controleer de Redirect URI.');
    const token = await response.json();
    localStorage.setItem('spotifyToken', JSON.stringify({ ...token, expires_at: Date.now() + token.expires_in * 1000 }));
    history.replaceState({}, '', '/?view=host');
    setMessage('#spotifyMessage', 'Spotify is verbonden. Haal nu het huidige nummer op.', true);
  } catch (error) {
    setMessage('#spotifyMessage', error.message);
  }
}

async function spotifyAccessToken() {
  const saved = JSON.parse(localStorage.getItem('spotifyToken') || 'null');
  if (!saved?.access_token) throw new Error('Verbind eerst Spotify.');
  if (saved.expires_at > Date.now() + 30000) return saved.access_token;
  if (!saved.refresh_token) throw new Error('De Spotify-sessie is verlopen. Verbind opnieuw.');
  const body = new URLSearchParams({ client_id: localStorage.getItem('spotifyClientId'), grant_type: 'refresh_token', refresh_token: saved.refresh_token });
  const response = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) throw new Error('Spotify-sessie verlopen. Verbind opnieuw.');
  const token = await response.json();
  const next = { ...saved, ...token, expires_at: Date.now() + token.expires_in * 1000 };
  localStorage.setItem('spotifyToken', JSON.stringify(next));
  return next.access_token;
}

async function fetchNowPlaying() {
  setMessage('#spotifyMessage', 'Huidig nummer ophalen…');
  try {
    const token = await spotifyAccessToken();
    const response = await fetch('https://api.spotify.com/v1/me/player/currently-playing', { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 204) throw new Error('Spotify speelt nu geen nummer af.');
    if (!response.ok) throw new Error('Het huidige nummer kon niet worden opgehaald.');
    const data = await response.json();
    const track = data.item;
    $('#trackArtist').value = track.artists.map((artist) => artist.name).join(', ');
    $('#trackTitle').value = track.name;
    $('#trackYear').value = String(track.album.release_date || '').slice(0, 4);
    $('#performerType').value = track.artists.length > 1 ? 'group' : 'solo';
    $('#trackConfirmed').checked = false;
    setMessage('#spotifyMessage', 'Nummer gevonden. Controleer vooral het originele uitgavejaar en de uitvoering.', true);
  } catch (error) {
    setMessage('#spotifyMessage', error.message);
  }
}

function bindEvents() {
  $('#joinButton')?.addEventListener('click', joinPlayer);
  $('#playerName')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') joinPlayer(); });
  $('#submitAnswer')?.addEventListener('click', submitAnswer);
  $('#bingoButton')?.addEventListener('click', bingo);
  $('#hostLoginButton')?.addEventListener('click', loginHost);
  $('#hostPin')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') loginHost(); });
  $('#demoTrack')?.addEventListener('click', fillDemoTrack);
  $('#startRound')?.addEventListener('click', startRound);
  $('#nextPhase')?.addEventListener('click', async () => setMessage('#hostMessage', (await emitWithReply('host:next', {}))?.message || '', true));
  $('#openPresentation')?.addEventListener('click', () => window.open('/?view=screen', 'olyphia-presentatie'));
  $('#resetGame')?.addEventListener('click', async () => {
    if (!confirm('Weet je zeker dat je alle spelers, kaarten en rondes wilt wissen?')) return;
    const reply = await emitWithReply('host:reset', {});
    setMessage('#hostMessage', reply?.message || (reply?.ok ? 'Spel gewist.' : ''), Boolean(reply?.ok));
  });
  $$('#hostColorButtons button').forEach((button) => button.addEventListener('click', () => {
    selectedColor = button.dataset.color;
    $$('#hostColorButtons button').forEach((item) => item.classList.toggle('selected', item === button));
    updateQuestionPreview();
  }));
  $$('.level-buttons button').forEach((button) => button.addEventListener('click', () => {
    selectedLevel = button.dataset.level;
    $$('.level-buttons button').forEach((item) => item.classList.toggle('selected', item === button));
    updateQuestionPreview();
  }));
  $('#spotifyConnect')?.addEventListener('click', connectSpotify);
  $('#spotifyNowPlaying')?.addEventListener('click', fetchNowPlaying);
}

socket.on('connect', () => {
  show('#connectionBanner', false);
  if (view === 'player') {
    const name = localStorage.getItem('olyphiaPlayerName');
    if (name && !joined) {
      $('#playerName').value = name;
      joinPlayer();
    }
  }
  if (view === 'host' && hostReady) {
    hostReady = false;
    sessionStorage.removeItem('olyphiaHostReady');
    show('#hostLogin', true);
    show('#hostDashboard', false);
  }
});
socket.on('disconnect', () => show('#connectionBanner', true));
socket.on('game:state', (state) => { gameState = state; renderAll(); });
socket.on('player:state', (state) => { playerState = state; renderPlayer(); });

setView();
bindEvents();
if (view === 'host') {
  $('#spotifyClientId').value = localStorage.getItem('spotifyClientId') || '';
  show('#hostLogin', !hostReady);
  show('#hostDashboard', hostReady);
  handleSpotifyCallback();
}
timerHandle = setInterval(tick, 250);
window.addEventListener('beforeunload', () => clearInterval(timerHandle));
