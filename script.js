/*
 * bejewel — script.js
 * Canvas renderer, animations, input and game flow for the
 * Bejeweled-3-style puzzle. Pure logic lives in engine.js,
 * synthesized sound in audio.js.
 */
(function () {
  'use strict';

  var E = window.BejewelEngine;
  var AU = window.BejewelAudio;
  var VER = '20261208b';

  // ---------------------------------------------------------------- DOM
  function $(id) { return document.getElementById(id); }
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var elScore = $('score'), elBest = $('best'), elMode = $('mode-label');
  var elTimerWrap = $('timer-wrap'), elTimerBar = $('timer-bar'), elTimerText = $('timer-text');
  var screens = { title: $('screen-title'), over: $('screen-over'), paused: $('screen-paused') };
  var elOverlay = $('overlay');
  var elOverTitle = $('over-title'), elOverScore = $('over-score'), elOverBest = $('over-best');
  var elBestClassic = $('best-classic'), elBestArcade = $('best-arcade');
  var btnHint = $('btn-hint'), btnSfx = $('btn-sfx'), btnMusic = $('btn-music'), btnMenu = $('btn-menu');

  // ---------------------------------------------------------------- constants
  var GEM_COLORS = [
    { name: 'ruby',     base: '#ff2d55', light: '#ffa3b8', dark: '#8f0030', shape: 'circle' },
    { name: 'amber',    base: '#ff9f0a', light: '#ffd08a', dark: '#8f4a00', shape: 'diamond' },
    { name: 'topaz',    base: '#ffe135', light: '#fff6a8', dark: '#8f7500', shape: 'square' },
    { name: 'emerald',  base: '#30d158', light: '#a2f2b8', dark: '#0a6e28', shape: 'hex' },
    { name: 'aqua',     base: '#32ade6', light: '#a8e2ff', dark: '#0a5a8f', shape: 'tri' },
    { name: 'sapphire', base: '#5e5ce6', light: '#b3b2ff', dark: '#23218f', shape: 'pent' },
    { name: 'amethyst', base: '#bf5af2', light: '#eab8ff', dark: '#6d1a8f', shape: 'heart' }
  ];
  var SPECIAL_INFO = {
    star:      { label: 'STAR GEM!',   color: '#fff3b0' },
    flame:     { label: 'FLAME GEM!',  color: '#ff9f0a' },
    hyper:     { label: 'HYPER CUBE!', color: '#9fffe0' },
    supernova: { label: 'SUPERNOVA!',  color: '#e0a8ff' }
  };
  var PRAISE = ['', '', 'GOOD', 'EXCELLENT', 'MARVELOUS', 'WONDERFUL', 'UNBELIEVABLE', 'BEJEWELLED!'];
  var ARCADE_SECONDS = 60;
  var IDLE_HINT_S = 5;

  // ---------------------------------------------------------------- utils
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  var Ease = {
    inQuad: function (t) { return t * t; },
    outQuad: function (t) { return t * (2 - t); },
    inOutQuad: function (t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; },
    outCubic: function (t) { var u = t - 1; return u * u * u + 1; },
    inCubic: function (t) { return t * t * t; },
    outBack: function (t) {
      var c1 = 1.70158, c3 = c1 + 1, u = t - 1;
      return 1 + c3 * u * u * u + c1 * u * u;
    }
  };

  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { /* private mode */ } },
    num: function (k, d) { var n = parseInt(this.get(k, d), 10); return isNaN(n) ? d : n; }
  };

  // ---------------------------------------------------------------- state
  var G = {
    mode: null,            // 'classic' | 'arcade'
    engine: null,
    playing: false,
    paused: false,
    over: false,
    score: 0,
    best: { classic: 0, arcade: 0 },
    timeLeft: 0,
    lastTickSec: -1,
    selected: null,        // {r,c}
    hintMove: null,        // {r1,c1,r2,c2}
    idleSince: 0,
    hintCooldownUntil: 0,
    disp: [],              // display grid [r][c] -> {gem,x,y,scale,alpha,squash} | null
    phases: [],
    cur: null,
    seqRes: null,
    boardAlpha: 1,
    particles: [],
    popups: [],
    banners: [],
    fx: [],
    shake: { t: 99, dur: 1, mag: 0 },
    stars: [],
    shooting: null,
    nextShoot: 3,
    W: 0, H: 0, dpr: 1,
    cell: 40, ox: 0, oy: 0, board: 320,
    sprites: null,
    spriteSize: 0,
    time: 0
  };

  var cursor = { r: 4, c: 4, show: false };
  var audioUnlocked = false;
  // ---------------------------------------------------------------- layout
  function cellX(c) { return G.ox + (c + 0.5) * G.cell; }
  function cellY(r) { return G.oy + (r + 0.5) * G.cell; }

  function resize() {
    var stage = $('stage');
    var w = stage.clientWidth || 320, h = stage.clientHeight || 480;
    G.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(w * G.dpr);
    canvas.height = Math.round(h * G.dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    G.W = w; G.H = h;
    var pad = Math.max(8, Math.min(w, h) * 0.045);
    G.board = Math.floor(Math.min(w, h) - pad * 2);
    G.cell = G.board / 8;
    G.ox = Math.round((w - G.board) / 2);
    G.oy = Math.round((h - G.board) / 2);
    makeSprites();
    initStars();
    if (G.disp.length) snapDisp();
  }

  function pointToCell(px, py) {
    var c = Math.floor((px - G.ox) / G.cell), r = Math.floor((py - G.oy) / G.cell);
    if (r < 0 || c < 0 || r > 7 || c > 7) return null;
    return { r: r, c: c };
  }

  // ---------------------------------------------------------------- sprites
  function roundRectPath(g, x, y, w, h, rad) {
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
  }

  function polyPath(g, cx, cy, rad, n, rot) {
    g.beginPath();
    for (var i = 0; i < n; i++) {
      var a = rot + (i * 2 * Math.PI) / n;
      var x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  }

  function heartPath(g, cx, cy, rad) {
    var w = rad * 1.02, h = rad;
    g.beginPath();
    g.moveTo(cx, cy + h * 0.78);
    g.bezierCurveTo(cx - w * 1.5, cy - h * 0.18, cx - w * 0.62, cy - h * 1.12, cx, cy - h * 0.4);
    g.bezierCurveTo(cx + w * 0.62, cy - h * 1.12, cx + w * 1.5, cy - h * 0.18, cx, cy + h * 0.78);
    g.closePath();
  }

  function shapePath(g, shape, cx, cy, rad) {
    switch (shape) {
      case 'circle': g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); break;
      case 'diamond': polyPath(g, cx, cy, rad * 1.1, 4, -Math.PI / 2); break;
      case 'square': roundRectPath(g, cx - rad * 0.86, cy - rad * 0.86, rad * 1.72, rad * 1.72, rad * 0.34); break;
      case 'hex': polyPath(g, cx, cy, rad, 6, -Math.PI / 2); break;
      case 'tri': polyPath(g, cx, cy + rad * 0.16, rad * 1.14, 3, -Math.PI / 2); break;
      case 'pent': polyPath(g, cx, cy, rad, 5, -Math.PI / 2); break;
      case 'heart': heartPath(g, cx, cy, rad); break;
    }
  }

  function makeGemSprite(ci, S, pad) {
    var col = GEM_COLORS[ci];
    var cv = document.createElement('canvas');
    cv.width = cv.height = S + pad * 2;
    var g = cv.getContext('2d');
    var cx = cv.width / 2, cy = cv.height / 2, rad = S * 0.42;
    g.save();
    g.shadowColor = col.base;
    g.shadowBlur = pad * 0.95;
    shapePath(g, col.shape, cx, cy, rad);
    g.fillStyle = col.base;
    g.fill(); g.fill();
    g.restore();
    var grad = g.createRadialGradient(cx - rad * 0.4, cy - rad * 0.5, rad * 0.1, cx, cy, rad * 1.3);
    grad.addColorStop(0, col.light);
    grad.addColorStop(0.45, col.base);
    grad.addColorStop(1, col.dark);
    shapePath(g, col.shape, cx, cy, rad);
    g.fillStyle = grad;
    g.fill();
    g.save();
    g.globalAlpha = 0.3;
    g.strokeStyle = '#ffffff';
    g.lineWidth = Math.max(1, S * 0.022);
    shapePath(g, col.shape, cx, cy, rad * 0.55);
    g.stroke();
    g.restore();
    shapePath(g, col.shape, cx, cy, rad);
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = Math.max(1, S * 0.03);
    g.stroke();
    g.save();
    g.fillStyle = '#ffffff';
    g.globalAlpha = 0.85;
    g.beginPath();
    g.ellipse(cx - rad * 0.34, cy - rad * 0.44, rad * 0.3, rad * 0.16, -0.6, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 0.5;
    g.beginPath();
    g.arc(cx + rad * 0.32, cy + rad * 0.34, rad * 0.09, 0, Math.PI * 2);
    g.fill();
    g.restore();
    return cv;
  }

  function starPath(g, cx, cy, outer, inner, points, rot) {
    g.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var rad = i % 2 === 0 ? outer : inner;
      var a = rot + (i * Math.PI) / points;
      var x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  }

  function makeSpecialSprite(kind, S, pad) {
    var cv = document.createElement('canvas');
    cv.width = cv.height = S + pad * 2;
    var g = cv.getContext('2d');
    var cx = cv.width / 2, cy = cv.height / 2, rad = S * 0.42;
    var i, a;
    if (kind === 'star') {
      g.save();
      g.shadowColor = '#fff3b0'; g.shadowBlur = pad;
      starPath(g, cx, cy, rad * 1.12, rad * 0.42, 4, -Math.PI / 2);
      var sg = g.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad * 1.2);
      sg.addColorStop(0, '#ffffff');
      sg.addColorStop(0.55, '#fff3b0');
      sg.addColorStop(1, '#c99400');
      g.fillStyle = sg;
      g.fill(); g.fill();
      g.restore();
      starPath(g, cx, cy, rad * 1.12, rad * 0.42, 4, -Math.PI / 2);
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = Math.max(1, S * 0.025);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(cx, cy, rad * 0.16, 0, Math.PI * 2);
      g.fill();
    } else if (kind === 'flame') {
      g.save();
      g.shadowColor = '#ff6a00'; g.shadowBlur = pad;
      roundRectPath(g, cx - rad, cy - rad, rad * 2, rad * 2, rad * 0.42);
      var fg = g.createRadialGradient(cx, cy + rad * 0.3, rad * 0.15, cx, cy, rad * 1.35);
      fg.addColorStop(0, '#ffd23e');
      fg.addColorStop(0.5, '#ff6a00');
      fg.addColorStop(1, '#7a1600');
      g.fillStyle = fg;
      g.fill(); g.fill();
      g.restore();
      // flame licks
      g.fillStyle = '#ffe27a';
      for (i = 0; i < 3; i++) {
        var fx = cx + (i - 1) * rad * 0.52;
        g.beginPath();
        g.moveTo(fx - rad * 0.2, cy + rad * 0.42);
        g.quadraticCurveTo(fx - rad * 0.26, cy - rad * 0.1, fx, cy - rad * (0.5 + 0.16 * ((i * 7) % 3)));
        g.quadraticCurveTo(fx + rad * 0.26, cy - rad * 0.1, fx + rad * 0.2, cy + rad * 0.42);
        g.closePath();
        g.fill();
      }
      roundRectPath(g, cx - rad, cy - rad, rad * 2, rad * 2, rad * 0.42);
      g.strokeStyle = 'rgba(255,220,150,0.75)';
      g.lineWidth = Math.max(1, S * 0.03);
      g.stroke();
    } else if (kind === 'hyper') {
      g.save();
      g.shadowColor = '#9fffe0'; g.shadowBlur = pad;
      g.beginPath();
      g.arc(cx, cy, rad, 0, Math.PI * 2);
      var hg = g.createRadialGradient(cx - rad * 0.3, cy - rad * 0.35, rad * 0.1, cx, cy, rad * 1.2);
      hg.addColorStop(0, '#ffffff');
      hg.addColorStop(0.6, '#cfe9ff');
      hg.addColorStop(1, '#5f7fa8');
      g.fillStyle = hg;
      g.fill(); g.fill();
      g.restore();
      // iridescent ring segments
      var hues = [0, 60, 120, 180, 240, 300];
      for (i = 0; i < 6; i++) {
        g.beginPath();
        g.strokeStyle = 'hsla(' + hues[i] + ',95%,65%,0.9)';
        g.lineWidth = rad * 0.2;
        g.arc(cx, cy, rad * 0.72, (i * Math.PI) / 3, ((i + 0.82) * Math.PI) / 3);
        g.stroke();
      }
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(cx, cy, rad * 0.3, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(cx - rad * 0.3, cy - rad * 0.38, rad * 0.22, rad * 0.12, -0.6, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.fill();
    } else if (kind === 'supernova') {
      g.save();
      g.shadowColor = '#c77dff'; g.shadowBlur = pad * 1.1;
      // spikes
      g.fillStyle = '#e0a8ff';
      for (i = 0; i < 8; i++) {
        a = (i * Math.PI) / 4;
        g.beginPath();
        g.moveTo(cx + Math.cos(a - 0.16) * rad * 0.7, cy + Math.sin(a - 0.16) * rad * 0.7);
        g.lineTo(cx + Math.cos(a) * rad * 1.3, cy + Math.sin(a) * rad * 1.3);
        g.lineTo(cx + Math.cos(a + 0.16) * rad * 0.7, cy + Math.sin(a + 0.16) * rad * 0.7);
        g.closePath();
        g.fill();
      }
      polyPath(g, cx, cy, rad * 0.86, 8, Math.PI / 8);
      var ng = g.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
      ng.addColorStop(0, '#ffffff');
      ng.addColorStop(0.4, '#c77dff');
      ng.addColorStop(1, '#3c0a64');
      g.fillStyle = ng;
      g.fill(); g.fill();
      g.restore();
      polyPath(g, cx, cy, rad * 0.86, 8, Math.PI / 8);
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.lineWidth = Math.max(1, S * 0.028);
      g.stroke();
    }
    return cv;
  }

  function makeSprites() {
    var S = Math.max(24, Math.round(G.cell * G.dpr));
    var pad = Math.round(S * 0.16);
    var sprites = { gems: [], specials: {} };
    for (var i = 0; i < GEM_COLORS.length; i++) sprites.gems.push(makeGemSprite(i, S, pad));
    var kinds = ['star', 'flame', 'hyper', 'supernova'];
    for (var k = 0; k < kinds.length; k++) sprites.specials[kinds[k]] = makeSpecialSprite(kinds[k], S, pad);
    G.sprites = sprites;
    G.spriteSize = S + pad * 2;
  }

  // ---------------------------------------------------------------- background
  function initStars() {
    G.stars = [];
    var n = Math.round((G.W * G.H) / 8500);
    for (var i = 0; i < n; i++) {
      G.stars.push({
        x: Math.random() * G.W, y: Math.random() * G.H,
        z: rand(0.25, 1), tw: Math.random() * Math.PI * 2, sp: rand(0.5, 1.8)
      });
    }
  }

  function updateStars(dt) {
    for (var i = 0; i < G.stars.length; i++) {
      var s = G.stars[i];
      s.y += s.z * 5 * dt;
      s.tw += dt * s.sp;
      if (s.y > G.H + 2) { s.y = -2; s.x = Math.random() * G.W; }
    }
    G.nextShoot -= dt;
    if (G.nextShoot <= 0 && !G.shooting) {
      G.shooting = {
        x: rand(G.W * 0.3, G.W * 1.05), y: rand(-30, G.H * 0.35),
        vx: rand(-340, -200), vy: rand(130, 230), t: 0, dur: rand(0.7, 1.2)
      };
      G.nextShoot = rand(4, 10);
    }
    if (G.shooting) {
      var sh = G.shooting;
      sh.t += dt; sh.x += sh.vx * dt; sh.y += sh.vy * dt;
      if (sh.t > sh.dur) G.shooting = null;
    }
  }

  function drawBackground(g) {
    var grad = g.createLinearGradient(0, 0, 0, G.H);
    grad.addColorStop(0, '#0b1030');
    grad.addColorStop(0.55, '#160d38');
    grad.addColorStop(1, '#2a0f45');
    g.fillStyle = grad;
    g.fillRect(0, 0, G.W, G.H);
    var neb = g.createRadialGradient(G.W * 0.2, G.H * 0.25, 0, G.W * 0.2, G.H * 0.25, Math.max(G.W, G.H) * 0.55);
    neb.addColorStop(0, 'rgba(94,92,230,0.13)');
    neb.addColorStop(1, 'rgba(94,92,230,0)');
    g.fillStyle = neb;
    g.fillRect(0, 0, G.W, G.H);
    var neb2 = g.createRadialGradient(G.W * 0.85, G.H * 0.8, 0, G.W * 0.85, G.H * 0.8, Math.max(G.W, G.H) * 0.5);
    neb2.addColorStop(0, 'rgba(50,173,230,0.10)');
    neb2.addColorStop(1, 'rgba(50,173,230,0)');
    g.fillStyle = neb2;
    g.fillRect(0, 0, G.W, G.H);
    for (var i = 0; i < G.stars.length; i++) {
      var s = G.stars[i];
      var a = (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(s.tw))) * s.z;
      g.globalAlpha = a;
      g.fillStyle = '#ffffff';
      var sz = s.z * 1.9;
      g.fillRect(s.x, s.y, sz, sz);
    }
    g.globalAlpha = 1;
    if (G.shooting) {
      var sh = G.shooting;
      var p = sh.t / sh.dur;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = 'rgba(255,255,255,' + (0.8 * (1 - p)).toFixed(3) + ')';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(sh.x, sh.y);
      g.lineTo(sh.x - sh.vx * 0.09, sh.y - sh.vy * 0.09);
      g.stroke();
      g.restore();
    }
  }

  // ---------------------------------------------------------------- fx
  function addParticles(x, y, color, n, opts) {
    opts = opts || {};
    if (G.particles.length > 420) return;
    for (var i = 0; i < n; i++) {
      var a = rand(0, Math.PI * 2), sp = rand(opts.spMin || 40, opts.spMax || 200);
      G.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (opts.up != null ? opts.up : 50),
        grav: opts.grav != null ? opts.grav : 340,
        t: 0, dur: rand(0.35, 0.8),
        size: rand(opts.sizeMin || 1.5, opts.sizeMax || 3.8),
        color: color
      });
    }
  }
  function addRing(x, y, color, r0, r1, dur, w) {
    G.fx.push({ kind: 'ring', x: x, y: y, color: color, r0: r0, r1: r1, t: 0, dur: dur, w: w || 3 });
  }
  function addBeam(r, c, color) { G.fx.push({ kind: 'beam', r: r, c: c, color: color, t: 0, dur: 0.5 }); }
  function addFlash(color, dur) { G.fx.push({ kind: 'flash', color: color, t: 0, dur: dur || 0.35 }); }
  function addBurst(r, c, color, rad) {
    G.fx.push({ kind: 'burst', x: cellX(c), y: cellY(r), color: color, rad: rad, t: 0, dur: 0.42 });
  }
  function addPopup(x, y, text, color, size) {
    G.popups.push({ x: x, y: y, text: text, color: color, size: size || 16, t: 0, dur: 0.95 });
  }
  function addBanner(text, sub, color) {
    G.banners.push({ text: text, sub: sub || '', color: color || '#ffe135', t: 0, dur: 1.2 });
  }
  function addShake(mag, dur) {
    if (mag >= G.shake.mag || G.shake.t >= G.shake.dur) {
      G.shake.mag = mag; G.shake.dur = dur; G.shake.t = 0;
    }
  }

  function updateFx(dt) {
    var i, p;
    for (i = G.particles.length - 1; i >= 0; i--) {
      p = G.particles[i];
      p.t += dt;
      if (p.t >= p.dur) { G.particles.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (i = G.fx.length - 1; i >= 0; i--) {
      G.fx[i].t += dt;
      if (G.fx[i].t >= G.fx[i].dur) G.fx.splice(i, 1);
    }
    for (i = G.popups.length - 1; i >= 0; i--) {
      p = G.popups[i];
      p.t += dt; p.y -= 44 * dt;
      if (p.t >= p.dur) G.popups.splice(i, 1);
    }
    for (i = G.banners.length - 1; i >= 0; i--) {
      G.banners[i].t += dt;
      if (G.banners[i].t >= G.banners[i].dur) G.banners.splice(i, 1);
    }
    if (G.shake.t < G.shake.dur) G.shake.t += dt;
  }

  function drawFxUnder(g) {
    // beams & bursts sit under the gems' pop but above the board
    var i, f, p;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (i = 0; i < G.fx.length; i++) {
      f = G.fx[i];
      p = f.t / f.dur;
      if (f.kind === 'beam') {
        var a = 0.75 * (1 - p);
        var thick = G.cell * (0.85 - 0.55 * p);
        var x = cellX(f.c), y = cellY(f.r);
        var gradH = g.createLinearGradient(G.ox, 0, G.ox + G.board, 0);
        gradH.addColorStop(0, 'rgba(255,255,255,0)');
        gradH.addColorStop(0.5, f.color);
        gradH.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = a;
        g.fillStyle = gradH;
        g.fillRect(G.ox, y - thick / 2, G.board, thick);
        var gradV = g.createLinearGradient(0, G.oy, 0, G.oy + G.board);
        gradV.addColorStop(0, 'rgba(255,255,255,0)');
        gradV.addColorStop(0.5, f.color);
        gradV.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gradV;
        g.fillRect(x - thick / 2, G.oy, thick, G.board);
      } else if (f.kind === 'burst') {
        g.globalAlpha = 0.6 * (1 - p);
        g.strokeStyle = f.color;
        g.lineWidth = 4 * (1 - p) + 1;
        g.beginPath();
        g.arc(f.x, f.y, f.rad * (0.3 + 0.9 * p), 0, Math.PI * 2);
        g.stroke();
      } else if (f.kind === 'ring') {
        g.globalAlpha = 0.8 * (1 - p);
        g.strokeStyle = f.color;
        g.lineWidth = f.w * (1 - p) + 0.5;
        g.beginPath();
        g.arc(f.x, f.y, lerp(f.r0, f.r1, Ease.outCubic(p)), 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.restore();
    g.globalAlpha = 1;
  }

  function drawFxOver(g) {
    var i, p;
    g.save();
    for (i = 0; i < G.particles.length; i++) {
      p = G.particles[i];
      var pr = p.t / p.dur;
      g.globalAlpha = 1 - pr * pr;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (1 - pr * 0.5), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    for (i = 0; i < G.fx.length; i++) {
      var f = G.fx[i];
      if (f.kind !== 'flash') continue;
      p = f.t / f.dur;
      g.save();
      g.globalAlpha = 0.38 * (1 - p);
      g.fillStyle = f.color;
      roundRectPath(g, G.ox - 6, G.oy - 6, G.board + 12, G.board + 12, 16);
      g.fill();
      g.restore();
    }
    g.globalAlpha = 1;
  }

  function drawPopupsAndBanners(g) {
    var i, p;
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (i = 0; i < G.popups.length; i++) {
      p = G.popups[i];
      var pr = p.t / p.dur;
      g.globalAlpha = pr < 0.7 ? 1 : 1 - (pr - 0.7) / 0.3;
      g.font = '700 ' + Math.round(p.size) + 'px "Press Start 2P", monospace';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(0,0,0,0.65)';
      g.strokeText(p.text, p.x, p.y);
      g.fillStyle = p.color;
      g.fillText(p.text, p.x, p.y);
    }
    for (i = 0; i < G.banners.length; i++) {
      var b = G.banners[i];
      var bp = b.t / b.dur;
      var scale = bp < 0.18 ? Ease.outBack(bp / 0.18) : 1;
      var alpha = bp < 0.72 ? 1 : 1 - (bp - 0.72) / 0.28;
      var cx = G.W / 2, cy = G.oy + G.board * 0.42;
      g.save();
      g.globalAlpha = alpha;
      g.translate(cx, cy);
      g.scale(scale, scale);
      g.font = '700 ' + Math.round(Math.min(30, G.W * 0.055)) + 'px "Press Start 2P", monospace';
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.strokeText(b.text, 0, 0);
      g.fillStyle = b.color;
      g.fillText(b.text, 0, 0);
      if (b.sub) {
        g.font = '700 ' + Math.round(Math.min(18, G.W * 0.035)) + 'px "Press Start 2P", monospace';
        g.strokeText(b.sub, 0, Math.min(38, G.W * 0.075));
        g.fillStyle = '#ffffff';
        g.fillText(b.sub, 0, Math.min(38, G.W * 0.075));
      }
      g.restore();
    }
    g.restore();
    g.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- display grid
  function rebuildDisp() {
    var e = G.engine;
    G.disp = [];
    if (!e) return;
    for (var r = 0; r < 8; r++) {
      G.disp[r] = [];
      for (var c = 0; c < 8; c++) {
        var gem = e.gemAt(r, c);
        G.disp[r][c] = gem ? { gem: gem, x: cellX(c), y: cellY(r), scale: 1, alpha: 1, squash: 0 } : null;
      }
    }
    G.boardAlpha = 1;
  }

  function snapDisp() {
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var d = G.disp[r] && G.disp[r][c];
        if (d) { d.x = cellX(c); d.y = cellY(r); d.scale = 1; d.alpha = 1; d.squash = 0; }
      }
    }
  }

  function busy() { return !!(G.cur || G.phases.length); }

  // ---------------------------------------------------------------- phases
  function queueInvalid(a, b) {
    AU.play('invalid');
    G.phases.push({ kind: 'swap', a: a, b: b, dur: 0.15, revert: true });
    G.phases.push({ kind: 'swap', a: b, b: a, dur: 0.17, revert: true });
  }

  function queueResult(res, from, to) {
    if (!res.ok) {
      G.seqRes = null;
      if (res.reason === 'nomatch' && from && to) queueInvalid(from, to);
      return;
    }
    G.seqRes = res;
    AU.play('swap');
    G.phases.push({ kind: 'swap', a: res.swap.a, b: res.swap.b, dur: 0.17 });
    var prevActivate = false;
    for (var i = 0; i < res.steps.length; i++) {
      var s = res.steps[i];
      if (s.type === 'activate') {
        G.phases.push({ kind: 'activate', acts: s.activations, dur: 0.5 });
        prevActivate = true;
      } else if (s.type === 'clear') {
        // The activate step already carries every activation FX cue, so the
        // clear step that follows it must not replay chain effects.
        G.phases.push({ kind: 'clear', step: s, chainFx: !prevActivate, dur: 0.32 });
        prevActivate = false;
      } else if (s.type === 'fall') {
        var maxD = 1;
        for (var mi = 0; mi < s.moves.length; mi++) maxD = Math.max(maxD, s.moves[mi].toR - s.moves[mi].fromR);
        for (var si = 0; si < s.spawns.length; si++) maxD = Math.max(maxD, s.spawns[si].r - s.spawns[si].fromRow);
        G.phases.push({ kind: 'fall', step: s, dur: Math.min(0.72, 0.17 + 0.05 * maxD) });
      } else if (s.type === 'shuffle') {
        G.phases.push({ kind: 'shuffle', moves: s.moves, dur: 0.55 });
      }
    }
  }

  function fireActivationFx(ch, withSound) {
    var x = cellX(ch.c), y = cellY(ch.r);
    var col = ch.color != null && GEM_COLORS[ch.color] ? GEM_COLORS[ch.color].base : null;
    if (ch.kind === 'flame') {
      addBurst(ch.r, ch.c, '#ff9f0a', G.cell * 1.7);
      addShake(5, 0.3);
      if (withSound) AU.play('flame');
    } else if (ch.kind === 'star') {
      addBeam(ch.r, ch.c, '#fff3b0');
      addShake(4, 0.3);
      if (withSound) AU.play('star');
    } else if (ch.kind === 'hyper') {
      addFlash(col || '#9fffe0', 0.45);
      addShake(9, 0.4);
      if (withSound) AU.play('hyper');
      if (col) {
        for (var i = 0; i < 8; i++) addParticles(rand(G.ox, G.ox + G.board), rand(G.oy, G.oy + G.board), col, 5, { grav: 120, spMax: 120 });
      }
    } else if (ch.kind === 'supernova') {
      addBeam(ch.r, ch.c, '#e0a8ff');
      addBurst(ch.r, ch.c, '#e0a8ff', G.cell * 2.5);
      addShake(10, 0.45);
      if (withSound) AU.play('hyper');
    }
    addRing(x, y, '#ffffff', G.cell * 0.2, G.cell * 1.4, 0.35, 3);
  }

  function startActivate(p) {
    for (var i = 0; i < p.acts.length; i++) fireActivationFx(p.acts[i], true);
  }

  function startClear(p) {
    var step = p.step;
    AU.play('match', step.cascade);
    var cx = 0, cy = 0, i;
    for (i = 0; i < step.cells.length; i++) {
      var cell = step.cells[i];
      var d = G.disp[cell.r] && G.disp[cell.r][cell.c];
      var col = cell.gem && cell.gem.color >= 0 ? GEM_COLORS[cell.gem.color].base : '#ffffff';
      addParticles(cellX(cell.c), cellY(cell.r), col, 9);
      if (d && !d.born) { d.popping = true; d.popDelay = (i % 6) * 0.018; }
      cx += cellX(cell.c); cy += cellY(cell.r);
    }
    for (i = 0; i < step.created.length; i++) {
      var cr = step.created[i];
      var info = SPECIAL_INFO[cr.gem.special] || { label: 'GEM!', color: '#ffffff' };
      var dd = G.disp[cr.r] && G.disp[cr.r][cr.c];
      if (dd) { dd.gem = cr.gem; dd.born = true; dd.bornT = 0; }
      addRing(cellX(cr.c), cellY(cr.r), info.color, G.cell * 0.2, G.cell * 1.15, 0.4, 3);
      addPopup(cellX(cr.c), cellY(cr.r) - G.cell * 0.72, info.label, info.color, Math.max(9, G.cell * 0.24));
      AU.play(cr.gem.special === 'supernova' ? 'hyper' : cr.gem.special);
    }
    if (p.chainFx) {
      for (i = 0; i < step.chains.length; i++) fireActivationFx(step.chains[i], true);
    }
    if (step.cells.length) {
      cx /= step.cells.length; cy /= step.cells.length;
      addPopup(cx, cy, '+' + step.score, '#ffffff', Math.max(11, G.cell * 0.3));
    }
    G.score += step.score;
    updateHud();
    if (step.cascade >= 2) {
      var praise = PRAISE[Math.min(step.cascade, PRAISE.length - 1)];
      addBanner('CASCADE ×' + step.cascade, praise, '#ffe135');
      addShake(3 + step.cascade, 0.25);
    }
    if (step.cells.length >= 10) addShake(6, 0.3);
  }

  function beginTransit(moves) {
    var movers = [], i, m, d;
    for (i = 0; i < moves.length; i++) {
      m = moves[i];
      d = G.disp[m.fromR] && G.disp[m.fromR][m.fromC];
      if (d) movers.push({ d: d, m: m, fx: d.x, fy: d.y });
    }
    for (i = 0; i < moves.length; i++) G.disp[moves[i].fromR][moves[i].fromC] = null;
    for (i = 0; i < movers.length; i++) {
      m = movers[i].m; d = movers[i].d;
      d.fromX = movers[i].fx; d.fromY = movers[i].fy;
      d.tx = cellX(m.toC); d.ty = cellY(m.toR);
      G.disp[m.toR][m.toC] = d;
    }
    return movers;
  }

  function startFall(p) {
    var step = p.step, i;
    p.movers = beginTransit(step.moves);
    for (i = 0; i < step.spawns.length; i++) {
      var s = step.spawns[i];
      G.disp[s.r][s.c] = {
        gem: s.gem, x: cellX(s.c), y: cellY(s.fromRow),
        fromX: cellX(s.c), fromY: cellY(s.fromRow),
        tx: cellX(s.c), ty: cellY(s.r),
        scale: 1, alpha: 1, squash: 0
      };
      p.movers.push({ d: G.disp[s.r][s.c], m: s, fx: cellX(s.c), fy: cellY(s.fromRow) });
    }
  }

  function startShuffle(p) {
    p.movers = beginTransit(p.moves);
  }

  function startPhase(p) {
    G.cur = p;
    p.t = 0;
    if (p.kind === 'swap') {
      p.da = G.disp[p.a.r] && G.disp[p.a.r][p.a.c];
      p.db = G.disp[p.b.r] && G.disp[p.b.r][p.b.c];
      p.daFrom = p.da ? { x: p.da.x, y: p.da.y } : null;
      p.dbFrom = p.db ? { x: p.db.x, y: p.db.y } : null;
    } else if (p.kind === 'activate') startActivate(p);
    else if (p.kind === 'clear') startClear(p);
    else if (p.kind === 'fall') startFall(p);
    else if (p.kind === 'shuffle') startShuffle(p);
    else if (p.kind === 'reset') p.did = false;
  }

  function updateSwap(p, prog) {
    var ep = p.revert ? Ease.inOutQuad(prog) : Ease.outBack(prog);
    var tbx = cellX(p.b.c), tby = cellY(p.b.r);
    var tax = cellX(p.a.c), tay = cellY(p.a.r);
    if (p.da && p.daFrom) { p.da.x = lerp(p.daFrom.x, tbx, ep); p.da.y = lerp(p.daFrom.y, tby, ep); }
    if (p.db && p.dbFrom) { p.db.x = lerp(p.dbFrom.x, tax, ep); p.db.y = lerp(p.dbFrom.y, tay, ep); }
  }

  function endSwap(p) {
    if (p.revert) return; // positions carry into the return phase
    var t = G.disp[p.a.r][p.a.c];
    G.disp[p.a.r][p.a.c] = G.disp[p.b.r][p.b.c];
    G.disp[p.b.r][p.b.c] = t;
    var da = G.disp[p.a.r][p.a.c], db = G.disp[p.b.r][p.b.c];
    if (da) { da.x = cellX(p.a.c); da.y = cellY(p.a.r); da.scale = 1; }
    if (db) { db.x = cellX(p.b.c); db.y = cellY(p.b.r); db.scale = 1; }
  }

  function updateClear(p, prog) {
    var step = p.step, i, d, pp;
    for (i = 0; i < step.cells.length; i++) {
      d = G.disp[step.cells[i].r] && G.disp[step.cells[i].r][step.cells[i].c];
      if (!d || !d.popping) continue;
      pp = clamp((p.t - d.popDelay) / (p.dur * 0.82), 0, 1);
      if (pp < 0.3) d.scale = 1 + 0.45 * (pp / 0.3);
      else d.scale = Math.max(0, 1.45 * (1 - (pp - 0.3) / 0.7));
      d.alpha = pp < 0.55 ? 1 : Math.max(0, 1 - (pp - 0.55) / 0.45);
    }
    for (i = 0; i < step.created.length; i++) {
      d = G.disp[step.created[i].r] && G.disp[step.created[i].r][step.created[i].c];
      if (d && d.born) d.scale = Ease.outBack(clamp(p.t / 0.3, 0, 1));
    }
  }

  function endClear(p) {
    var step = p.step, i;
    for (i = 0; i < step.cells.length; i++) {
      var d = G.disp[step.cells[i].r][step.cells[i].c];
      if (d && d.popping) G.disp[step.cells[i].r][step.cells[i].c] = null;
    }
    for (i = 0; i < step.created.length; i++) {
      var dd = G.disp[step.created[i].r][step.created[i].c];
      if (dd) { dd.born = false; dd.scale = 1; dd.alpha = 1; }
    }
  }

  function updateTransit(p, prog) {
    var ep = p.kind === 'shuffle' ? Ease.inOutQuad(prog) : Ease.inQuad(prog);
    for (var i = 0; i < p.movers.length; i++) {
      var d = p.movers[i].d;
      d.x = lerp(p.movers[i].fx, d.tx, ep);
      d.y = lerp(p.movers[i].fy, d.ty, ep);
      if (p.kind === 'fall' && prog > 0.82) {
        d.squash = Math.sin(((prog - 0.82) / 0.18) * Math.PI) * 0.22;
      } else {
        d.squash = 0;
      }
    }
  }

  function updateReset(p, prog) {
    if (prog < 0.5) {
      G.boardAlpha = 1 - prog * 2;
    } else {
      if (!p.did) { p.did = true; rebuildDisp(); }
      G.boardAlpha = (prog - 0.5) * 2;
    }
  }

  function endPhase(p) {
    if (p.kind === 'swap') endSwap(p);
    else if (p.kind === 'clear') endClear(p);
    else if (p.kind === 'fall') { snapDisp(); AU.play('drop'); }
    else if (p.kind === 'shuffle' || p.kind === 'reset') rebuildDisp();
    G.cur = null;
  }

  function updatePhases(dt) {
    if (!G.cur && G.phases.length) startPhase(G.phases.shift());
    if (!G.cur) {
      if (G.seqRes) seqDone();
      return;
    }
    var p = G.cur;
    p.t += dt;
    var prog = clamp(p.t / p.dur, 0, 1);
    if (p.kind === 'swap') updateSwap(p, prog);
    else if (p.kind === 'clear') updateClear(p, prog);
    else if (p.kind === 'fall' || p.kind === 'shuffle') updateTransit(p, prog);
    else if (p.kind === 'reset') updateReset(p, prog);
    if (p.t >= p.dur) endPhase(p);
  }

  function seqDone() {
    G.seqRes = null;
    rebuildDisp();
    if (!G.playing || G.over) return;
    if (G.engine.findMoves().length === 0) {
      addBanner('NO MOVES', 'SHUFFLING…', '#32ade6');
      AU.play('shuffle');
      var res = G.engine.reshuffle();
      if (res.type === 'shuffle') G.phases.push({ kind: 'shuffle', moves: res.moves, dur: 0.55 });
      else G.phases.push({ kind: 'reset', dur: 0.6 });
    }
    G.idleSince = G.time;
  }

  // ---------------------------------------------------------------- input
  var pointer = { down: false, id: null, startCell: null, startXY: null, moved: false };

  function canvasXY(ev) {
    var rect = canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function canInput() {
    return G.playing && !G.over && !G.paused && !busy();
  }

  function markInput() {
    G.idleSince = G.time;
    G.hintMove = null;
  }

  function selectCell(cell) {
    G.selected = cell;
    AU.play('select');
  }

  function clearSelection() { G.selected = null; }

  function attemptSwap(from, to) {
    if (!G.engine || !canInput() || !from || !to) return;
    var res = G.engine.trySwap(from.r, from.c, to.r, to.c);
    if (res.ok) {
      G.hintMove = null;
      queueResult(res, from, to);
    } else if (res.reason === 'nomatch') {
      clearSelection();
      queueResult(res, from, to);
    } else if (res.reason === 'empty') {
      AU.play('invalid');
    }
  }

  function handleTap(cell) {
    markInput();
    var sel = G.selected;
    if (!sel) { selectCell(cell); return; }
    if (sel.r === cell.r && sel.c === cell.c) { clearSelection(); AU.play('click'); return; }
    if (Math.abs(sel.r - cell.r) + Math.abs(sel.c - cell.c) === 1) {
      var from = sel;
      clearSelection();
      attemptSwap(from, cell);
    } else {
      selectCell(cell);
    }
  }

  canvas.addEventListener('pointerdown', function (ev) {
    ev.preventDefault();
    unlockAudio();
    if (!canInput()) return;
    var xy = canvasXY(ev);
    pointer.down = true;
    pointer.id = ev.pointerId;
    pointer.startCell = pointToCell(xy.x, xy.y);
    pointer.startXY = xy;
    pointer.moved = false;
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* noop */ }
    }
  });

  canvas.addEventListener('pointermove', function (ev) {
    if (!pointer.down || ev.pointerId !== pointer.id) return;
    var xy = canvasXY(ev);
    var dx = xy.x - pointer.startXY.x, dy = xy.y - pointer.startXY.y;
    var thresh = G.cell * 0.38;
    if (Math.abs(dx) > thresh || Math.abs(dy) > thresh) {
      pointer.moved = true;
      pointer.down = false;
      var from = pointer.startCell;
      var dr = 0, dc = 0;
      if (Math.abs(dx) > Math.abs(dy)) dc = dx > 0 ? 1 : -1;
      else dr = dy > 0 ? 1 : -1;
      clearSelection();
      markInput();
      if (from) attemptSwap(from, { r: from.r + dr, c: from.c + dc });
    }
  });

  canvas.addEventListener('pointerup', function (ev) {
    if (!pointer.down || ev.pointerId !== pointer.id) return;
    pointer.down = false;
    if (!pointer.moved && pointer.startCell && canInput()) handleTap(pointer.startCell);
  });

  canvas.addEventListener('pointercancel', function () { pointer.down = false; });
  canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });

  window.addEventListener('keydown', function (ev) {
    if (!G.playing || G.over || G.paused) return;
    var k = ev.key, used = true;
    if (k === 'ArrowUp') moveCursorOrSwap(0, -1);
    else if (k === 'ArrowDown') moveCursorOrSwap(0, 1);
    else if (k === 'ArrowLeft') moveCursorOrSwap(-1, 0);
    else if (k === 'ArrowRight') moveCursorOrSwap(1, 0);
    else if (k === ' ' || k === 'Enter') {
      cursor.show = true;
      handleTap({ r: cursor.r, c: cursor.c });
    } else used = false;
    if (used) { ev.preventDefault(); markInput(); }
  });

  function moveCursorOrSwap(dr, dc) {
    cursor.show = true;
    if (G.selected && canInput()) {
      var to = { r: G.selected.r + dr, c: G.selected.c + dc };
      if (to.r >= 0 && to.c >= 0 && to.r < 8 && to.c < 8) {
        var from = G.selected;
        clearSelection();
        cursor.r = to.r; cursor.c = to.c;
        attemptSwap(from, to);
        return;
      }
    }
    cursor.r = clamp(cursor.r + dr, 0, 7);
    cursor.c = clamp(cursor.c + dc, 0, 7);
  }

  // ---------------------------------------------------------------- hint
  function updateIdleHint() {
    if (!G.playing || G.over || G.paused || busy()) return;
    if (!G.hintMove && G.time - G.idleSince > IDLE_HINT_S) {
      G.hintMove = G.engine.hint();
      if (G.hintMove) AU.play('hint');
    }
  }

  function showHintNow() {
    if (!canInput() || G.time < G.hintCooldownUntil) return;
    G.hintMove = G.engine.hint();
    G.hintCooldownUntil = G.time + 3;
    if (G.hintMove) AU.play('hint');
    markInput();
  }

  // ---------------------------------------------------------------- flow
  function showScreen(name) {
    var key;
    for (key in screens) {
      if (screens.hasOwnProperty(key)) screens[key].classList.toggle('hidden', key !== name);
    }
    elOverlay.classList.toggle('hidden', !name);
  }

  function updateHud() {
    elScore.textContent = String(G.score);
    elBest.textContent = String((G.mode && G.best[G.mode]) || 0);
    elBestClassic.textContent = String(G.best.classic);
    elBestArcade.textContent = String(G.best.arcade);
  }

  function startGame(mode) {
    G.mode = mode;
    G.engine = new E.Engine({ seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 });
    G.score = 0;
    G.playing = true;
    G.over = false;
    G.paused = false;
    G.selected = null;
    G.hintMove = null;
    G.idleSince = G.time;
    G.phases = [];
    G.cur = null;
    G.seqRes = null;
    G.particles = [];
    G.popups = [];
    G.banners = [];
    G.fx = [];
    G.boardAlpha = 1;
    G.timeLeft = ARCADE_SECONDS;
    G.lastTickSec = -1;
    G.hintCooldownUntil = 0;
    cursor.show = false;
    cursor.r = 4; cursor.c = 4;
    elTimerWrap.classList.toggle('hidden', mode !== 'arcade');
    elMode.textContent = mode === 'arcade' ? 'ARCADE' : 'CLASSIC';
    rebuildDisp();
    updateHud();
    showScreen(null);
    unlockAudio();
    AU.play('click');
    if (AU.isMusicOn()) AU.startMusic();
  }

  function toTitle() {
    G.playing = false;
    G.over = false;
    G.paused = false;
    G.mode = null;
    G.phases = [];
    G.cur = null;
    G.seqRes = null;
    G.selected = null;
    G.hintMove = null;
    elTimerWrap.classList.add('hidden');
    updateHud();
    showScreen('title');
  }

  function endGame() {
    if (G.over) return;
    G.over = true;
    G.playing = false;
    AU.play('timeup');
    var isBest = false;
    if (G.score > G.best[G.mode]) {
      G.best[G.mode] = G.score;
      store.set('bejewel.best.' + G.mode, G.best[G.mode]);
      isBest = true;
    }
    updateHud();
    window.setTimeout(function () {
      AU.play(isBest ? 'fanfare' : 'gameover');
      elOverTitle.textContent = "TIME'S UP!";
      elOverScore.textContent = String(G.score);
      elOverBest.classList.toggle('hidden', !isBest);
      showScreen('over');
      if (window.HighScores) HighScores.check('bejewel', G.score);
    }, 700);
  }

  function updateTimer(dt) {
    G.timeLeft -= dt;
    var sec = Math.max(0, Math.ceil(G.timeLeft));
    if (sec !== G.lastTickSec) {
      G.lastTickSec = sec;
      elTimerText.textContent = String(sec);
      if (sec <= 5 && sec > 0) AU.play('tick');
    }
    elTimerBar.style.width = (clamp(G.timeLeft / ARCADE_SECONDS, 0, 1) * 100).toFixed(2) + '%';
    elTimerBar.classList.toggle('danger', G.timeLeft <= 10);
    if (G.timeLeft <= 0) endGame();
  }

  function pauseGame() {
    if (demoActive) return; // attract demo: never show the pause screen over the title
    if (!G.playing || G.over || G.paused) return;
    G.paused = true;
    showScreen('paused');
  }

  function resumeGame() {
    if (!G.paused) return;
    G.paused = false;
    showScreen(null);
    AU.play('click');
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseGame();
  });
  window.addEventListener('blur', pauseGame);

  // ---------------------------------------------------------------- audio wiring
  function unlockAudio() {
    if (audioUnlocked) { AU.resume(); return; }
    audioUnlocked = true;
    AU.init();
    AU.resume();
    if (AU.isMusicOn()) AU.startMusic();
  }

  function refreshAudioButtons() {
    btnSfx.textContent = AU.isMuted() ? 'SFX OFF' : 'SFX ON';
    btnSfx.classList.toggle('off', AU.isMuted());
    btnMusic.textContent = AU.isMusicOn() ? 'MUSIC ON' : 'MUSIC OFF';
    btnMusic.classList.toggle('off', !AU.isMusicOn());
  }

  btnSfx.addEventListener('click', function () {
    unlockAudio();
    AU.setMuted(!AU.isMuted());
    store.set('bejewel.sfx', AU.isMuted() ? '0' : '1');
    refreshAudioButtons();
    AU.play('click');
  });

  btnMusic.addEventListener('click', function () {
    unlockAudio();
    var on = !AU.isMusicOn();
    AU.setMusicOn(on);
    store.set('bejewel.music', on ? '1' : '0');
    if (on) AU.startMusic(); else AU.stopMusic();
    refreshAudioButtons();
    AU.play('click');
  });

  $('btn-classic').addEventListener('click', function () { startGame('classic'); });
  $('btn-arcade').addEventListener('click', function () { startGame('arcade'); });
  $('btn-again').addEventListener('click', function () { startGame(G.mode || 'classic'); });
  $('btn-title').addEventListener('click', function () { AU.play('click'); toTitle(); });
  $('btn-resume').addEventListener('click', resumeGame);
  btnMenu.addEventListener('click', function () { AU.play('click'); toTitle(); });
  btnHint.addEventListener('click', function () { unlockAudio(); showHintNow(); });

  // ---------------------------------------------------------------- attract mode
  // Sequential screens: title (own overlay) → scores → rules → demo, looping.
  // During the 'demo' screen a self-playing classic-mode board runs while the
  // component hides its own screens. Any first input ends attract.
  var demoActive = false;
  var demoTimer = null;
  var offAttract = null;
  var attractLive = false;

  function demoTick() {
    if (!demoActive) return;
    demoTimer = window.setTimeout(function () {
      if (!demoActive) return;
      try {
        if (G.playing && !G.over && !G.paused && G.engine && !busy() && !G.seqRes) {
          var moves = G.engine.findMoves();
          if (moves && moves.length) {
            var mv = moves[(Math.random() * moves.length) | 0];
            G.selected = { r: mv.r1, c: mv.c1 }; // telegraph the choice
            G.hintMove = mv;
            window.setTimeout(function () {
              if (!demoActive) return;
              G.selected = null;
              attemptSwap({ r: mv.r1, c: mv.c1 }, { r: mv.r2, c: mv.c2 });
            }, 420);
          }
        }
      } catch (e) { /* the demo must never break the page */ }
      demoTick();
    }, 650 + Math.random() * 550);
  }

  function demoStart() {
    if (demoActive) return;
    demoActive = true;
    startGame('classic'); // fresh engine; silent until first user gesture
    showScreen(null);     // the demo board plays behind the component's demo screen
    demoTick();
  }

  function demoStop() {
    demoActive = false;
    if (demoTimer) { window.clearTimeout(demoTimer); demoTimer = null; }
    toTitle(); // idempotent — safe even if the demo never ran
  }

  function onAttractScreen(name) {
    if (name === 'demo') demoStart();
    else if (name === 'title') demoStop();
    else showScreen(null); // scores/rules: hosted screen covers the stage — hide app-level overlay
  }

  function startAttract() {
    if (attractLive || !window.HighScores) return;
    attractLive = true;
    HighScores.attract('bejewel', {
      rules: [
        'SWAP ADJACENT GEMS TO MATCH 3+',
        'MATCH 4 \u2192 FLAME GEM \u00b7 L/T/+ \u2192 STAR GEM',
        'MATCH 5 \u2192 HYPER CUBE \u00b7 6+ \u2192 SUPERNOVA',
        'SPECIALS FIRE WHEN SWAPPED WITH ANY GEM',
        'ARCADE MODE: 60 SECOND SCORE ATTACK',
      ],
      tagline: 'A BEJEWELED-STYLE PUZZLE',
      prompt: 'CHOOSE A MODE TO PLAY',
      ownTitle: true,
      host: '#stage', // attract screens draw inside the game stage, not the viewport
      onScreen: onAttractScreen,
    });
    offAttract = HighScores.onFirstInput(endAttract);
  }

  function endAttract() {
    if (!attractLive) return;
    attractLive = false;
    if (offAttract) { offAttract(); offAttract = null; }
    HighScores.attractStop();
    demoStop();
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    G.best.classic = store.num('bejewel.best.classic', 0);
    G.best.arcade = store.num('bejewel.best.arcade', 0);
    AU.setMuted(store.get('bejewel.sfx', '1') === '0');
    AU.setMusicOn(store.get('bejewel.music', '1') === '1');
    refreshAudioButtons();
    resize();
    updateHud();
    showScreen('title');
    startAttract();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { window.setTimeout(resize, 150); });
    window.requestAnimationFrame(frame);
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js?v=' + VER)['catch'](function () { /* offline optional */ });
      });
    }
  }

  boot();

  // ---------------------------------------------------------------- render
  function drawBoard(g) {
    var x = G.ox, y = G.oy, s = G.board;
    var rad = Math.min(18, G.cell * 0.35);
    g.save();
    roundRectPath(g, x - 9, y - 9, s + 18, s + 18, rad + 7);
    g.fillStyle = 'rgba(8,6,26,0.66)';
    g.fill();
    g.strokeStyle = 'rgba(150,130,255,0.45)';
    g.lineWidth = 2;
    g.stroke();
    roundRectPath(g, x, y, s, s, rad);
    g.save();
    g.clip();
    var r, c;
    for (r = 0; r < 8; r++) {
      for (c = 0; c < 8; c++) {
        if ((r + c) % 2 === 0) {
          g.fillStyle = 'rgba(255,255,255,0.035)';
          g.fillRect(x + c * G.cell, y + r * G.cell, G.cell, G.cell);
        }
      }
    }
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 1;
    g.beginPath();
    for (r = 1; r < 8; r++) {
      g.moveTo(x, y + r * G.cell); g.lineTo(x + s, y + r * G.cell);
      g.moveTo(x + r * G.cell, y); g.lineTo(x + r * G.cell, y + s);
    }
    g.stroke();
    g.restore();
    g.restore();
  }

  function drawSpecialFx(g, d, time) {
    var x = d.x, y = d.y, cell = G.cell;
    g.save();
    g.globalCompositeOperation = 'lighter';
    if (d.gem.special === 'flame') {
      var pul = 0.2 + 0.12 * Math.sin(time * 13 + d.gem.id);
      var fg = g.createRadialGradient(x, y, cell * 0.08, x, y, cell * 0.75);
      fg.addColorStop(0, 'rgba(255,170,60,' + pul.toFixed(3) + ')');
      fg.addColorStop(1, 'rgba(255,80,0,0)');
      g.fillStyle = fg;
      g.beginPath();
      g.arc(x, y, cell * 0.75, 0, Math.PI * 2);
      g.fill();
    } else if (d.gem.special === 'star') {
      g.translate(x, y);
      g.rotate(time * 1.1 + d.gem.id);
      g.globalAlpha = 0.35 + 0.25 * Math.sin(time * 5 + d.gem.id);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(-cell * 0.52, 0); g.lineTo(cell * 0.52, 0);
      g.moveTo(0, -cell * 0.52); g.lineTo(0, cell * 0.52);
      g.stroke();
    } else if (d.gem.special === 'hyper') {
      var hue = (time * 70 + d.gem.id * 47) % 360;
      g.globalAlpha = 0.45;
      g.strokeStyle = 'hsl(' + hue.toFixed(0) + ',95%,65%)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(x, y, cell * (0.46 + 0.04 * Math.sin(time * 4 + d.gem.id)), 0, Math.PI * 2);
      g.stroke();
    } else if (d.gem.special === 'supernova') {
      g.globalAlpha = 0.45 + 0.3 * Math.sin(time * 4 + d.gem.id);
      g.strokeStyle = '#e0a8ff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, cell * (0.5 + 0.05 * Math.sin(time * 3.4)), 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  }

  function drawGem(g, d, r, c, time) {
    var spr = d.gem.special
      ? G.sprites.specials[d.gem.special]
      : G.sprites.gems[d.gem.color >= 0 ? d.gem.color : 0];
    if (!spr) return;
    var size = G.spriteSize / G.dpr;
    var sel = G.selected && G.selected.r === r && G.selected.c === c;
    var scale = d.scale * (sel ? 1 + 0.06 * Math.sin(time * 7) : 1);
    var sx = scale * (1 + (d.squash || 0) * 0.7);
    var sy = scale * (1 - (d.squash || 0));
    g.save();
    g.globalAlpha = clamp(d.alpha, 0, 1) * G.boardAlpha;
    g.translate(d.x, d.y);
    g.scale(sx, sy);
    g.drawImage(spr, -size / 2, -size / 2, size, size);
    g.restore();
    if (d.gem.special && d.alpha > 0.5 && G.boardAlpha > 0.5) drawSpecialFx(g, d, time);
  }

  function drawCellOutline(g, r, c, color, w) {
    var x = G.ox + c * G.cell, y = G.oy + r * G.cell;
    g.save();
    g.strokeStyle = color;
    g.lineWidth = w;
    roundRectPath(g, x + 2, y + 2, G.cell - 4, G.cell - 4, G.cell * 0.18);
    g.stroke();
    g.restore();
  }

  function drawGems(g, time) {
    g.save();
    roundRectPath(g, G.ox - 3, G.oy - 3, G.board + 6, G.board + 6, Math.min(16, G.cell * 0.3));
    g.clip();
    var r, c;
    for (r = 0; r < 8; r++) {
      for (c = 0; c < 8; c++) {
        var d = G.disp[r] && G.disp[r][c];
        if (d) drawGem(g, d, r, c, time);
      }
    }
    var pulse = 0.55 + 0.45 * Math.sin(time * 6);
    if (G.selected) drawCellOutline(g, G.selected.r, G.selected.c, 'rgba(255,225,53,' + (0.45 + 0.55 * pulse).toFixed(3) + ')', 3);
    if (G.hintMove) {
      drawCellOutline(g, G.hintMove.r1, G.hintMove.c1, 'rgba(64,224,208,' + (0.4 + 0.6 * pulse).toFixed(3) + ')', 3);
      drawCellOutline(g, G.hintMove.r2, G.hintMove.c2, 'rgba(64,224,208,' + (0.4 + 0.6 * pulse).toFixed(3) + ')', 3);
    }
    if (cursor.show && G.playing && !G.over) drawCellOutline(g, cursor.r, cursor.c, 'rgba(255,255,255,0.5)', 2);
    g.restore();
  }

  function render() {
    var g = ctx;
    g.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    g.clearRect(0, 0, G.W, G.H);
    drawBackground(g);
    var shx = 0, shy = 0;
    if (G.shake.t < G.shake.dur && G.shake.mag > 0) {
      var k = 1 - G.shake.t / G.shake.dur;
      shx = rand(-G.shake.mag, G.shake.mag) * k;
      shy = rand(-G.shake.mag, G.shake.mag) * k;
    }
    g.save();
    g.translate(shx, shy);
    drawBoard(g);
    drawFxUnder(g);
    drawGems(g, G.time);
    drawFxOver(g);
    drawPopupsAndBanners(g);
    g.restore();
  }

  // ---------------------------------------------------------------- main loop
  function update(dt) {
    G.time += dt;
    updateStars(dt);
    updateFx(dt);
    updatePhases(dt);
    updateIdleHint();
    if (G.mode === 'arcade' && G.playing && !G.over) updateTimer(dt);
  }

  var lastTs = 0;
  function frame(ts) {
    window.requestAnimationFrame(frame);
    var dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;
    if (!G.paused) update(dt);
    render();
  }

  // Debug/testing hook (used by dev tooling; harmless in production).
  window.__bejewel = { G: G, E: E, AU: AU };
})();
