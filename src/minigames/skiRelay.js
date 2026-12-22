/**
 * Slalom Relais — final downhill from Jard-sur-Mer to Saint-Hilaire.
 *
 * Portrait top-down view: the skier stays at ~30 % from the top and the world
 * scrolls UP (everything comes from the bottom, so the player sees ahead).
 *
 * Core loop (v2):
 *  - steer (hold left / right half, or ← →) through a few readable slalom gates
 *    (snowflakes mark the ideal line);
 *  - DUNES ENNEIGÉES are jump ramps: airborne, hold ◀/▶ to spin (360 / 720…),
 *    tap (or Space / ↑) to grab. Land straight = trick points + small boost,
 *    land mid-spin = comic tumble. Airborne skier flies over obstacles;
 *  - "forks": a ramp on one side, a gate on the other -> choose;
 *  - RELAY HANDOFF at the end of each 10 s sector: a shrinking ring closes on
 *    the gate; tap when it closes to grab the kid's hot-chocolate thermos
 *    (PERFECT / GOOD). A caught thermos grants that kid's perk for the next sector.
 *  - 3 themed sectors: beach dunes, snowed-in campsite, pine forest at dusk.
 *
 * done({ score, relayBonus, relaysHit })
 *   score      = gates + tricks + flakes (+ finish perk), no relay bonus
 *   relayBonus = Σ (relayPoints [+ perfectBonus]) per validated relay
 *
 * All text / numbers come from content.skiRelay (+ content.ui).
 */
import { clamp, lerp, rand, pick, easeOutBack } from '../engine/app.js';
import { avatarImage } from '../components/AvatarSvg.js';
import { roundRect } from '../ui/backdrop.js';

// ------------------------------------------------------------------ palette
const BLUE = '#0051FF';
const GREEN = '#21A35A';
const YELLOW = '#F4D03F';
const ORANGE = '#FF8A1F';
const RED = '#E74C3C';
const NAVY = '#1A2B55';
const SNOW = '#F4F8FB';
const SNOW_SHADE = 'rgba(70, 120, 200, 0.16)';
const TRACK = '#B7CBE2';
const FONT_DISPLAY = '"Arial Black", "Segoe UI Black", Arial, sans-serif';
const FONT_UI = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const CONFETTI = [BLUE, GREEN, YELLOW, RED, '#FFFFFF', '#9B59B6'];
const BULBS = [YELLOW, RED, '#5DADE2', '#58D68D'];
const TAU = Math.PI * 2;

/** Collision half-extents (footprint centred on obj.x / obj.y). */
const OBSTACLES = {
  sapin: { hw: 16, hh: 10 },
  parasol: { hw: 26, hh: 13 },
  camping_car_neige: { hw: 30, hh: 50 },
  bonhomme: { hw: 14, hh: 11 },
  congere: { hw: 46, hh: 12 },
};

/** Per-sector defaults (JSON content.skiRelay.sectors[i] overrides). */
const DEFAULT_SECTORS = [
  { name: '', obstacles: ['parasol', 'bonhomme', 'congere'], rampObstacle: 'parasol', beats: ['gate', 'ramp', 'gate', 'fork', 'gate', 'ramp'] },
  { name: '', obstacles: ['camping_car_neige', 'bonhomme', 'congere'], rampObstacle: 'congere', beats: ['gate', 'chicane', 'ramp', 'gate', 'fork', 'gate'] },
  { name: '', obstacles: ['sapin', 'sapin', 'bonhomme'], rampObstacle: 'bonhomme', beats: ['ramp', 'gate', 'fork', 'gate', 'ramp', 'gate'] },
];
/** World px after a beat before the next one. */
const BEAT_GAP = { gate: 540, ramp: 760, fork: 780, chicane: 760 };

const DEFAULT_TUNING = {
  baseSpeed: 410, boostSpeed: 220, landBoost: 110, maxHeading: 0.8, steerRate: 4.5,
  gateWidth: 150, relayWidth: 250, rampWidth: 124, crashTime: 0.6, tumbleTime: 0.7,
  cleanBonus: 30, outroTime: 2.6,
  airTime: 1.25, jumpHeight: 70, spinRate: 2.1, holdDelay: 0.14, commitAngle: 0.9,
  landTolerance: 0.4, grabTime: 0.4,
  perfectWindow: 0.07, goodWindow: 0.17, ringTime: 1.3, approachSlow: 0.6,
  magnetRadius: 150,
};

const SKIER_HW = 9;          // skier collision half size
const MAX_PARTICLES = 160;
const MAX_POPUPS = 4;
const TRACK_N = 80;          // ski-track ring buffer length
const TRACK_STEP = 6;        // world px between track samples
const CD_MARKS = [0.8, 1.4, 2.0]; // countdown beeps (3, 2, 1)
const DECOR_N = 14, DECOR_SPAN = 1500;
const MARGIN_N = 14, MARGIN_STEP = 230, MARGIN_SPAN = MARGIN_N * MARGIN_STEP;

/** "{kid} +{n}" style templates. */
function fmt(str, map) {
  return String(str ?? '').replace(/\{(\w+)\}/g, (m, k) => (map[k] != null ? map[k] : m));
}

