/**
 * Car engine voice (continuous). No noise source and no steady high tone on purpose:
 * hiss + a fixed whistle is what makes a vacuum cleaner.
 *
 *  - petrol: a purr. One periodic wave holds the whole firing cycle of a 3-cylinder, so its harmonics
 *    fall between the firing beats (that is the "vroum"). Most energy sits at 120-600 Hz, which a phone
 *    speaker can play; the ear rebuilds the low note from it.
 *  - electric (E-Tech): the engine goes quiet, a soft A-E-A chord glides up. It is in key with the
 *    'road' track (A minor) and never moves with speed, only its brightness does.
 *
 * Both are louder when the car speeds up, then settle: a constant drone is tiring.
 * Takes any BaseAudioContext, so it can be rendered offline and measured.
 */
const PETROL = 0.02, PETROL_ELEC = 0.0001, PAD = 0.026;
const CYL = 3;                       // firing beats per wave period

let waveCtx = null, wave = null;
function firingWave(ctx) {
  if (waveCtx === ctx) return wave;
  const N = 54;
  const re = new Float32Array(N + 1), im = new Float32Array(N + 1);
  for (let n = 1; n <= N; n++) {
    const order = n / CYL;                                   // 1 = firing frequency
    const beat = n % CYL === 0 ? 1 : 0.15;                   // in-between orders: uneven, organic idle
    const body = 1 / (1 + (order / 5) ** 2.4);               // soft roll-off
    const exhaust = 1 + 1.3 * Math.exp(-(((order - 4) / 2) ** 2));  // rounded resonance, audible on a phone
    const a = beat * body * exhaust * Math.min(1, order);
    const ph = n * n * 0.07;                                 // spread phases: beats without clicks
    re[n] = a * Math.cos(ph); im[n] = a * Math.sin(ph);
  }
  wave = ctx.createPeriodicWave(re, im);
  waveCtx = ctx;
  return wave;
}

export function createEngineVoice(ctx, dest, { speed = 1, electric = false } = {}) {
  const t0 = ctx.currentTime;
  const all = [];
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const osc = (type, f, to) => {
    const o = ctx.createOscillator();
    if (typeof type === 'string') o.type = type; else o.setPeriodicWave(type);
    o.frequency.value = f; o.connect(to); o.start(t0); all.push(o);
    return o;
  };
  const lfo = (f, depth, param) => osc('sine', f, gain(depth, param));

  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t0);
  out.gain.linearRampToValueAtTime(1, t0 + 0.8);
  out.connect(dest);

  // petrol
  const petrol = gain(electric ? PETROL_ELEC : PETROL, out);
  const load = gain(0.7, petrol);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 0.4; lp.connect(load);
  const fire = osc(firingWave(ctx), 17, lp);
  lfo(0.13, 28, fire.detune); lfo(0.31, 16, fire.detune);    // a foot is never perfectly steady
  lfo(0.23, 0.07, load.gain);

  // electric pad
  const pad = gain(electric ? PAD : 0, out);
  const padLoad = gain(0.75, pad);
  const padLp = ctx.createBiquadFilter();
  padLp.type = 'lowpass'; padLp.Q.value = 0.5; padLp.connect(padLoad);
  const padOscs = [];
  for (const [f, v, det] of [[110, 0.5, 0], [220, 0.6, -3], [220, 0.2, 4], [329.63, 0.3, 3], [440, 0.16, -3]]) {
    const o = osc('triangle', f, gain(v, padLp));
    o.detune.value = det;
    padOscs.push([o, det]);
  }
  lfo(0.35, 0.06, padLoad.gain);                              // slow breathing

  let v = -1, avg = clampSpeed(speed), elec = electric;
  function clampSpeed(x) { return Math.min(2, Math.max(0, +x || 0)); }
  function setSpeed(x, t = ctx.currentTime) {
    x = clampSpeed(x);
    avg += (x - avg) * 0.12;                                  // called about 10 times a second
    const push = Math.min(1, Math.max(0, x - avg) * 2.2);     // accelerating right now
    if (Math.abs(x - v) < 0.004 && push < 0.02 && v >= 0 && !setSpeed.pushed) return;
    setSpeed.pushed = push >= 0.02;
    v = x;
    fire.frequency.setTargetAtTime(17 + x * 9 + push * 4, t, 0.18);
    lp.frequency.setTargetAtTime(380 + x * 190 + push * 350, t, 0.15);
    load.gain.setTargetAtTime(0.5 + 0.12 * x + 0.3 * push, t, 0.2);
    padLp.frequency.setTargetAtTime(420 + x * 260 + push * 500, t, 0.25);
    padLoad.gain.setTargetAtTime(0.5 + 0.12 * x + 0.35 * push, t, 0.3);
  }
  function setElectric(on, t = ctx.currentTime) {
    on = !!on;
    if (on === elec) return;
    elec = on;
    petrol.gain.setTargetAtTime(on ? PETROL_ELEC : PETROL, t, on ? 0.15 : 0.35);
    pad.gain.setTargetAtTime(on ? PAD : 0, t, on ? 0.35 : 0.2);
    for (const [o, det] of padOscs) {
      o.detune.cancelScheduledValues(t);
      if (on) o.detune.setValueAtTime(det - 700, t);          // glides up a fifth when it engages
      o.detune.setTargetAtTime(on ? det : det - 500, t, on ? 0.28 : 0.2);
    }
  }
  setSpeed(speed);
  return { out, all, setSpeed, setElectric };
}
