/**
 * Procedural audio — Web Audio API only, zero assets.
 *
 * Graph:  voices -> sfxBus ----------------------------\
 *         tracks -> trackGain -> duck -> musicBus ------+-> master (mute) -> compressor -> destination
 *         engine / ski loops  -> loopBus --------------/
 *         musical cues + musicBus --send--> reverb (generated impulse) -> master
 *
 * Public API (every call is wrapped in try/catch: audio must never break the game):
 *   sfx.unlock()                         first user gesture (also auto-hooked)
 *   sfx.play(name, opts?)                one-shot; opts: { combo|level, pitch, dir, grade, n }
 *   sfx.setMuted(v) / sfx.isMuted()      persisted in localStorage 'op85_muted'
 *   sfx.engine.start/stop/setSpeed(0..2)/setElectric(bool)
 *   sfx.skiLoop.start/stop/setIntensity(0..1)
 *   sfx.music.play(id, { fade, phase }) / stop({ fade }) / duck(on, key?) / current()
 *     tracks: title, letter, road (phase: tutorial|bocage|coast), tri, excel, ski, end
 */

const MUTE_KEY = 'op85_muted';
const LV = { master: 0.85, music: 0.4, sfx: 0.9, loops: 0.75, reverb: 0.5, musicRev: 0.32 };
const DUCK_LEVEL = 0.38;
const MAX_SFX_VOICES = 40;
const MAX_MUSIC_VOICES = 44;
const LOOKAHEAD = 0.14;           // s of music scheduled ahead (AudioContext clock)
/** Minimum ms between two triggers of the same sound (default 28). */
const RATE = { blip: 42, press: 40, swish: 55, nearmiss: 110, hic: 260, regen: 350, cellbreak: 70, flake: 35, tick: 120, notify: 450, combo: 60, coin: 30 };

let ctx = null;
let master = null, sfxBus = null, musicBus = null, loopBus = null, duckGain = null, revIn = null;
let noiseBuf = null;
let canPan = false;
let sfxVoices = 0, musicVoices = 0;
let muted = false;
const lastPlayed = Object.create(null);

try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* private mode */ }

// ------------------------------------------------------------------ helpers

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const vary = (k = 0.04) => 1 + (Math.random() * 2 - 1) * k;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const semi = (n) => 2 ** (n / 12);
function now() { return ctx.currentTime; }
const startT = (o) => (o.t != null ? o.t : now() + (o.at || 0));

function take(music) {
  if (music) { if (musicVoices >= MAX_MUSIC_VOICES) return false; musicVoices++; return true; }
  if (sfxVoices >= MAX_SFX_VOICES) return false;
  sfxVoices++; return true;
}
function release(music) {
  if (music) musicVoices = Math.max(0, musicVoices - 1);
  else sfxVoices = Math.max(0, sfxVoices - 1);
}

/** Click-free AD(H)R envelope: 0 -> vol (linear attack) -> [hold] -> ~0 (exponential) -> 0. */
function envelope(p, t0, vol, atk, dur, hold = 0) {
  vol = Math.max(0.0002, vol);
  atk = clamp(atk, 0.002, dur * 0.8);
  p.setValueAtTime(0, t0);
  p.linearRampToValueAtTime(vol, t0 + atk);
  const hEnd = t0 + atk + clamp(hold || 0, 0, Math.max(0, dur - atk - 0.02));
  if (hEnd > t0 + atk) p.setValueAtTime(vol, hEnd);
  p.exponentialRampToValueAtTime(0.0006, t0 + dur);
  p.linearRampToValueAtTime(0, t0 + dur + 0.015);
}

/** env gain -> [pan] -> bus, plus optional reverb send. Returns the last node (for cleanup). */
function route(g, o) {
  let out = g;
  if (o.pan && canPan) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(o.pan, -1, 1);
    g.connect(p); out = p;
  }
  out.connect(o.bus || sfxBus);
  if (o.rev && revIn) {
    const s = ctx.createGain();
    s.gain.value = o.rev;
    out.connect(s); s.connect(revIn);
  }
  return out;
}

function addFilter(head, o, t0, dur) {
  if (!o.filter) return head;
  const f = ctx.createBiquadFilter();
  f.type = o.ftype || 'lowpass';
  f.frequency.setValueAtTime(o.filter, t0);
  if (o.filterTo) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.filterTo), t0 + (o.filterT ?? dur));
  f.Q.value = o.q ?? 0.7;
  head.connect(f);
  return f;
}

/**
 * Oscillator voice.
 * o: { t | at, type, vol, attack, hold, slide, slideT, detune, vib (depth ratio), vibRate,
 *      filter, filterTo, filterT, ftype, q, pan, rev, bus, music }
 */
function tone(freq, dur, o = {}) {
  const music = !!o.music;
  if (!ctx || !take(music)) return;
  try {
    const t0 = startT(o);
    const src = ctx.createOscillator();
    src.type = o.type || 'sine';
    src.frequency.setValueAtTime(freq, t0);
    if (o.slide) src.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t0 + (o.slideT ?? dur));
    if (o.detune) src.detune.setValueAtTime(o.detune, t0);
    if (o.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vibRate || 5.5;
      const lg = ctx.createGain();
      lg.gain.value = freq * o.vib;
      lfo.connect(lg).connect(src.frequency);
      lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    }
    const head = addFilter(src, o, t0, dur);
    const g = ctx.createGain();
    envelope(g.gain, t0, o.vol ?? 0.15, o.attack ?? 0.005, dur, o.hold);
    head.connect(g);
    const out = route(g, o);
    src.onended = () => { release(music); try { g.disconnect(); if (out !== g) out.disconnect(); } catch { /* noop */ } };
    src.start(t0);
    src.stop(t0 + dur + 0.04);
  } catch { release(music); }
}

/**
 * Filtered noise voice.
 * o: { t | at, vol, attack, hold, ftype, freq, freqTo, freqT, q, pan, rev, bus, music }
 */
function noise(dur, o = {}) {
  const music = !!o.music;
  if (!ctx || !noiseBuf || !take(music)) return;
  try {
    const t0 = startT(o);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.ftype || 'lowpass';
    f.frequency.setValueAtTime(o.freq || 1200, t0);
    if (o.freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.freqTo), t0 + (o.freqT ?? dur));
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    envelope(g.gain, t0, o.vol ?? 0.15, o.attack ?? 0.004, dur, o.hold);
    src.connect(f).connect(g);
    const out = route(g, o);
    src.onended = () => { release(music); try { g.disconnect(); if (out !== g) out.disconnect(); } catch { /* noop */ } };
    src.start(t0, Math.random() * Math.max(0.01, noiseBuf.duration - dur - 0.1));
    src.stop(t0 + dur + 0.04);
  } catch { release(music); }
}

/** 2-operator FM voice (electric piano / bells). o: tone opts + { ratio, index, indexEnd } */
function fm(freq, dur, o = {}) {
  const music = !!o.music;
  if (!ctx || !take(music)) return;
  try {
    const t0 = startT(o);
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mg = ctx.createGain();
    car.frequency.setValueAtTime(freq, t0);
    mod.frequency.setValueAtTime(freq * (o.ratio ?? 1), t0);
    mg.gain.setValueAtTime(freq * (o.index ?? 1.5), t0);
    mg.gain.exponentialRampToValueAtTime(Math.max(0.01, freq * (o.indexEnd ?? 0.15)), t0 + dur * 0.6);
    mod.connect(mg).connect(car.frequency);
    const g = ctx.createGain();
    envelope(g.gain, t0, o.vol ?? 0.1, o.attack ?? 0.004, dur, o.hold);
    car.connect(g);
    const out = route(g, o);
    car.onended = () => { release(music); try { g.disconnect(); mg.disconnect(); if (out !== g) out.disconnect(); } catch { /* noop */ } };
    car.start(t0); mod.start(t0);
    car.stop(t0 + dur + 0.04); mod.stop(t0 + dur + 0.04);
  } catch { release(music); }
}