export function skiRelayScene(app, done) {
  const C = app.content.skiRelay;
  const UI = app.content.ui;
  const T = { ...DEFAULT_TUNING, ...(C.tuning || {}) };
  const H_TXT = C.handoff || {};
  const TR = C.tricks || {};
  const W = app.W;
  const DUR = C.duration ?? 30;
  const SECTOR = C.sectorDuration ?? 10;
  const GATE_PTS = C.gatePoints ?? 60;
  const FLAKE_PTS = C.flakePoints ?? 10;
  const sectors = DEFAULT_SECTORS.map((d, i) => {
    const s = { ...d, ...((C.sectors || [])[i] || {}) };
    s.obstacles = (s.obstacles || []).filter((id) => OBSTACLES[id]);
    if (!s.obstacles.length) s.obstacles = d.obstacles;
    if (!OBSTACLES[s.rampObstacle]) s.rampObstacle = d.rampObstacle;
    if (!Array.isArray(s.beats) || !s.beats.length) s.beats = d.beats;
    return s;
  });

  // ---------------------------------------------------------------- characters
  const kids = (C.relayKids || []).map((id) => app.character(id)).filter(Boolean);
  const kidImgs = kids.map((k) => avatarImage(k.avatar));
  const family = (C.finishFamily || []).map((id) => app.character(id)).filter(Boolean);
  const familyImgs = family.map((c) => avatarImage(c.avatar));
  const homeName = app.content.locations?.sainthilaire?.name ?? '';
  const perks = C.perks || [];
  const kidColor = (k) => kids[k]?.avatar?.badgeColor || BLUE;

  // Relay crossing times (seconds of game time); the last one leaves room for the finish.
  const relayTimes = kids.map((_, k) => Math.min((k + 1) * SECTOR - 0.3, DUR - 1.6));

  // ---------------------------------------------------------------- state
  let phase = 'countdown';     // countdown -> play -> outro
  let cdT = 0;                 // countdown clock (real time)
  let goT = 0;                 // time since GO (for GO text + hint fade)
  let gameTime = 0;            // scaled game time
  let timeScale = 1;
  let finished = false;

  // skier
  let x = W / 2;
  let heading = 0;             // radians, 0 = straight downhill, + = to the right
  let speed = 0;
  let dist = 0;                // world y of the skier
  let vyCur = 0;
  let airVx = 0;               // lateral speed frozen at take-off
  let boost = 0;
  let crash = 0;               // tumble timer
  let crashDur = 0.6;
  let invuln = 0;
  let tumbleDir = 1;
  let carve = 0;
  let sprayAcc = 0;

  // air / tricks
  let air = false;
  let airT = 0;
  let airDur = 1;
  let spin = 0;                // accumulated rotation (rad, signed)
  let spinHeld = false;
  let spinDir = 0;
  let spinTarget = null;       // auto-complete target after release
  let keySpin = 0;
  let grabT = 0;
  let grabDone = false;
  let airHintShown = false;
  let jumpCount = 0;           // first jumps play in slow motion (readable for non-gamers)
  const press = { active: false, t: 0, dir: 1, spinning: false };

  // scoring
  let score = 0;
  let relayBonus = 0;
  let relaysHit = 0;
  let sectorIndex = 0;
  const relayState = kids.map(() => 0);   // 0 pending, 1 plain, 2 good, 3 perfect, -1 missed
  let perk = null;             // active perk object from JSON
  let perkK = -1;
  let perkT = 0;
  const thermosFly = { on: false, t: 0, x0: 0, y0: 0 };   // thermos flying kid -> skier -> perk chip

  // fx
  let slowmo = 0;              // real seconds of strong slow motion left
  let approachSlow = false;
  let flash = 0;
  let outroT = 0;
  let decel = 0;
  let confettiAcc = 0;
  let camShift = 0;            // outro camera pan (px added to the skier's screen y)

  // world objects
  const objects = [];          // { type, x, y, ... }
  const relayYs = [];
  let nextRelay = 0;
  let finishObj = null;
  let activeRelay = null;
  let nextBeatY = 1250;         // first beat arrives after the controls hint has faded
  const beatIdx = sectors.map(() => 0);
  let lineSide = Math.random() < 0.5 ? -1 : 1;
  let lastLineX = W / 2;
  let lastLineY = 0;
  let lastBeat = 'gate';
  let gateColor = 0;

  // decor — preallocated & recycled
  const decor = [];
  for (let i = 0; i < DECOR_N; i++) {
    decor.push({ x: rand(70, W - 70), y: rand(-200, DECOR_SPAN - 200), rx: rand(30, 70), ry: rand(10, 20), kind: 0 });
  }
  const margin = [];
  for (let i = 0; i < MARGIN_N; i++) {
    margin.push({ x: 0, y: i * MARGIN_STEP - 300, kind: 0, seed: Math.random() });
  }

  // ski tracks ring buffer (x, y, heading, gap)
  const trX = new Float32Array(TRACK_N);
  const trY = new Float32Array(TRACK_N);
  const trA = new Float32Array(TRACK_N);
  const trGap = new Uint8Array(TRACK_N);
  let trHead = 0;
  let trCount = 0;
  let lastTrackY = -999;

  // particle pool (world coords)
  const parts = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, color: '#fff', kind: 0, rot: 0, vr: 0 });
  }
  // popup pool (screen coords) — small numbers only
  const popups = [];
  for (let i = 0; i < MAX_POPUPS; i++) popups.push({ on: false, x: 0, y: 0, life: 0, max: 1, text: '', color: '#fff', size: 24 });

  // single message banner + tiny queue (one message on screen at a time)
  const banner = { on: false, title: '', sub: '', color: '#fff', t: 0, dur: 1, prio: 0, low: false };
  const bannerQueue = [];

  const wrapCache = new Map();

  // ---------------------------------------------------------------- helpers
  const skierScreenY = () => Math.round(app.H * 0.33);
  const sfx = (name, o) => app.sfx?.play?.(name, o);

  function emit(px, py, vx, vy, life, size, color, kind = 0) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = parts[i];
      if (p.on) continue;
      p.on = true; p.x = px; p.y = py; p.vx = vx; p.vy = vy;
      p.life = life; p.max = life; p.size = size; p.color = color; p.kind = kind;
      p.rot = rand(0, TAU); p.vr = rand(-10, 10);
      return;
    }
  }

  function burst(px, py, n, colors, spd = 220, size = 4) {
    for (let i = 0; i < n; i++) {
      const ang = rand(0, TAU), s = rand(0.3, 1) * spd;
      emit(px, py, Math.cos(ang) * s, Math.sin(ang) * s, rand(0.4, 0.8), rand(size * 0.6, size * 1.3), colors[i % colors.length]);
    }
  }

  function popup(text, sx, sy, color = '#fff', size = 24) {
    let p = popups.find((q) => !q.on);
    if (!p) { p = popups[0]; for (const q of popups) if (q.life < p.life) p = q; }
    p.on = true; p.x = sx; p.y = sy; p.life = 0.9; p.max = 0.9; p.text = text; p.color = color; p.size = size;
  }

  /**
   * Show a message in the single banner slot.
   * Higher/equal priority replaces; lower priority (or queue:true while busy) waits briefly.
   */
  function say(title, sub = '', { color = '#FFFFFF', dur = 1.3, prio = 1, queue = false, ttl = 1.2, low = false } = {}) {
    if (!title && !sub) return;
    const busy = banner.on && banner.t < banner.dur - 0.15;
    if (busy && (queue || prio < banner.prio)) {
      if (bannerQueue.length >= 2) bannerQueue.shift();
      bannerQueue.push({ title, sub, color, dur, prio, low, until: app.time + ttl + (banner.dur - banner.t) });
      return;
    }
    banner.on = true; banner.title = title || ''; banner.sub = sub || ''; banner.color = color;
    banner.t = 0; banner.dur = dur; banner.prio = prio; banner.low = low;
  }

  function updateBanner(realDt) {
    if (!banner.on) return;
    banner.t += realDt;
    if (banner.t < banner.dur) return;
    banner.on = false;
    while (bannerQueue.length) {
      const q = bannerQueue.shift();
      if (q.until < app.time) continue;
      say(q.title, q.sub, q);
      break;
    }
  }

  function wrapText(g, text, maxW) {
    const key = g.font + '|' + maxW + '|' + text;
    let lines = wrapCache.get(key);
    if (lines) return lines;
    lines = [];
    let line = '';
    for (const word of String(text).split(/\s+/)) {
      const test = line ? line + ' ' + word : word;
      if (line && g.measureText(test).width > maxW) { lines.push(line); line = word; }
      else line = test;
    }
    if (line) lines.push(line);
    wrapCache.set(key, lines);
    return lines;
  }

  function ellipse(g, ex, ey, rx, ry) {
    g.beginPath();
    g.ellipse(ex, ey, rx, ry, 0, 0, TAU);
    g.fill();
  }

  function circle(g, cx, cy, r) {
    g.beginPath();
    g.arc(cx, cy, r, 0, TAU);
    g.stroke();
  }

  function drawAvatar(g, img, character, cx, cy, size) {
    if (img && img.complete && img.naturalWidth > 0) {
      g.drawImage(img, cx - size / 2, cy - size / 2, size, size);
    } else {
      g.fillStyle = character?.avatar?.badgeColor || BLUE;
      ellipse(g, cx, cy, size / 2, size / 2);
    }
  }

  /** Sector index of a world y (based on relay gates already placed). */
  function sectorAt(y) {
    let s = 0;
    for (let i = 0; i < relayYs.length; i++) if (relayYs[i] < y) s++;
    return Math.min(s, sectors.length - 1);
  }

  // ---------------------------------------------------------------- spawning
  /** True when world y should stay clear (around relay gates / finish). */
  function isQuiet(y) {
    if (finishObj) return true;
    const vyEst = Math.max(300, vyCur || T.baseSpeed);
    const tArr = gameTime + (y - dist) / vyEst;
    for (let k = nextRelay; k < relayTimes.length; k++) {
      if (tArr > relayTimes[k] - 1.35 && tArr < relayTimes[k] + 0.7) return true;
    }
    for (let i = 0; i < relayYs.length; i++) if (Math.abs(y - relayYs[i]) < 420) return true;
    return tArr > DUR - 1.4;
  }

  function spawnObs(id, ox, oy) {
    const def = OBSTACLES[id] || OBSTACLES.sapin;
    objects.push({ type: 'obs', id: OBSTACLES[id] ? id : 'sapin', x: clamp(ox, def.hw + 24, W - def.hw - 24), y: oy, hw: def.hw, hh: def.hh, hit: false, t: 0 });
  }

  function spawnGate(gx, gy) {
    objects.push({ type: 'gate', x: gx, y: gy, hw: T.gateWidth / 2, color: gateColor ? BLUE : RED, done: false, hit: false, t: 0 });
    gateColor ^= 1;
  }

  function spawnRamp(rx, ry, s) {
    objects.push({ type: 'ramp', x: rx, y: ry, hw: T.rampWidth / 2, s, done: false, used: false, t: 0 });
    // something to fly over, right under the flight path
    spawnObs(sectors[s].rampObstacle, rx, ry + 230);
  }

  function spawnFlake(fx, fy) {
    objects.push({ type: 'flake', x: fx, y: fy, t: rand(0, 3) });
  }

  function nextLineX() {
    lineSide = -lineSide;
    return clamp(W / 2 + lineSide * rand(55, 120), 150, W - 150);
  }

  function spawnBeat(type, y, s) {
    const S = sectors[s];
    if (type === 'ramp') {
      const rx = clamp(W / 2 + rand(-120, 120), 150, W - 150);
      spawnRamp(rx, y, s);
      lastLineX = rx; lastLineY = y + 300;
    } else if (type === 'fork') {
      const side = Math.random() < 0.5 ? -1 : 1;
      spawnRamp(W / 2 + side * 105, y, s);
      spawnGate(W / 2 - side * 105, y);
      lastLineX = W / 2; lastLineY = y + 300;
    } else if (type === 'chicane') {
      const side = Math.random() < 0.5 ? -1 : 1;
      const id = S.obstacles[0];
      spawnObs(id, W / 2 + side * 100, y);
      spawnObs(id, W / 2 - side * 100, y + 320);
      spawnFlake(W / 2 - side * 95, y - 30);
      spawnFlake(W / 2, y + 160);
      spawnFlake(W / 2 + side * 95, y + 350);
      lastLineX = W / 2 + side * 95; lastLineY = y + 350;
    } else {
      // slalom gate on the line, flakes marking the ideal path from the previous point
      const gx = nextLineX();
      if (lastBeat === 'gate' && y - lastLineY > 300) {
        for (const f of [0.3, 0.5, 0.7]) spawnFlake(lerp(lastLineX, gx, f), lerp(lastLineY, y, f));
      }
      // one themed obstacle beside the line
      if (lastBeat !== 'ramp' && lastBeat !== 'fork' && Math.random() < 0.65 && y - lastLineY > 380) {
        const my = y - 250;
        const px = lerp(lastLineX, gx, clamp((my - lastLineY) / (y - lastLineY), 0, 1));
        const id = pick(S.obstacles.filter((o) => o !== 'camping_car_neige')) || 'bonhomme';
        const side = px < W / 2 ? 1 : -1;
        spawnObs(id, px + side * rand(115, 150), my);
      }
      spawnGate(gx, y);
      lastLineX = gx; lastLineY = y;
    }
    lastBeat = type;
  }

  function spawnRelay(y, k) {
    const hw = T.relayWidth / 2;
    // offset to one side so the player has to aim (but stays generous)
    const side = Math.random() < 0.5 ? -1 : 1;
    const cx = clamp(W / 2 + side * rand(80, 130), hw + 30, W - hw - 30);
    const right = cx < W / 2;                       // kid stands on the roomier side
    const kx = clamp(right ? cx + hw + 62 : cx - hw - 62, 40, W - 40);
    objects.push({ type: 'relay', k, x: cx, y, hw, kx, done: false, hit: false, t: 0, crossed: false, crossT: 0, inside: false, attempt: null, grade: 0 });
    relayYs.push(y);
  }

  function updateSpawns(ahead) {
    const edge = dist + ahead;
    // Relay gates & finish line are scheduled by time so they land on the sector ends.
    const vyEst = Math.max(300, vyCur || T.baseSpeed);
    const tAtEdge = gameTime + ahead / vyEst;
    if (nextRelay < relayTimes.length && tAtEdge >= relayTimes[nextRelay]) {
      spawnRelay(edge, nextRelay);
      nextRelay++;
    }
    if (!finishObj && nextRelay >= relayTimes.length && tAtEdge >= DUR) {
      const lastRelay = relayYs.length ? relayYs[relayYs.length - 1] : -Infinity;
      finishObj = { type: 'finish', x: W / 2, y: Math.max(edge, lastRelay + 380), done: false, t: 0 };
      objects.push(finishObj);
    }
    for (let guard = 0; guard < 12 && nextBeatY <= edge; guard++) {
      if (isQuiet(nextBeatY)) {
        nextBeatY += 160;
        lastBeat = 'quiet';
        lastLineX = W / 2; lastLineY = nextBeatY;
        continue;
      }
      const s = sectorAt(nextBeatY);
      const list = sectors[s].beats;
      let type = list[beatIdx[s] % list.length];
      beatIdx[s]++;
      // a jump lands ~510 px further (chicane ends at +350): keep that zone clear of relays
      if (type !== 'gate' && isQuiet(nextBeatY + 650)) type = 'gate';
      spawnBeat(type, nextBeatY, s);
      nextBeatY += BEAT_GAP[type] ?? 600;
    }
  }

  // ---------------------------------------------------------------- events
  function startTumble(dur, fromX) {
    crash = dur;
    crashDur = dur;
    invuln = dur + 0.8;
    tumbleDir = x < fromX ? -1 : 1;
    sfx('tumble');
    app.shake();
    app.vibrate(70);
    burst(x, dist, 16, ['#FFFFFF', '#CFE0F2', '#A9C4E4'], 260, 5);
  }

  function doCrash(obj) {
    obj.hit = true;
    sfx('bump');
    speed *= 0.35;
    heading *= 0.2;
    startTumble(T.crashTime, obj.x);
    popup(C.crashText, clamp(x, 80, W - 80), skierScreenY() + 64, RED, 24);
  }

  function resolveGate(obj) {
    obj.done = true;
    const sy = skierScreenY();
    const dx = x - obj.x;
    if (Math.abs(dx) < obj.hw - 4) {
      obj.hit = true;
      const clean = Math.abs(dx) < obj.hw * 0.25;
      const pts = GATE_PTS + (clean ? T.cleanBonus : 0);
      score += pts;
      sfx('gate', { level: clean ? 3 : 1 });
      popup(clean ? `${C.cleanGate} +${pts}` : `+${pts}`, clamp(obj.x, 80, W - 80), sy - 26, clean ? YELLOW : '#FFFFFF', clean ? 24 : 22);
      burst(obj.x - obj.hw, obj.y, 6, [obj.color, '#FFFFFF'], 160, 4);
      burst(obj.x + obj.hw, obj.y, 6, [obj.color, '#FFFFFF'], 160, 4);
    } else {
      sfx('miss');
      popup(C.gateMissed, clamp(obj.x, 90, W - 90), sy - 26, '#FFB3AB', 18);
    }
  }

  // ---- air & tricks
  function launch(ramp) {
    ramp.used = true;
    air = true;
    airT = 0;
    airDur = T.airTime;
    airVx = Math.sin(heading) * speed * 0.85 * 0.6;
    spin = 0; spinHeld = false; spinDir = 0; spinTarget = null;
    grabT = 0; grabDone = false;
    press.active = false; press.spinning = false;
    keySpin = 0;
    jumpCount++;
    sfx('jump');
    app.vibrate(30);
    for (let i = 0; i < 12; i++) emit(x + rand(-20, 20), dist + rand(-4, 8), rand(-120, 120), rand(-160, 20), rand(0.4, 0.7), rand(3, 6), '#FFFFFF');
    if (!airHintShown) {
      airHintShown = true;
      say(C.airHintTitle, C.airHint, { color: YELLOW, dur: airDur / (T.firstJumpsSlow ?? 0.5) + 0.2, prio: 2 });
    }
  }

  /** Too close to landing to start something new (avoids reflex inputs causing falls). */
  const airLate = () => airDur - airT < (T.airInputCutoff ?? 0.45);

  function startSpin(dir) {
    if (!air || (!spinHeld && airLate())) return;
    if (!spinHeld) sfx('spin');
    spinHeld = true; spinDir = dir; spinTarget = null;
  }

  function releaseSpin() {
    if (!spinHeld) return;
    spinHeld = false;
    const a = Math.abs(spin);
    if (a < 1e-3) { spinTarget = null; return; }
    const turns = Math.floor(a / TAU);
    const r = a - turns * TAU;
    spinTarget = Math.sign(spin) * (r > T.commitAngle ? turns + 1 : turns) * TAU;
  }

  function doGrab() {
    if (!air || grabDone || grabT > 0 || airLate()) return;
    grabT = T.grabTime;
    grabDone = true;
    sfx('grab');
  }

  function land() {
    air = false;
    const a = Math.abs(spin);
    const turns = Math.round(a / TAU);
    const off = Math.abs(a - turns * TAU);
    if (grabT > 0.08) grabT = 0;   // late grab: just cancel the pose, never a fall
    press.active = false; press.spinning = false;
    spinHeld = false; spinTarget = null; keySpin = 0;
    if (off > T.landTolerance) {
      speed *= 0.55;
      grabT = 0;                  // don't stay frozen in the grab pose after a tumble
      startTumble(T.tumbleTime, x + rand(-1, 1));
      const list = C.tumbleTexts || [];
      say(list.length ? pick(list) : C.crashText, C.tumbleSub || '', { color: '#FFB3AB', dur: 1.1, prio: 2 });
      spin = 0;
      return;
    }
    spin = 0;
    grabT = 0;
    invuln = Math.max(invuln, 0.35);   // safety: never crash on the very frame of a clean landing
    // trick name + points
    const spins = TR.spins || [];
    let pts = 0;
    let name = '';
    if (turns >= 1 && spins.length) {
      const sp = spins[Math.min(turns, spins.length) - 1];
      pts += sp.points; name = sp.name;
    }
    if (grabDone && TR.grab) {
      pts += TR.grab.points;
      name = name ? name + (TR.join ?? ' + ') + (TR.grab.short || TR.grab.name) : TR.grab.name;
    }
    sfx('ski');
    for (let i = 0; i < 10; i++) emit(x + rand(-16, 16), dist + rand(0, 10), rand(-160, 160), rand(-120, 0), rand(0.3, 0.6), rand(2, 5), '#FFFFFF');
    if (!name) {
      const p = TR.straight?.points ?? 20;
      score += p;
      popup(`${TR.straight?.name ?? ''} +${p}`, clamp(x, 110, W - 110), skierScreenY() - 30, '#FFFFFF', 20);
      return;
    }
    const x2 = perk?.id === 'tricks';
    if (x2) pts *= 2;
    score += pts;
    boost = Math.max(boost, T.landBoost);
    sfx(turns >= 2 || (turns >= 1 && grabDone) ? 'combo' : 'bonus', { level: 1 + turns + (grabDone ? 1 : 0) });
    app.vibrate(40);
    const sub = x2 ? fmt(TR.pointsX2 ?? '+{n} (×2)', { n: pts, kid: kids[perkK]?.name ?? '' }) : fmt(TR.points ?? '+{n}', { n: pts });
    say(name, sub, { color: turns >= 2 ? YELLOW : '#FFFFFF', dur: 1.2, prio: 2 });
    burst(x, dist, 14, CONFETTI, 240, 4);
  }

  // ---- relay handoff
  function relayTT(o) {
    return o.crossed ? -(gameTime - o.crossT) : (o.y - dist) / Math.max(60, vyCur);
  }

  /** Tap / Space during the ring window. Returns true when the press was used. */
  function tryHandoff() {
    const o = activeRelay;
    if (!o || o.done || o.attempt) return false;
    const tt = relayTT(o);
    const a = Math.abs(tt);
    if (a > T.goodWindow + 0.12) return false;
    if (a <= T.perfectWindow) { o.attempt = 'perfect'; sfx('timing', { grade: 3 }); }
    else if (a <= T.goodWindow) { o.attempt = 'good'; sfx('timing', { grade: 2 }); }
    else { o.attempt = 'miss'; sfx('miss'); }
    app.vibrate(o.attempt === 'miss' ? 20 : 50);
    return true;
  }

  function resolveRelay(o) {
    o.done = true;
    const k = o.k;
    const kid = kids[k];
    perk = null; perkK = -1;
    if (!o.inside) {
      relayState[k] = -1;
      sfx('miss');
      say(C.relayMissed, H_TXT.missedSub || '', { color: '#FFB3AB', dur: 1.4, prio: 3, low: true });
    } else {
      o.hit = true;
      relaysHit++;
      const grade = o.attempt === 'perfect' ? 3 : o.attempt === 'good' ? 2 : 1;
      o.grade = grade;
      relayState[k] = grade;
      const pts = (C.relayPoints ?? 400) + (grade === 3 ? (C.perfectBonus ?? 0) : 0);
      relayBonus += pts;
      slowmo = grade === 3 ? 0.4 : 0.3;
      flash = 1;
      sfx('relay', { grade });
      app.vibrate(90);
      burst(o.x, o.y, grade === 3 ? 40 : 26, CONFETTI, 340, 5);
      const gradeTxt = grade === 3 ? H_TXT.perfect : grade === 2 ? H_TXT.good : H_TXT.plain;
      say(C.relayValidated, `${gradeTxt ?? ''} +${pts}`, { color: YELLOW, dur: 1.3, prio: 3, low: true });
      if (grade >= 2 && perks[k]) {
        perk = perks[k]; perkK = k; perkT = -0.55;   // chip pops when the flying thermos lands in it
        thermosFly.on = true; thermosFly.t = 0; thermosFly.x0 = o.kx; thermosFly.y0 = o.y - 38;
        say(fmt(perks[k].title, { kid: kid?.name ?? '' }), perks[k].text, { color: kidColor(k), dur: 1.8, prio: 2, queue: true, ttl: 2.5, low: true });
      }
    }
    sectorIndex = Math.min(sectorIndex + 1, kids.length);
  }

  function startOutro() {
    phase = 'outro';
    outroT = 0;
    finishObj.done = true;
    air = false; spin = 0; grabT = 0;
    decel = Math.max(200, (speed * speed) / (2 * 150));   // stop ~150 px past the line
    let sub = '';
    if (perk?.id === 'finish') {
      const p = C.finishPerkPoints ?? 300;
      score += p;
      sub = fmt(C.finishPerkText ?? '+{n}', { n: p, kid: kids[perkK]?.name ?? '' });
    }
    bannerQueue.length = 0;
    say(C.arrivalText || C.finishLabel, sub, { color: '#FFFFFF', dur: T.outroTime + 1, prio: 9 });
    flash = 0.8;
    sfx('victory');
    app.sfx?.skiLoop?.stop?.();
    app.vibrate(120);
    for (let i = 0; i < 40; i++) spawnConfetti();
  }

  function spawnConfetti() {
    const camTop = dist - skierScreenY() - camShift;
    const left = Math.random() < 0.5;
    emit(left ? rand(0, 60) : rand(W - 60, W), camTop + rand(app.H * 0.25, app.H * 0.6),
      (left ? 1 : -1) * rand(80, 260), rand(-520, -260), rand(1.4, 2.2), rand(5, 8),
      CONFETTI[Math.floor(Math.random() * CONFETTI.length)], 1);
  }

  function finish() {
    if (finished) return;
    finished = true;
    app.sfx?.skiLoop?.stop?.();
    done({ score: Math.round(score), relayBonus, relaysHit });
  }

  // ---------------------------------------------------------------- update
  function readSteer() {
    let s = 0;
    const keys = app.input.keys;
    if (keys.has('left')) s -= 1;
    if (keys.has('right')) s += 1;
    const p = app.input.pointer;
    if (p.down) {
      // half-screen hold, with a bit of analog control from the distance to centre
      const d = (p.x - W / 2) / (W * 0.22);
      s = d < 0 ? Math.max(-1, Math.min(d, -0.6)) : Math.min(1, Math.max(d, 0.6));
    }
    return s;
  }

  function updateAir(dt) {
    airT += dt;
    // pointer: short press = grab (on release), hold = spin
    if (press.active) {
      if (!app.input.pointer.down) {
        if (press.spinning) releaseSpin(); else doGrab();
        press.active = false; press.spinning = false;
      } else if (!press.spinning) {
        press.t += dt;
        if (press.t >= T.holdDelay) { press.spinning = true; startSpin(press.dir); }
      }
    }
    const rate = T.spinRate * TAU;
    const left = Math.max(0.01, airDur - airT);
    if (spinHeld && left < 0.3) { releaseSpin(); press.spinning = false; press.active = false; keySpin = 0; }
    if (spinHeld) spin += spinDir * rate * dt;
    else if (spinTarget !== null) {
      const d = spinTarget - spin;
      // catch up so the spin is finished by the landing
      const step = Math.min(rate * 2.4, Math.max(rate * 1.1, Math.abs(d) / left)) * dt;
      if (Math.abs(d) <= step) { spin = spinTarget; spinTarget = null; }
      else spin += Math.sign(d) * step;
    }
    if (grabT > 0) grabT = Math.max(0, grabT - dt);
    x += airVx * dt;
    if (x < 34) { x = 34; airVx = 0; }
    if (x > W - 34) { x = W - 34; airVx = 0; }
    dist += vyCur * dt;
    app.sfx?.skiLoop?.setIntensity?.(0.05);
    if (airT >= airDur) land();
  }

  function updateSkier(dt) {
    boost = Math.max(0, boost - 140 * dt);
    if (air) {
      if (invuln > 0) invuln = Math.max(0, invuln - dt); // keep ticking so the skier doesn't blink through the whole jump
      updateAir(dt); sampleTrack(); return;
    }

    const steer = crash > 0 || phase !== 'play' ? 0 : readSteer();
    const target = steer * T.maxHeading;
    heading += (target - heading) * (1 - Math.exp(-T.steerRate * dt));

    // speed model (constant base speed — no ramp-up across sectors)
    let targetSpeed = T.baseSpeed + boost;
    targetSpeed *= 1 - 0.15 * Math.abs(heading) / T.maxHeading;   // carving bleeds speed
    if (crash > 0) targetSpeed = 110;
    speed += (targetSpeed - speed) * (1 - Math.exp(-1.6 * dt));

    const vx = Math.sin(heading) * speed * 0.85;
    vyCur = speed * (0.6 + 0.4 * Math.cos(heading));
    x += vx * dt;
    dist += vyCur * dt;
    if (x < 30) { x = 30; if (heading < 0) heading *= 0.3; }
    if (x > W - 30) { x = W - 30; if (heading > 0) heading *= 0.3; }

    // carve intensity -> snow spray + ski loop
    const hn = Math.abs(heading) / T.maxHeading;
    carve = crash > 0 ? 0 : clamp(hn * (steer !== 0 ? 1 : 0.4) + Math.abs(target - heading) * 0.9, 0, 1);
    app.sfx?.skiLoop?.setIntensity?.(clamp(0.2 + 0.8 * carve * (speed / 600), 0, 1));
    if (carve > 0.35) {
      sprayAcc += carve * 70 * dt;
      const side = heading >= 0 ? -1 : 1;     // spray toward the outside of the turn
      while (sprayAcc >= 1) {
        sprayAcc -= 1;
        emit(x + rand(-6, 6), dist + rand(4, 14),
          side * rand(60, 200) * carve, rand(-120, -20), rand(0.3, 0.6), rand(2, 4.5),
          Math.random() < 0.5 ? '#FFFFFF' : '#C3D8EF');
      }
    }

    if (crash > 0) crash = Math.max(0, crash - dt);
    if (invuln > 0) invuln = Math.max(0, invuln - dt);

    sampleTrack();
  }

  function sampleTrack() {
    if (dist - lastTrackY < TRACK_STEP) return;
    lastTrackY = dist;
    trX[trHead] = x; trY[trHead] = dist; trA[trHead] = heading; trGap[trHead] = crash > 0 || air ? 1 : 0;
    trHead = (trHead + 1) % TRACK_N;
    if (trCount < TRACK_N) trCount++;
  }

  function updateObjects(dt) {
    const sy = skierScreenY();
    activeRelay = null;
    approachSlow = false;
    const magnet = perk?.id === 'magnet';
    for (let i = objects.length - 1; i >= 0; i--) {
      const o = objects[i];
      o.t += dt;
      if (o.type === 'obs') {
        if (!air && !o.hit && crash <= 0 && invuln <= 0 &&
          Math.abs(x - o.x) < o.hw + SKIER_HW && Math.abs(dist - o.y) < o.hh + SKIER_HW) {
          doCrash(o);
        }
      } else if (o.type === 'flake') {
        const dx = x - o.x, dy = dist - o.y;
        if (magnet) {
          const d2 = dx * dx + dy * dy;
          if (d2 < T.magnetRadius * T.magnetRadius && d2 > 1) {
            const d = Math.sqrt(d2), step = Math.min(d, 700 * dt);
            o.x += (dx / d) * step; o.y += (dy / d) * step;
          }
        }
        if (Math.abs(x - o.x) < 26 && Math.abs(dist - o.y) < 26) {
          score += FLAKE_PTS;
          sfx('flake');
          burst(o.x, o.y, 5, ['#FFFFFF', '#9FD3FF'], 120, 3);
          objects.splice(i, 1);
          continue;
        }
      } else if (o.type === 'ramp') {
        if (!o.done && o.y <= dist) {
          o.done = true;
          if (!air && crash <= 0 && Math.abs(x - o.x) < o.hw + 4) launch(o);
        }
      } else if (o.type === 'gate') {
        if (!o.done && o.y <= dist) resolveGate(o);
      } else if (o.type === 'relay') {
        if (!o.done) {
          if (!activeRelay || o.y < activeRelay.y) activeRelay = o;
          if (!o.crossed && o.y <= dist) {
            o.crossed = true; o.crossT = gameTime;
            o.inside = Math.abs(x - o.x) < o.hw - 14;
          }
          if (o.crossed && (o.attempt || !o.inside || gameTime - o.crossT > T.goodWindow + 0.12)) resolveRelay(o);
        }
      } else if (o.type === 'finish') {
        if (!o.done && o.y <= dist && phase === 'play') startOutro();
      }
      // cull far above the screen (finish stays for the outro)
      if (o.type !== 'finish' && o.y < dist - sy - 260) objects.splice(i, 1);
    }
    if (activeRelay && activeRelay.done) activeRelay = null;
    if (activeRelay && !activeRelay.attempt) {
      const tt = relayTT(activeRelay);
      approachSlow = tt < 0.5 && tt > -0.15;
    }
  }

  function updateFx(dt, realDt) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = parts[i];
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      if (p.kind === 1) { p.vy += 520 * dt; p.vx *= 1 - 1.2 * dt; p.rot += p.vr * dt; }
      else { p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (let i = 0; i < MAX_POPUPS; i++) {
      const p = popups[i];
      if (!p.on) continue;
      p.life -= realDt;
      p.y -= 40 * realDt;
      if (p.life <= 0) p.on = false;
    }
    updateBanner(realDt);
    flash = Math.max(0, flash - realDt * 2.5);
    perkT += realDt;
    if (thermosFly.on) { thermosFly.t += realDt; if (thermosFly.t >= 0.55) thermosFly.on = false; }
    // recycle decor (themed by the sector they reappear in)
    const camTop = dist - skierScreenY() - camShift;
    for (const d of decor) {
      if (d.y < camTop - 60) {
        d.y += DECOR_SPAN; d.x = rand(70, W - 70);
        const s = sectorAt(d.y);
        d.kind = Math.random() < 0.4 ? s + 1 : 0;   // 0 mogul, 1 sand, 2 ruts, 3 needles
      }
    }
    for (const m of margin) {
      if (m.y < camTop - 140) {
        m.y += MARGIN_SPAN;
        m.kind = sectorAt(m.y);
        m.seed = Math.random();
      }
    }
  }

  function update(dt) {
    if (finished) return;

    if (phase === 'countdown') {
      const prev = cdT;
      cdT += dt;
      // PRÊT ? (0.8s) then 3, 2, 1 (0.6s each) then GO
      for (const mark of CD_MARKS) if (prev < mark && cdT >= mark) sfx('countdown');
      if (cdT >= 2.6) {
        phase = 'play';
        sfx('go');
        app.sfx?.skiLoop?.start?.();
        speed = T.baseSpeed * 0.6;
      }
      updateFx(dt, dt);
      return;
    }

    const realDt = dt;
    if (slowmo > 0) slowmo -= realDt;
    const slowJump = air && jumpCount <= (T.slowJumps ?? 2);
    const targetScale = slowmo > 0 ? 0.3 : approachSlow ? T.approachSlow : slowJump ? (T.firstJumpsSlow ?? 0.5) : 1;
    if (slowmo > 0) timeScale = 0.3;
    else timeScale += (targetScale - timeScale) * (1 - Math.exp(-10 * realDt));
    const tdt = dt * timeScale;

    if (phase === 'play') {
      goT += realDt;
      gameTime += tdt;
      updateSkier(tdt);
      updateSpawns(app.H - skierScreenY() + 90);
      updateObjects(tdt);
      // safety net: never get stuck if the finish line was somehow skipped
      if (gameTime > DUR + 6 && phase === 'play') {
        if (!finishObj) { finishObj = { type: 'finish', x: W / 2, y: dist, done: false, t: 0 }; objects.push(finishObj); }
        startOutro();
      }
    } else if (phase === 'outro') {
      outroT += realDt;
      speed = Math.max(0, speed - decel * realDt);
      dist += speed * realDt;
      heading += (0 - heading) * (1 - Math.exp(-6 * realDt));
      x += (W / 2 - x) * (1 - Math.exp(-2 * realDt));
      crash = Math.max(0, crash - realDt);
      sampleTrack();
      // pan so banner, family and house all fit on screen
      const wantShift = dist - (finishObj.y - 240) - skierScreenY();
      camShift += (wantShift - camShift) * (1 - Math.exp(-3 * realDt));
      for (const o of objects) o.t += realDt;
      if (outroT < 1.8) {
        confettiAcc += realDt * 40;
        while (confettiAcc >= 1) { confettiAcc -= 1; spawnConfetti(); }
      }
      if (outroT >= T.outroTime) { finish(); return; }
    }
    updateFx(tdt, realDt);
  }

  function onInput(e) {
    if (phase !== 'play') return;
    if (e.type === 'down') {
      if (tryHandoff()) return;
      if (air) { press.active = true; press.t = 0; press.dir = e.x < W / 2 ? -1 : 1; press.spinning = false; }
    } else if (e.type === 'key') {
      if (e.key === 'action' || e.key === 'up' || e.key === 'down') {
        if (tryHandoff()) return;
        if (air) doGrab();
      } else if ((e.key === 'left' || e.key === 'right') && air) {
        keySpin = e.key === 'left' ? -1 : 1;
        startSpin(keySpin);
      }
    } else if (e.type === 'keyup') {
      if ((e.key === 'left' && keySpin === -1) || (e.key === 'right' && keySpin === 1)) {
        keySpin = 0;
        if (!press.spinning) releaseSpin();
      }
    }
  }

  // ---------------------------------------------------------------- drawing: world
  function duskK() {
    return clamp((gameTime - (2 * SECTOR - 2)) / 8, 0, 1);
  }

  function drawBackground(g, camTop) {
    const H = app.H;
    g.fillStyle = SNOW;
    g.fillRect(0, 0, W, H);
    for (const d of decor) {
      const y = d.y - camTop;
      if (y < -40 || y > H + 40) continue;
      if (d.kind === 1) {            // sand peeking through the snow (beach)
        g.fillStyle = '#EAD9B0';
        ellipse(g, d.x, y, d.rx * 0.7, d.ry * 0.6);
        g.fillStyle = SNOW;
        ellipse(g, d.x - d.rx * 0.25, y - 2, d.rx * 0.55, d.ry * 0.5);
      } else if (d.kind === 2) {     // camping-car tyre ruts
        g.fillStyle = 'rgba(70,120,200,0.13)';
        g.fillRect(d.x - 22, y - 40, 8, 80);
        g.fillRect(d.x + 14, y - 40, 8, 80);
      } else if (d.kind === 3) {     // pine needles
        g.fillStyle = 'rgba(28,115,72,0.35)';
        for (let i = 0; i < 5; i++) g.fillRect(d.x + ((i * 37) % 50) - 25, y + ((i * 23) % 22) - 11, 4, 2);
      } else {                       // moguls
        g.fillStyle = SNOW_SHADE;
        ellipse(g, d.x + 6, y + 5, d.rx, d.ry);
        g.fillStyle = '#FFFFFF';
        ellipse(g, d.x - 3, y - 2, d.rx * 0.85, d.ry * 0.7);
      }
    }
    // piste edges
    g.fillStyle = 'rgba(0, 81, 255, 0.07)';
    g.fillRect(0, 0, 20, H);
    g.fillRect(W - 20, 0, 20, H);
  }

  function drawMargin(g, camTop) {
    const H = app.H;
    for (let i = 0; i < MARGIN_N; i++) {
      const m = margin[i];
      const y = m.y - camTop;
      if (y < -90 || y > H + 90) continue;
      const left = (i & 1) === 0;
      const mx = left ? 36 : W - 36;
      if (m.kind === 0) drawHut(g, mx, y, m.seed);
      else if (m.kind === 1) drawCaravan(g, mx, y, m.seed);
      else drawSapin(g, mx, y);
    }
  }

  function drawTracks(g, camTop) {
    if (trCount < 2) return;
    g.lineWidth = 2.5;
    g.lineCap = 'round';
    g.strokeStyle = TRACK;
    const CHUNK = 10;
    for (let side = -1; side <= 1; side += 2) {
      for (let c = 0; c * CHUNK < trCount - 1; c++) {
        g.globalAlpha = 0.9 * (1 - (c * CHUNK) / TRACK_N);
        g.beginPath();
        let pen = false;
        for (let j = c * CHUNK; j <= Math.min((c + 1) * CHUNK, trCount - 1); j++) {
          const idx = (trHead - 1 - j + TRACK_N * 2) % TRACK_N;
          if (trGap[idx]) { pen = false; continue; }
          const a = trA[idx];
          const px = trX[idx] + Math.cos(a) * 5 * side;
          const py = trY[idx] - Math.sin(a) * 5 * side - camTop;
          if (!pen) { g.moveTo(px, py); pen = true; } else g.lineTo(px, py);
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }

  function drawRamp(g, o, y) {
    const hw = o.hw, top = y - 78;
    const faded = o.done && !o.used;
    if (faded) g.globalAlpha = 0.6;
    // drop shadow past the lip
    g.fillStyle = 'rgba(70, 120, 200, 0.3)';
    ellipse(g, o.x + 6, y + 10, hw + 4, 14);
    // mound
    g.fillStyle = o.s === 0 ? '#EAD9B0' : '#DCE8F5';
    roundRect(g, o.x - hw - 4, top + 6, hw * 2 + 8, 78, 26); g.fill();
    g.fillStyle = '#FFFFFF';
    roundRect(g, o.x - hw, top, hw * 2, 76, 24); g.fill();
    g.fillStyle = SNOW_SHADE;
    roundRect(g, o.x + hw * 0.35, top + 4, hw * 0.65, 70, 20); g.fill();
    // chevrons pointing downhill
    g.strokeStyle = ORANGE; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const cy = top + 16 + i * 20;
      g.beginPath(); g.moveTo(o.x - 22, cy); g.lineTo(o.x, cy + 10); g.lineTo(o.x + 22, cy); g.stroke();
    }
    // lip
    g.fillStyle = '#9FB8D6';
    roundRect(g, o.x - hw + 6, y - 6, hw * 2 - 12, 6, 3); g.fill();
    // corner flags
    for (const s of [-1, 1]) {
      const fx = o.x + s * (hw + 2);
      g.fillStyle = '#2B2F3A';
      g.fillRect(fx - 1.5, y - 30, 3, 30);
      g.fillStyle = ORANGE;
      g.beginPath(); g.moveTo(fx, y - 30); g.lineTo(fx - s * 14, y - 25); g.lineTo(fx, y - 20); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
  }

  function drawFlake(g, o, y) {
    const s = 7 + Math.sin(o.t * 5) * 1.2;
    g.strokeStyle = 'rgba(16, 60, 140, 0.35)'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath();
    for (let a = 0; a < 3; a++) {
      const ang = a * Math.PI / 3 + o.t * 1.5;
      const cx = Math.cos(ang) * s, cy = Math.sin(ang) * s;
      g.moveTo(o.x - cx, y - cy); g.lineTo(o.x + cx, y + cy);
    }
    g.stroke();
    g.strokeStyle = '#3FA9FF'; g.lineWidth = 2.5;
    g.stroke();
  }

  function drawGate(g, o, y) {
    const alpha = o.done && !o.hit ? 0.35 : 1;
    g.globalAlpha = alpha;
    for (let side = -1; side <= 1; side += 2) {
      const px = o.x + side * o.hw;
      g.fillStyle = SNOW_SHADE;
      ellipse(g, px + 8, y + 3, 12, 4);
      g.fillStyle = '#2B2F3A';
      g.fillRect(px - 2, y - 40, 4, 40);
      const fw = 26 * -side;
      const wave = Math.sin(app.time * 6 + side) * 2;
      g.fillStyle = o.hit ? (Math.sin(o.t * 20) > 0 ? '#FFFFFF' : o.color) : o.color;
      g.beginPath();
      g.moveTo(px, y - 40);
      g.lineTo(px + fw, y - 37 + wave);
      g.lineTo(px + fw, y - 18 + wave);
      g.lineTo(px, y - 21);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(Math.min(px, px + fw), y - 31, Math.abs(fw), 3);
    }
    if (!o.done) {
      g.fillStyle = o.color;
      g.globalAlpha = 0.3;
      for (let i = 1; i < 6; i++) g.fillRect(o.x - o.hw + (i * 2 * o.hw) / 6 - 2, y - 1, 4, 3);
    }
    g.globalAlpha = 1;
  }

  function drawSapin(g, ox, y) {
    g.fillStyle = SNOW_SHADE;
    ellipse(g, ox + 10, y + 5, 28, 9);
    g.fillStyle = '#6B4A2F';
    g.fillRect(ox - 4, y - 10, 8, 14);
    const tiers = [[y - 6, 30, 26], [y - 24, 24, 24], [y - 40, 16, 22]];
    for (const [by, hw, h] of tiers) {
      g.fillStyle = '#1C7348';
      g.beginPath(); g.moveTo(ox - hw, by); g.lineTo(ox, by - h); g.lineTo(ox + hw, by); g.closePath(); g.fill();
      g.fillStyle = '#15593A';
      g.beginPath(); g.moveTo(ox, by); g.lineTo(ox, by - h); g.lineTo(ox + hw, by); g.closePath(); g.fill();
      g.fillStyle = '#FFFFFF';
      g.beginPath(); g.moveTo(ox - hw * 0.45, by - h * 0.55); g.lineTo(ox, by - h); g.lineTo(ox + hw * 0.45, by - h * 0.55);
      g.lineTo(ox + hw * 0.15, by - h * 0.48); g.lineTo(ox - hw * 0.1, by - h * 0.58); g.closePath(); g.fill();
    }
  }

  /** Garland bulbs on a fir (drawn after the dusk tint so they glow). */
  function drawSapinLights(g, ox, y, k) {
    const blink = Math.floor(app.time * 3);
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bx = ox - 22 + t * 44 * (i & 1 ? 0.8 : 1);
      const by = y - 10 - t * 34;
      const on = ((i + blink) % 3) !== 0;
      g.fillStyle = `rgba(255, 220, 120, ${0.25 * k})`;
      ellipse(g, bx, by, 7, 7);
      g.fillStyle = on ? BULBS[i % 4] : '#6B6B6B';
      ellipse(g, bx, by, 3, 3);
    }
  }

  function drawHut(g, ox, y, seed) {
    // Vendée beach hut (top-down): striped roof under snow
    g.fillStyle = SNOW_SHADE;
    g.fillRect(ox - 18, y - 22, 40, 50);
    const col = seed < 0.5 ? BLUE : RED;
    g.fillStyle = '#FFFFFF';
    g.fillRect(ox - 22, y - 26, 44, 48);
    g.fillStyle = col;
    for (let i = 0; i < 4; i++) g.fillRect(ox - 22 + i * 11 + 3, y - 26, 5, 48);
    g.fillStyle = '#FFFFFF';
    ellipse(g, ox - 2, y - 6, 18, 14);
    g.fillStyle = '#7A5230';
    g.fillRect(ox - 6, y + 20, 12, 5);
  }

  function drawCaravan(g, ox, y, seed) {
    g.save();
    g.translate(ox, y);
    g.scale(0.62, 0.62);
    drawCampingCar(g, 0, 0, seed < 0.5 ? YELLOW : '#5DADE2');
    g.restore();
  }

  function drawParasol(g, ox, y) {
    g.fillStyle = SNOW_SHADE;
    ellipse(g, ox + 8, y + 6, 34, 11);
    g.save();
    g.beginPath();
    g.ellipse(ox, y - 6, 32, 17, 0, 0, TAU);
    g.clip();
    g.fillStyle = '#FFFFFF';
    g.fillRect(ox - 32, y - 24, 64, 36);
    g.fillStyle = RED;
    for (let i = -3; i <= 3; i += 2) g.fillRect(ox + i * 9 - 4.5, y - 24, 9, 36);
    g.restore();
    g.fillStyle = '#FFFFFF';
    ellipse(g, ox - 12, y + 2, 26, 12);
    ellipse(g, ox + 14, y + 6, 20, 8);
    g.fillStyle = 'rgba(70,120,200,0.18)';
    ellipse(g, ox - 8, y + 9, 22, 4);
    g.fillStyle = '#3B3B3B';
    ellipse(g, ox + 4, y - 9, 3, 3);
  }

  function drawCampingCar(g, ox, y, stripe = YELLOW) {
    g.fillStyle = SNOW_SHADE;
    roundRect(g, ox - 26, y - 44, 64, 104, 12); g.fill();
    g.fillStyle = '#22252C';
    g.fillRect(ox - 35, y - 34, 5, 16); g.fillRect(ox + 30, y - 34, 5, 16);
    g.fillRect(ox - 35, y + 22, 5, 16); g.fillRect(ox + 30, y + 22, 5, 16);
    g.fillStyle = '#FFFFFF';
    roundRect(g, ox - 31, y - 52, 62, 104, 10); g.fill();
    g.strokeStyle = '#9FB4CC'; g.lineWidth = 2;
    roundRect(g, ox - 31, y - 52, 62, 104, 10); g.stroke();
    g.fillStyle = '#1E3A5F';
    roundRect(g, ox - 24, y - 50, 48, 12, 5); g.fill();
    g.fillStyle = stripe;
    g.fillRect(ox - 31, y - 30, 4, 70); g.fillRect(ox + 27, y - 30, 4, 70);
    g.fillStyle = '#EAF2FB';
    roundRect(g, ox - 26, y - 34, 52, 80, 16); g.fill();
    g.fillStyle = '#FFFFFF';
    ellipse(g, ox - 6, y - 10, 18, 22);
    ellipse(g, ox + 10, y + 18, 15, 18);
    g.fillStyle = '#B7C4D3';
    g.fillRect(ox + 6, y - 26, 12, 9);
  }

  function drawBonhomme(g, ox, y) {
    g.fillStyle = SNOW_SHADE;
    ellipse(g, ox + 8, y + 5, 22, 7);
    g.strokeStyle = '#C5D6EA'; g.lineWidth = 2;
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.arc(ox, y - 6, 16, 0, TAU); g.fill(); g.stroke();
    g.beginPath(); g.arc(ox, y - 30, 11, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = RED;
    g.fillRect(ox - 10, y - 21, 20, 5);
    g.fillRect(ox + 4, y - 20, 5, 11);
    g.fillStyle = '#1A1A1A';
    g.fillRect(ox - 10, y - 41, 20, 3);
    g.fillRect(ox - 7, y - 52, 14, 12);
    g.fillRect(ox - 5, y - 33, 2.5, 2.5);
    g.fillRect(ox + 3, y - 33, 2.5, 2.5);
    g.fillStyle = ORANGE;
    g.beginPath(); g.moveTo(ox, y - 30); g.lineTo(ox + 9, y - 28); g.lineTo(ox, y - 27); g.closePath(); g.fill();
    g.fillStyle = '#1A1A1A';
    g.fillRect(ox - 1, y - 10, 3, 3); g.fillRect(ox - 1, y - 3, 3, 3);
  }

  function drawCongere(g, ox, y) {
    g.fillStyle = 'rgba(70, 120, 200, 0.25)';
    ellipse(g, ox + 6, y + 7, 54, 13);
    g.fillStyle = '#FFFFFF';
    ellipse(g, ox, y - 2, 52, 16);
    ellipse(g, ox - 18, y - 9, 24, 10);
    g.strokeStyle = '#C9DAEE'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(ox - 40, y + 2); g.quadraticCurveTo(ox, y - 16, ox + 42, y + 1); g.stroke();
    g.beginPath(); g.moveTo(ox + 44, y - 6); g.lineTo(ox + 60, y - 8); g.moveTo(ox + 40, y - 12); g.lineTo(ox + 54, y - 15); g.stroke();
  }

  function drawObstacle(g, o, y) {
    if (o.hit) g.globalAlpha = 0.6;
    switch (o.id) {
      case 'sapin': drawSapin(g, o.x, y); break;
      case 'parasol': drawParasol(g, o.x, y); break;
      case 'camping_car_neige': drawCampingCar(g, o.x, y); break;
      case 'bonhomme': drawBonhomme(g, o.x, y); break;
      case 'congere': drawCongere(g, o.x, y); break;
      default: drawSapin(g, o.x, y);
    }
    g.globalAlpha = 1;
  }

  function drawThermos(g, tx, ty, s = 1) {
    g.fillStyle = 'rgba(16,32,70,0.35)';
    roundRect(g, tx - 6 * s, ty - 12 * s, 13 * s, 25 * s, 4 * s); g.fill();
    g.fillStyle = RED;
    roundRect(g, tx - 5 * s, ty - 10 * s, 10 * s, 22 * s, 4 * s); g.fill();
    g.fillStyle = '#FFFFFF';
    g.fillRect(tx - 5 * s, ty - 1 * s, 10 * s, 3 * s);
    g.fillStyle = '#8C929A';
    roundRect(g, tx - 4 * s, ty - 15 * s, 8 * s, 6 * s, 2 * s); g.fill();
    // steam
    const k = (app.time * 0.8) % 1;
    g.fillStyle = `rgba(255,255,255,${0.8 * (1 - k)})`;
    ellipse(g, tx + Math.sin(k * 6) * 3 * s, ty - (18 + k * 14) * s, (3 + k * 3) * s, (3 + k * 3) * s);
  }

  /** Ground part of the relay gate (glow + line). */
  function drawRelayGround(g, o, y) {
    const pulse = 0.5 + 0.5 * Math.sin(app.time * 5);
    g.fillStyle = o.done ? (o.hit ? 'rgba(33,163,90,0.22)' : 'rgba(231,76,60,0.14)') : `rgba(244, 208, 63, ${0.18 + pulse * 0.16})`;
    ellipse(g, o.x, y, o.hw + 26, 34 + pulse * 6);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(o.x - o.hw + 16, y - 2, o.hw * 2 - 32, 4);
  }

  /** Arch + kid + thermos + speech bubble (drawn above the skier). */
  function drawRelayTop(g, o, y) {
    const L = o.x - o.hw, R = o.x + o.hw;
    const peakY = y - 120;
    for (const px of [L, R]) {
      g.fillStyle = SNOW_SHADE;
      ellipse(g, px + 8, y + 4, 18, 6);
      g.fillStyle = NAVY;
      roundRect(g, px - 11, y - 56, 22, 60, 8); g.fill();
    }
    g.lineCap = 'round';
    g.strokeStyle = o.done && !o.hit ? '#7C8796' : BLUE;
    g.lineWidth = 24;
    g.beginPath(); g.moveTo(L, y - 46); g.quadraticCurveTo(o.x, peakY - 40, R, y - 46); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(L + 4, y - 52); g.quadraticCurveTo(o.x, peakY - 48, R - 4, y - 52); g.stroke();
    const n = 13;
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const lx = u * u * L + 2 * u * t * o.x + t * t * R;
      const ly = u * u * (y - 46) + 2 * u * t * (peakY - 40) + t * t * (y - 46);
      const on = ((i + Math.floor(app.time * 6)) & 1) === 0;
      g.fillStyle = on ? YELLOW : '#FFFFFF';
      ellipse(g, lx, ly, on ? 5 : 3.5, on ? 5 : 3.5);
    }
    const kid = kids[o.k];

    // kid avatar beside the gate, holding out the thermos
    const bob = Math.sin(app.time * 4 + o.k) * 5;
    const cheer = o.hit ? Math.abs(Math.sin(o.t * 10)) * 12 : 0;
    const ky = y - 60 + bob - cheer;
    g.fillStyle = SNOW_SHADE;
    ellipse(g, o.kx + 6, y + 4, 22, 7);
    drawAvatar(g, kidImgs[o.k], kid, o.kx, ky, 66);
    if (o.done && !o.hit) {
      g.fillStyle = 'rgba(120,130,145,0.45)';
      ellipse(g, o.kx, ky, 33, 33);
    }
    if (kid) {
      g.font = `900 18px ${FONT_DISPLAY}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const name = kid.name.toUpperCase();
      const nw = Math.min(120, g.measureText(name).width) + 18;
      const nx = clamp(o.kx, nw / 2 + 4, W - nw / 2 - 4);
      g.fillStyle = kidColor(o.k);
      roundRect(g, nx - nw / 2, ky + 34, nw, 26, 13); g.fill();
      g.fillStyle = '#FFFFFF';
      g.fillText(name, nx, ky + 48, 120);
    }
    if (!(o.done && o.grade >= 2)) {
      const toward = o.x < o.kx ? -1 : 1;
      drawThermos(g, o.kx + toward * 36, ky + 22, 1.1);
    }
    // speech bubble with the relay line (until the ring takes over)
    if (!o.done && kid?.relayLine && relayTT(o) > 0.7) {
      g.font = `bold 17px ${FONT_UI}`;
      const lines = wrapText(g, kid.relayLine, 170);
      const lh = 21;
      let bw = 0;
      for (const l of lines) bw = Math.max(bw, g.measureText(l).width);
      bw += 22;
      const bh = lines.length * lh + 14;
      const bx = clamp(o.kx - bw / 2, 8, W - 8 - bw);
      const by = ky - 44 - bh;
      g.fillStyle = '#FFFFFF';
      roundRect(g, bx, by, bw, bh, 10); g.fill();
      g.beginPath(); g.moveTo(o.kx - 8, by + bh - 1); g.lineTo(o.kx + 8, by + bh - 1); g.lineTo(o.kx, by + bh + 10); g.closePath(); g.fill();
      g.strokeStyle = kidColor(o.k); g.lineWidth = 2.5;
      roundRect(g, bx, by, bw, bh, 10); g.stroke();
      g.fillStyle = NAVY;
      g.textAlign = 'center'; g.textBaseline = 'top';
      for (let i = 0; i < lines.length; i++) g.fillText(lines[i], bx + bw / 2, by + 8 + i * lh);
    }
  }

  /** Timing ring: closes on the gate centre exactly when the gate reaches the skier. */
  function drawHandoff(g, camTop) {
    const o = activeRelay;
    if (!o || o.done || phase !== 'play') return;
    const tt = relayTT(o);
    if (tt > T.ringTime) return;
    const y = o.y - camTop;
    const R0 = 34;
    const inWin = Math.abs(tt) <= T.goodWindow;
    g.lineWidth = 8; g.strokeStyle = 'rgba(16,32,70,0.45)';
    circle(g, o.x, y, R0);
    g.lineWidth = 4; g.strokeStyle = YELLOW;
    circle(g, o.x, y, R0);
    drawThermos(g, o.x, y + 4, 0.9);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    if (!o.attempt) {
      const r = R0 + Math.max(0, tt) * 140;
      g.lineWidth = 9; g.strokeStyle = 'rgba(16,32,70,0.35)';
      circle(g, o.x, y, r);
      g.lineWidth = 5; g.strokeStyle = inWin ? GREEN : '#FFFFFF';
      circle(g, o.x, y, r);
      const label = inWin ? (H_TXT.now || H_TXT.hint) : H_TXT.hint;
      if (label) {
        g.font = `900 ${inWin ? 22 : 18}px ${FONT_DISPLAY}`;
        const ly = y + R0 + 30;
        g.strokeStyle = NAVY; g.lineWidth = 6;
        g.strokeText(label, W / 2, ly, W - 40);
        g.fillStyle = inWin ? YELLOW : '#FFFFFF';
        g.fillText(label, W / 2, ly, W - 40);
      }
    } else {
      const label = o.attempt === 'perfect' ? H_TXT.perfect : o.attempt === 'good' ? H_TXT.good : H_TXT.late;
      if (label) {
        g.font = `900 24px ${FONT_DISPLAY}`;
        g.strokeStyle = NAVY; g.lineWidth = 6;
        g.strokeText(label, o.x, y + R0 + 28, W - 40);
        g.fillStyle = o.attempt === 'miss' ? '#FFB3AB' : YELLOW;
        g.fillText(label, o.x, y + R0 + 28, W - 40);
      }
    }
  }

  function drawHouse(g, cx, baseY) {
    const w = 320, h = 130;
    const L = cx - w / 2, top = baseY - h;
    g.fillStyle = SNOW_SHADE;
    ellipse(g, cx + 14, baseY + 8, w * 0.6, 20);
    g.fillStyle = '#FBF4E6';
    g.fillRect(L, top, w, h);
    g.fillStyle = 'rgba(70,120,200,0.12)';
    g.fillRect(L + w - 40, top, 40, h);
    g.fillStyle = '#C0533A';
    g.beginPath(); g.moveTo(L - 20, top + 4); g.lineTo(cx, top - 64); g.lineTo(L + w + 20, top + 4); g.closePath(); g.fill();
    g.fillStyle = '#FFFFFF';
    g.beginPath(); g.moveTo(L - 22, top - 2); g.lineTo(cx, top - 70); g.lineTo(L + w + 22, top - 2);
    g.lineTo(L + w + 10, top - 6); g.lineTo(cx, top - 50); g.lineTo(L - 10, top - 6); g.closePath(); g.fill();
    g.fillStyle = '#9E4430';
    g.fillRect(cx + 70, top - 70, 18, 34);
    g.fillStyle = '#FFFFFF';
    g.fillRect(cx + 67, top - 74, 24, 6);
    for (let i = 0; i < 3; i++) {
      const k = (app.time * 0.6 + i / 3) % 1;
      g.fillStyle = `rgba(220, 228, 240, ${0.7 * (1 - k)})`;
      ellipse(g, cx + 79 + Math.sin(k * 6 + i) * 8, top - 82 - k * 60, 8 + k * 12, 7 + k * 10);
    }
    for (const wx of [L + 50, L + 120, L + 200, L + 270]) {
      g.fillStyle = BLUE;
      g.fillRect(wx - 26, top + 40, 10, 42); g.fillRect(wx + 16, top + 40, 10, 42);
    }
    g.fillStyle = GREEN;
    roundRect(g, cx - 18, baseY - 62, 36, 62, 6); g.fill();
    g.strokeStyle = '#1C7348'; g.lineWidth = 5;
    g.beginPath(); g.arc(cx, baseY - 44, 8, 0, TAU); g.stroke();
    g.fillStyle = RED; g.fillRect(cx - 3, baseY - 37, 6, 5);
    if (homeName) {
      g.fillStyle = '#FFFFFF';
      roundRect(g, cx - 80, baseY + 14, 160, 28, 8); g.fill();
      g.strokeStyle = BLUE; g.lineWidth = 2;
      roundRect(g, cx - 80, baseY + 14, 160, 28, 8); g.stroke();
      g.fillStyle = BLUE;
      g.font = `900 18px ${FONT_DISPLAY}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(homeName, cx, baseY + 28, 150);
    }
  }

  /** Lit windows + garland (after the dusk tint so they glow). */
  function drawHouseLights(g, cx, baseY) {
    const w = 320, h = 130;
    const L = cx - w / 2, top = baseY - h;
    const glow = 0.3 + 0.08 * Math.sin(app.time * 3);
    for (const wx of [L + 50, L + 120, L + 200, L + 270]) {
      g.fillStyle = `rgba(255, 214, 102, ${glow})`;
      ellipse(g, wx, top + 61, 34, 30);
      g.fillStyle = '#FFD86B';
      g.fillRect(wx - 15, top + 40, 30, 42);
      g.fillStyle = '#E0A93A';
      g.fillRect(wx - 1, top + 40, 2, 42); g.fillRect(wx - 15, top + 59, 30, 2);
    }
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const lx = L - 10 + t * (w + 20);
      const ly = top + 6 + Math.sin(t * Math.PI * 6) * 4;
      const on = ((i + Math.floor(app.time * 4)) % 3) !== 0;
      g.fillStyle = on ? BULBS[i % 4] : '#5A5A5A';
      ellipse(g, lx, ly, on ? 4.5 : 3, on ? 4.5 : 3);
    }
  }

  function drawFinish(g, o, y) {
    const sq = 18;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c * sq < W - 40; c++) {
        g.fillStyle = (r + c) % 2 ? '#1A1A1A' : '#FFFFFF';
        g.fillRect(20 + c * sq, y - sq + r * sq, sq, sq);
      }
    }
    g.fillStyle = '#2B2F3A';
    g.fillRect(30, y - 100, 8, 100);
    g.fillRect(W - 38, y - 100, 8, 100);
    g.fillStyle = RED;
    roundRect(g, 26, y - 120, W - 52, 42, 10); g.fill();
    g.fillStyle = '#FFFFFF';
    g.font = `900 22px ${FONT_DISPLAY}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(C.finishLabel, W / 2, y - 99, W - 80);

    const famY = y + 240;
    if (famY - 40 < app.H + 200) {
      drawHouse(g, W / 2, y + 480);
      const n = familyImgs.length;
      const size = Math.min(60, (W - 40) / Math.max(1, n) - 6);
      const gap = size + 8;
      const x0 = W / 2 - ((n - 1) * gap) / 2;
      for (let i = 0; i < n; i++) {
        const jump = phase === 'outro' ? Math.abs(Math.sin(outroT * 8 + i * 0.9)) * 16 : Math.sin(app.time * 3 + i) * 3;
        const fx = x0 + i * gap;
        g.fillStyle = SNOW_SHADE;
        ellipse(g, fx + 4, famY + size / 2 + 4, size * 0.4, 6);
        drawAvatar(g, familyImgs[i], family[i], fx, famY - jump, size);
      }
    }
  }

  // ---------------------------------------------------------------- drawing: skier
  function airLift() {
    return air ? Math.sin(Math.PI * clamp(airT / airDur, 0, 1)) * T.jumpHeight : 0;
  }

  function drawSkierShadow(g, sy) {
    const z = airLift();
    const k = 1 - z / (T.jumpHeight * 1.6);
    g.fillStyle = `rgba(40, 80, 160, ${0.22 * k})`;
    ellipse(g, x + 6 + z * 0.25, sy + 8, 20 * k, 28 * k);
  }

  function drawSkier(g, sy) {
    const z = airLift();
    if (invuln > 0 && crash <= 0 && Math.floor(invuln * 10) % 2 === 0) g.globalAlpha = 0.5;
    g.save();
    g.translate(x, sy - z * 0.55);
    const sc = 1.2 * (1 + z / 160);
    g.scale(sc, sc);

    if (crash > 0) {
      const k = 1 - crash / crashDur;
      const sq = Math.sin(k * Math.PI) * 0.25;
      g.rotate(k * TAU * tumbleDir);
      g.scale(1 + sq, 1 - sq);
    }
    if (air) g.rotate(spin);
    const lean = air ? 0 : Math.sin(heading) * 4;
    const grabbing = grabT > 0;

    // skis (black with electric-blue stripe)
    g.save();
    g.rotate(-heading * 1.1);
    if (grabbing) g.rotate(0.35);
    for (const sx of [-7, 7]) {
      g.fillStyle = '#121418';
      roundRect(g, sx - 3, -26, 6, 58, 3); g.fill();
      g.fillStyle = BLUE;
      g.fillRect(sx - 1, -22, 2, 46);
      g.fillStyle = '#121418';
      ellipse(g, sx, 31, 3, 4);
    }
    g.strokeStyle = '#3A3F4B'; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-15, 2); g.lineTo(-19, -24);
    g.moveTo(15, 2); g.lineTo(19, -24);
    g.stroke();
    g.restore();

    // body
    g.rotate(-heading * 0.55);
    g.translate(lean, 0);
    if (grabbing) g.scale(0.92, 0.92);
    g.fillStyle = '#22283A';
    ellipse(g, -5, 6, 5, 9); ellipse(g, 5, 6, 5, 9);
    g.fillStyle = BLUE;
    if (grabbing) {
      // right hand reaches down to the ski tip
      ellipse(g, -14, 0, 5, 9);
      ellipse(g, 10, 12, 5, 11);
      g.fillStyle = '#1A1A1A';
      ellipse(g, -15, 7, 3.5, 3.5); ellipse(g, 9, 23, 4, 4);
    } else {
      ellipse(g, -14, 0, 5, 9); ellipse(g, 14, 0, 5, 9);
      g.fillStyle = '#1A1A1A';
      ellipse(g, -15, 7, 3.5, 3.5); ellipse(g, 15, 7, 3.5, 3.5);
    }
    g.fillStyle = BLUE;
    ellipse(g, 0, -2, 14, 12);
    g.fillStyle = '#FFFFFF';
    g.fillRect(-13, -4, 26, 3);
    g.fillStyle = '#003BB8';
    ellipse(g, 0, -10, 9, 4);
    g.fillStyle = '#8C929A';
    ellipse(g, 0, -6, 9, 9);
    g.fillStyle = '#F1C6A4';
    ellipse(g, 0, -1, 7, 5.5);
    g.fillStyle = '#A7ADB5';
    ellipse(g, 0, -8, 6, 4);
    g.fillStyle = '#1A1A1A';
    g.fillRect(-6, -1, 5, 2); g.fillRect(1, -1, 5, 2); g.fillRect(-1, -1, 2, 1);
    g.restore();
    g.globalAlpha = 1;

    // spin progress arc while airborne (readable "how far am I")
    if (air && (spinHeld || spinTarget !== null || Math.abs(spin) > 0.05)) {
      const a = Math.abs(spin);
      const turns = Math.floor(a / TAU);
      const frac = (a - turns * TAU) / TAU;
      const cy = sy - z * 0.55;
      g.lineWidth = 5; g.lineCap = 'round';
      g.strokeStyle = 'rgba(16,32,70,0.35)';
      g.beginPath(); g.arc(x, cy, 46, 0, TAU); g.stroke();
      g.strokeStyle = turns >= 1 ? YELLOW : '#FFFFFF';
      g.beginPath(); g.arc(x, cy, 46, -Math.PI / 2, -Math.PI / 2 + frac * TAU * Math.sign(spin || 1), spin < 0); g.stroke();
      if (turns >= 1) {
        g.font = `900 18px ${FONT_DISPLAY}`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.strokeStyle = NAVY; g.lineWidth = 5;
        g.strokeText(String(turns * 360), x, cy + 64);
        g.fillStyle = YELLOW;
        g.fillText(String(turns * 360), x, cy + 64);
      }
    }
  }

  // ---------------------------------------------------------------- drawing: fx & HUD
  function drawParticles(g, camTop, kind) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = parts[i];
      if (!p.on || p.kind !== kind) continue;
      const y = p.y - camTop;
      if (y < -20 || y > app.H + 20) continue;
      const k = p.life / p.max;
      g.fillStyle = p.color;
      if (kind === 1) {
        g.save();
        g.translate(p.x, y);
        g.rotate(p.rot);
        g.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6 * Math.abs(Math.cos(p.rot * 2)) + 1);
        g.restore();
      } else {
        g.globalAlpha = Math.min(1, k * 1.5);
        ellipse(g, p.x, y, p.size * (0.5 + k * 0.5), p.size * (0.5 + k * 0.5));
      }
    }
    g.globalAlpha = 1;
  }

  function drawPopups(g) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (let i = 0; i < MAX_POPUPS; i++) {
      const p = popups[i];
      if (!p.on) continue;
      const k = 1 - p.life / p.max;
      const s = k < 0.15 ? easeOutBack(k / 0.15) : 1;
      g.globalAlpha = p.life < 0.3 ? p.life / 0.3 : 1;
      g.font = `900 ${Math.round(p.size * s)}px ${FONT_DISPLAY}`;
      g.strokeStyle = 'rgba(16, 32, 70, 0.85)'; g.lineWidth = 5;
      g.strokeText(p.text, p.x, p.y, W - 40);
      g.fillStyle = p.color;
      g.fillText(p.text, p.x, p.y, W - 40);
    }
    g.globalAlpha = 1;
  }

  function drawBanner(g) {
    if (!banner.on) return;
    const k = banner.t / banner.dur;
    const s = easeOutBack(clamp(banner.t / 0.25, 0, 1));
    const by = phase === 'outro' ? app.H - 110 : banner.low ? skierScreenY() + 170 : Math.max(134, skierScreenY() - 150);
    g.save();
    g.translate(W / 2, by);
    g.scale(s, s);
    g.globalAlpha = k > 0.85 ? (1 - k) / 0.15 : 1;
    const hasSub = !!banner.sub;
    const ph = hasSub ? 80 : 56;
    g.fillStyle = 'rgba(12, 28, 66, 0.78)';
    roundRect(g, -(W - 40) / 2, -30, W - 40, ph, 16); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = `900 30px ${FONT_DISPLAY}`;
    g.fillStyle = banner.color;
    g.fillText(banner.title, 0, -3, W - 70);
    if (hasSub) {
      g.font = `bold 18px ${FONT_UI}`;
      g.fillStyle = '#FFFFFF';
      g.fillText(banner.sub, 0, 30, W - 70);
    }
    g.restore();
  }

  let chipCx = 400;               // last perk-chip centre (thermos flight target)
  function drawHud(g) {
    g.fillStyle = 'rgba(12, 28, 66, 0.82)';
    roundRect(g, 10, 8, 460, 46, 14); g.fill();
    g.textBaseline = 'middle';

    // timer
    const timer = Math.max(0, DUR - gameTime);
    const urgent = timer <= 5 && phase === 'play';
    g.font = `900 26px ${FONT_DISPLAY}`;
    g.textAlign = 'left';
    g.fillStyle = urgent && Math.floor(app.time * 4) % 2 ? RED : '#FFFFFF';
    g.fillText(`${Math.ceil(timer)}s`, 24, 32);

    // score
    g.textAlign = 'center';
    g.font = `bold 15px ${FONT_UI}`;
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText(UI.score, 180, 20);
    g.font = `900 22px ${FONT_DISPLAY}`;
    g.fillStyle = '#FFFFFF';
    g.fillText(String(Math.round(score + relayBonus)), 180, 41, 140);

    // relay slots (kid mini avatars inside the panel)
    for (let k = 0; k < kids.length; k++) {
      const cx = 330 + k * 44;
      const cy = 31;
      g.fillStyle = 'rgba(255,255,255,0.12)';
      ellipse(g, cx, cy, 18, 18);
      drawAvatar(g, kidImgs[k], kids[k], cx, cy, 32);
      const st = relayState[k];
      if (st <= 0) {
        g.fillStyle = 'rgba(150, 160, 175, 0.62)';
        ellipse(g, cx, cy, 16, 16);
      }
      if (st >= 1) {
        g.strokeStyle = st === 3 ? YELLOW : GREEN; g.lineWidth = 3;
        g.beginPath(); g.arc(cx, cy, 17, 0, TAU); g.stroke();
      } else if (st === -1) {
        g.strokeStyle = RED; g.lineWidth = 3;
        g.beginPath(); g.moveTo(cx - 7, cy - 7); g.lineTo(cx + 7, cy + 7); g.moveTo(cx + 7, cy - 7); g.lineTo(cx - 7, cy + 7); g.stroke();
      }
    }

    // course progress bar with relay ticks
    const bx = 16, bw = 448, by = 62;
    g.fillStyle = 'rgba(12, 28, 66, 0.25)';
    roundRect(g, bx, by, bw, 8, 4); g.fill();
    g.fillStyle = BLUE;
    roundRect(g, bx, by, Math.max(8, bw * clamp(gameTime / DUR, 0, 1)), 8, 4); g.fill();
    for (let k = 0; k < relayTimes.length; k++) {
      const tx = bx + bw * (relayTimes[k] / DUR);
      const st = relayState[k];
      g.fillStyle = st >= 1 ? GREEN : st === -1 ? RED : YELLOW;
      ellipse(g, tx, by + 4, 6, 6);
    }

    // sector name (left) + active perk chip (right)
    const sec = sectors[Math.min(sectorIndex, sectors.length - 1)];
    if (sec?.name) {
      g.font = `bold 18px ${FONT_UI}`;
      g.textAlign = 'left';
      const tw = Math.min(220, g.measureText(sec.name).width);
      g.fillStyle = 'rgba(12, 28, 66, 0.6)';
      roundRect(g, 12, 77, tw + 20, 28, 14); g.fill();
      g.fillStyle = '#FFFFFF';
      g.fillText(sec.name, 22, 91, 220);
    }
    if (perk?.chip && perkT >= 0) {
      const label = perk.chip;
      g.font = `900 17px ${FONT_DISPLAY}`;
      g.textAlign = 'right';
      const tw = Math.min(190, g.measureText(label).width);
      const pw = tw + 44;
      const px = 468 - pw;
      chipCx = px + pw / 2;
      const pop = perkT < 0.4 ? 1 + 0.25 * Math.sin((perkT / 0.4) * Math.PI) : 1;
      g.save();
      g.translate(px + pw / 2, 90);
      g.scale(pop, pop);
      g.fillStyle = kidColor(perkK);
      roundRect(g, -pw / 2, -15, pw, 30, 15); g.fill();
      g.strokeStyle = '#FFFFFF'; g.lineWidth = 2;
      roundRect(g, -pw / 2, -15, pw, 30, 15); g.stroke();
      drawThermos(g, -pw / 2 + 16, 2, 0.6);
      g.fillStyle = '#FFFFFF';
      g.fillText(label, pw / 2 - 10, 1, 190);
      g.restore();
    }
  }

  /** Caught thermos: kid -> skier -> perk chip (0.55 s), so the reward is visible. */
  function drawThermosFly(g, camTop, sy) {
    if (!thermosFly.on) return;
    const t = thermosFly.t;
    let px, py;
    if (t < 0.25) {
      const k = t / 0.25;
      px = lerp(thermosFly.x0, x, k);
      py = lerp(thermosFly.y0 - camTop, sy - 20, k) - Math.sin(k * Math.PI) * 50;
    } else {
      const k = clamp((t - 0.25) / 0.3, 0, 1);
      const e = k * k;
      px = lerp(x, chipCx, e);
      py = lerp(sy - 20, 91, e) - Math.sin(k * Math.PI) * 40;
    }
    const sc = 1.3 - 0.5 * clamp((t - 0.25) / 0.3, 0, 1);
    drawThermos(g, px, py, sc);
  }

  function drawCountdownAndHint(g) {
    const H = app.H;
    const hintAlpha = phase === 'countdown' ? 1 : phase === 'play' ? clamp(1 - (goT - 1.2) / 0.6, 0, 1) : 0;
    const hint = Array.isArray(C.controlsHint) && C.controlsHint.length ? C.controlsHint : (UI.controlsSki ? [UI.controlsSki] : []);
    if (hintAlpha > 0 && hint.length) {
      g.globalAlpha = hintAlpha;
      g.font = `bold 19px ${FONT_UI}`;
      const all = [];
      for (const line of hint) for (const l of wrapText(g, line, W - 150)) all.push(l);
      const lh = 26;
      const bh = all.length * lh + 22 + (hint.length - 1) * 6;
      const by = H - 60 - bh;
      g.fillStyle = 'rgba(12, 28, 66, 0.88)';
      roundRect(g, 50, by, W - 100, bh, 14); g.fill();
      g.fillStyle = YELLOW;
      g.font = `900 26px ${FONT_DISPLAY}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const pulse = Math.sin(app.time * 6) * 4;
      g.fillText('◀', 26 - pulse, by + bh / 2);
      g.fillText('▶', W - 26 + pulse, by + bh / 2);
      g.textBaseline = 'top';
      g.font = `bold 19px ${FONT_UI}`;
      let yy = by + 11;
      for (let i = 0; i < hint.length; i++) {
        g.fillStyle = i === 0 ? YELLOW : '#FFFFFF';
        for (const l of wrapText(g, hint[i], W - 150)) { g.fillText(l, W / 2, yy); yy += lh; }
        yy += 6;
      }
      g.globalAlpha = 1;
    }

    let text = null, local = 0, color = '#FFFFFF';
    if (phase === 'countdown') {
      if (cdT < 0.8) { text = UI.ready; local = cdT / 0.8; }
      else { const i = Math.floor((cdT - 0.8) / 0.6); text = String(3 - i); local = ((cdT - 0.8) % 0.6) / 0.6; }
    } else if (phase === 'play' && goT < 0.7) {
      text = UI.go; local = goT / 0.7; color = YELLOW;
    }
    if (text) {
      const s = easeOutBack(clamp(local * 2.5, 0, 1));
      g.save();
      g.translate(W / 2, H * 0.45);
      g.scale(s, s);
      g.globalAlpha = local > 0.75 ? (1 - local) / 0.25 : 1;
      g.font = `900 72px ${FONT_DISPLAY}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.strokeStyle = BLUE; g.lineWidth = 14;
      g.strokeText(text, 0, 0, W - 40);
      g.fillStyle = color;
      g.fillText(text, 0, 0, W - 40);
      g.restore();
    }
  }

  // ---------------------------------------------------------------- render
  function render(g) {
    const H = app.H;
    const sy = skierScreenY() + camShift;
    const camTop = dist - sy;

    drawBackground(g, camTop);
    drawMargin(g, camTop);
    drawTracks(g, camTop);

    // ground layer: relay glow, ramps, flakes
    for (const o of objects) {
      const y = o.y - camTop;
      if (y < -100 || y > H + 100) continue;
      if (o.type === 'relay') drawRelayGround(g, o, y);
      else if (o.type === 'ramp') drawRamp(g, o, y);
      else if (o.type === 'flake') drawFlake(g, o, y);
    }
    // objects already passed (behind the skier)
    for (const o of objects) {
      if (o.y > dist) continue;
      const y = o.y - camTop;
      if (o.type === 'gate') { if (y > -60) drawGate(g, o, y); }
      else if (o.type === 'obs') { if (y > -80) drawObstacle(g, o, y); }
      else if (o.type === 'finish') drawFinish(g, o, y);
    }
    drawParticles(g, camTop, 0);
    drawSkierShadow(g, sy);
    if (!air) drawSkier(g, sy);
    // objects below the skier are "in front" in this 3/4 view
    for (const o of objects) {
      if (o.y <= dist) continue;
      const y = o.y - camTop;
      if (y > H + 140) continue;
      if (o.type === 'gate') drawGate(g, o, y);
      else if (o.type === 'obs') drawObstacle(g, o, y);
      else if (o.type === 'finish') drawFinish(g, o, y);
    }
    if (air) drawSkier(g, sy);       // flying over everything
    for (const o of objects) {
      if (o.type !== 'relay') continue;
      const y = o.y - camTop;
      if (y < -40 || y > H + 200) continue;
      drawRelayTop(g, o, y);
    }
    drawParticles(g, camTop, 1);

    // dusk over the last sector, then the lights glow on top
    const dk = duskK();
    if (dk > 0) {
      g.fillStyle = `rgba(22, 28, 80, ${0.34 * dk})`;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < MARGIN_N; i++) {
        const m = margin[i];
        if (m.kind !== 2) continue;
        const y = m.y - camTop;
        if (y < -90 || y > H + 90) continue;
        drawSapinLights(g, (i & 1) === 0 ? 36 : W - 36, y, dk);
      }
      if (finishObj) {
        const hy = finishObj.y + 480 - camTop;
        if (hy > -100 && hy < H + 260) drawHouseLights(g, W / 2, hy);
      }
    } else if (finishObj) {
      const hy = finishObj.y + 480 - camTop;
      if (hy > -100 && hy < H + 260) drawHouseLights(g, W / 2, hy);
    }

    drawHandoff(g, camTop);

    // slow-motion stylisation: cinematic bars
    if (timeScale < 0.85) {
      const k = clamp((1 - timeScale) / 0.7, 0, 1);
      g.fillStyle = 'rgba(0, 81, 255, 0.07)';
      g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(10, 18, 40, 0.75)';
      g.fillRect(0, H - 36 * k, W, 36 * k);
    }

    drawPopups(g);
    drawBanner(g);
    if (flash > 0) {
      g.fillStyle = `rgba(255, 255, 255, ${flash * 0.45})`;
      g.fillRect(0, 0, W, H);
    }
    drawHud(g);
    drawThermosFly(g, camTop, sy);
    drawCountdownAndHint(g);
  }

  // Second thumb: app input tracks one pointer, so a tap with the other thumb while
  // steering is caught here and used only for the handoff / grab.
  function onSecondPointer(ev) {
    const P = app.input.pointer;
    if (finished || phase !== 'play' || !P.down || ev.pointerId === P.id) return;
    if (ev.target?.closest?.('#mute, .no-game-input, button, a, input')) return;
    if (tryHandoff()) return;
    if (air) doGrab();
  }
  window.addEventListener('pointerdown', onSecondPointer);

  // pre-populate the first screen so the slope isn't empty during the countdown
  for (const m of margin) m.kind = 0;
  // a gentle line of flakes for the first seconds (easy +10s before the first gate)
  for (let i = 0; i < 4; i++) spawnFlake(W / 2, 520 + i * 160);
  updateSpawns(app.H - skierScreenY() + 90);

  return {
    update,
    render,
    onInput,
    /** Debug-only snapshot (window.__app.scene.debugState()). */
    debugState: app.debug ? () => ({ phase, gameTime, x, dist, vyCur, air, spin, score, relayBonus, relaysHit, perk: perk?.id, objects }) : undefined,
    destroy() { window.removeEventListener('pointerdown', onSecondPointer); app.sfx?.skiLoop?.stop?.(); },
  };
}
