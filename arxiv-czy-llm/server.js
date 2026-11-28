// "Czy to arXiv czy to LLM?" – serwer gry (Express + Socket.IO)
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || String(Math.floor(1000 + Math.random() * 9000));
const PUBLIC_URL = process.env.PUBLIC_URL || '';
const QUESTIONS = require('./data/questions.json');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/', (req, res) => res.redirect('/play'));
app.get('/healthz', (req, res) => res.send('ok'));

function joinUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL.replace(/\/$/, '') + '/play';
  const proto = (req.headers['x-forwarded-proto'] || req.protocol).split(',')[0];
  return `${proto}://${req.headers.host}/play`;
}
app.get('/join-info', (req, res) => res.json({ url: joinUrl(req) }));
app.get('/qr.svg', async (req, res) => {
  const svg = await QRCode.toString(joinUrl(req), {
    type: 'svg', margin: 1, errorCorrectionLevel: 'M',
    color: { dark: '#0b1020', light: '#ffffff' },
  });
  res.type('image/svg+xml').send(svg);
});

// ---------------------------------------------------------------- game state
const DEFAULT_SETTINGS = { rounds: 15, mode: 'mixed', time: 20, ideasRatio: 0.4, auto: false };
const game = {
  phase: 'lobby', // lobby | question | reveal | leaderboard | final
  settings: { ...DEFAULT_SETTINGS },
  rounds: [],
  idx: -1,
  players: new Map(), // token -> player
  current: null,
  timer: null,
  autoTimer: null,
  prevRanks: new Map(),
};

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function buildRounds({ rounds: n, mode, ideasRatio }) {
  const used = new Set();
  const pick = (pred, tier) => {
    // najpierw dokładny poziom, potem najbliższe poziomy
    for (const d of [0, 1, -1, 2, -2]) {
      const pool = QUESTIONS.filter((q) => !used.has(q.id) && pred(q) && q.tier === tier + d);
      if (pool.length) { const q = pool[Math.floor(Math.random() * pool.length)]; used.add(q.id); return q; }
    }
    const pool = QUESTIONS.filter((q) => !used.has(q.id) && pred(q));
    if (!pool.length) return null;
    const q = pool[Math.floor(Math.random() * pool.length)]; used.add(q.id); return q;
  };
  const pickReal = (tier) => {
    if (Math.random() < ideasRatio) {
      // IDEAS: na łatwym etapie bierzemy bardziej znane prace (tier 1-2), potem dowolne
      const ideas = pick((q) => q.kind === 'ideas', tier === 1 ? 2 : 3);
      if (ideas) return ideas;
    }
    return pick((q) => q.real && q.kind !== 'ideas', tier);
  };
  const pickFake = (tier) => pick((q) => !q.real, tier);

  // ile kart w planszy "wskaż fake" – rośnie z postępem gry
  const pickSize = (p) => (p < 0.3 ? 2 : p < 0.6 ? 3 : p < 0.85 ? 4 : 5);
  const types = [];
  for (let i = 0; i < n; i++) {
    if (mode === 'single') types.push('single');
    else if (mode === 'pair') types.push('pick');
    else types.push(i % 3 === 2 || (i === n - 1 && n >= 6) ? 'pick' : 'single');
  }
  const singles = types.filter((t) => t === 'single').length;
  const realFlags = shuffle(Array.from({ length: singles }, (_, i) => i % 2 === 0));
  let si = 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = n === 1 ? 0 : i / (n - 1);
    const tier = p < 0.3 ? 1 : p < 0.65 ? 2 : 3;
    if (types[i] === 'single') {
      const isReal = realFlags[si++];
      const item = isReal ? pickReal(tier) : pickFake(tier);
      if (!item) continue;
      out.push({ type: 'single', tier, items: [item] });
    } else {
      const size = pickSize(p);
      const fake = pickFake(tier);
      const reals = Array.from({ length: size - 1 }, () => pickReal(tier)).filter(Boolean);
      if (!fake || reals.length < size - 1) continue;
      out.push({ type: 'pick', tier, items: shuffle([fake, ...reals]) });
    }
  }
  return out;
}