/** Soft "bell" (sine + quick upper partials): the base of most musical cues. */
function bell(freq, dur, o = {}) {
  tone(freq, dur, { ...o, attack: o.attack ?? 0.003 });
  tone(freq * 2, dur * 0.45, { ...o, vol: (o.vol ?? 0.1) * 0.3, attack: 0.002, rev: (o.rev ?? 0) * 0.5 });
  tone(freq * 3.01, dur * 0.2, { ...o, vol: (o.vol ?? 0.1) * 0.1, attack: 0.002, rev: 0 });
}

/** Arpeggio of bells: notes = [[freq, offsetS, durS], ...] */
function arp(notes, o = {}) {
  for (const [f, at, d] of notes) bell(f, d, { ...o, at: (o.at || 0) + at });
}

/** Combo / level -> pitch multiplier (whole tones, capped). */
const lvlMul = (o) => semi(Math.min(12, Math.max(0, (o.combo ?? o.level ?? 1) - 1)) * 2);

// ------------------------------------------------------------------ sound bank (sfx bus)

let flakeChain = 0, flakeLast = 0;
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

const BANK = {
  // ---------- UI palette (soft wooden / bell taps)
  press: () => {
    const k = vary(0.05);
    tone(1500 * k, 0.035, { slide: 950 * k, vol: 0.05, attack: 0.002 });
    noise(0.015, { ftype: 'highpass', freq: 4000, vol: 0.015 });
  },
  click: () => {
    const k = vary(0.03);
    tone(880 * k, 0.07, { type: 'triangle', slide: 1000 * k, vol: 0.08, attack: 0.003 });
    tone(1760 * k, 0.04, { vol: 0.025, attack: 0.002 });
  },
  confirm: () => arp([[mtof(76), 0, 0.18], [mtof(83), 0.07, 0.3]], { vol: 0.08, rev: 0.15 }),
  back: () => arp([[mtof(79), 0, 0.14], [mtof(74), 0.07, 0.22]], { vol: 0.06, rev: 0.1 }),
  /** Dialogue / typewriter voice: opts.pitch = speaker multiplier (1 = Christophe). */
  blip: (o) => {
    const f = 430 * (o.pitch ?? 1) * vary(0.06);
    tone(f, 0.055, { type: 'triangle', vol: 0.05, attack: 0.004, filter: 2200 });
    tone(f * 2, 0.035, { vol: 0.012, attack: 0.003 });
  },
  ring: () => arp([84, 88, 84, 88, 84, 88].map((m, i) => [mtof(m), i * 0.09, 0.1]), { vol: 0.07, rev: 0.12 }),
  notify: () => {
    bell(mtof(79), 0.35, { vol: 0.05, rev: 0.2 });
    bell(mtof(84), 0.5, { vol: 0.05, rev: 0.2, at: 0.09 });
  },
  /** Route map: the little car glides along the itinerary (opts.dur s). */
  mapDrive: (o) => {
    const d = clamp(o.dur ?? 2.4, 0.4, 4);
    tone(420, d, { slide: 780, vol: 0.025, attack: d * 0.3, hold: d * 0.3 });
    tone(630, d, { slide: 1170, vol: 0.008, attack: d * 0.3, hold: d * 0.3 });
    noise(d, { ftype: 'bandpass', freq: 380, freqTo: 600, q: 0.6, vol: 0.035, attack: d * 0.3, hold: d * 0.3 });
  },
  /** Route map: arrival on the stop (pin drop). */
  pin: () => {
    tone(900, 0.05, { slide: 500, vol: 0.05 });
    bell(mtof(84), 0.6, { vol: 0.06, at: 0.04, rev: 0.3 });
    bell(mtof(91), 0.7, { vol: 0.04, at: 0.1, rev: 0.3 });
  },
  page: () => {
    noise(0.2, { ftype: 'bandpass', freq: 2200, freqTo: 4200, q: 0.8, vol: 0.06, attack: 0.04 });
    const n = PENTA[Math.floor(Math.random() * 6)] + 72;
    bell(mtof(n), 0.7, { vol: 0.045, rev: 0.3, at: 0.08 });
  },

  // ---------- generic feedback
  horn: () => {
    // friendly "pouet-pouet": major-third two-tone, slightly droopy like a toy horn
    for (const at of [0, 0.19]) {
      for (const [f, det] of [[392, -6], [392, 6], [494, -4], [494, 4]]) {
        tone(f, 0.15, { type: 'square', detune: det, vol: 0.028, at, attack: 0.012, hold: 0.08, slide: f * 0.97, filter: 1500, q: 0.9 });
      }
    }
  },
  bonus: (o) => {
    const k = lvlMul(o) * vary(0.03);
    arp([[mtof(72) * k, 0, 0.16], [mtof(76) * k, 0.055, 0.16], [mtof(79) * k, 0.11, 0.18], [mtof(84) * k, 0.165, 0.45]], { vol: 0.075, rev: 0.22 });
    noise(0.25, { ftype: 'highpass', freq: 6000, vol: 0.02, at: 0.12, attack: 0.05 });
  },
  coin: (o) => {
    const k = lvlMul(o) * vary(0.02);
    bell(mtof(83) * k, 0.09, { vol: 0.07, type: 'triangle' });
    bell(mtof(88) * k, 0.35, { vol: 0.08, at: 0.06, rev: 0.18 });
  },
  combo: (o) => {
    const k = lvlMul(o);
    arp([[mtof(79) * k, 0, 0.12], [mtof(83) * k, 0.06, 0.12], [mtof(86) * k, 0.12, 0.14], [mtof(91) * k, 0.18, 0.5]], { vol: 0.075, rev: 0.25 });
    tone(mtof(67) * k, 0.4, { type: 'triangle', vol: 0.05, at: 0.18, attack: 0.01 });
  },
  /** Player mistake: comic, gentle "wah-wah" (never a harsh buzz). */
  error: () => {
    const k = vary(0.03);
    tone(349 * k, 0.13, { type: 'triangle', vol: 0.09, attack: 0.008, filter: 1600, slide: 335 * k });
    tone(262 * k, 0.32, { type: 'triangle', vol: 0.09, at: 0.12, attack: 0.01, filter: 1400, slide: 240 * k, vib: 0.02, vibRate: 7 });
    tone(130 * k, 0.12, { vol: 0.08, at: 0.12, slide: 90 });
  },
  /** Soft miss (gate missed, relay missed, too late): two descending notes. */
  miss: () => {
    const k = vary(0.02);
    bell(mtof(76) * k, 0.16, { vol: 0.06, type: 'triangle' });
    bell(mtof(72) * k, 0.32, { vol: 0.06, type: 'triangle', at: 0.13, rev: 0.12 });
  },
  /** Comic "bonk" (speed bump, light knock). */
  bump: () => {
    const k = vary(0.05);
    tone(260 * k, 0.14, { slide: 95, vol: 0.12, attack: 0.002 });
    noise(0.06, { ftype: 'lowpass', freq: 900, vol: 0.09 });
    tone(320 * k, 0.3, { type: 'triangle', vol: 0.035, at: 0.03, vib: 0.08, vibRate: 16 });
  },
  /** Crash: soft thud + cushioned crunch + little comic bonk and tinkles. */
  hit: () => {
    tone(140, 0.28, { slide: 45, vol: 0.2, attack: 0.003 });
    noise(0.3, { ftype: 'lowpass', freq: 2400, freqTo: 280, vol: 0.14, attack: 0.004 });
    tone(520 * vary(0.05), 0.16, { type: 'triangle', slide: 180, vol: 0.06, at: 0.02 });
    for (const at of [0.06, 0.11, 0.17]) tone(rnd(2600, 4200), 0.08, { vol: 0.018, at, attack: 0.002, rev: 0.2 });
  },
  tumble: () => {
    noise(0.5, { ftype: 'lowpass', freq: 1600, freqTo: 220, vol: 0.16, attack: 0.01 });
    tone(720 * vary(0.04), 0.45, { slide: 240, vol: 0.05, vib: 0.03, vibRate: 9 });
    tone(120, 0.22, { slide: 50, vol: 0.11, at: 0.05 });
  },
  splash: () => {
    noise(0.55, { ftype: 'lowpass', freq: 3200, freqTo: 300, vol: 0.18, attack: 0.01 });
    noise(0.25, { ftype: 'highpass', freq: 3500, vol: 0.05, at: 0.04 });
    for (let i = 0; i < 4; i++) { const f = rnd(380, 820); tone(f, 0.07, { slide: f * 1.8, vol: 0.035, at: 0.08 + i * 0.07 }); }
  },

  // ---------- road
  swish: (o) => {
    const k = vary(0.08);
    noise(0.13, { ftype: 'bandpass', freq: 1900 * k, freqTo: 800 * k, q: 1.3, vol: 0.1, attack: 0.025, pan: (o.dir ?? 0) * 0.35 });
  },
  whoosh: () => {
    noise(0.4, { ftype: 'bandpass', freq: 2300, freqTo: 320, q: 1.1, vol: 0.12, attack: 0.07 });
    tone(200, 0.3, { slide: 90, vol: 0.03, attack: 0.05 });
  },
  nearmiss: (o) => {
    noise(0.28, { ftype: 'bandpass', freq: 500, freqTo: 2600, q: 1.6, vol: 0.11, attack: 0.08, pan: (o.dir ?? 0) * 0.5 });
    bell(1320 * vary(0.03), 0.2, { vol: 0.035, at: 0.13, rev: 0.2 });
  },
  /** Slow-motion first pickup: time slows (descending swoosh) + magic shimmer. */
  showcase: () => {
    noise(0.7, { ftype: 'bandpass', freq: 2600, freqTo: 400, q: 0.9, vol: 0.1, attack: 0.05 });
    tone(330, 0.8, { slide: 165, vol: 0.05, attack: 0.04 });
    arp([[mtof(84), 0.15, 0.6], [mtof(88), 0.22, 0.6], [mtof(91), 0.29, 0.6], [mtof(96), 0.36, 0.9]], { vol: 0.045, rev: 0.4 });
  },
  showcaseOut: () => {
    noise(0.35, { ftype: 'bandpass', freq: 400, freqTo: 2400, q: 0.9, vol: 0.08, attack: 0.1 });
    tone(180, 0.35, { slide: 340, vol: 0.035, attack: 0.08 });
  },
  sport: () => {
    // E-Tech 100 % électrique: smooth electric spool-up + "power on" chime
    tone(300, 0.9, { slide: 1800, vol: 0.07, attack: 0.05 });
    tone(450, 0.9, { type: 'triangle', slide: 2700, vol: 0.02, attack: 0.05 });
    tone(90, 0.7, { slide: 150, vol: 0.09, attack: 0.08 });
    noise(0.8, { ftype: 'bandpass', freq: 500, freqTo: 5200, q: 1.1, vol: 0.07, attack: 0.15 });
    for (let i = 0; i < 4; i++) noise(0.02, { ftype: 'highpass', freq: 5000, vol: 0.03, at: rnd(0, 0.25) });
    arp([[mtof(88), 0.5, 0.35], [mtof(92), 0.58, 0.35], [mtof(95), 0.66, 0.7]], { vol: 0.045, rev: 0.35 });
  },
  etechOff: () => {
    tone(1500, 0.55, { slide: 380, vol: 0.04, attack: 0.01 });
    noise(0.3, { ftype: 'lowpass', freq: 1400, freqTo: 200, vol: 0.04, attack: 0.02 });
  },
  regen: () => {
    tone(880, 0.16, { slide: 1320, vol: 0.04 });
    bell(1760, 0.3, { vol: 0.03, at: 0.08, rev: 0.25 });
  },
  /** Battery pickup: rising "bwiip" + sparkle chord. */
  charge: () => {
    tone(330, 0.26, { slide: 990, vol: 0.08, attack: 0.01 });
    tone(660, 0.26, { type: 'triangle', slide: 1980, vol: 0.02, attack: 0.01 });
    arp([[mtof(84), 0.2, 0.3], [mtof(88), 0.24, 0.3], [mtof(91), 0.28, 0.45]], { vol: 0.04, rev: 0.25 });
  },
  /** Battery 100 %: E-Tech ready. */
  ready: () => {
    arp([[mtof(76), 0, 0.2], [mtof(80), 0.08, 0.2], [mtof(83), 0.16, 0.2], [mtof(88), 0.24, 0.7]], { vol: 0.07, rev: 0.3 });
    tone(mtof(64), 0.8, { type: 'triangle', vol: 0.04, at: 0.24, attack: 0.04 });
  },
  gate: (o) => {
    const k = lvlMul(o) * vary(0.02);
    bell(mtof(84) * k, 0.4, { vol: 0.075, rev: 0.25 });
    bell(mtof(91) * k, 0.5, { vol: 0.05, at: 0.04, rev: 0.25 });
  },
  seagull: () => {
    for (const at of [0, 0.3]) {
      tone(1250, 0.1, { type: 'triangle', slide: 1900, vol: 0.05, at, filter: 2600, attack: 0.01 });
      tone(1900, 0.18, { type: 'triangle', slide: 1050, vol: 0.05, at: at + 0.1, filter: 2600, vib: 0.03, vibRate: 22 });
    }
  },
  hic: () => {
    const k = vary(0.08);
    tone(300 * k, 0.09, { slide: 880 * k, vol: 0.08, attack: 0.004 });
    noise(0.045, { ftype: 'bandpass', freq: 1300, q: 3, vol: 0.06 });
  },
  arrive: () => BANK.victory(),

  // ---------- countdown / timer
  countdown: () => {
    bell(mtof(72), 0.22, { vol: 0.08, type: 'triangle', rev: 0.1 });
  },
  go: () => {
    for (const m of [84, 88, 91]) bell(mtof(m), 0.55, { vol: 0.06, rev: 0.25 });
    tone(mtof(60), 0.5, { type: 'triangle', vol: 0.06 });
    noise(0.3, { ftype: 'bandpass', freq: 800, freqTo: 3000, q: 1, vol: 0.05, attack: 0.05 });
  },
  /** Last-seconds tick (opts.n = seconds left: pitch rises as time runs out). */
  tick: (o) => {
    const left = clamp(o.n ?? 3, 0, 5);
    const f = 1000 + (5 - left) * 90;
    tone(f, 0.04, { vol: 0.06, attack: 0.001 });
    noise(0.015, { ftype: 'highpass', freq: 3000, vol: 0.02 });
  },

  // ---------- Tri Express / Excel
  pick: () => { const k = vary(0.05); tone(600 * k, 0.06, { slide: 820 * k, vol: 0.05 }); },
  drop: () => {
    const k = vary(0.05);
    noise(0.12, { ftype: 'bandpass', freq: 1600, freqTo: 600, q: 1, vol: 0.04, attack: 0.02 });
    tone(700 * k, 0.09, { slide: 420 * k, vol: 0.04, type: 'triangle' });
  },
  cellbreak: () => {
    const k = vary(0.06);
    tone(620 * k, 0.09, { type: 'square', slide: 300 * k, vol: 0.022, filter: 1400 });
    noise(0.02, { ftype: 'bandpass', freq: 2500, q: 2, vol: 0.02 });
  },
  /** Macro banner: "ding-ding-ding" office notification. */
  alert: () => {
    for (const [m, at] of [[84, 0], [88, 0.11], [91, 0.22]]) fm(mtof(m), 0.45, { ratio: 3.5, index: 0.9, vol: 0.06, at, rev: 0.2 });
  },
  macroWin: () => {
    tone(400, 0.45, { slide: 2000, vol: 0.05, attack: 0.02 });
    noise(0.45, { ftype: 'bandpass', freq: 800, freqTo: 5000, q: 1, vol: 0.05, attack: 0.05 });
    BANK.bonus({ level: 3 });
  },
  macroFail: () => {
    BANK.miss();
    tone(420, 0.4, { slide: 150, vol: 0.04, at: 0.1, vib: 0.03, vibRate: 8 });
  },

  // ---------- ski
  ski: () => {
    noise(0.22, { ftype: 'highpass', freq: 2600, freqTo: 1200, vol: 0.09, attack: 0.01 });
    noise(0.1, { ftype: 'lowpass', freq: 500, vol: 0.12 });
  },
  jump: () => {
    noise(0.35, { ftype: 'bandpass', freq: 600, freqTo: 3200, q: 1, vol: 0.09, attack: 0.03 });
    tone(320 * vary(0.03), 0.25, { slide: 720, vol: 0.045, attack: 0.01 });
  },
  spin: () => {
    noise(0.3, { ftype: 'bandpass', freq: 1500, freqTo: 3800, q: 2, vol: 0.05, attack: 0.05 });
    tone(600, 0.25, { slide: 900, vol: 0.03, vib: 0.04, vibRate: 12 });
  },
  grab: () => {
    const k = vary(0.03);
    tone(700 * k, 0.08, { slide: 1100 * k, vol: 0.07 });
    noise(0.015, { ftype: 'highpass', freq: 3000, vol: 0.03 });
  },
  /** Relay tap timing: opts.grade 3 = perfect, 2 = good. */
  timing: (o) => {
    const g = o.grade ?? 2;
    const m = g >= 3 ? 96 : 91;
    bell(mtof(m), 0.4, { vol: 0.07, rev: 0.3 });
    if (g >= 3) bell(mtof(m + 4), 0.5, { vol: 0.05, at: 0.05, rev: 0.3 });
  },
  /** Snowflake: sparkling pings rising along a pentatonic scale when collected in a row. */
  flake: () => {
    const ms = performance.now();
    flakeChain = ms - flakeLast < 900 ? Math.min(flakeChain + 1, PENTA.length - 1) : 0;
    flakeLast = ms;
    const f = mtof(84 + PENTA[flakeChain]);
    tone(f, 0.25, { vol: 0.045, attack: 0.002, rev: 0.25 });
    tone(f * 3, 0.08, { vol: 0.012, attack: 0.002 });
  },
  relay: (o) => {
    const k = (o.grade ?? 2) >= 3 ? semi(2) : 1;
    arp([[mtof(72) * k, 0, 0.12], [mtof(76) * k, 0.08, 0.12], [mtof(79) * k, 0.16, 0.12], [mtof(84) * k, 0.24, 0.14], [mtof(88) * k, 0.32, 0.6]], { vol: 0.07, rev: 0.3 });
    for (const m of [60, 64, 67]) tone(mtof(m) * k, 0.6, { type: 'sawtooth', vol: 0.025, at: 0.32, attack: 0.02, filter: 1800, rev: 0.2 });
    for (let i = 0; i < 4; i++) sleighHit(null, now() + i * 0.08, 0.04, sfxBus);
    duckFor(1.0);
  },

  // ---------- stings
  flash: () => {
    // TV news sting (~1.7 s): stab-stab-stab, timpani, big chord, "teletype" beeps
    const stab = (at, notes, d = 0.12, v = 0.04) => {
      for (const m of notes) for (const det of [-6, 6]) {
        tone(mtof(m), d, { type: 'sawtooth', detune: det, vol: v, at, attack: 0.008, filter: 900, filterTo: 3000, filterT: 0.04, q: 0.8, rev: 0.25 });
      }
    };
    stab(0, [55, 62, 67]); stab(0.15, [55, 62, 67]); stab(0.3, [57, 62, 69]);
    stab(0.5, [60, 64, 67, 72], 0.95, 0.035);
    for (const at of [0, 0.15, 0.3]) tone(98, 0.3, { slide: 80, vol: 0.12, at });
    tone(65, 1.0, { slide: 55, vol: 0.2, at: 0.5 });
    noise(0.9, { ftype: 'lowpass', freq: 600, freqTo: 120, vol: 0.12, at: 0.5 });
    for (let i = 0; i < 6; i++) tone(1760, 0.04, { vol: 0.025, at: 1.0 + i * 0.09, attack: 0.002 });
    duckFor(2.0);
  },
  // ---------- family photo finale
  /** Camera shutter: mirror slap + blade click, then the film-advance whirr. */
  shutter: () => {
    noise(0.03, { ftype: 'highpass', freq: 2500, vol: 0.16, attack: 0.001 });
    tone(180, 0.05, { type: 'triangle', slide: 90, vol: 0.09, attack: 0.001 });
    noise(0.025, { ftype: 'bandpass', freq: 4200, q: 1.5, vol: 0.12, at: 0.075, attack: 0.001 });
    tone(2400, 0.02, { vol: 0.03, at: 0.075, attack: 0.001 });
    noise(0.28, { ftype: 'bandpass', freq: 900, freqTo: 1500, q: 4, vol: 0.05, at: 0.16, attack: 0.02 });
    duckFor(0.6);
  },
  /** Someone pops into place for the photo (opts.level = arrival order: pitch steps up). */
  pop: (o) => {
    const k = semi(PENTA[clamp((o.level ?? 1) - 1, 0, PENTA.length - 1)]) * vary(0.02);
    tone(260 * k, 0.09, { slide: 620 * k, vol: 0.07, attack: 0.002 });
    bell(mtof(79) * k, 0.3, { vol: 0.04, at: 0.05, rev: 0.25 });
  },
  /** Family claps + a few sleigh bells (≈1.5 s, ~20 voices). */
  clap: () => {
    for (let i = 0; i < 14; i++) {
      const at = Math.random() * 1.4;
      noise(0.04, { ftype: 'bandpass', freq: 1100 + Math.random() * 900, q: 1.2, vol: 0.06 * (1 - at / 2), at, attack: 0.001, pan: Math.random() * 1.6 - 0.8 });
    }
    for (let i = 0; i < 6; i++) sleighHit(null, now() + 0.1 + i * 0.12, 0.025, sfxBus);
  },
  victory: () => {
    // festive fanfare (~2 s): brass + bells + sleigh bells
    const n = [[67, 0, 0.12], [72, 0.13, 0.12], [76, 0.26, 0.12], [79, 0.39, 0.3], [76, 0.72, 0.12], [79, 0.85, 1.1]];
    for (const [m, at, d] of n) {
      for (const det of [-7, 7]) tone(mtof(m), d, { type: 'sawtooth', detune: det, vol: 0.035, at, attack: 0.015, hold: d * 0.5, filter: 1000, filterTo: 2600, filterT: 0.06, rev: 0.25 });
      bell(mtof(m + 12), d + 0.3, { vol: 0.035, at, rev: 0.3 });
    }
    for (const m of [48, 55, 64]) tone(mtof(m), 1.2, { type: 'triangle', vol: 0.06, at: 0.85, attack: 0.02, hold: 0.4 });
    for (const at of [0.85, 0.39]) tone(98, 0.35, { slide: 70, vol: 0.12, at });
    for (let i = 0; i < 10; i++) sleighHit(null, now() + 0.85 + i * 0.09, 0.035 * (1 - i / 12), sfxBus);
    duckFor(2.4);
  },
};

