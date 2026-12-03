// "Czy to arXiv czy to LLM?" – serwer gry (Express + Socket.IO)
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const ADMIN_PIN = (process.env.ADMIN_PIN || String(Math.floor(1000 + Math.random() * 9000))).trim();
const PUBLIC_URL = process.env.PUBLIC_URL || '';
const QUESTIONS = require('./data/questions.json');
const FACTS = require('./data/facts.json'); // przerywniki „Zgadnij!” (bez punktów)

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
// autopilot domyślnie włączony: gra toczy się sama, prowadzący może ją przyspieszyć
const DEFAULT_SETTINGS = { rounds: 15, time: 20, auto: true, quizPerBreak: 2 };
const QUIZ_TIME = 15000; // czas na odpowiedź w przerywniku
const game = {
  phase: 'lobby', // lobby | question | reveal | leaderboard | final | stats
  history: [], // podsumowanie każdej rundy do statystyk końcowych
  quiz: null, quizBreak: null, quizQueue: [], // przerywniki z ciekawostkami między etapami
  settings: { ...DEFAULT_SETTINGS },
  rounds: [],
  idx: -1,
  players: new Map(), // token -> player
  current: null,
  timer: null,
  autoTimer: null,
  autoFn: null, autoDue: 0, // zaplanowany krok autopilota (do wstrzymania pauzą)
  paused: false, pausedAt: 0, pauseLeft: 0, autoLeft: 0,
  prevRanks: new Map(),
};

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function buildRounds({ rounds: n }) {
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
  const pickReal = (tier) => pick((q) => q.real, tier);
  const pickFake = (tier) => pick((q) => !q.real, tier);

  // każda runda to plansza "wskaż fake": dokładnie jeden zmyślony tytuł,
  // liczba tytułów rośnie z postępem gry: 2 → 3, a 4 tytuły dopiero w samej końcówce
  const pickSize = (p) => (p < 0.5 ? 2 : p < 0.85 ? 3 : 4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = n === 1 ? 0 : i / (n - 1);
    const tier = p < 0.3 ? 1 : p < 0.65 ? 2 : 3;
    const size = pickSize(p);
    const fake = pickFake(tier);
    const reals = Array.from({ length: size - 1 }, () => pickReal(tier)).filter(Boolean);
    if (!fake || reals.length < size - 1) continue;
    out.push({ type: 'pick', tier, items: shuffle([fake, ...reals]) });
  }
  return out;
}

const round = () => game.rounds[game.idx];
const correctAnswer = (r) => (r.type === 'single' ? (r.items[0].real ? 'real' : 'fake') : r.items.findIndex((q) => !q.real));

function publicItem(q, revealed) {
  const base = { title: q.title };
  if (!revealed) return base;
  return {
    ...base, real: q.real, kind: q.kind, year: q.year ?? null, cites: q.cites ?? null,
    authors: q.authors ?? null, arxiv: q.arxiv ?? null, note: q.note ?? null,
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
    phase: game.phase, settings: game.settings, now: Date.now(), paused: game.paused,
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
    if (revealed) { s.round.correct = correctAnswer(r); s.round.stats = roundStats(); }
    if (game.paused && !revealed) s.round.pausedLeft = game.pauseLeft;
  }
  if (game.phase === 'stats') s.stats = computeStats();
  if (game.phase === 'quiz') s.quiz = quizState(false);
  if (['leaderboard', 'final', 'reveal', 'stats'].includes(game.phase)) {
    s.ranking = ranking();
    s.prevRanks = Object.fromEntries(game.prevRanks);
  }
  return s;
}

function playerState(p) {
  const s = screenState();
  delete s.players;
  s.me = { id: p.id, name: p.name, score: p.score, streak: p.streak, correct: p.correct || 0, bestStreak: p.bestStreak || 0 };
  if (s.ranking) {
    const me = s.ranking.find((x) => x.id === p.id);
    s.me.rank = me ? me.rank : null; s.me.of = s.ranking.length;
    s.ranking = s.ranking.slice(0, 5);
    if (s.prevRanks) s.prevRanks = Object.fromEntries(Object.entries(s.prevRanks).filter(([id]) => id === p.id || s.ranking.some((x) => x.id === id)));
  }
  s.playersCount = game.players.size;
  if (game.phase === 'quiz' && game.quiz) s.myQuiz = game.quiz.answers.has(p.token) ? game.quiz.answers.get(p.token) : null;
  s.activeCount = [...game.players.values()].filter((x) => x.connected).length;
  if (game.phase === 'lobby') s.lobby = [...game.players.values()].map((x) => x.name);
  if (game.current) {
    const a = game.current.answers.get(p.token);
    s.myAnswer = a ? a.choice : null;
    if (game.phase === 'reveal') s.myResult = game.current.results.get(p.token) || { correct: false, points: 0, missed: !a };
  }
  return s;
}