const round = () => game.rounds[game.idx];
const correctAnswer = (r) => (r.type === 'single' ? (r.items[0].real ? 'real' : 'fake') : r.items.findIndex((q) => !q.real));
const isIdeasRound = (r) => r.items.some((q) => q.kind === 'ideas');

function publicItem(q, revealed) {
  const base = { title: q.title };
  if (!revealed) return base;
  return {
    ...base, real: q.real, kind: q.kind, year: q.year ?? null, cites: q.cites ?? null,
    authors: q.authors ?? null, ideas: q.ideas ?? null, arxiv: q.arxiv ?? null,
  };
}

function ranking() {
  return [...game.players.values()]
    .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
    .map((p, i) => ({ id: p.id, name: p.name, score: p.score, streak: p.streak, gain: p.lastGain || 0, rank: i + 1, connected: p.connected }));
}

function roundStats() {
  const r = round(); const ans = game.current ? [...game.current.answers.values()] : [];
  const counts = r.type === 'single' ? { real: 0, fake: 0 } : Object.fromEntries(r.items.map((_, i) => [i, 0]));
  for (const a of ans) counts[a.choice] = (counts[a.choice] || 0) + 1;
  const correct = correctAnswer(r);
  const correctCount = ans.filter((a) => String(a.choice) === String(correct)).length;
  return { counts, total: ans.length, correctCount };
}

function screenState() {
  const s = {
    phase: game.phase, settings: game.settings, now: Date.now(),
    totalRounds: game.rounds.length, roundNo: game.idx + 1,
    players: [...game.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected })),
  };
  const r = round();
  if (r && ['question', 'reveal'].includes(game.phase)) {
    const revealed = game.phase === 'reveal';
    s.round = {
      type: r.type, tier: r.tier,
      items: r.items.map((q) => publicItem(q, revealed)),
      endsAt: game.current.endsAt, duration: game.current.duration,
      answered: game.current.answers.size,
    };
    if (revealed) { s.round.correct = correctAnswer(r); s.round.ideas = isIdeasRound(r); s.round.stats = roundStats(); }
  }
  if (['leaderboard', 'final', 'reveal'].includes(game.phase)) {
    s.ranking = ranking();
    s.prevRanks = Object.fromEntries(game.prevRanks);
  }
  return s;
}

function playerState(p) {
  const s = screenState();
  delete s.players;
  s.me = { id: p.id, name: p.name, score: p.score, streak: p.streak };
  if (s.ranking) {
    const me = s.ranking.find((x) => x.id === p.id);
    s.me.rank = me ? me.rank : null; s.me.of = s.ranking.length;
    s.ranking = s.ranking.slice(0, 3);
  }
  s.playersCount = game.players.size;
  if (game.current) {
    const a = game.current.answers.get(p.token);
    s.myAnswer = a ? a.choice : null;
    if (game.phase === 'reveal') s.myResult = game.current.results.get(p.token) || { correct: false, points: 0, missed: !a };
  }
  return s;
}

function broadcast() {
  io.to('screen').emit('state', screenState());
  io.to('host').emit('state', { ...screenState(), host: true, upcoming: hostUpcoming() });
  for (const p of game.players.values()) if (p.socketId) io.to(p.socketId).emit('state', playerState(p));
}
let bTimer = null;
function broadcastSoon() { if (!bTimer) bTimer = setTimeout(() => { bTimer = null; broadcast(); }, 150); }

function hostUpcoming() {
  const r = round();
  if (!r || game.phase !== 'question') return null;
  return { correct: correctAnswer(r), items: r.items.map((q) => ({ real: q.real, kind: q.kind })) };
}

