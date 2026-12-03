/* wspólne narzędzia dla ekranu, graczy i prowadzącego */
window.G = (() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let offset = 0; // serverNow - clientNow
  const syncClock = (state) => { if (state && state.now) offset = state.now - Date.now(); };
  const now = () => Date.now() + offset;

  // tytuły z arXiv mają czasem LaTeX – minimalne czyszczenie
  const cleanTitle = (t) => String(t).replace(/\$([^$]*)\$/g, '$1').replace(/\\mu/g, 'μ').replace(/\{|\}/g, '');

  const cites = (n) => { const a = n % 10, b = n % 100; return `${(n ?? 0).toLocaleString('pl-PL')} ${n === 1 ? 'cytowanie' : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 'cytowania' : 'cytowań'}`; };
  const fmtNum = (n) => (n == null ? '—' : n.toLocaleString('pl-PL'));
  const kindLabel = (q) => ({ famous: 'klasyk arXiv', arxiv: 'świeżynka z arXiv', absurd: 'prawdziwy absurd z arXiv', fake: 'wymyślone przez LLM' }[q.kind] || '');

  function redacted(seed) {
    let s = 0; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) >>> 0;
    const n = 3 + (s % 3); let h = '';
    for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; h += `<span class="redact" style="width:${3 + (s % 5)}em"></span>`; }
    return h;
  }
  function fakeId(seed) {
    let s = 7; for (const c of seed) s = (s * 33 + c.charCodeAt(0)) >>> 0;
    const cats = ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV', 'stat.ML', 'cs.RO'];
    return { id: `arXiv:????.?????`, cat: cats[s % cats.length] };
  }

  // ------------- confetti
  let cv, ctx, parts = [], raf = null;
  function confetti({ count = 160, colors = ['#1fd8a4', '#ff4f6d', '#ffcb47', '#7c8cff', '#ffffff'], origin = { x: .5, y: .35 }, spread = 1 } = {}) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!cv) { cv = document.createElement('canvas'); cv.id = 'confetti'; document.body.appendChild(cv); ctx = cv.getContext('2d'); }
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < count; i++) {
      const a = (-Math.PI / 2) + (Math.random() - .5) * Math.PI * 1.2 * spread;
      const v = 7 + Math.random() * 11;
      parts.push({ x: origin.x * innerWidth, y: origin.y * innerHeight, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 4 + Math.random() * 6,
        c: colors[(Math.random() * colors.length) | 0], rot: Math.random() * 6, vr: (Math.random() - .5) * .4, life: 0, shape: Math.random() < .3 ? 1 : 0 });
    }
    if (!raf) tick();
  }
  function tick() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life < 260 && p.y < innerHeight + 40);
    for (const p of parts) {
      p.life++; p.vy += .28; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c; ctx.globalAlpha = Math.max(0, 1 - p.life / 260);
      if (p.shape) { ctx.beginPath(); ctx.arc(0, 0, p.r * .55, 0, 7); ctx.fill(); } else ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : (ctx.clearRect(0, 0, innerWidth, innerHeight), null);
  }

  // ------------- snow (tło świąteczne)
  function snow(density = 70) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas'); c.id = 'snow'; document.body.prepend(c); const x = c.getContext('2d');
    let flakes = [];
    const resize = () => { const d = Math.min(2, devicePixelRatio || 1); c.width = innerWidth * d; c.height = innerHeight * d; x.setTransform(d, 0, 0, d, 0, 0);
      flakes = Array.from({ length: density }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: .6 + Math.random() * 2.2, s: .2 + Math.random() * .7, w: Math.random() * 6 })); };
    resize(); addEventListener('resize', resize);
    (function loop(t) {
      x.clearRect(0, 0, innerWidth, innerHeight); x.fillStyle = 'rgba(255,255,255,.55)';
      for (const f of flakes) { f.y += f.s; f.x += Math.sin(t / 1600 + f.w) * .25; if (f.y > innerHeight + 5) { f.y = -5; f.x = Math.random() * innerWidth; }
        x.beginPath(); x.arc(f.x, f.y, f.r, 0, 7); x.fill(); }
      requestAnimationFrame(loop);
    })(0);
  }

  // licznik "odliczający" liczby
  function countUp(el, from, to, ms = 900) {
    const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString('pl-PL'); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }


  // ------------- dźwięki (Web Audio, generowane w locie, bez plików)
  const sfx = (() => {
    let ctx = null, master = null, muted = false;
    try { muted = localStorage.getItem('axllm_muted') === '1'; } catch (e) {}
    const ensure = () => {
      if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination); }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    };
    const tone = (f, t0, dur, { type = 'sine', vol = 0.3, f2 = null, attack = 0.005 } = {}) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t0);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.02);
    };
    const noise = (t0, dur, { vol = 0.2, from = 400, to = 4000, q = 1 } = {}) => {
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur)); const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(from, t0); bp.frequency.exponentialRampToValueAtTime(to, t0 + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(bp); bp.connect(g); g.connect(master); src.start(t0); src.stop(t0 + dur);
    };
    const notes = (arr, step, opts) => { const t = ctx.currentTime; arr.forEach((f, i) => tone(f, t + i * step, opts.dur || 0.25, opts)); };
    const S = {
      tap: () => tone(1400, ctx.currentTime, 0.05, { type: 'triangle', vol: 0.18 }),
      pop: () => tone(520, ctx.currentTime, 0.12, { f2: 1040, vol: 0.2 }),
      tick: () => tone(1000, ctx.currentTime, 0.06, { type: 'square', vol: 0.06 }),
      tickLast: () => tone(1500, ctx.currentTime, 0.09, { type: 'square', vol: 0.09 }),
      whoosh: () => noise(ctx.currentTime, 0.45, { vol: 0.25, from: 300, to: 3500 }),
      start: () => { noise(ctx.currentTime, 0.35, { vol: 0.2, from: 500, to: 3000 }); notes([523, 784], 0.09, { type: 'triangle', vol: 0.15, dur: 0.18 }); },
      stamp: () => { const t = ctx.currentTime; tone(140, t, 0.25, { f2: 60, vol: 0.5 }); noise(t, 0.08, { vol: 0.3, from: 2000, to: 800, q: 0.7 }); },
      drumroll: () => { const t = ctx.currentTime; for (let i = 0; i < 14; i++) noise(t + i * 0.045, 0.05, { vol: 0.08 + i * 0.008, from: 900, to: 700, q: 0.8 }); },
      correct: () => notes([660, 880, 1320], 0.08, { type: 'triangle', vol: 0.22, dur: 0.22 }),
      wrong: () => { const t = ctx.currentTime; tone(220, t, 0.18, { type: 'sawtooth', vol: 0.12, f2: 160 }); tone(165, t + 0.16, 0.28, { type: 'sawtooth', vol: 0.12, f2: 110 }); },
      rank: () => notes([392, 523, 659], 0.07, { type: 'sine', vol: 0.15, dur: 0.2 }),
      fanfare: () => { notes([523, 659, 784, 1047, 784, 1047], 0.13, { type: 'triangle', vol: 0.22, dur: 0.3 }); setTimeout(() => ctx && notes([1047, 1319, 1568], 0.0, { type: 'triangle', vol: 0.14, dur: 0.9 }), 800); },
      card: () => tone(880, ctx.currentTime, 0.08, { type: 'sine', vol: 0.12, f2: 1320 }),
    };
    return {
      play(name) { if (muted || !ensure() || !S[name]) return; try { S[name](); } catch (e) {} },
      unlock() { ensure(); },
      get ready() { return !!ctx && ctx.state === 'running'; },
      get muted() { return muted; },
      toggle() { muted = !muted; try { localStorage.setItem('axllm_muted', muted ? '1' : '0'); } catch (e) {} if (!muted) ensure(); return muted; },
    };
  })();

  return { sfx, $, esc, cites, syncClock, now, cleanTitle, fmtNum, kindLabel, redacted, fakeId, confetti, snow, countUp };
})();