// ------------------------------------------------------------------ continuous loops (loop bus)

/**
 * Hybrid engine: very soft petrol hum + tyre/road noise + electric whine.
 * setElectric(true) = E-Tech 100 % électrique: hum fades out, whine rises. Everything follows speed.
 */
const engine = { wanted: false, nodes: null, speed: 1, electric: false };
const HUM_ON = 0.025, HUM_ELEC = 0.002, WHINE_ELEC = 0.05, WHINE_HYBRID = 0.007;

function makeNoiseLoop() {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf; s.loop = true;
  return s;
}

function engineBuild() {
  if (engine.nodes || !ctx || !noiseBuf) return;
  const t = now();
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(1, t + 0.8);
  out.connect(loopBus);
  // petrol hum: two detuned triangles + a quiet sub saw, gently low-passed
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 0.6;
  const hum = ctx.createGain();
  hum.gain.value = engine.electric ? HUM_ELEC : HUM_ON;
  lp.connect(hum).connect(out);
  const oscs = [];
  for (const det of [-7, 7]) {
    const o = ctx.createOscillator();
    o.type = 'triangle'; o.detune.value = det;
    o.connect(lp); o.start(t); oscs.push(o);
  }
  const sub = ctx.createOscillator();
  sub.type = 'sawtooth';
  const subG = ctx.createGain(); subG.gain.value = 0.3;
  sub.connect(subG).connect(lp); sub.start(t);
  // tyres on the road
  const road = makeNoiseLoop();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.Q.value = 0.5;
  const roadG = ctx.createGain(); roadG.gain.value = 0.01;
  road.connect(bp).connect(roadG).connect(out); road.start(t);
  // electric whine (fundamental + soft fifth)
  const wg = ctx.createGain();
  wg.gain.value = engine.electric ? WHINE_ELEC : WHINE_HYBRID;
  wg.connect(out);
  const whine = ctx.createOscillator();
  whine.connect(wg); whine.start(t);
  const whine2 = ctx.createOscillator();
  const w2g = ctx.createGain(); w2g.gain.value = 0.18;
  whine2.connect(w2g).connect(wg); whine2.start(t);
  engine.nodes = { out, lp, hum, oscs, sub, road, bp, roadG, wg, whine, whine2, all: [...oscs, sub, road, whine, whine2] };
  engineApply();
}