function clearTimers() { clearTimeout(game.timer); clearTimeout(game.autoTimer); game.timer = game.autoTimer = null; }

function startQuestion() {
  clearTimers();
  game.idx++;
  if (game.idx >= game.rounds.length) return finish();
  const duration = game.settings.time * 1000;
  game.current = { startedAt: Date.now() + 600, endsAt: Date.now() + 600 + duration, duration, answers: new Map(), results: new Map() };
  game.phase = 'question';
  game.timer = setTimeout(reveal, duration + 600 + 250);
  broadcast();
}

function reveal() {
  if (game.phase !== 'question') return;
  clearTimers();
  const r = round(); const correct = correctAnswer(r); const ideas = isIdeasRound(r);
  game.prevRanks = new Map(ranking().map((x) => [x.id, x.rank]));
  for (const p of game.players.values()) {
    const a = game.current.answers.get(p.token);
    if (a && String(a.choice) === String(correct)) {
      p.streak += 1;
      const left = Math.max(0, game.current.endsAt - a.t) / game.current.duration;
      const speed = Math.round(50 * Math.min(1, left));
      const streakMult = p.streak >= 5 ? 2 : p.streak >= 3 ? 1.5 : 1;
      const ideasMult = ideas ? 2 : 1;
      // plansze z większą liczbą tytułów są trudniejsze: 2 karty = 100, 3 = 150, 4 = 200, 5 = 250
      const base = r.type === 'pick' ? 100 + 50 * (r.items.length - 2) : 100;
      const points = Math.round((base + speed) * streakMult * ideasMult);
      p.score += points; p.lastGain = points;
      game.current.results.set(p.token, { correct: true, points, base, speed, streak: p.streak, streakMult, ideasMult });
    } else {
      p.streak = 0; p.lastGain = 0;
      game.current.results.set(p.token, { correct: false, points: 0, missed: !a, streak: 0 });
    }
  }
  game.phase = 'reveal';
  broadcast();
  if (game.settings.auto) game.autoTimer = setTimeout(showLeaderboard, ideas ? 11000 : 8000);
}

function showLeaderboard() {
  clearTimers();
  if (game.idx >= game.rounds.length - 1) return finish();
  game.phase = 'leaderboard';
  broadcast();
  if (game.settings.auto) game.autoTimer = setTimeout(startQuestion, 6000);
}

function finish() {
  clearTimers();
  game.phase = 'final';
  broadcast();
}

function next() {
  if (game.phase === 'lobby') return startGame();
  if (game.phase === 'question') return reveal();
  if (game.phase === 'reveal') return showLeaderboard();
  if (game.phase === 'leaderboard') return startQuestion();
}

function startGame() {
  clearTimers();
  game.rounds = buildRounds(game.settings);
  game.idx = -1;
  game.prevRanks = new Map();
  for (const p of game.players.values()) { p.score = 0; p.streak = 0; p.lastGain = 0; }
  startQuestion();
}

function resetToLobby(keepPlayers = true) {
  clearTimers();
  game.phase = 'lobby'; game.rounds = []; game.idx = -1; game.current = null; game.prevRanks = new Map();
  if (!keepPlayers) {
    for (const p of game.players.values()) if (p.socketId) io.to(p.socketId).emit('kicked');
    game.players.clear();
  } else for (const p of game.players.values()) { p.score = 0; p.streak = 0; }
  broadcast();
}

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);
}