function broadcast() {
  io.to('screen').emit('state', screenState());
  io.to('host').emit('hostState', { ...screenState(), host: true, upcoming: hostUpcoming(), quiz: quizState(true) });
  for (const p of game.players.values()) if (p.socketId) io.to(p.socketId).emit('state', playerState(p));
}
let bTimer = null;
function broadcastSoon() { if (!bTimer) bTimer = setTimeout(() => { bTimer = null; broadcast(); }, 150); }

function hostUpcoming() {
  const r = round();
  if (!r || game.phase !== 'question') return null;
  return { correct: correctAnswer(r), items: r.items.map((q) => ({ real: q.real, kind: q.kind })) };
}

function clearTimers() {
  clearTimeout(game.timer); clearTimeout(game.autoTimer);
  game.timer = game.autoTimer = null; game.autoFn = null; game.paused = false;
}

function schedAuto(fn, ms) {
  clearTimeout(game.autoTimer);
  game.autoFn = fn; game.autoDue = Date.now() + ms;
  game.autoTimer = setTimeout(() => { game.autoFn = null; fn(); }, ms);
}

// pauza: zamraża zegar pytania, blokuje odpowiedzi i wstrzymuje autopilota
function pause() {
  if (game.paused || ['lobby', 'stats'].includes(game.phase)) return;
  const now = Date.now();
  game.paused = true; game.pausedAt = now;
  if (game.phase === 'question' && game.current) { game.pauseLeft = Math.max(0, game.current.endsAt - now); clearTimeout(game.timer); }
  if (game.phase === 'quiz' && game.quiz?.stage === 'ask') { game.pauseLeft = Math.max(0, game.quiz.endsAt - now); clearTimeout(game.timer); }
  if (game.autoFn) { game.autoLeft = Math.max(1500, game.autoDue - now); clearTimeout(game.autoTimer); }
  broadcast();
}

function resume() {
  if (!game.paused) return;
  const now = Date.now(); const dur = now - game.pausedAt;
  game.paused = false;
  if (game.phase === 'question' && game.current) {
    // przesuwamy zegar o długość pauzy, żeby punkty za szybkość były uczciwe
    game.current.startedAt += dur; game.current.endsAt = now + game.pauseLeft;
    for (const a of game.current.answers.values()) a.t += dur;
    game.timer = setTimeout(reveal, game.pauseLeft + 250);
  }
  if (game.phase === 'quiz' && game.quiz?.stage === 'ask') {
    game.quiz.endsAt = now + game.pauseLeft;
    game.timer = setTimeout(quizReveal, game.pauseLeft + 250);
  }
  if (game.autoFn) schedAuto(game.autoFn, game.autoLeft);
  broadcast();
}

function startQuestion() {
  clearTimers();
  game.idx++;
  if (game.idx >= game.rounds.length) return finish();
  // więcej tytułów = więcej czytania: +5 s za każdy tytuł ponad dwa
  const duration = (game.settings.time + 5 * (game.rounds[game.idx].items.length - 2)) * 1000;
  game.current = { startedAt: Date.now() + 600, endsAt: Date.now() + 600 + duration, duration, answers: new Map(), results: new Map() };
  game.phase = 'question';
  game.timer = setTimeout(reveal, duration + 600 + 250);
  broadcast();
}

function reveal() {
  if (game.phase !== 'question') return;
  clearTimers();
  const r = round(); const correct = correctAnswer(r);
  game.prevRanks = new Map(ranking().map((x) => [x.id, x.rank]));
  for (const p of game.players.values()) {
    const a = game.current.answers.get(p.token);
    if (a && String(a.choice) === String(correct)) {
      p.streak += 1;
      const left = Math.max(0, game.current.endsAt - a.t) / game.current.duration;
      const speed = Math.round(50 * Math.min(1, left));
      const streakMult = p.streak >= 5 ? 2 : p.streak >= 3 ? 1.5 : 1;
      // plansze z większą liczbą tytułów są trudniejsze: 2 karty = 100, 3 = 150, 4 = 200
      const base = r.type === 'pick' ? 100 + 50 * (r.items.length - 2) : 100;
      const points = Math.round((base + speed) * streakMult);
      p.score += points; p.lastGain = points;
      p.correct = (p.correct || 0) + 1; p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
      p.correctTime = (p.correctTime || 0) + (a.t - game.current.startedAt);
      game.current.results.set(p.token, { correct: true, points, base, speed, streak: p.streak, streakMult });
    } else {
      p.streak = 0; p.lastGain = 0;
      game.current.results.set(p.token, { correct: false, points: 0, missed: !a, streak: 0 });
    }
  }
  const st = roundStats();
  game.history.push({
    roundNo: game.idx + 1, n: r.items.length, correct,
    items: r.items.map((q) => ({ title: q.title, real: q.real, year: q.year ?? null })),
    counts: r.items.map((_, i) => st.counts[i] || 0), total: st.total, correctCount: st.correctCount,
  });
  game.phase = 'reveal';
  broadcast();
  if (game.settings.auto) schedAuto(showLeaderboard, 9000);
}