function engineApply() {
  const n = engine.nodes;
  if (!n) return;
  const v = clamp(engine.speed, 0, 2);
  const t = now();
  const f = 46 + v * 30;
  for (const o of n.oscs) o.frequency.setTargetAtTime(f, t, 0.15);
  n.sub.frequency.setTargetAtTime(f / 2, t, 0.15);
  n.lp.frequency.setTargetAtTime(170 + v * 230, t, 0.2);
  n.bp.frequency.setTargetAtTime(380 + v * 420, t, 0.2);
  n.roadG.gain.setTargetAtTime(0.006 + v * 0.008, t, 0.2);
  const wf = 480 + v * 460;
  n.whine.frequency.setTargetAtTime(wf, t, 0.2);
  n.whine2.frequency.setTargetAtTime(wf * 1.5, t, 0.2);
}

function engineSetElectric(on) {
  engine.electric = !!on;
  const n = engine.nodes;
  if (!n) return;
  const t = now();
  n.hum.gain.cancelScheduledValues(t);
  n.wg.gain.cancelScheduledValues(t);
  n.hum.gain.setTargetAtTime(on ? HUM_ELEC : HUM_ON, t, on ? 0.15 : 0.3);
  n.wg.gain.setTargetAtTime(on ? WHINE_ELEC : WHINE_HYBRID, t, on ? 0.2 : 0.25);
}