// ---------------------------------------------------------------- sockets
io.on('connection', (socket) => {
  socket.on('screen:hello', () => { socket.join('screen'); socket.emit('state', screenState()); });

  socket.on('host:auth', (pin, cb) => {
    if (String(pin) !== ADMIN_PIN) return cb && cb({ ok: false });
    socket.data.host = true; socket.join('host');
    cb && cb({ ok: true });
    socket.emit('state', { ...screenState(), host: true, upcoming: hostUpcoming() });
  });
  const hostOnly = (fn) => (...args) => { if (socket.data.host) fn(...args); };
  socket.on('host:settings', hostOnly((s) => {
    const st = game.settings;
    if (s.rounds) st.rounds = Math.max(3, Math.min(50, parseInt(s.rounds, 10) || 15));
    if (['single', 'pair', 'mixed'].includes(s.mode)) st.mode = s.mode;
    if (s.time) st.time = Math.max(5, Math.min(60, parseInt(s.time, 10) || 20));
    if (s.ideasRatio !== undefined) st.ideasRatio = Math.max(0, Math.min(1, Number(s.ideasRatio)));
    if (s.auto !== undefined) st.auto = !!s.auto;
    broadcast();
  }));
  socket.on('host:next', hostOnly(next));
  socket.on('host:start', hostOnly(startGame));
  socket.on('host:reset', hostOnly((keep) => resetToLobby(keep !== false)));
  socket.on('host:kick', hostOnly((id) => {
    for (const [tok, p] of game.players) if (p.id === id) {
      if (p.socketId) io.to(p.socketId).emit('kicked');
      game.players.delete(tok);
    }
    broadcast();
  }));

  socket.on('player:resume', (token, cb) => {
    const p = game.players.get(token);
    if (!p) return cb && cb({ ok: false });
    p.socketId = socket.id; p.connected = true; socket.data.token = token;
    cb && cb({ ok: true, name: p.name });
    socket.emit('state', playerState(p));
    broadcastSoon();
  });

  socket.on('player:join', (name, cb) => {
    name = cleanName(name);
    if (!name) return cb && cb({ ok: false, error: 'Podaj imię lub nick' });
    if (game.players.size >= 300) return cb && cb({ ok: false, error: 'Gra jest pełna' });
    const taken = [...game.players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase());
    if (taken) return cb && cb({ ok: false, error: 'Ten nick jest już zajęty' });
    const token = crypto.randomBytes(16).toString('hex');
    const p = { token, id: crypto.randomBytes(6).toString('hex'), name, score: 0, streak: 0, socketId: socket.id, connected: true, joinedAt: Date.now() };
    game.players.set(token, p); socket.data.token = token;
    cb && cb({ ok: true, token, name });
    socket.emit('state', playerState(p));
    broadcastSoon();
  });

  socket.on('player:answer', (choice, cb) => {
    const p = game.players.get(socket.data.token);
    if (!p || game.phase !== 'question') return cb && cb({ ok: false });
    const r = round();
    const valid = r.type === 'single' ? ['real', 'fake'].includes(choice) : Number.isInteger(choice) && choice >= 0 && choice < r.items.length;
    const now = Date.now();
    if (!valid || game.current.answers.has(p.token) || now < game.current.startedAt - 200 || now > game.current.endsAt + 300) return cb && cb({ ok: false });
    game.current.answers.set(p.token, { choice, t: now });
    cb && cb({ ok: true });
    const active = [...game.players.values()].filter((x) => x.connected).length;
    if (game.current.answers.size >= active) { clearTimeout(game.timer); game.timer = setTimeout(reveal, 700); }
    broadcastSoon();
  });

  socket.on('disconnect', () => {
    const p = game.players.get(socket.data.token);
    if (p && p.socketId === socket.id) { p.connected = false; p.socketId = null; broadcastSoon(); }
  });
});

server.listen(PORT, () => {
  console.log(`Czy to arXiv czy to LLM? → http://localhost:${PORT}`);
  console.log(`  ekran:  /screen   gracze: /play   prowadzący: /host`);
  console.log(`  PIN prowadzącego: ${ADMIN_PIN}${process.env.ADMIN_PIN ? ' (z ADMIN_PIN)' : ' (losowy – ustaw ADMIN_PIN)'}`);
  console.log(`  pytań w bazie: ${QUESTIONS.length}`);
});
