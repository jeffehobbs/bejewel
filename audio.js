/*
 * audio.js — Bejewel sound: all synthesized with Web Audio, no assets.
 * UMD: node module for tests, browser global BejewelAudio.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BejewelAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ctx = null, master = null, sfxBus = null, musicBus = null, delaySend = null;
  var muted = false, musicOn = true, musicTimer = null, musicStep = 0, gestured = false;

  function note(name) {
    var m = /^([A-G])(#|b)?(\d)$/.exec(name);
    if (!m) return 440;
    var base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
    if (m[2] === '#') base++; if (m[2] === 'b') base--;
    var midi = base + (parseInt(m[3], 10) + 1) * 12;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureCtx() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.5; musicBus.connect(master);
    // shared spacey delay for plucks & sparkles
    var d = ctx.createDelay(1.2); d.delayTime.value = 0.34;
    var fb = ctx.createGain(); fb.gain.value = 0.35;
    var wet = ctx.createGain(); wet.gain.value = 0.4;
    d.connect(fb); fb.connect(d); d.connect(wet); wet.connect(master);
    delaySend = ctx.createGain(); delaySend.gain.value = 1; delaySend.connect(d);
    return ctx;
  }

  function now() { return ctx.currentTime; }

  function env(g, t0, a, peak, dec, sustain, end) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t0 + a);
    g.gain.exponentialRampToValueAtTime(Math.max(peak * sustain, 0.0001), t0 + a + dec);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + end);
  }

  function tone(opts) {
    if (!ctx || muted) return;
    var t0 = now() + (opts.when || 0);
    var o = ctx.createOscillator();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(opts.freq, t0);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(opts.slide, 1), t0 + (opts.dur || 0.2));
    var g = ctx.createGain();
    env(g, t0, opts.attack || 0.005, opts.gain || 0.2, opts.decay || 0.08, opts.sustain != null ? opts.sustain : 0.4, opts.dur || 0.25);
    var node = o;
    if (opts.filter) {
      var f = ctx.createBiquadFilter();
      f.type = opts.filter; f.frequency.value = opts.filterFreq || 1200; f.Q.value = opts.Q || 0.8;
      o.connect(f); node = f;
    }
    node.connect(g);
    g.connect(opts.bus || sfxBus);
    if (opts.send) { var s = ctx.createGain(); s.gain.value = opts.send; g.connect(s); s.connect(delaySend); }
    o.start(t0); o.stop(t0 + (opts.dur || 0.25) + 0.1);
  }

  var noiseBuf = null;
  function noise(opts) {
    if (!ctx || muted) return;
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.2, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var t0 = now() + (opts.when || 0);
    var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    var f = ctx.createBiquadFilter();
    f.type = opts.filter || 'bandpass';
    f.frequency.setValueAtTime(opts.freq || 800, t0);
    if (opts.freqSlide) f.frequency.exponentialRampToValueAtTime(Math.max(opts.freqSlide, 10), t0 + (opts.dur || 0.3));
    f.Q.value = opts.Q || 1;
    var g = ctx.createGain();
    env(g, t0, opts.attack || 0.01, opts.gain || 0.2, opts.decay || 0.1, opts.sustain != null ? opts.sustain : 0.3, opts.dur || 0.3);
    src.connect(f); f.connect(g); g.connect(opts.bus || sfxBus);
    src.start(t0); src.stop(t0 + (opts.dur || 0.3) + 0.1);
  }

  /* ---------------- sound effects ---------------- */

  var SFX = {
    click: function () { tone({ type: 'square', freq: 660, dur: 0.07, gain: 0.12, decay: 0.05 }); },
    select: function () { tone({ type: 'sine', freq: 880, slide: 1320, dur: 0.12, gain: 0.16 }); },
    swap: function () {
      tone({ type: 'triangle', freq: 520, slide: 760, dur: 0.1, gain: 0.18 });
      noise({ freq: 2400, freqSlide: 4200, dur: 0.08, gain: 0.05, Q: 2 });
    },
    invalid: function () {
      tone({ type: 'sawtooth', freq: 160, slide: 110, dur: 0.18, gain: 0.14, filter: 'lowpass', filterFreq: 700 });
      tone({ type: 'square', freq: 120, dur: 0.14, gain: 0.08, when: 0.02 });
    },
    // cascade level 1..n raises the pitch of the little arpeggio
    match: function (cascade) {
      var lvl = Math.min(cascade || 1, 8);
      var base = 440 * Math.pow(2, (lvl - 1) * 2 / 12);
      var steps = [0, 4, 7, 12];
      for (var i = 0; i < steps.length; i++) {
        tone({
          type: 'triangle', freq: base * Math.pow(2, steps[i] / 12),
          dur: 0.14, gain: 0.16, when: i * 0.045, send: 0.5
        });
      }
      noise({ freq: 3000 + lvl * 400, dur: 0.12, gain: 0.05, Q: 1.5 });
    },
    star: function () {
      for (var i = 0; i < 6; i++) {
        tone({ type: 'sine', freq: 1200 + i * 350, dur: 0.3, gain: 0.09, when: i * 0.03, send: 0.8 });
      }
      noise({ freq: 5000, freqSlide: 9000, dur: 0.35, gain: 0.08, Q: 0.8 });
      tone({ type: 'sine', freq: 220, slide: 60, dur: 0.4, gain: 0.25 });
    },
    flame: function () {
      noise({ filter: 'lowpass', freq: 400, freqSlide: 3200, dur: 0.5, gain: 0.3, Q: 0.7 });
      tone({ type: 'sawtooth', freq: 90, slide: 45, dur: 0.55, gain: 0.3, filter: 'lowpass', filterFreq: 500 });
      tone({ type: 'square', freq: 220, slide: 110, dur: 0.3, gain: 0.1, when: 0.05 });
    },
    hyper: function () {
      tone({ type: 'sawtooth', freq: 110, slide: 880, dur: 0.6, gain: 0.16, filter: 'lowpass', filterFreq: 2400 });
      noise({ freq: 600, freqSlide: 6000, dur: 0.6, gain: 0.14, Q: 0.9 });
      tone({ type: 'sine', freq: 55, dur: 0.8, gain: 0.35, when: 0.55 });
      noise({ filter: 'lowpass', freq: 900, freqSlide: 100, dur: 0.7, gain: 0.3, when: 0.55 });
      for (var i = 0; i < 5; i++) tone({ type: 'sine', freq: 1600 + i * 260, dur: 0.25, gain: 0.06, when: 0.55 + i * 0.03, send: 0.9 });
    },
    drop: function () { tone({ type: 'sine', freq: 300, slide: 180, dur: 0.09, gain: 0.12 }); },
    shuffle: function () {
      noise({ freq: 800, freqSlide: 2600, dur: 0.5, gain: 0.12, Q: 1.2 });
      tone({ type: 'triangle', freq: 400, slide: 900, dur: 0.45, gain: 0.1 });
    },
    hint: function () { tone({ type: 'sine', freq: 1567, dur: 0.18, gain: 0.07, send: 0.7 }); },
    tick: function () { tone({ type: 'square', freq: 1000, dur: 0.05, gain: 0.1 }); },
    timeup: function () {
      tone({ type: 'square', freq: 330, dur: 0.5, gain: 0.16 });
      tone({ type: 'square', freq: 220, dur: 0.7, gain: 0.16, when: 0.18 });
    },
    gameover: function () {
      var seq = [392, 330, 262, 196];
      for (var i = 0; i < seq.length; i++)
        tone({ type: 'triangle', freq: seq[i], dur: 0.3, gain: 0.16, when: i * 0.18 });
    },
    fanfare: function () {
      var seq = [523, 659, 784, 1047, 784, 1047];
      for (var i = 0; i < seq.length; i++)
        tone({ type: 'square', freq: seq[i], dur: 0.18, gain: 0.1, when: i * 0.11, send: 0.4 });
    }
  };

  /* ---------------- generative ambient music ---------------- */

  // Slow dreamy pad: Am - F - C - G, with sparse pentatonic plucks.
  var CHORDS = [
    [220.0, 261.63, 329.63],   // Am
    [174.61, 220.0, 261.63],   // F
    [130.81, 196.0, 261.63],   // C
    [196.0, 246.94, 293.66]    // G
  ];
  var PLUCK_SCALE = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];

  function musicBar() {
    if (!ctx || !musicOn || muted) return;
    var chord = CHORDS[musicStep % CHORDS.length];
    musicStep++;
    var t0 = now();
    var dur = 3.4;
    // pad: two detuned triangles per chord tone, slow attack
    for (var i = 0; i < chord.length; i++) {
      for (var d = 0; d < 2; d++) {
        var o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = chord[i] * (d ? 1.003 : 0.997);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.05, t0 + 1.2);
        g.gain.setValueAtTime(0.05, t0 + dur - 1.4);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
        o.connect(f); f.connect(g); g.connect(musicBus);
        o.start(t0); o.stop(t0 + dur + 0.1);
      }
    }
    // bass root
    tone({ type: 'sine', freq: chord[0] / 2, dur: dur * 0.9, gain: 0.09, attack: 0.4, bus: musicBus });
    // sparse plucks
    var n = 2 + Math.floor(Math.random() * 3);
    for (var p = 0; p < n; p++) {
      var when = 0.3 + Math.random() * (dur - 1);
      var freq = PLUCK_SCALE[Math.floor(Math.random() * PLUCK_SCALE.length)];
      tone({ type: 'sine', freq: freq, dur: 0.5, gain: 0.055, when: when, attack: 0.004, decay: 0.4, sustain: 0.05, bus: musicBus, send: 0.9 });
    }
    musicTimer = setTimeout(musicBar, dur * 1000 - 200);
  }

  function startMusic() {
    if (!gestured) return;
    if (!ensureCtx() || musicTimer) return;
    musicBar();
  }
  function stopMusic() {
    if (musicTimer) { clearTimeout(musicTimer); musicTimer = null; }
  }

  /* ---------------- public API ---------------- */

  return {
    init: function () { gestured = true; ensureCtx(); if (ctx && ctx.state === 'suspended') ctx.resume(); },
    resume: function () { if (ctx && ctx.state === 'suspended') ctx.resume(); },
    play: function (name, arg) {
      if (!ensureCtx() || muted) return;
      if (ctx.state === 'suspended') ctx.resume();
      var fn = SFX[name];
      if (fn) { try { fn(arg); } catch (e) { /* never let audio break the game */ } }
    },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : 0.9;
    },
    isMuted: function () { return muted; },
    setMusicOn: function (on) {
      musicOn = !!on;
      if (musicOn) startMusic(); else stopMusic();
    },
    isMusicOn: function () { return musicOn; },
    startMusic: startMusic,
    stopMusic: stopMusic
  };
});