function teardown(n) {
  if (!n) return;
  const t = now();
  n.out.gain.cancelScheduledValues(t);
  n.out.gain.setValueAtTime(n.out.gain.value, t);
  n.out.gain.linearRampToValueAtTime(0, t + 0.3);
  for (const o of n.all) { try { o.stop(t + 0.35); } catch { /* noop */ } }
  setTimeout(() => { try { n.out.disconnect(); } catch { /* noop */ } }, 600);
}

/** Ski loop: carving snow (band-passed noise driven by intensity) + a soft wind bed. */
const ski = { wanted: false, nodes: null, intensity: 0.5 };

function skiBuild() {
  if (ski.nodes || !ctx || !noiseBuf) return;
  const t = now();
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(1, t + 0.5);
  out.connect(loopBus);
  const src = makeNoiseLoop();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.Q.value = 0.8;
  const carve = ctx.createGain(); carve.gain.value = 0.02;
  src.connect(bp).connect(carve).connect(out); src.start(t);
  const wind = makeNoiseLoop();
  const wlp = ctx.createBiquadFilter();
  wlp.type = 'lowpass'; wlp.frequency.value = 520; wlp.Q.value = 1.2;
  const wg = ctx.createGain(); wg.gain.value = 0.03;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.17;
  const lg = ctx.createGain(); lg.gain.value = 0.015;
  lfo.connect(lg).connect(wg.gain); lfo.start(t);
  wind.connect(wlp).connect(wg).connect(out); wind.start(t + 0.01);
  ski.nodes = { out, bp, carve, all: [src, wind, lfo] };
  skiApply();
}

function skiApply() {
  const n = ski.nodes;
  if (!n) return;
  const i = clamp(ski.intensity, 0, 1);
  const t = now();
  n.carve.gain.setTargetAtTime(0.012 + i * 0.1, t, 0.08);
  n.bp.frequency.setTargetAtTime(700 + i * 2600, t, 0.1);
}

// ------------------------------------------------------------------ music

/** Chords: [bass, ...voicing] (midi). */
const CH = {
  C: [48, 60, 64, 67], Am: [45, 57, 60, 64], F: [41, 57, 60, 65], G: [43, 55, 59, 62], Dm: [50, 57, 62, 65],
  Em: [52, 55, 59, 64], Bb: [46, 58, 62, 65], Bm: [47, 59, 62, 66], D: [50, 57, 62, 66], A: [45, 57, 61, 64],
  Fmaj7: [41, 57, 60, 64], Em7: [40, 55, 59, 62], Dm7: [38, 53, 57, 60], Cmaj7: [36, 55, 59, 64],
};

/** Melody tables: bars -> [[step(0..15), midi, lenSteps], ...] indexed by absolute step. */
function mel(bars) {
  const m = Object.create(null);
  bars.forEach((notes, b) => { for (const [s, n, l = 2] of notes) m[b * 16 + s] = [n, l]; });
  return m;
}