function showLeaderboard() {
  clearTimers();
  if (game.idx >= game.rounds.length - 1) return finish();
  game.phase = 'leaderboard';
  broadcast();
  if (game.settings.auto) schedAuto(afterLeaderboard, 6000);
}

// po rankingu: jeśli następna plansza ma więcej tytułów, najpierw przerwa z ciekawostkami
function afterLeaderboard() {
  const cur = game.rounds[game.idx], nx = game.rounds[game.idx + 1];
  const k = game.settings.quizPerBreak;
  if (nx && cur && nx.items.length > cur.items.length && k > 0 && game.quizQueue.length) {
    game.quizBreak = { items: game.quizQueue.splice(0, k), idx: -1 };
    return nextQuiz();
  }
  startQuestion();
}

function nextQuiz() {
  clearTimers();
  const qb = game.quizBreak;
  qb.idx++;
  if (qb.idx >= qb.items.length) { game.quiz = null; game.quizBreak = null; return startQuestion(); }
  const now = Date.now();
  game.quiz = { fact: qb.items[qb.idx], no: qb.idx + 1, total: qb.items.length, stage: 'ask', endsAt: now + 400 + QUIZ_TIME, duration: QUIZ_TIME, answers: new Map() };
  game.phase = 'quiz';
  game.timer = setTimeout(quizReveal, 400 + QUIZ_TIME + 250);
  broadcast();
}

function quizReveal() {
  if (game.phase !== 'quiz' || game.quiz?.stage !== 'ask') return;
  clearTimers();
  game.quiz.stage = 'reveal';
  broadcast();
  if (game.settings.auto) schedAuto(nextQuiz, 9000);
}

function quizState(host) {
  const q = game.quiz; if (!q) return null;
  const f = q.fact;
  const o = { no: q.no, total: q.total, stage: q.stage, q: f.q, options: f.options, endsAt: q.endsAt, duration: q.duration, answered: q.answers.size };
  if (game.paused && q.stage === 'ask') o.pausedLeft = game.pauseLeft;
  if (q.stage === 'reveal' || host) o.correct = f.correct;
  if (q.stage === 'reveal') {
    o.counts = f.options.map((_, i) => [...q.answers.values()].filter((c) => c === i).length);
    o.fact = f.fact; o.source = f.source;
  }
  return o;
}

function finish() {
  clearTimers();
  game.phase = 'final';
  broadcast();
  if (game.settings.auto) schedAuto(showStats, 15000);
}

function showStats() {
  clearTimers();
  game.phase = 'stats';
  broadcast();
}

// statystyki końcowe: plansze i gracze
function computeStats() {
  const H = game.history.filter((h) => h.total > 0);
  const out = {};
  const pct = (h) => h.correctCount / h.total;
  if (H.length) {
    const easy = [...H].sort((a, b) => pct(b) - pct(a) || b.n - a.n)[0];
    const hard = [...H].sort((a, b) => pct(a) - pct(b) || b.n - a.n)[0];
    out.easiest = { roundNo: easy.roundNo, n: easy.n, title: easy.items[easy.correct].title, pct: pct(easy), votes: easy.correctCount, total: easy.total };
    if (hard !== easy) out.hardest = { roundNo: hard.roundNo, n: hard.n, title: hard.items[hard.correct].title, pct: pct(hard), votes: hard.correctCount, total: hard.total };
    // prawdziwy tytuł, który najczęściej (procentowo) brano za fake
    let trap = null;
    for (const h of H) h.items.forEach((q, i) => {
      if (!q.real) return; const share = h.counts[i] / h.total;
      if (h.counts[i] > 0 && (!trap || share > trap.share)) trap = { roundNo: h.roundNo, title: q.title, year: q.year, share, votes: h.counts[i], total: h.total };
    });
    if (trap) out.trap = trap;
    // najbardziej niejednoznaczna plansza: znormalizowana entropia głosów, tylko 3+ tytuły
    let amb = null;
    for (const h of H) {
      if (h.n < 3 || h.total < 3) continue;
      const e = -h.counts.reduce((acc, c) => (c ? acc + (c / h.total) * Math.log(c / h.total) : acc), 0) / Math.log(h.n);
      if (!amb || e > amb.entropy) amb = { roundNo: h.roundNo, n: h.n, entropy: e, counts: h.counts, correct: h.correct, fake: h.items[h.correct].title };
    }
    if (amb && amb.entropy > 0.5) out.ambiguous = amb;
  }
  const ps = [...game.players.values()];
  const streak = ps.filter((p) => p.bestStreak >= 2).sort((a, b) => b.bestStreak - a.bestStreak)[0];
  if (streak) out.streak = { name: streak.name, value: streak.bestStreak };
  const minCorrect = Math.max(2, Math.ceil(game.history.length / 3));
  const fast = ps.filter((p) => (p.correct || 0) >= minCorrect).sort((a, b) => a.correctTime / a.correct - b.correctTime / b.correct)[0];
  if (fast) out.fastest = { name: fast.name, value: fast.correctTime / fast.correct / 1000 };
  out.rounds = game.history.length;
  out.overall = H.length ? H.reduce((a, h) => a + h.correctCount, 0) / H.reduce((a, h) => a + h.total, 0) : null;
  return out;
}