const TITLE_PROG = ['C', 'Am', 'F', 'G', 'C', 'Am', 'Dm', 'G'];
const TITLE_MEL = mel([
  [[0, 76], [2, 79], [4, 84, 4], [8, 83], [10, 79], [12, 76, 4]],
  [[0, 72], [2, 76], [4, 81, 4], [8, 79, 4], [12, 76, 4]],
  [[0, 77], [2, 81], [4, 84, 4], [8, 81], [10, 77], [12, 72, 4]],
  [[0, 74], [2, 79], [4, 83], [6, 81], [8, 79, 8]],
  [[0, 76], [2, 79], [4, 84, 4], [8, 88, 4], [12, 84, 4]],
  [[0, 81, 4], [4, 79], [6, 76], [8, 72, 8]],
  [[0, 74], [2, 77], [4, 81, 4], [8, 79], [10, 77], [12, 74, 4]],
  [[0, 79, 4], [4, 74], [6, 77], [8, 71, 4], [12, 74, 4]],
]);
const LETTER_PROG = ['F', 'C', 'Dm', 'Bb', 'F', 'C', 'Bb', 'C'];
const LETTER_MEL = mel([
  [[0, 81, 6], [8, 79, 4], [12, 77, 4]],
  [[0, 79, 8], [8, 76, 8]],
  [[0, 77, 6], [8, 81, 4], [12, 84, 4]],
  [[0, 82, 8], [8, 77, 8]],
  [[0, 81, 4], [4, 84, 4], [8, 89, 6], [14, 88]],
  [[0, 84, 8], [8, 79, 8]],
  [[0, 82, 4], [4, 81, 4], [8, 77, 8]],
  [[0, 79, 12]],
]);
const ROAD_PROG = ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G'];
const ROAD_MEL = mel([[], [], [], [],
  [[0, 69, 3], [3, 72, 3], [6, 76, 2], [8, 74, 4], [12, 72, 4]],
  [[0, 72, 3], [3, 69, 3], [6, 65, 2], [8, 69, 8]],
  [[0, 67, 3], [3, 72, 3], [6, 76, 2], [8, 79, 4], [12, 76, 4]],
  [[0, 74, 4], [4, 71, 4], [8, 67, 8]],
]);
const TRI_PROG = ['F', 'Bb', 'C', 'F', 'F', 'Bb', 'C', 'C'];
const TRI_BARS = [
  [[0, 72], [2, 74], [4, 77], [6, 74], [8, 72], [12, 69]],
  [[0, 70], [2, 74], [4, 77], [8, 74], [10, 70], [12, 65]],
  [[0, 67], [2, 72], [4, 76], [6, 79], [8, 76], [10, 72], [12, 67]],
  [[0, 69], [4, 72], [6, 77], [8, 77], [12, 72]],
];
const TRI_MEL = mel([...TRI_BARS, ...TRI_BARS.slice(0, 3), [[0, 67], [2, 70], [4, 72], [6, 76], [8, 79, 4]]]);
const EXCEL_PROG = ['Fmaj7', 'Em7', 'Dm7', 'Cmaj7', 'Fmaj7', 'Em7', 'Dm7', 'Cmaj7'];
const EXCEL_MEL = mel([[], [], [], [],
  [[0, 76, 6], [6, 74], [8, 72, 8]],
  [[0, 74, 6], [6, 72], [8, 71, 8]],
  [[0, 72, 6], [6, 69], [8, 65, 8]],
  [[0, 67, 4], [4, 71, 4], [8, 72, 8]],
]);
const SKI_PROG = ['D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A'];
const SKI_MEL = mel([
  [[0, 78], [2, 81], [4, 86, 4], [8, 85], [10, 83], [12, 81, 4]],
  [[0, 78], [2, 83], [4, 86, 4], [8, 83, 4], [12, 78, 4]],
  [[0, 79], [2, 83], [4, 86], [6, 83], [8, 81, 4], [12, 79, 4]],
  [[0, 76], [2, 81], [4, 85, 4], [8, 88, 4], [12, 85, 4]],
  [[0, 86, 4], [4, 85], [6, 83], [8, 81, 8]],
  [[0, 83, 4], [4, 81], [6, 78], [8, 74, 8]],
  [[0, 79], [2, 81], [4, 83, 4], [8, 81, 4], [12, 79, 4]],
  [[0, 81, 4], [4, 85, 4], [8, 88, 8]],
]);

// ---- instruments (absolute time t, on the track's own gain node)
const M = (c, t, o) => ({ ...o, t, bus: c.out, music: true });
function bassNote(c, m, t, d, v) {
  while (m < 40) m += 12;
  while (m > 52) m -= 12;
  const f = mtof(m);
  tone(f, d, M(c, t, { type: 'triangle', vol: v, attack: 0.008, hold: d * 0.3 }));
  tone(f * 2, d * 0.7, M(c, t, { vol: v * 0.22, attack: 0.008 }));
}
function padChord(c, notes, t, d, v) {
  for (const m of notes) for (const det of [-7, 7]) {
    tone(mtof(m), d, M(c, t, { type: 'sawtooth', detune: det, filter: 900, q: 0.5, vol: v, attack: Math.min(0.35, d * 0.3), hold: d * 0.45 }));
  }
}
function celesta(c, m, t, d, v) {
  const f = mtof(m);
  tone(f, d, M(c, t, { vol: v, attack: 0.003 }));
  tone(f * 2, d * 0.45, M(c, t, { vol: v * 0.3, attack: 0.002 }));
  tone(f * 3.01, d * 0.18, M(c, t, { vol: v * 0.1, attack: 0.002 }));
}
function musicBox(c, m, t, v) {
  const f = mtof(m);
  tone(f, 1.3, M(c, t, { vol: v, attack: 0.002 }));
  tone(f * 2.005, 0.5, M(c, t, { vol: v * 0.22, attack: 0.002 }));
  tone(f * 4.02, 0.22, M(c, t, { vol: v * 0.12, attack: 0.002 }));
}
function glock(c, m, t, d, v) {
  fm(mtof(m), d, M(c, t, { ratio: 3.5, index: 1.1, indexEnd: 0.05, vol: v, attack: 0.002 }));
}
function pluck(c, m, t, d, v) {
  tone(mtof(m), d, M(c, t, { type: 'sawtooth', filter: 2400, filterTo: 380, filterT: d * 0.7, q: 1.2, vol: v, attack: 0.004 }));
}
function pizz(c, m, t, v) {
  const f = mtof(m);
  tone(f, 0.15, M(c, t, { type: 'triangle', vol: v, attack: 0.003 }));
  tone(f * 2, 0.06, M(c, t, { vol: v * 0.3, attack: 0.002 }));
}
function keys(c, notes, t, d, v) {
  for (const m of notes) fm(mtof(m), d, M(c, t, { ratio: 1, index: 1.6, indexEnd: 0.15, vol: v, attack: 0.005 }));
}
function brass(c, notes, t, d, v) {
  for (const m of notes) for (const det of [-6, 6]) {
    tone(mtof(m), d, M(c, t, { type: 'sawtooth', detune: det, filter: 650, filterTo: 2200, filterT: 0.07, q: 0.8, vol: v, attack: 0.02, hold: d * 0.4 }));
  }
}
function accordion(c, m, t, d, v) {
  for (const det of [-10, 10]) {
    tone(mtof(m), d, M(c, t, { type: 'sawtooth', detune: det, filter: 1600, vol: v, attack: 0.03, hold: d * 0.6, vib: 0.004, vibRate: 5.5 }));
  }
}
function kick(c, t, v) {
  tone(150, 0.24, M(c, t, { slide: 48, slideT: 0.09, vol: v, attack: 0.002 }));
  noise(0.012, M(c, t, { ftype: 'highpass', freq: 3000, vol: v * 0.12 }));
}
function snare(c, t, v) {
  noise(0.13, M(c, t, { ftype: 'bandpass', freq: 1700, q: 0.7, vol: v }));
  tone(200, 0.07, M(c, t, { type: 'triangle', slide: 150, vol: v * 0.45 }));
}
function hat(c, t, v) { noise(0.035, M(c, t, { ftype: 'highpass', freq: 7000, vol: v })); }
function shaker(c, t, v) { noise(0.06, M(c, t, { ftype: 'bandpass', freq: 6500, q: 1.2, vol: v, attack: 0.015 })); }
function wood(c, t, v, hi) {
  tone(hi ? 1250 : 940, 0.06, M(c, t, { vol: v, attack: 0.001 }));
  noise(0.012, M(c, t, { ftype: 'bandpass', freq: 2500, q: 2, vol: v * 0.35 }));
}
/** Sleigh bells: bright noise burst + two random metallic pings. c may be null (sfx bus). */
function sleighHit(c, t, v, bus) {
  const o = c ? { bus: c.out, music: true } : { bus };
  noise(0.08, { ...o, t, ftype: 'bandpass', freq: 8500, q: 2, vol: v, attack: 0.004 });
  for (let i = 0; i < 2; i++) tone(rnd(5200, 7800), 0.06, { ...o, t: t + i * 0.01, vol: v * 0.2, attack: 0.002 });
}

/**
 * Tracks: bpm, len (16th steps), step(i, t, c, spb). i is the step in the loop, t its audio time.
 * c.param holds play() options (e.g. phase for 'road').
 */
const TRACKS = {
  title: {
    bpm: 104, len: 128,
    step(i, t, c, spb) {
      const bar = i >> 4, s = i & 15, ch = CH[TITLE_PROG[bar]];
      if (s === 0) padChord(c, ch.slice(1), t, spb * 16, 0.012);
      if (s === 0 || s === 8) kick(c, t, 0.1);
      if (s === 0) bassNote(c, ch[0], t, spb * 3, 0.13);
      if (s === 8) bassNote(c, ch[0] + 7, t, spb * 3, 0.11);
      if (s === 14) bassNote(c, ch[0], t, spb * 2, 0.09);
      if (s % 2 === 0) sleighHit(c, t, s % 4 === 0 ? 0.03 : 0.018);
      const n = TITLE_MEL[i];
      if (n) celesta(c, n[0], t, spb * n[1] * 1.6, 0.07);
    },
  },
  letter: {
    bpm: 76, len: 128,
    step(i, t, c, spb) {
      const bar = i >> 4, s = i & 15, ch = CH[LETTER_PROG[bar]];
      if (s === 0) padChord(c, ch.slice(1), t, spb * 16, 0.008);
      if (s === 0) bassNote(c, ch[0], t, spb * 12, 0.07);
      if (s % 2 === 0) {
        const arpN = [ch[1], ch[2], ch[3], ch[2]][(s >> 1) % 4] + 12;
        musicBox(c, arpN, t, 0.035);
      }
      const n = LETTER_MEL[i];
      if (n) musicBox(c, n[0], t, 0.06);
    },
  },
  road: {
    bpm: 112, len: 128,
    step(i, t, c, spb) {
      const lvl = { tutorial: 0, bocage: 1, coast: 2 }[c.param.phase] ?? 1;
      const bar = i >> 4, s = i & 15, ch = CH[ROAD_PROG[bar]];
      if (s === 0 || s === 8 || (lvl >= 1 && s === 10)) kick(c, t, 0.12);
      if (lvl >= 1 && (s === 4 || s === 12)) snare(c, t, 0.045);
      if (s % 4 === 2) hat(c, t, 0.022);
      if (lvl >= 2 && s % 2 === 1) hat(c, t, 0.009);
      if (s % 2 === 0) bassNote(c, s % 4 === 0 ? ch[0] : ch[0] + 12, t, spb * 1.6, 0.1);
      if (s === 6 || s === 14) for (const m of ch.slice(1)) pluck(c, m, t, spb * 1.5, 0.018);
      if (s === 0 && lvl === 0) padChord(c, ch.slice(1), t, spb * 16, 0.007);
      const n = ROAD_MEL[i];
      if (n && lvl >= 1) {
        if (lvl === 1) accordion(c, n[0], t, spb * n[1] * 0.95, 0.018);
        else glock(c, n[0] + 12, t, spb * n[1] * 1.4, 0.04);
      }
      if (lvl >= 2 && s % 4 === 0) shaker(c, t, 0.015);
    },
  },
  tri: {
    bpm: 132, len: 128,
    step(i, t, c, spb) {
      const bar = i >> 4, s = i & 15, ch = CH[TRI_PROG[bar]];
      if (s % 4 === 0) bassNote(c, ch[0], t, spb * 1.3, 0.12);
      if (s % 4 === 2) bassNote(c, ch[0] + 12, t, spb * 1.1, 0.08);
      if (s === 4 || s === 12) wood(c, t, 0.05, s === 12);
      if (s % 4 === 2) hat(c, t, 0.018);
      if (s === 0 || s === 8) kick(c, t, 0.09);
      if (s === 6 || s === 14) for (const m of ch.slice(1)) pizz(c, m, t, 0.02);
      const n = TRI_MEL[i];
      if (n) { if (bar < 4) pizz(c, n[0], t, 0.07); else celesta(c, n[0] + 12, t, spb * 3, 0.05); }
    },
  },
  excel: {
    bpm: 96, len: 128,
    step(i, t, c, spb) {
      const bar = i >> 4, s = i & 15, ch = CH[EXCEL_PROG[bar]];
      const st = s % 4 === 2 ? t + spb * 0.33 : t;           // swung 8ths
      if (s === 0) keys(c, ch.slice(1), t, spb * 6, 0.025);
      if (s === 10) keys(c, ch.slice(1), st, spb * 3, 0.02);
      if (s % 4 === 0) bassNote(c, ch[0] + [0, 7, 12, 7][s >> 2], t, spb * 3, 0.1);
      if (s % 2 === 0) hat(c, st, s % 4 === 0 ? 0.016 : 0.01);
      if (s === 4 || s === 12) wood(c, t, 0.03, true);
      if (s === 0) kick(c, t, 0.08);
      const n = EXCEL_MEL[i];
      if (n) glock(c, n[0], t, spb * n[1] * 1.2, 0.035);
    },
  },
  ski: {
    bpm: 124, len: 128,
    step(i, t, c, spb) {
      const bar = i >> 4, s = i & 15, ch = CH[SKI_PROG[bar]];
      if (s % 2 === 0) sleighHit(c, t, s % 4 === 0 ? 0.035 : 0.02);
      if (s === 0 || s === 8) kick(c, t, 0.11);
      if (s === 4 || s === 12) snare(c, t, 0.035);
      if (s % 4 === 0) bassNote(c, ch[0], t, spb * 2, 0.11);
      if (s % 4 === 2) bassNote(c, ch[0] + 7, t, spb * 1.5, 0.07);
      if (s === 0) padChord(c, ch.slice(1), t, spb * 16, 0.008);
      const n = SKI_MEL[i];
      if (n) glock(c, n[0], t, spb * n[1] * 1.5, 0.045);
    },
  },
  end: {
    bpm: 128, len: 128,
    step(i, t, c, spb) {
      const bar = i >> 4, s = i & 15, ch = CH[TITLE_PROG[bar]];
      if (s % 4 === 0) kick(c, t, 0.11);
      if (s === 4 || s === 12) snare(c, t, 0.045);
      if (s % 2 === 0) sleighHit(c, t, s % 4 === 0 ? 0.03 : 0.018);
      if (s % 2 === 0) bassNote(c, s % 4 === 0 ? ch[0] : ch[0] + 12, t, spb * 1.5, 0.1);
      if (s === 0 || s === 6 || s === 12) brass(c, ch.slice(1), t, spb * (s === 0 ? 3 : 1.5), 0.012);
      const n = TITLE_MEL[i];
      if (n) celesta(c, n[0] + 12, t, spb * n[1] * 1.6, 0.06);
    },
  },
};

const music = { cur: null, wanted: null, timer: null, ducks: new Set(), stingUntil: 0, stingTimer: null };