function next() {
  if (game.phase === 'lobby') return startGame();
  if (game.phase === 'question') return reveal();
  if (game.phase === 'reveal') return showLeaderboard();
  if (game.phase === 'leaderboard') return afterLeaderboard();
  if (game.phase === 'quiz') return game.quiz.stage === 'ask' ? quizReveal() : nextQuiz();
  if (game.phase === 'final') return showStats();
}

function startGame() {
  clearTimers();
  game.rounds = buildRounds(game.settings);
  game.idx = -1;
  game.prevRanks = new Map();
  game.history = [];
  game.quiz = null; game.quizBreak = null; game.quizQueue = shuffle([...FACTS]);
  for (const p of game.players.values()) Object.assign(p, { score: 0, streak: 0, lastGain: 0, correct: 0, bestStreak: 0, correctTime: 0 });
  startQuestion();
}

function resetToLobby(keepPlayers = true) {
  clearTimers();
  game.phase = 'lobby'; game.rounds = []; game.idx = -1; game.current = null; game.prevRanks = new Map(); game.history = [];
  game.quiz = null; game.quizBreak = null;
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
    // bez rozróżniania wielkości liter i spacji na brzegach – PIN wpisywany na telefonie
    if (String(pin ?? '').trim().toLowerCase() !== ADMIN_PIN.toLowerCase()) return cb && cb({ ok: false });
    socket.data.host = true; socket.join('host');
    cb && cb({ ok: true });
    socket.emit('hostState', { ...screenState(), host: true, upcoming: hostUpcoming(), quiz: quizState(true) });
    broadcastSoon();
  });
  const hostOnly = (fn) => (...args) => { if (socket.data.host) fn(...args); };
  socket.on('host:settings', hostOnly((s) => {
    const st = game.settings;
    if (s.rounds) st.rounds = Math.max(3, Math.min(50, parseInt(s.rounds, 10) || 15));
    if (s.time) st.time = Math.max(5, Math.min(60, parseInt(s.time, 10) || 20));
    if (s.auto !== undefined) st.auto = !!s.auto;
    if (s.quizPerBreak !== undefined) st.quizPerBreak = Math.max(0, Math.min(4, parseInt(s.quizPerBreak, 10) || 0));
    broadcast();
  }));
  socket.on('host:next', hostOnly(next));
  socket.on('host:pause', hostOnly(() => (game.paused ? resume() : pause())));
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

  socket.on('player:quiz', (choice, cb) => {
    const p = game.players.get(socket.data.token); const q = game.quiz;
    if (!p || game.phase !== 'quiz' || !q || q.stage !== 'ask' || game.paused) return cb && cb({ ok: false });
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.fact.options.length || q.answers.has(p.token)) return cb && cb({ ok: false });
    q.answers.set(p.token, choice);
    cb && cb({ ok: true });
    const active = [...game.players.values()].filter((x) => x.connected).length;
    if (q.answers.size >= active) { clearTimeout(game.timer); game.timer = setTimeout(quizReveal, 900); }
    broadcastSoon();
  });

  socket.on('player:answer', (choice, cb) => {
    const p = game.players.get(socket.data.token);
    if (!p || game.phase !== 'question' || game.paused) return cb && cb({ ok: false, paused: game.paused });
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
    if (socket.data.host) broadcastSoon();
  });
});

server.listen(PORT, () => {
  console.log(`Czy to arXiv czy to LLM? → http://localhost:${PORT}`);
  console.log(`  ekran:  /screen   gracze: /play   prowadzący: /host`);
  console.log(`  PIN prowadzącego: ${ADMIN_PIN}${process.env.ADMIN_PIN ? ' (z ADMIN_PIN)' : ' (losowy – ustaw ADMIN_PIN)'}`);
  console.log(`  pytań w bazie: ${QUESTIONS.length}`);
});