function musicStart(id, opts = {}) {
  const def = TRACKS[id];
  if (!def) return;
  if (!ctx) { music.wanted = { id, opts }; return; }
  const c0 = music.cur;
  if (c0 && c0.id === id) { c0.param = { ...c0.param, ...opts }; return; }
  const fade = opts.fade ?? 0.8;
  musicStopCur(fade);
  const t = now();
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(1, t + Math.max(0.05, fade));
  out.connect(duckGain);
  music.cur = { id, def, out, param: { ...opts }, step: 0, next: t + 0.08 };
  music.wanted = null;
  if (!music.timer) music.timer = setInterval(schedTick, 30);
  schedTick();
}

function musicStopCur(fade = 0.8) {
  const c = music.cur;
  if (!c) return;
  music.cur = null;
  try {
    const t = now();
    c.out.gain.cancelScheduledValues(t);
    c.out.gain.setValueAtTime(c.out.gain.value, t);
    c.out.gain.linearRampToValueAtTime(0, t + Math.max(0.03, fade));
  } catch { /* noop */ }
  setTimeout(() => { try { c.out.disconnect(); } catch { /* noop */ } }, (fade + LOOKAHEAD + 2.5) * 1000);
}

function schedTick() {
  try {
    const c = music.cur;
    if (!c) { if (music.timer) { clearInterval(music.timer); music.timer = null; } return; }
    if (!ctx || ctx.state !== 'running') return;
    const tNow = now();
    if (c.next < tNow) c.next = tNow + 0.05;                 // resumed after a suspend: don't burst
    const spb = 60 / c.def.bpm / 4;
    while (c.next < tNow + LOOKAHEAD) {
      if (!muted) { try { c.def.step(c.step % c.def.len, c.next, c, spb); } catch { /* bad note: skip */ } }
      c.next += spb;
      c.step++;
    }
  } catch { /* never throw */ }
}

function applyDuck() {
  if (!duckGain) return;
  const on = music.ducks.size > 0 || performance.now() < music.stingUntil;
  const t = now();
  duckGain.gain.cancelScheduledValues(t);
  duckGain.gain.setTargetAtTime(on ? DUCK_LEVEL : 1, t, on ? 0.08 : 0.35);
}
/** Temporarily lower the music under a sting (fanfare, news jingle). */
function duckFor(sec) {
  music.stingUntil = Math.max(music.stingUntil, performance.now() + sec * 1000);
  applyDuck();
  clearTimeout(music.stingTimer);
  music.stingTimer = setTimeout(() => { try { applyDuck(); } catch { /* noop */ } }, sec * 1000 + 30);
}

// ------------------------------------------------------------------ context lifecycle

function makeImpulse(sec = 2.2, decay = 3.2) {
  const len = Math.floor(ctx.sampleRate * sec);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += ((Math.random() * 2 - 1) - lp) * 0.55;            // slightly darker tail
      d[i] = lp * (1 - i / len) ** decay;
    }
  }
  return b;
}

function createContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  canPan = typeof ctx.createStereoPanner === 'function';
  master = ctx.createGain();
  master.gain.value = muted ? 0 : LV.master;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3.5;
  comp.attack.value = 0.005; comp.release.value = 0.2;
  master.connect(comp).connect(ctx.destination);

  sfxBus = ctx.createGain(); sfxBus.gain.value = LV.sfx; sfxBus.connect(master);
  loopBus = ctx.createGain(); loopBus.gain.value = LV.loops; loopBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = LV.music; musicBus.connect(master);
  duckGain = ctx.createGain(); duckGain.gain.value = 1; duckGain.connect(musicBus);

  // light reverb on a send (generated impulse; skipped if the browser balks)
  try {
    revIn = ctx.createGain();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
    const conv = ctx.createConvolver();
    conv.buffer = makeImpulse();
    const revOut = ctx.createGain(); revOut.gain.value = LV.reverb;
    revIn.connect(hp).connect(lp).connect(conv).connect(revOut).connect(master);
    const mSend = ctx.createGain(); mSend.gain.value = LV.musicRev;
    musicBus.connect(mSend).connect(revIn);
  } catch { revIn = null; }

  // 2 s of white noise, shared by every noise voice / loop
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  document.addEventListener('visibilitychange', () => {
    try {
      if (document.hidden) ctx.suspend()?.catch?.(() => {});
      else ctx.resume()?.catch?.(() => {});
    } catch { /* noop */ }
  });
}

function unlock() {
  try {
    if (!ctx) createContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume()?.catch?.(() => {});
      // iOS Safari: a 1-sample silent buffer started inside the gesture unlocks output
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
    }
    if (engine.wanted) engineBuild();
    if (ski.wanted) skiBuild();
    if (music.wanted) { const w = music.wanted; music.wanted = null; musicStart(w.id, w.opts); }
    applyDuck();
  } catch { /* never throw */ }
}

// Unlock on gestures (kept for the whole session: iOS can re-suspend after a call / Siri).
try {
  const onGesture = () => { if (!ctx || ctx.state !== 'running') unlock(); };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, onGesture, true);
} catch { /* noop */ }

// ------------------------------------------------------------------ public API

const safe = (fn) => (...a) => { try { return fn(...a); } catch { return undefined; } };

export const sfx = {
  unlock,

  /** One-shot sound. opts (optional): { combo|level, pitch, dir, grade, n } */
  play(name, opts) {
    try {
      if (!ctx || muted || ctx.state !== 'running') return;
      const fn = BANK[name];
      if (!fn) return;
      const ms = performance.now();
      if (ms - (lastPlayed[name] || 0) < (RATE[name] ?? 28)) return;
      lastPlayed[name] = ms;
      fn(opts || {});
    } catch { /* never throw */ }
  },

  setMuted(v) {
    try {
      muted = !!v;
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch { /* noop */ }
    try {
      if (master) {
        const t = now();
        master.gain.cancelScheduledValues(t);
        master.gain.setTargetAtTime(muted ? 0 : LV.master, t, 0.03);
      }
    } catch { /* noop */ }
  },

  isMuted() { return muted; },

  /** Debug: AudioContext state + live voice counts. */
  debugState: () => ({ state: ctx?.state ?? 'none', sfxVoices, musicVoices, track: music.cur?.id ?? null, ducked: music.ducks.size > 0 }),

  engine: {
    start: safe(() => { engine.wanted = true; engineBuild(); }),
    setSpeed: safe((v) => { engine.speed = +v || 0; engineApply(); }),
    /** true = E-Tech 100 % électrique: petrol hum fades out, electric whine rises. */
    setElectric: safe((v) => engineSetElectric(v)),
    stop: safe(() => { engine.wanted = false; engine.electric = false; const n = engine.nodes; engine.nodes = null; teardown(n); }),
  },

  skiLoop: {
    start: safe(() => { ski.wanted = true; skiBuild(); }),
    setIntensity: safe((v) => { ski.intensity = +v || 0; skiApply(); }),
    stop: safe(() => { ski.wanted = false; const n = ski.nodes; ski.nodes = null; teardown(n); }),
  },

  music: {
    /** Start (or crossfade to) a track. Same track already playing: only updates opts (e.g. phase). */
    play: safe((id, opts = {}) => musicStart(id, opts)),
    stop: safe((opts = {}) => { music.wanted = null; if (ctx) musicStopCur(opts.fade ?? 0.8); }),
    /** Lower the music (dialogues, slow-motion cards…). key lets several sources overlap. */
    duck: safe((on, key = 'main') => { if (on) music.ducks.add(key); else music.ducks.delete(key); if (ctx) applyDuck(); }),
    current: () => music.cur?.id ?? music.wanted?.id ?? null,
  },
};

export default sfx;
