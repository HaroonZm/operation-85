/**
 * Road phases (tutorial / bocage / coast): top-down 3-lane vertical scroller.
 *
 *   roadScene(app, done, { phaseId }) -> done({ score })
 *
 * Config: content.roadPhases[phaseId], rules: content.roadRules,
 * events: content.roadEvents (filtered by roadPhases[phaseId].events), toasts: content.roadToasts.
 * Pickups are scripted per phase (roadPhases[phaseId].pickups = [{at, id}]): few, one on screen at a time.
 * The first pickup of each type in a run triggers a slow-motion showcase card (app.state.seenPickups).
 * All messages go through ONE canvas channel (priority queue) under the HUD: they never overlap.
 * Learning gate: at most ONE new thing (hazard / obstacle type / pickup) is introduced at a time.
 * HUD: score / timer / carrosserie + the E-Tech energy-flow widget (engine, battery, e-motor, wheels).
 * Tutorial phase, first time only: a guided lesson (content.roadTutorial) that waits for the player.
 * No narrative/UI text in this file: everything comes from gameContent.json.
 *
 * Screen space: y grows downward, the road scrolls DOWN, the car sits near the bottom.
 * Entities store their TOP edge in `y` and their horizontal CENTRE in `x`.
 */
import { el, clamp, rand, pick, easeOutBack } from './app.js';
import { drawAlpineTop } from '../components/alpineCar.js';
import { roundRect } from '../ui/backdrop.js';

// ------------------------------------------------------------------ tuning
const LANES = 3;
const BASE_SCROLL = 320;            // px/s at baseSpeed = 1 (v1: 460, felt too fast)
const SPEED_RAMP = 0.18;            // +18 % scroll speed by the end of a phase
const CAR_W = 58, CAR_H = 108;      // logical size of the player car (drawn at CAR_SCALE)
const CAR_SCALE = 0.9;
const FAIR_MARGIN = 0.5;            // seconds of clear time kept around blocking things
const INVULN = 1.2;                 // s after a crash
const DIVE_AT = 2.0;                // s from gull spawn to impact (first gull of the run: DIVE_FIRST)
const DIVE_FIRST = 2.4;
const MAX_ENT = 40, MAX_PART = 140, MAX_POP = 12, MAX_FLAKES = 120, SPEED_LINES = 18;
const HUD_H = 150;                  // row 1: score / timer / carrosserie, row 2: E-Tech widget
const LEARN_GAP = 3.5;              // s between two first-time introductions (4.5 starved a 30 s phase)
const LESSON_SPEED = 0.7;           // scroll factor during the guided lesson
const TRAIL_N = 36;                 // E-Tech blue energy trail points
/** E-Tech energy-flow colours. */
const FLOW = { engine: '#FFB020', regen: '#3DDC84', electric: '#38B6FF', idle: 'rgba(255,255,255,0.18)' };
/** Guided lesson steps (texts in content.roadTutorial.steps[id]). */
const LESSON_ORDER = ['welcome', 'right', 'left', 'avoidInfo', 'avoid', 'regenInfo', 'regen', 'etech', 'etechInfo', 'etechRun', 'go'];
const LESSON_INFO = { welcome: 1, avoidInfo: 1, regenInfo: 1, etechInfo: 1, go: 1 };
const LESSON_KEY = 'op85_tutorialDone';
const PICK_H = 64;                  // pickup hit height (drawn disc r = 32)
const SHOW_DUR = 4.0, SHOW_SKIP = 0.8, SHOW_OUT = 0.3, SHOW_TS = 0.08;  // first-pickup slow motion (real s)
const MSG_Y = HUD_H + 10;           // single message channel, just under the HUD

const AMBIANCE = {
  highway: { roadW: 342, grass: '#6F8F55', asphalt: '#4B5058', patch: '#454A52', dash: 44, gap: 46 },
  bocage: { roadW: 300, grass: '#5E8C3A', asphalt: '#555A61', patch: '#4E535A', dash: 26, gap: 40 },
  coast: { roadW: 324, grass: '#E8D9A8', asphalt: '#5A616B', patch: '#535A63', dash: 34, gap: 44 },
};

/** Obstacle sizes and own forward speed (fraction of the phase base scroll). */
const OBST = {
  voiture: { w: 50, h: 92, own: [0.36, 0.52] },
  suv_paris: { w: 60, h: 106, own: [0.4, 0.5] },
  tracteur: { w: 66, h: 104, own: [0.06, 0.12] },
  camping_car: { w: 66, h: 200, own: [0.18, 0.26] },
};

/** Spawn weights (overridable with content.roadRules.spawnWeights). */
const DEFAULT_WEIGHTS = {
  voiture: 5, suv_paris: 3, tracteur: 2, camping_car: 1.4,
};
/** Glow colours of pickups: good = gold / green, bad = purple / red. */
const GLOW = { bonus: '#F4D03F', battery: '#2ECC71', malus: '#B57EDC', bump: '#E74C3C' };

const CAR_COLORS = [
  ['#E74C3C', '#B83A2E'], ['#ECF0F1', '#C5CCD3'], ['#F4D03F', '#C9A92F'], ['#217346', '#195A37'],
  ['#8E99A8', '#6E7886'], ['#E67E22', '#B8641B'], ['#9B59B6', '#7A4590'],
];
const SUV_COLORS = [['#2C3E50', '#1E2B38'], ['#ECF0F1', '#BFC6CD'], ['#5D6D7E', '#46535F']];
const FIELD_COLORS = ['#6E9A47', '#7FAF52', '#C9B458', '#5E8C3A', '#8DB85E'];

const PICKUP_KINDS = { bonus: 1, battery: 1, malus: 1, bump: 1 };

export function roadScene(app, done, { phaseId = 'tutorial' } = {}) {
  const C = app.content;
  const cfg = C.roadPhases[phaseId] ?? C.roadPhases.tutorial;
  const R = C.roadRules;
  const RT = C.roadToasts;
  const UI = C.ui;
  const ET = C.etech ?? {};
  const LT = C.roadTutorial ?? null;
  const W = app.W;
  const amb = AMBIANCE[cfg.ambiance] ?? AMBIANCE.highway;
  const ambId = AMBIANCE[cfg.ambiance] ? cfg.ambiance : 'highway';
  const dur = cfg.duration;
  const baseScroll = BASE_SCROLL * (cfg.baseSpeed || 1);
  const maxHealth = R.carHealth;
  const locName = C.locations[cfg.to]?.name ?? '';
  const locDept = C.locations[cfg.to]?.dept ?? '';
  const arrivalText = `${RT.arrival} ${locName}`;
  const banners = cfg.banners ?? [];
  const snowLast = cfg.snowLastSeconds ?? 0;
  const bumpPenalty = R.bumpPenalty ?? 50;
  const tollPoints = R.tollPoints ?? 100;
  const drunkDur = R.drunkDuration ?? 4;
  const trafficIv = R.trafficInterval ?? [2.3, 1.7];        // s between spawns at start / end of phase
  const pairCh = R.trafficPairChance ?? [0.04, 0.2];
  const LBL = { score: UI.score.toUpperCase(), lives: UI.lives.toUpperCase() };

  // first-time memory, persisted for the whole run (app.resetState creates them; lazy init for safety)
  const seenPickups = (app.state.seenPickups ??= {});
  const seenHints = (app.state.seenHints ??= {});

  // road geometry
  const roadW = amb.roadW;
  const laneW = roadW / LANES;
  const rl = (W - roadW) / 2, rr = rl + roadW;
  const laneX = (i) => rl + laneW * (i + 0.5);

  // ---------------------------------------------------------------- events
  const evById = {};
  for (const ev of C.roadEvents) evById[ev.id] = ev;
  const phaseEvents = (cfg.events ?? []).map((id) => evById[id]).filter(Boolean);
  const weights = { ...DEFAULT_WEIGHTS, ...(R.spawnWeights ?? {}) };
  const trafficPool = phaseEvents.filter((ev) => ev.kind === 'obstacle');
  const weightOf = (ev) => weights[ev.id] ?? 1;
  function weightedPick(list) {
    let tot = 0;
    for (const ev of list) tot += weightOf(ev);
    let r = Math.random() * tot;
    for (const ev of list) { r -= weightOf(ev); if (r <= 0) return ev; }
    return list[list.length - 1];
  }

  // Scripted pickups: few, spaced out, never two on screen (cfg.pickups = [{at, id}])
  const pickupPlan = (cfg.pickups ?? [])
    .filter((p) => evById[p.id] && PICKUP_KINDS[evById[p.id].kind])
    .map((p) => ({ at: p.at, ev: evById[p.id] }))
    .sort((a, b) => a.at - b.at);
  let planIdx = 0, lastPickupAt = -99;

  // Scheduled "special" events (toll, roundabouts, floods, gulls)
  const hasFlood = phaseEvents.some((ev) => ev.kind === 'flood');
  const specials = [];
  for (const ev of phaseEvents) {
    let times = null;
    if (ev.kind === 'barrier') times = [0.7];
    else if (ev.kind === 'narrowing') times = hasFlood ? [0.5] : [0.3, 0.6, 0.84];
    else if (ev.kind === 'flood') times = [0.3, 0.74];
    if (times) for (const f of times) specials.push({ ev, at: f * dur });
    if (ev.kind === 'diver') for (let t = 6; t < dur - 3; t += rand(9, 11)) specials.push({ ev, at: t });
  }
  specials.sort((a, b) => a.at - b.at);
  let specIdx = 0;

  // Speed camera (Guy warned you): announced, then rolls past on the roadside. Never costs points.
  const RD = RT.radar ?? null;
  const RADAR_LEAD = 2;            // s between the warning and the camera entering the screen
  let radar = RD && cfg.radarAt != null ? { state: 'wait', y: -90, t: 0 } : null;
  let radarFlash = 0;

  // ---------------------------------------------------------------- pools
  const ents = Array.from({ length: MAX_ENT }, () => ({
    active: false, ev: null, kind: '', id: '', lane: 0, lane2: -1, laneRate: 10, x: 0, y: 0, w: 0, h: 0, own: 0, t: 0,
    hit: false, near: false, pushed: false, passed: false, resolved: false, seenOnScreen: false, vx: 0, rot: 0, vr: 0,
    color: '', roof: '', swerveCd: 0, open: 0, broken: 0, prevCy: 0, seed: 0, dive: DIVE_AT,
  }));
  const parts = Array.from({ length: MAX_PART }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, color: '#fff', size: 4, grav: 0, k: 0.5 }));
  let partIdx = 0;
  const pops = Array.from({ length: MAX_POP }, () => ({ on: false, text: '', x: 0, y: 0, life: 0, color: '#fff', size: 22 }));
  let popIdx = 0;
  const flakes = Array.from({ length: MAX_FLAKES }, () => ({ x: rand(0, W), y: rand(0, 1200), r: rand(1.5, 4), s: rand(60, 160), ph: rand(0, 6.28) }));
  const lines = Array.from({ length: SPEED_LINES }, () => ({ x: rand(10, W - 10), off: rand(0, 1), len: rand(60, 140) }));

  // ---------------------------------------------------------------- state
  let lesson = lessonWanted() ? { i: 0, t: 0, wait: 0, ent: null, tries: 0, nudge: 0 } : null;
  let mode = lesson ? 'lesson' : 'countdown';   // [lesson ->] countdown -> play -> arrival
  let T = 0;                     // scene time (scaled by slow motion)
  let RTm = 0;                   // real time (unscaled)
  let ts = 1;                    // time scale (slow motion)
  let cdT = 0, cdStep = -1;      // countdown
  let elapsed = 0;               // gameplay time (timer)
  let scroll = 0, dist = 0;
  let score = 0;
  let battery = clamp(app.state.battery ?? 0, 0, 100);
  let health = app.state.carHealth > 0 ? app.state.carHealth : maxHealth;
  let targetLane = 1;
  let carX = laneX(1);
  let carY = app.H - 200;
  let tilt = 0, squash = 0;
  let invuln = 0, grace = 0, sportT = 0, drunkT = 0, hicT = 0;
  let sportReadyShown = battery >= 100;
  let regenT = 0, regenCycle = 0, elecOn = false, engineOn = false;
  let learnBusyUntil = -99;
  const trail = Array.from({ length: TRAIL_N }, () => ({ x: 0, y: 0, life: 0 }));
  let trailIdx = 0;
  let trafficTimer = 1.6;
  let bannerIdx = 0;
  let arrivalT = 0, arrivalVy = 0, arrivalOffset = 0;
  let lastTick = -1, engineT = 0, smokeT = 0, splashT = 0;
  let finished = false;
  let laneChanged = false, hintGone = false;
  /** First-pickup showcase: { ev, x, y, t (real s), out (real s, -1 = not closing) } */
  let show = null;
  let hitStop = 0, flashT = 0, heartPulse = 0, lostHeart = -1;   // crash feedback (real s)
  let arrivalShown = 0, arrivalTick = 0;                          // arrival: leg score counting up
  const introduced = {};          // pickups already shown on screen in this leg (learning gate)
  const gesture = { active: false, sx: 0, sy: 0, startLane: 1, swiped: false };
  const timers = [];
  const seedOff = rand(0, 1000);

  // ---------------------------------------------------------------- message channel
  // ONE message on screen at a time, priority queue, drawn on the canvas just under the HUD.
  //   style 'sign' = road banner, 'info' = dark card (title + line)
  let msg = null;                 // { style, title, text, color, pri, dur, t, maxWait, born }
  const msgQueue = [];
  let msgClock = 0;
  // roadRules.cards = false keeps the road clear: only messages marked `keep` are shown.
  const CARDS = R.cards !== false;
  function post(m) {
    if (!CARDS && !m.keep) return;
    if (!m.text && !m.title) return;
    m.t = 0; m.born = msgClock;
    m.pri ??= 1; m.dur ??= 2.6; m.maxWait ??= 4; m.style ??= 'info';
    if (msg && m.pri > msg.pri && msg.t < msg.dur - 0.25) msg.t = msg.dur - 0.25;   // fade the current one fast
    let i = 0;
    while (i < msgQueue.length && msgQueue[i].pri >= m.pri) i++;
    msgQueue.splice(i, 0, m);
    if (msgQueue.length > 4) msgQueue.length = 4;
  }
  function updateMsg(dt) {
    msgClock += dt;
    if (msg) { msg.t += dt; if (msg.t >= msg.dur) msg = null; }
    if (!msg) {
      while (msgQueue.length) {
        const m = msgQueue.shift();
        if (msgClock - m.born <= m.maxWait) {
          msg = m;
          if (m.pri >= 2 && m.style !== 'sport') app.sfx?.play?.('notify');
          break;
        }
      }
    }
  }
  /** First occurrence (whole run) of a hazard / obstacle: one short message, then only icons. */
  function announceFirst(ev) {
    if (!ev?.toast || seenHints[ev.id]) return;
    seenHints[ev.id] = true;
    // what to do (effect) in big, the joke (toast) underneath
    post({ title: ev.label, text: ev.effect || ev.toast, sub: ev.effect ? ev.toast : '', color: ev.kind === 'obstacle' ? '#9DC1FF' : '#FF9F1C', pri: 2, dur: 3 });
  }

  // ---------------------------------------------------------------- learning gate (one new thing at a time)
  /** Never seen in this run: pickups / bumps use seenPickups, hazards with a first-time message use seenHints. */
  const isNewEv = (ev) => (PICKUP_KINDS[ev.kind] ? !seenPickups[ev.id] : !!ev.toast && !seenHints[ev.id]);
  const learnFree = () => !show && elapsed >= learnBusyUntil && !(msg && msg.pri >= 2) && !msgQueue.some((m) => m.pri >= 2);
  const markLearn = () => { learnBusyUntil = elapsed + LEARN_GAP; };
  /** A first-time scheduled special coming soon keeps the "new thing" slot for itself. */
  function newSpecialSoon() {
    if (specIdx >= specials.length) return false;
    const sp = specials[specIdx];
    return isNewEv(sp.ev) && sp.at - elapsed < 3;
  }

  // Controls hint (start): fades after the first lane change or 4 s of play
  const hint = el('div', { class: 'passthrough' }, UI.controlsRoad);
  hint.style.cssText += `position:absolute;left:30px;right:30px;top:${Math.round(app.H * 0.6)}px;text-align:center;` +
    'background:rgba(11,16,32,0.82);border:2px solid rgba(255,255,255,0.25);border-radius:16px;padding:14px 16px;' +
    'font-family:var(--font-display);font-size:19px;line-height:1.3;transition:opacity 0.5s;';
  if (lesson || !CARDS) hintGone = true;
  else app.layer.append(hint);
  function hideHint() {
    if (hintGone) return;
    hintGone = true;
    hint.style.opacity = '0';
    timers.push(setTimeout(() => hint.remove(), 600));
  }

  // MODE SPORT button (outside game input: app.js skips .no-game-input targets)
  const sportBtn = el('button', { class: 'btn no-game-input' }, UI.sportMode);
  sportBtn.style.cssText += 'position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:none;' +
    'font-size:24px;padding:12px 22px;min-height:64px;background:linear-gradient(180deg,#2E74FF,#0051FF);' +
    'border:3px solid #F4D03F;white-space:nowrap;z-index:5;';
  sportBtn.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); activateSport(); });
  app.layer.append(sportBtn);
  let sportBtnShown = false;
  function syncSportBtn() {
    const show2 = ((mode === 'play' && !show) || lessonId() === 'etech') && sportT <= 0 && battery >= 100;
    if (show2 !== sportBtnShown) { sportBtnShown = show2; sportBtn.style.display = show2 ? 'block' : 'none'; }
    if (show2) sportBtn.style.transform = `translateX(-50%) scale(${(1 + 0.07 * Math.sin(T * 9)).toFixed(3)})`;
  }

  // ---------------------------------------------------------------- helpers
  const hash = (n) => { const s = Math.sin(n * 127.1 + seedOff) * 43758.5453; return s - Math.floor(s); };
  const carLane = () => clamp(Math.round((carX - rl) / laneW - 0.5), 0, LANES - 1);
  const scoreMult = () => (sportT > 0 ? R.sportScoreMultiplier : 1);
  const carTop = () => carY - CAR_H / 2;
  const carBot = () => carY + CAR_H / 2;

  function emitPart(x, y, vx, vy, life, color, size, grav = 0, k = 0.5) {
    const p = parts[partIdx];
    partIdx = (partIdx + 1) % MAX_PART;
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life;
    p.color = color; p.size = size; p.grav = grav; p.k = k;
  }
  function burst(x, y, n, color, speed, size, grav = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * rand(0.3, 1);
      emitPart(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.35, 0.8), color, size * rand(0.6, 1.3), grav);
    }
  }
  function popup(text, x, y, color = '#fff', size = 22) {
    const p = pops[popIdx];
    popIdx = (popIdx + 1) % MAX_POP;
    p.on = true; p.text = text; p.x = clamp(x, 60, W - 60); p.y = y; p.life = 1; p.color = color; p.size = size;
  }
  function addScore(pts, x, y, color = '#F4D03F', size = 22) {
    const v = Math.round(pts);
    score += v;
    if (x != null) popup((v >= 0 ? '+' : '') + v, x, y, color, size);
  }
  function addBattery(v) {
    battery = clamp(battery + v, 0, 100);
    if (battery >= 100 && !sportReadyShown && sportT <= 0 && !lesson) {
      sportReadyShown = true;
      app.sfx?.play?.('ready');
      if (!seenHints.__sport) {
        seenHints.__sport = true;
        post({ title: RT.sportReadyTitle, text: RT.sportReady, color: '#9DC1FF', pri: 3, dur: 3 });
      }
    }
  }

  // ---------------------------------------------------------------- fairness (time domain)
  // An entity "blocks" a lane during [WIN0, WIN1] = seconds from now it overlaps the car's rows.
  let WIN0 = 0, WIN1 = 0, CW0 = 0, CW1 = 0;
  function isBlocking(e) {
    if (e.kind === 'obstacle') return !e.hit && !e.pushed;
    // malus / bump never make up the ONLY escape lane (else they'd be unavoidable)
    return e.kind === 'malus' || e.kind === 'bump' || e.kind === 'barrier' || e.kind === 'narrowing' || e.kind === 'flood' || e.kind === 'diver';
  }
  function occupies(e, lane) {
    if (e.kind === 'barrier') return true;             // nothing spawns around the toll plaza
    return e.lane === lane || e.lane2 === lane;
  }
  function windowOf(e) {
    if (e.kind === 'diver') {
      if (e.resolved) return false;
      const d = e.dive - e.t;
      WIN0 = d - 0.3; WIN1 = d + 0.15;
      return true;
    }
    const rel = scroll - e.own;
    if (rel < 30) return false;
    WIN0 = (carTop() - (e.y + e.h)) / rel;
    WIN1 = (carBot() - e.y) / rel;
    return WIN1 > -0.05;
  }
  function candWindow(y, h, own) {
    const rel = Math.max(scroll, baseScroll * 0.6) - own;
    if (rel < 30) return false;
    CW0 = (carTop() - (y + h)) / rel;
    CW1 = (carBot() - y) / rel;
    return true;
  }
  function laneBusy(lane, t0, t1, soft) {
    for (const e of ents) {
      if (!e.active) continue;
      if (!isBlocking(e) && !soft) continue;
      if (!occupies(e, lane)) continue;
      if (!windowOf(e)) continue;
      if (WIN0 < t1 + FAIR_MARGIN && WIN1 > t0 - FAIR_MARGIN) return true;
    }
    return false;
  }
  /** Is there at least one lane other than `a` and `b` that stays free during [t0, t1]? */
  function freeLaneExcept(a, b, t0, t1) {
    for (let l = 0; l < LANES; l++) {
      if (l === a || l === b) continue;
      if (!laneBusy(l, t0, t1, false)) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- spawning
  function alloc() {
    for (const e of ents) if (!e.active) {
      e.active = true; e.lane2 = -1; e.laneRate = 10; e.t = 0; e.hit = false; e.near = false; e.pushed = false;
      e.passed = false; e.resolved = false; e.seenOnScreen = false; e.vx = 0; e.rot = 0; e.vr = 0; e.broken = 0; e.own = 0; e.dive = DIVE_AT; e.seed = Math.random();
      return e;
    }
    return null;
  }

  function spawnObstacle(ev) {
    let fresh = isNewEv(ev);
    if (fresh && (!learnFree() || newSpecialSoon())) {
      ev = trafficPool.find((t) => !isNewEv(t));          // something already known instead
      if (!ev) return false;
      fresh = false;
    }
    const spec = OBST[ev.id] ?? OBST.voiture;
    const own = baseScroll * rand(spec.own[0], spec.own[1]);
    const y = -spec.h - 30;
    if (!candWindow(y, spec.h, own)) return false;
    const start = Math.floor(Math.random() * LANES);
    for (let k = 0; k < LANES; k++) {
      const lane = (start + k) % LANES;
      if (laneBusy(lane, CW0, CW1, true)) continue;
      if (!freeLaneExcept(lane, -1, CW0, CW1)) continue;
      const e = alloc();
      if (!e) return false;
      const col = ev.id === 'suv_paris' ? pick(SUV_COLORS) : pick(CAR_COLORS);
      Object.assign(e, { ev, kind: ev.kind, id: ev.id, lane, x: laneX(lane), y, w: spec.w, h: spec.h, own,
        color: col[0], roof: col[1], swerveCd: rand(0.4, 1.2), prevCy: y + spec.h / 2 });
      if (fresh) markLearn();
      return true;
    }
    return false;
  }

  function pickupOnRoad() {
    for (const e of ents) if (e.active && PICKUP_KINDS[e.kind]) return true;
    return false;
  }

  function spawnItem(ev) {
    const h = ev.kind === 'bump' ? 26 : PICK_H;
    const y = -h - 40;
    if (!candWindow(y, h, 0)) return false;
    const start = Math.floor(Math.random() * LANES);
    for (let k = 0; k < LANES; k++) {
      const lane = (start + k) % LANES;
      if (laneBusy(lane, CW0 - 0.3, CW1 + 0.3, true)) continue;
      if ((ev.kind === 'malus' || ev.kind === 'bump') && !freeLaneExcept(lane, -1, CW0, CW1)) continue;
      const e = alloc();
      if (!e) return false;
      Object.assign(e, { ev, kind: ev.kind, id: ev.id, lane, x: laneX(lane), y, w: ev.kind === 'bump' ? laneW - 14 : 64, h });
      return true;
    }
    return false;
  }

  function spawnSpecial(ev) {
    if (ev.kind === 'barrier') {
      const h = 46, y = -h - 300;
      if (!candWindow(y, h, 0)) return false;
      for (let l = 0; l < LANES; l++) if (laneBusy(l, CW0 - 0.3, CW1 + 0.3, true)) return false;
      const e = alloc();
      if (!e) return false;
      Object.assign(e, { ev, kind: ev.kind, id: ev.id, lane: 0, x: W / 2, y, w: roadW, h, open: Math.floor(Math.random() * LANES) });
      announceFirst(ev);
      return true;
    }
    if (ev.kind === 'narrowing' || ev.kind === 'flood') {
      const isFlood = ev.kind === 'flood';
      const h = Math.round(baseScroll * (isFlood ? 2.6 : 3.2));
      const y = -h - (isFlood ? 420 : 380);
      if (!candWindow(y, h, 0)) return false;
      const lanes = isFlood ? [0, 1, 2] : [0, 2];
      const start = Math.floor(Math.random() * lanes.length);
      for (let k = 0; k < lanes.length; k++) {
        const lane = lanes[(start + k) % lanes.length];
        if (laneBusy(lane, CW0, CW1, true)) continue;
        if (!freeLaneExcept(lane, -1, CW0, CW1)) continue;
        const e = alloc();
        if (!e) return false;
        Object.assign(e, { ev, kind: ev.kind, id: ev.id, lane, x: laneX(lane), y, w: laneW, h });
        announceFirst(ev);
        return true;
      }
      return false;
    }
    if (ev.kind === 'diver') {
      const lane = carLane();
      const dive = seenHints.__gull ? DIVE_AT : DIVE_FIRST;
      // the escape must be a NEIGHBOUR lane (one step), free around the impact
      const esc = [lane - 1, lane + 1].some((l) => l >= 0 && l < LANES && !laneBusy(l, dive - 0.6, dive + 0.2, false));
      if (!esc) return false;
      const e = alloc();
      if (!e) return false;
      seenHints.__gull = true;
      Object.assign(e, { ev, kind: ev.kind, id: ev.id, lane, x: laneX(lane), y: 0, w: laneW * 0.8, h: 40, dive });
      app.sfx?.play?.('seagull');
      announceFirst(ev);
      return true;
    }
    return true; // unknown kind: drop it
  }

  // ---------------------------------------------------------------- player actions
  function setLane(l) {
    l = clamp(l, 0, LANES - 1);
    if (l === targetLane) return;
    const dir = l > targetLane ? 1 : -1;
    targetLane = l;
    squash = 1;
    app.sfx?.play?.('swish', { dir });
    if (mode === 'play') { laneChanged = true; hideHint(); }
  }
  function steer(dir) {
    if (mode === 'arrival' || show) return;
    setLane(targetLane + dir);
  }
  function activateSport() {
    const inLesson = lessonId() === 'etech';
    if (!(mode === 'play' || inLesson) || show || sportT > 0 || battery < 100) return;
    sportT = R.sportDuration;
    sportReadyShown = false;
    app.sfx?.play?.('sport');
    app.vibrate(60);
    app.shake();
    // the "battery full: press the button" card is obsolete now
    for (let i = msgQueue.length - 1; i >= 0; i--) if (msgQueue[i].title === RT.sportReadyTitle) msgQueue.splice(i, 1);
    if (msg && msg.title === RT.sportReadyTitle) msg.t = Math.max(msg.t, msg.dur - 0.25);
    if (inLesson) lessonSuccess(false);
    else post({ style: 'sport', text: RT.sportOn, pri: 3, dur: 1.3, maxWait: 0.5 });
    burst(carX, carY, 18, '#5C9BFF', 320, 6);
  }
  /** Energy recovered (near miss, charging post…): widget shows wheels -> battery for a moment. */
  function regen(sec = 1.3) { regenT = Math.max(regenT, sec); }
  function crash(x, y) {
    if (sportT > 0 || invuln > 0 || grace > 0 || mode !== 'play') return false;
    health--;
    invuln = INVULN;
    hitStop = 0.12; flashT = 0.25;
    lostHeart = health; heartPulse = health > 0 ? 0.5 : 0;
    app.shake();
    app.vibrate(90);
    app.sfx?.play?.('hit');
    if (CARDS) popup(RT.crash, carX, carY - 84, '#E74C3C', 22);
    burst(x ?? carX, y ?? carY - 40, 16, '#F4D03F', 260, 6);
    burst(x ?? carX, y ?? carY - 40, 10, '#2A2E37', 200, 7);
    if (health <= 0) {
      score -= R.crashPenalty;
      health = maxHealth;
      if (!CARDS) popup(`-${R.crashPenalty}`, carX, carY - 84, '#E74C3C', 24);
      post({ title: RT.carRepairedTitle, text: RT.carRepaired, color: '#F4D03F', pri: 4, dur: 2.4 });
    }
    app.state.carHealth = health;
    return true;
  }
  function collect(e) {
    const ev = e.ev;
    const cx = e.x, cy = e.y + e.h / 2;
    e.active = false;
    const first = CARDS && !seenPickups[ev.id];   // first one ever: slow-motion card
    seenPickups[ev.id] = true;
    const mult = scoreMult();
    if (ev.kind === 'bonus') {
      const pts = Math.round((ev.points ?? 100) * mult);
      score += pts;
      if (ev.battery) { addBattery(ev.battery); regen(1.6); }
      app.sfx?.play?.('bonus');
      burst(cx, cy, 14, '#F4D03F', 240, 5);
      if (!first) {
        popup(`+${pts}`, cx, cy - 34, '#F4D03F', 24);
        if (ev.battery) popup(`+${ev.battery} %`, cx, cy - 4, '#7CFFB2', 20);
      }
      if (ev.id === 'prefou') pushTraffic();
    } else if (ev.kind === 'battery') {
      addBattery(ev.battery ?? 30);
      regen(1.8);
      app.sfx?.play?.('charge');
      burst(cx, cy, 16, '#2ECC71', 260, 5);
      if (!first) popup(`+${ev.battery ?? 30} %`, cx, cy - 30, '#7CFFB2', 24);
    } else if (ev.kind === 'malus') {
      drunkT = drunkDur;
      hicT = 0.5;
      app.sfx?.play?.('hic');
      app.vibrate(40);
      burst(cx, cy, 12, '#9B59B6', 200, 5);
      if (!first) popup(RT.hips, cx, cy - 30, '#E0B3FF', 24);
    }
    if (first) startShowcase(ev, cx, cy);
  }

  // ---------------------------------------------------------------- first-pickup showcase (slow motion)
  function startShowcase(ev, x, y) {
    show = { ev, x, y, t: 0, out: -1 };
    gesture.active = false;
    hideHint();
    app.sfx?.play?.('showcase');
    app.sfx?.music?.duck?.(true, 'showcase');
  }
  function endShowcase() {
    if (show && show.out < 0) { show.out = 0; app.sfx?.play?.('showcaseOut'); app.sfx?.music?.duck?.(false, 'showcase'); }
  }
  function updateShowcase(rdt) {
    if (!show) { ts += (1 - ts) * Math.min(1, rdt * 8); if (ts > 0.995) ts = 1; return; }
    show.t += rdt;
    if (show.out < 0) {
      ts += (SHOW_TS - ts) * Math.min(1, rdt * 12);
      if (show.t >= SHOW_DUR) endShowcase();
    } else {
      show.out += rdt;
      ts += (1 - ts) * Math.min(1, rdt * 8);
      if (show.out >= SHOW_OUT) { show = null; grace = 0.6; }
    }
  }
  /** Préfou: garlic breath pushes the traffic ahead out of the way. */
  function pushTraffic() {
    app.sfx?.play?.('whoosh');
    for (const e of ents) {
      if (!e.active || e.kind !== 'obstacle' || e.hit || e.pushed) continue;
      if (e.y + e.h > carTop() - 10 || e.y < -400) continue;
      e.pushed = true; e.near = true;
      e.own = baseScroll * 2.2;
      e.vx = (e.x < carX ? -1 : 1) * 40;
      burst(e.x, e.y + e.h, 6, '#F4F8FB', 120, 5);
    }
  }

  // ---------------------------------------------------------------- input
  function onInput(e) {
    if (mode === 'arrival') return;
    if (show) {
      // showcase: any tap / key skips once the card is readable
      if ((e.type === 'down' || e.type === 'key') && show.t >= SHOW_SKIP) endShowcase();
      return;
    }
    if (lesson) { lessonInput(e); return; }
    playInput(e);
  }
  function playInput(e) {
    switch (e.type) {
      case 'down':
        gesture.active = true; gesture.sx = e.x; gesture.sy = e.y; gesture.swiped = false; gesture.startLane = targetLane;
        steer(e.x < W / 2 ? -1 : 1);            // instant response on touch
        break;
      case 'move': {
        if (!gesture.active || gesture.swiped) break;
        const dx = e.x - gesture.sx, dy = e.y - gesture.sy;
        if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy)) {
          // a swipe overrides the tap side: lane = start lane ± 1
          gesture.swiped = true;
          setLane(gesture.startLane + (dx > 0 ? 1 : -1));
        }
        break;
      }
      case 'up': gesture.active = false; break;
      case 'key':
        if (e.key === 'left') steer(-1);
        else if (e.key === 'right') steer(1);
        else if (e.key === 'up' || e.key === 'action') activateSport();
        break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- E-Tech boost + energy trail
  function updateSport(dt) {
    if (sportT <= 0 || lessonId() === 'etechInfo') return;   // frozen while the lesson card explains it
    sportT = Math.max(0, sportT - dt);
    battery = 100 * (sportT / R.sportDuration);
    if (Math.random() < 0.5) emitPart(carX + rand(-18, 18), carY + 58, rand(-20, 20), rand(120, 220), 0.4, '#5CC8FF', 4, 0, 1);
  }
  function updateTrail(dt) {
    for (const p of trail) if (p.life > 0) { p.life -= dt; p.y += scroll * dt; }
    if (sportT > 0) {
      const p = trail[trailIdx];
      trailIdx = (trailIdx + 1) % TRAIL_N;
      p.x = carX; p.y = carY + CAR_H * 0.45; p.life = 0.5;
    }
  }

  // ---------------------------------------------------------------- guided lesson (tutorial phase, first time only)
  function lessonWanted() {
    if (phaseId !== 'tutorial' || !LT?.steps) return false;
    if (app.debug) {
      const q = new URLSearchParams(location.search).get('lesson');   // debug: lesson=1 forces, lesson=0 skips
      if (q === '1') return true;
      if (q === '0') return false;
    }
    if (app.state.tutorialDone) return false;
    try { if (localStorage.getItem(LESSON_KEY) === '1') return false; } catch { /* storage blocked */ }
    return true;
  }
  function lessonId() { return lesson ? LESSON_ORDER[lesson.i] : null; }
  function lessonSuccess(bravo = true) {
    const L = lesson;
    if (!L || L.wait > 0) return;
    if (bravo) { popup(LT.bravo, W / 2, carY - 150, '#7CFFB2', 40); app.sfx?.play?.('bonus'); }
    L.wait = bravo ? 1.3 : 0.05;
  }
  function lessonNext() {
    const L = lesson;
    L.i++; L.t = 0; L.ent = null; L.tries = 0; L.wait = 0; L.nudge = 0;
    if (L.i >= LESSON_ORDER.length) endLesson();
  }
  function endLesson() {
    lesson = null;
    app.state.tutorialDone = true;
    try { localStorage.setItem(LESSON_KEY, '1'); } catch { /* storage blocked */ }
    sportT = 0; sportReadyShown = false; regenT = 0;
    // straight to "GO !" (the lesson replaced the 3-2-1 countdown); the 25 s start now
    mode = 'countdown'; cdT = 3.0; cdStep = -1;
  }
  function lessonSpawnCar(adjacent) {
    const e = alloc();
    if (!e) return;
    const me = targetLane;
    const lane = adjacent ? (me === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1) : me;
    const spec = OBST.voiture;
    const col = pick(CAR_COLORS);
    const y = -spec.h - 10;
    Object.assign(e, { ev: evById.voiture ?? { id: 'voiture', kind: 'obstacle', label: '', toast: '' }, kind: 'obstacle', id: 'voiture',
      lane, x: laneX(lane), y, w: spec.w, h: spec.h, own: baseScroll * LESSON_SPEED - 210,
      color: col[0], roof: col[1], swerveCd: 99, prevCy: y + spec.h / 2 });
    lesson.ent = e;
  }
  /** The lesson car reached the player's row (passed = no contact, close = near miss). */
  function lessonCarDone(e, passed, close = false) {
    const L = lesson;
    if (!L || e !== L.ent || L.wait > 0) return;
    const id = lessonId();
    if (passed && (id === 'avoid' || close)) { lessonSuccess(true); return; }
    L.tries++;
    L.ent = null; L.t = -0.6;
    if (L.tries >= 3) { lessonSuccess(true); return; }          // never get stuck: move on kindly
    popup(id === 'regen' && passed ? LT.closer : LT.oops, W / 2, carY - 150, '#FFE9A8', 24);
  }
  function updateLesson(dt) {
    const L = lesson;
    L.t += dt;
    L.nudge = Math.max(0, L.nudge - dt);
    if (L.wait > 0) { L.wait -= dt; if (L.wait <= 0) lessonNext(); return; }
    const id = lessonId();
    if (id === 'avoid' || id === 'regen') {
      if (!L.ent && L.t > 0.8) lessonSpawnCar(id === 'regen');
      else if (L.ent && !L.ent.active) { L.ent = null; L.t = 0; }   // culled without a result: send another
    } else if (id === 'regenInfo') {
      regen(0.3);                                                   // keep the green flow on while explained
    } else if (id === 'etech') {
      if (battery < 100) {
        battery = Math.min(100, battery + dt * 70);
        if (battery >= 100) app.sfx?.play?.('ready');
      }
    } else if (id === 'etechRun' && sportT <= 0) {
      lessonSuccess(false);
    }
  }
  function lessonInput(e) {
    const L = lesson;
    const id = lessonId();
    if (L.wait > 0) return;
    if (LESSON_INFO[id]) {
      if ((e.type === 'down' || e.type === 'key') && L.t >= 0.6) { app.sfx?.play?.('click'); lessonNext(); }
      return;
    }
    if (id === 'right' || id === 'left') {
      const want = id === 'right' ? 1 : -1;
      let dir = 0;
      if (e.type === 'down') {
        dir = e.x < W / 2 ? -1 : 1;
        gesture.active = true; gesture.sx = e.x; gesture.sy = e.y; gesture.swiped = false;
      } else if (e.type === 'move' && gesture.active && !gesture.swiped) {
        const dx = e.x - gesture.sx;                                // a swipe the right way also counts
        if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(e.y - gesture.sy) && Math.sign(dx) === want) { gesture.swiped = true; dir = want; }
      } else if (e.type === 'up') gesture.active = false;
      else if (e.type === 'key') dir = e.key === 'left' ? -1 : e.key === 'right' ? 1 : 0;
      if (!dir) return;
      if (dir === want) { setLane(targetLane + dir); lessonSuccess(true); }
      else L.nudge = 0.6;                                           // wrong side: the hand wiggles
      return;
    }
    if (id === 'etech') {
      // a tap anywhere also works (beginners tap the card or the car); too early: the arrow wiggles
      if (e.type === 'down' || (e.type === 'key' && (e.key === 'up' || e.key === 'action'))) {
        if (battery >= 100) activateSport(); else L.nudge = 0.6;
      }
      return;
    }
    if (id === 'avoid' || id === 'regen') playInput(e);
  }

  // ---------------------------------------------------------------- update
  function update(rdt) {
    RTm += rdt;
    updateShowcase(rdt);
    let dt = rdt * ts;                   // game time (slow motion during the first-pickup showcase)
    if (hitStop > 0) { hitStop -= rdt; dt = 0; }   // crash: short freeze frame
    flashT = Math.max(0, flashT - rdt);
    radarFlash = Math.max(0, radarFlash - rdt);
    heartPulse = Math.max(0, heartPulse - rdt);
    T += dt;
    carY = app.H - 200 + arrivalOffset;

    if (mode === 'lesson') {
      if (!engineOn) { engineOn = true; app.sfx?.engine?.start?.(); }
      updateLesson(dt);
    } else if (mode === 'countdown') {
      cdT += dt;
      const step = cdT < 0.9 ? 0 : cdT < 1.6 ? 1 : cdT < 2.3 ? 2 : cdT < 3.0 ? 3 : 4;
      if (step !== cdStep) {
        cdStep = step;
        if (step >= 1 && step <= 3) app.sfx?.play?.('countdown');
        if (step === 4) {
          app.sfx?.play?.('go');
          app.sfx?.engine?.start?.();
          engineOn = true;
          mode = 'play';
        }
      }
    } else {
      cdT += dt;
    }

    // speed
    const progress = clamp(elapsed / dur, 0, 1);
    let target = 0;
    const boost = sportT > 0 && lessonId() !== 'etechInfo' ? R.sportSpeedMultiplier : 1;
    if (mode === 'play') target = baseScroll * (1 + SPEED_RAMP * progress) * boost;
    else if (mode === 'lesson') target = baseScroll * LESSON_SPEED * boost;
    else if (mode === 'arrival') target = baseScroll * 1.1;
    scroll += (target - scroll) * Math.min(1, dt * (target > scroll ? 2.5 : 4));
    dist += scroll * dt;

    engineT -= rdt;
    if (engineT <= 0 && mode !== 'countdown') {
      engineT = 0.1;
      app.sfx?.engine?.setSpeed?.(clamp(scroll / baseScroll * (0.4 + 0.6 * ts), 0, 2));
    }
    // E-Tech: petrol purr <-> electric chord
    const elec = sportT > 0;
    if (elec !== elecOn) {
      elecOn = elec;
      app.sfx?.engine?.setElectric?.(elec);
      if (!elec && mode !== 'arrival') app.sfx?.play?.('etechOff');
    }
    regenT = Math.max(0, regenT - dt);
    updateTrail(dt);

    // car lateral tween + tilt
    const tx = laneX(targetLane);
    carX += (tx - carX) * (1 - Math.exp(-dt * 16));
    tilt = clamp((tx - carX) / laneW * 0.45, -0.35, 0.35);
    squash = Math.max(0, squash - dt * 5);

    if (mode === 'play') updatePlay(dt, progress);
    else if (mode === 'arrival') updateArrival(dt);
    if (mode === 'lesson' || mode === 'play') updateSport(dt);

    updateEntities(dt);
    updateFx(dt);
    if (!show) updateMsg(rdt);
    syncSportBtn();
  }

  function updatePlay(dt, progress) {
    elapsed += dt;
    invuln = Math.max(0, invuln - dt);
    grace = Math.max(0, grace - dt);
    if (!hintGone && elapsed > 4) hideHint();

    // trouspinette: hiccups while tipsy (controls stay normal)
    if (drunkT > 0) {
      drunkT = Math.max(0, drunkT - dt);
      hicT -= dt;
      if (hicT <= 0 && drunkT > 0.4) { hicT = rand(1.1, 1.6); app.sfx?.play?.('hic'); }
    }

    // clean driving recovers energy (the widget shows a regen pulse now and then)
    if (sportT <= 0 && invuln <= 0) {
      addBattery(R.cleanDrivingBatteryPerSecond * dt);
      regenCycle += dt;
      if (regenCycle > 4.5 && battery < 100) { regenCycle = 0; regen(1.1); }
    }
    // clean driving points
    if (invuln <= 0) score += R.cleanDrivingPointsPerSecond * dt * scoreMult();

    // road banners (same channel as every other message: never overlap)
    if (bannerIdx < banners.length && elapsed >= banners[bannerIdx].at) {
      post({ style: 'sign', text: banners[bannerIdx].text, pri: 1, dur: 2.8, maxWait: 3 });
      bannerIdx++;
    }

    updateRadar(dt);

    // last seconds ticks
    const rem = Math.ceil(dur - elapsed);
    if (rem <= 3 && rem > 0 && rem !== lastTick) { lastTick = rem; app.sfx?.play?.('tick', { n: rem }); }

    // specials (give up if impossible for 4 s; a first-time one may wait its turn a bit longer)
    while (specIdx < specials.length && elapsed > specials[specIdx].at + (isNewEv(specials[specIdx].ev) ? 9 : 4)) specIdx++;
    let barrierSoon = false;
    if (specIdx < specials.length) {
      const sp = specials[specIdx];
      if (sp.ev.kind === 'barrier' && sp.at - elapsed < 2.2) barrierSoon = true;   // clear the road before the toll
      const fresh = isNewEv(sp.ev);
      if (elapsed >= sp.at && (!fresh || learnFree()) && spawnSpecial(sp.ev)) { specIdx++; if (fresh) markLearn(); }
    }

    // traffic: sparse at first, a little denser at the end
    trafficTimer -= dt;
    if (trafficTimer <= 0 && !barrierSoon && trafficPool.length && elapsed < dur - 1.5) {
      // a new obstacle type gets the free learning slot (else a random pick rarely lands on it and
      // tracteur / camping-car could never show up), unless a new pickup is already due
      const pDue = planIdx < pickupPlan.length && elapsed >= pickupPlan[planIdx].at && isNewEv(pickupPlan[planIdx].ev);
      const newObst = !pDue && learnFree() && !newSpecialSoon() ? trafficPool.find(isNewEv) : null;
      if (spawnObstacle(newObst ?? weightedPick(trafficPool))) {
        trafficTimer = (trafficIv[0] + (trafficIv[1] - trafficIv[0]) * progress) * rand(0.85, 1.2);
        if (Math.random() < pairCh[0] + (pairCh[1] - pairCh[0]) * progress) spawnObstacle(weightedPick(trafficPool));
      } else trafficTimer = 0.2;
    }

    // scripted pickups: one at a time, spaced out
    while (planIdx < pickupPlan.length && elapsed > pickupPlan[planIdx].at + (isNewEv(pickupPlan[planIdx].ev) ? 12 : 5)) planIdx++;   // missed its slot
    if (planIdx < pickupPlan.length && !barrierSoon && !show && elapsed >= pickupPlan[planIdx].at
      && elapsed - lastPickupAt > 2.5 && elapsed < dur - 2 && !pickupOnRoad()) {
      const pe = pickupPlan[planIdx].ev;
      const fresh = isNewEv(pe);
      if ((!fresh || (learnFree() && !newSpecialSoon())) && spawnItem(pe)) { planIdx++; lastPickupAt = elapsed; if (fresh) markLearn(); }
      else if (fresh) {
        // a new pickup waiting for the learning slot must not make the known ones behind it miss their turn
        for (let j = planIdx + 1; j < pickupPlan.length && pickupPlan[j].at <= elapsed; j++) {
          if (isNewEv(pickupPlan[j].ev)) continue;
          if (spawnItem(pickupPlan[j].ev)) { pickupPlan.splice(j, 1); lastPickupAt = elapsed; }
          break;
        }
      }
    }

    // persistence
    app.state.battery = battery;
    app.state.carHealth = health;

    if (elapsed >= dur) startArrival();
  }

  function updateRadar(dt) {
    if (!radar) return;
    if (radar.state === 'wait') {
      if (elapsed > cfg.radarAt + 8) { radar = null; return; }          // no quiet moment: skip it
      if (elapsed < cfg.radarAt || !learnFree()) return;
      radar.state = 'warned';
      post({ text: RD.warn, pri: 2, dur: 2.2, keep: true });
      markLearn();
    } else if (radar.state === 'warned') {
      radar.t += dt;
      if (radar.t >= RADAR_LEAD) radar.state = 'rolling';
    } else {
      radar.y += scroll * dt;
      if (radar.state === 'rolling' && radar.y >= carY - CAR_H * 0.5) {
        radar.state = 'passed';
        if (sportT > 0) {
          radarFlash = 0.45;
          app.sfx?.play?.('shutter');
          app.vibrate(50);
          post({ text: RD.flash, pri: 3, dur: 2.2, keep: true });
        } else {
          app.sfx?.play?.('bonus');
          addScore(RD.points, carX, carY - 90);
        }
      }
      if (radar.y > app.H + 90) radar = null;
    }
  }

  function startArrival() {
    mode = 'arrival';
    arrivalT = 0;
    sportT = 0; drunkT = 0;
    if (show) endShowcase();
    hideHint();
    app.sfx?.play?.('victory');
    app.sfx?.engine?.setSpeed?.(2);
    app.state.battery = battery;
    app.state.carHealth = health;
  }

  function updateArrival(dt) {
    arrivalT += dt;
    invuln = 0;
    if (arrivalT > 0.8) {
      arrivalVy += 1100 * dt;
      arrivalOffset -= arrivalVy * dt;
      if (Math.random() < 0.7) emitPart(carX + rand(-14, 14), carY + 56, rand(-15, 15), rand(60, 140), 0.5, 'rgba(200,210,225,0.8)', 7, 0, 1);
    }
    // leg score counts up under the town sign, then a little confetti
    const legScore = Math.max(0, Math.round(score));
    if (arrivalT > 0.6 && arrivalShown < legScore) {
      arrivalShown = Math.min(legScore, Math.round(legScore * clamp((arrivalT - 0.6) / 1, 0, 1)));
      arrivalTick -= dt;
      if (arrivalTick <= 0) { arrivalTick = 0.08; app.sfx?.play?.('coin', { level: 1 + Math.floor(6 * arrivalShown / Math.max(1, legScore)) }); }
      if (arrivalShown >= legScore) {
        const sy = app.H * 0.32 + 100;
        const cols = Object.values(GLOW);
        for (let i = 0; i < 26; i++) emitPart(W / 2 + rand(-120, 120), sy, rand(-220, 220), rand(-420, -160), rand(0.8, 1.3), pick(cols), rand(5, 9), 700, 0);
      }
    }
    if (arrivalT >= 3.6 && !finished) {
      finished = true;
      app.state.battery = battery;
      app.state.carHealth = health;
      done({ score: Math.max(0, Math.round(score)) });
    }
  }

  function updateEntities(dt) {
    const H = app.H;
    const cx0 = carX - CAR_W * 0.42, cx1 = carX + CAR_W * 0.42;
    const cy0 = carY - CAR_H * 0.45, cy1 = carY + CAR_H * 0.45;
    const hitRect = (x0, y0, x1, y1) => x0 < cx1 && x1 > cx0 && y0 < cy1 && y1 > cy0;
    const live = (mode === 'play' || mode === 'lesson') && !show;   // the world is frozen-ish during the showcase

    for (const e of ents) {
      if (!e.active) continue;
      e.t += dt;

      if (e.kind === 'diver') {
        if (!e.resolved && e.t >= e.dive) {
          e.resolved = true;
          if (live && Math.abs(carX - e.x) < laneW * 0.55) {
            if (crash(e.x, carY - 30)) burst(e.x, carY - 30, 10, '#F4F8FB', 220, 6);
          } else burst(e.x, carY, 8, '#C9D3DD', 160, 4);
        }
        if (e.t > e.dive + 0.9) e.active = false;
        continue;
      }

      e.y += (scroll - e.own) * dt;

      if (e.kind === 'obstacle') {
        if (!e.seenOnScreen && live && e.y + e.h > HUD_H + 80) { e.seenOnScreen = true; announceFirst(e.ev); }
        // lane tween (SUV swerves)
        if (!e.hit) {
          const tx = laneX(e.lane);
          e.x += (tx - e.x) * Math.min(1, dt * e.laneRate) + e.vx * dt;
          if (e.lane2 >= 0 && Math.abs(tx - e.x) < 4) e.lane2 = -1;
          if (e.id === 'suv_paris' && live && !e.pushed && e.lane2 < 0) suvSwerve(e, dt);
        } else {
          e.x += e.vx * dt;
          e.vx *= 0.97;
          e.rot += e.vr * dt;
        }
        // collision
        if (!e.hit && !e.pushed && live && hitRect(e.x - e.w / 2 + 5, e.y + 6, e.x + e.w / 2 - 5, e.y + e.h - 6)) {
          if (sportT > 0) {
            knock(e, 1.5);
            burst(e.x, e.y + e.h, 14, '#5C9BFF', 300, 6);
            app.sfx?.play?.('combo');
            app.shake();
          } else if (mode === 'lesson') {
            knock(e, 0.6);                               // lesson: no penalty, just try again
            app.sfx?.play?.('bump');
            lessonCarDone(e, false);
          } else if (invuln <= 0 && grace <= 0) {
            knock(e, 1);
            crash(e.x, e.y + e.h);
          }
        }
        // near miss: an adjacent-lane car's centre passes ours, close but no contact
        const cy = e.y + e.h / 2;
        if (!e.near && !e.hit && live && e.prevCy < carY && cy >= carY) {
          e.near = true;
          const dx = Math.abs(e.x - carX);
          const close = dx < laneW * 1.3 && dx > (e.w + CAR_W) / 2 - 6 && invuln <= 0;
          if (close) {
            // energy recovery: small floating "+50" next to the car (no toast) + green flow in the widget
            const px = carX + (e.x < carX ? 40 : -40);
            if (mode === 'play') {
              const v = Math.round(R.nearMissPoints * scoreMult());
              score += v;
              popup(`+${v} ⚡`, px, carY - 60, '#7CFFB2', 22);         // one popup: points + energy
            } else popup(`+${R.nearMissBattery} % ⚡`, px, carY - 60, '#3DDC84', 22);
            addBattery(R.nearMissBattery);
            regen(1.5);
            app.sfx?.play?.('nearmiss', { dir: e.x < carX ? -1 : 1 });
            app.vibrate(15);
            for (let i = 0; i < 6; i++) emitPart((e.x + carX) / 2, carY + rand(-30, 30), (e.x < carX ? 1 : -1) * rand(-140, -40), rand(-40, 40), 0.35, '#7CFFB2', 3, 0, 0);
          }
          if (mode === 'lesson') lessonCarDone(e, true, close);
        }
        e.prevCy = cy;
      } else if (e.kind === 'barrier') {
        if (live && e.y < cy1 && e.y + e.h > cy0) {
          let blocked = false;
          for (let l = 0; l < LANES; l++) {
            if (l === e.open || (e.broken & (1 << l))) continue;
            const lx = rl + laneW * l;
            if (hitRect(lx + 4, e.y, lx + laneW - 4, e.y + e.h)) {
              if (sportT > 0) { e.broken |= 1 << l; burst(lx + laneW / 2, e.y + e.h / 2, 16, '#E74C3C', 280, 6); app.sfx?.play?.('combo'); }
              else blocked = true;
            }
          }
          if (blocked && !e.hit && invuln <= 0) { e.hit = true; crash(carX, e.y + e.h); }
          if (!blocked && !e.passed && e.y + e.h > cy0 + 30 && Math.abs(carX - laneX(e.open)) < laneW * 0.5) {
            e.passed = true;
            app.sfx?.play?.('gate');
            addScore(tollPoints * scoreMult(), laneX(e.open), e.y - 20, '#FF9F1C');
          }
        }
      } else if (e.kind === 'narrowing' || e.kind === 'flood') {
        const lx = rl + laneW * e.lane;
        if (live && hitRect(lx + 10, e.y + 10, lx + laneW - 10, e.y + e.h - 10)) {
          if (e.kind === 'flood') {
            splashT -= dt;
            if (splashT <= 0) { splashT = 0.08; burst(carX, carY - 30, 5, '#BFE3FF', 220, 5); }
          }
          // one hit per zone, then the car bounces out of it (cones / water)
          if (!e.hit && crash(carX, carY - 45)) {
            e.hit = true;
            if (e.kind === 'flood') { app.sfx?.play?.('splash'); burst(carX, carY, 16, '#8FD0FF', 300, 6); }
            setLane(e.lane === 1 ? (carX < W / 2 ? 0 : 2) : 1);
          }
        }
      } else if (e.kind === 'bump') {
        if (!e.hit && live && hitRect(e.x - e.w / 2, e.y, e.x + e.w / 2, e.y + e.h)) {
          e.hit = true;
          if (!seenPickups[e.id]) {
            seenPickups[e.id] = true;
            post({ title: e.ev.label, text: e.ev.effect || e.ev.toast, sub: e.ev.effect ? e.ev.toast : '', color: '#FF8A7A', pri: 2, dur: 3 });
          }
          if (sportT <= 0) {
            addScore(-bumpPenalty, carX, carY - 70, '#E74C3C');
            app.shake();
            app.vibrate(25);
            app.sfx?.play?.('bump');
            squash = 1;
          }
          burst(carX, carY - 40, 8, '#F4D03F', 160, 4);
        }
      } else if (PICKUP_KINDS[e.kind]) {
        if (live && hitRect(e.x - 30, e.y + 4, e.x + 30, e.y + e.h - 4)) { collect(e); continue; }
      }

      // cull
      if (e.y > H + 80 || e.y + e.h < -3000 || e.x < -200 || e.x > W + 200 || (e.pushed && e.y + e.h < -80)) e.active = false;
    }
  }

  function knock(e, f) {
    e.hit = true;
    e.vx = (e.x < carX ? -1 : 1) * 280 * f;
    e.vr = rand(-5, 5) * f;
  }

  /** SUV Parisien: swerves to a neighbour lane without blinker, but never closes the last free lane. */
  function suvSwerve(e, dt) {
    e.swerveCd -= dt;
    if (e.swerveCd > 0) return;
    e.swerveCd = rand(0.9, 1.8);
    if (e.y < 0 || e.y + e.h > carTop() - 230) return;
    const dir = e.lane === 0 ? 1 : e.lane === LANES - 1 ? -1 : (Math.random() < 0.5 ? -1 : 1);
    const nl = e.lane + dir;
    if (!windowOf(e)) return;
    const a = WIN0, b = WIN1;
    e.active = false;                                   // exclude self from checks
    const ok = !laneBusy(nl, a, b, false) && freeLaneExcept(nl, e.lane, a, b);
    e.active = true;
    if (!ok) return;
    e.lane2 = e.lane;
    e.lane = nl;
    e.laneRate = 3.2;
    if (Math.random() < 0.5) app.sfx?.play?.('horn');
  }

  function updateFx(dt) {
    for (const p of parts) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt + scroll * p.k * dt;
    }
    for (const p of pops) {
      if (!p.on) continue;
      p.life -= dt * 0.9;
      p.y -= 60 * dt;
      if (p.life <= 0) p.on = false;
    }
    // damaged car smoke
    if (health < maxHealth && mode !== 'countdown') {
      smokeT -= dt;
      if (smokeT <= 0) {
        smokeT = health === 1 ? 0.07 : 0.18;
        emitPart(carX + rand(-8, 8), carY + 50, rand(-15, 15), rand(30, 70), 0.7, health === 1 ? 'rgba(60,60,66,0.6)' : 'rgba(170,175,185,0.5)', rand(6, 10), 0, 0.6);
      }
    }
  }

  // ---------------------------------------------------------------- render: scenery
  function treeTop(g, x, y, r, dark, light) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath(); g.arc(x + 5, y + 5, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = dark;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = light;
    g.beginPath(); g.arc(x - r * 0.25, y - r * 0.25, r * 0.6, 0, Math.PI * 2); g.fill();
  }
  function pineTop(g, x, y, r) {
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.beginPath(); g.arc(x + 6, y + 6, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1F4D2B';
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, rr2 = i % 2 ? r * 0.7 : r;
      if (i === 0) g.moveTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
      else g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
    }
    g.closePath(); g.fill();
    g.fillStyle = '#2E6B3C';
    g.beginPath(); g.arc(x, y, r * 0.45, 0, Math.PI * 2); g.fill();
  }
  function cowTop(g, x, y, flip) {
    const d = flip ? -1 : 1;
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath(); g.ellipse(x + 3, y + 4, 22, 12, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#F7F4EE';
    g.beginPath(); g.ellipse(x, y, 21, 12, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1C1C1C';
    g.beginPath(); g.ellipse(x - 6 * d, y - 3, 6, 5, 0.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + 7 * d, y + 4, 5, 4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#F7F4EE';
    g.beginPath(); g.ellipse(x + 23 * d, y, 7, 6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#F2A7A0';
    g.beginPath(); g.ellipse(x + 28 * d, y, 3, 4, 0, 0, Math.PI * 2); g.fill();
  }
  function motorwaySign(g, x, y) {
    g.fillStyle = '#7F8792';
    g.fillRect(x - 6, y + 10, 4, 22);
    g.fillRect(x + 50, y + 10, 4, 22);
    g.fillStyle = '#1F4FB4';
    roundRect(g, x - 10, y - 24, 68, 40, 5); g.fill();
    g.strokeStyle = '#F4F8FB'; g.lineWidth = 2;
    roundRect(g, x - 7, y - 21, 62, 34, 3); g.stroke();
    g.fillStyle = '#F4F8FB';
    g.beginPath(); g.moveTo(x + 6, y - 15); g.lineTo(x + 14, y - 4); g.lineTo(x - 2, y - 4); g.closePath(); g.fill();
    g.fillRect(x + 4, y - 5, 4, 12);
    g.fillRect(x + 22, y - 12, 26, 4);
    g.fillRect(x + 22, y - 2, 20, 4);
  }
  function roundaboutSign(g, x, y) {
    g.fillStyle = '#7F8792';
    g.fillRect(x - 2, y, 4, 26);
    g.fillStyle = '#E74C3C';
    g.beginPath(); g.moveTo(x, y - 26); g.lineTo(x + 22, y + 10); g.lineTo(x - 22, y + 10); g.closePath(); g.fill();
    g.fillStyle = '#F4F8FB';
    g.beginPath(); g.moveTo(x, y - 16); g.lineTo(x + 14, y + 5); g.lineTo(x - 14, y + 5); g.closePath(); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 2;
    g.beginPath(); g.arc(x, y - 2, 5, 0, Math.PI * 1.6); g.stroke();
  }

  function drawScenery(g, H) {
    const TILE = 160;
    const k0 = Math.floor((dist - 240) / TILE), k1 = Math.ceil((dist + H + 240) / TILE);
    g.fillStyle = amb.grass;
    g.fillRect(0, 0, W, H);

    if (ambId === 'highway') {
      g.fillStyle = '#8B9097';
      g.fillRect(rl - 26, 0, 26, H); g.fillRect(rr, 0, 26, H);
      for (let k = k0; k <= k1; k++) {
        const y = H + dist - k * TILE;
        const h1 = hash(k), h2 = hash(k + 31.7);
        if (h1 > 0.3) treeTop(g, 18 + h2 * 40, y, 16 + h1 * 10, '#2F6B35', '#3E8A44');
        if (h2 > 0.4 && k % 7 !== 0) treeTop(g, W - 22 - h1 * 30, y + 60, 15 + h2 * 9, '#2F6B35', '#4A9A4F');
        if (((k % 7) + 7) % 7 === 0) motorwaySign(g, rr + 38, y);
      }
      g.fillStyle = '#B8C0CC';
      g.fillRect(rl - 32, 0, 5, H); g.fillRect(rr + 27, 0, 5, H);
      g.fillStyle = '#6E7681';
      const off = dist % 48;
      for (let y = off - 48; y < H; y += 48) { g.fillRect(rl - 35, y, 11, 5); g.fillRect(rr + 24, y, 11, 5); }
    } else if (ambId === 'bocage') {
      for (let k = k0; k <= k1; k++) {
        const y = H + dist - k * TILE;
        const h1 = hash(k), h2 = hash(k + 13.3), h3 = hash(k + 57.1);
        g.fillStyle = FIELD_COLORS[Math.floor(h1 * FIELD_COLORS.length)];
        g.fillRect(0, y - TILE, rl - 28, TILE);
        g.fillStyle = FIELD_COLORS[Math.floor(h2 * FIELD_COLORS.length)];
        g.fillRect(rr + 28, y - TILE, W - rr - 28, TILE);
        // hedge rows between fields
        g.fillStyle = '#2F5A22';
        g.fillRect(0, y - 6, rl - 28, 10); g.fillRect(rr + 28, y - 6, W - rr - 28, 10);
        if (h3 > 0.55) cowTop(g, 20 + h1 * (rl - 80), y - TILE * 0.5, h2 > 0.5);
        if (h3 < 0.3) cowTop(g, rr + 50 + h2 * (W - rr - 90), y - TILE * 0.3, h1 > 0.5);
        if (((k % 5) + 5) % 5 === 0) roundaboutSign(g, rr + 46, y - 40);
      }
      // roadside hedges (bumpy)
      g.fillStyle = '#2F5A22';
      g.fillRect(rl - 26, 0, 16, H); g.fillRect(rr + 10, 0, 16, H);
      g.fillStyle = '#3B6E2B';
      const off = dist % 24;
      g.beginPath();
      for (let y = off - 24; y < H + 24; y += 24) {
        g.moveTo(rl - 7, y); g.arc(rl - 18, y, 11, 0, Math.PI * 2);
        g.moveTo(rr + 29, y + 12); g.arc(rr + 18, y + 12, 11, 0, Math.PI * 2);
      }
      g.fill();
      g.fillStyle = '#8A9A6A';
      g.fillRect(rl - 8, 0, 8, H); g.fillRect(rr, 0, 8, H);
    } else {
      // coast: dunes + pines on the left, beach + sea on the right
      for (let k = k0; k <= k1; k++) {
        const y = H + dist - k * TILE;
        const h1 = hash(k), h2 = hash(k + 7.7);
        g.fillStyle = '#DCCB94';
        g.beginPath(); g.ellipse(30 + h1 * 40, y - 60, 50, 26, 0, 0, Math.PI * 2); g.fill();
        if (h2 > 0.25) pineTop(g, 22 + h2 * 50, y - 20, 22 + h1 * 8);
        if (h1 > 0.6) pineTop(g, rl - 40, y - 100, 16);
      }
      const seaX = rr + 42;
      g.fillStyle = '#EADFB4'; g.fillRect(rr, 0, seaX - rr, H);
      g.fillStyle = '#3A7CA5'; g.fillRect(seaX, 0, W - seaX, H);
      g.fillStyle = '#5B9CC4'; g.fillRect(seaX + 30, 0, W - seaX - 30, H);
      // foam + waves
      g.fillStyle = 'rgba(255,255,255,0.85)';
      const off = dist % 30;
      g.beginPath();
      for (let y = off - 30; y < H + 30; y += 30) { g.moveTo(seaX + 6, y); g.arc(seaX, y, 6 + Math.sin(T * 3 + y * 0.05) * 2, 0, Math.PI * 2); }
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.45)';
      const off2 = (dist * 0.8 + T * 20) % 90;
      for (let y = off2 - 90; y < H; y += 90) g.fillRect(seaX + 40 + ((y * 7) % 30), y, 30, 3);
    }
  }

  function drawRadar(g) {
    if (!radar || radar.state === 'wait' || radar.state === 'warned') return;
    const y = radar.y, x = Math.min(rr + 34, W - 30);
    g.fillStyle = 'rgba(255,255,255,0.75)';                  // sensor marks across the road
    for (let i = 0; i < 9; i++) g.fillRect(rl + 14 + i * ((roadW - 28) / 9), y - 3, (roadW - 28) / 18, 6);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath(); g.ellipse(x + 4, y + 26, 24, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#5F6772'; g.fillRect(x - 5, y + 4, 10, 22);
    g.fillStyle = '#D5DAE0'; roundRect(g, x - 20, y - 42, 40, 50, 6); g.fill();
    g.strokeStyle = '#4A515B'; g.lineWidth = 2; roundRect(g, x - 20, y - 42, 40, 50, 6); g.stroke();
    g.fillStyle = '#F4D03F'; g.fillRect(x - 19, y - 8, 38, 8);
    g.fillStyle = '#1B1F27';
    for (let i = 0; i < 4; i++) g.fillRect(x - 19 + i * 10, y - 8, 5, 8);
    g.beginPath(); g.arc(x - 8, y - 26, 7, 0, Math.PI * 2); g.fill();
    roundRect(g, x + 3, y - 33, 13, 14, 2); g.fill();
    g.fillStyle = radarFlash > 0 ? '#FFFFFF' : '#7FB6FF';
    g.beginPath(); g.arc(x - 8, y - 26, 3.4, 0, Math.PI * 2); g.fill();
  }

  function drawRoad(g, H) {
    g.fillStyle = amb.asphalt;
    g.fillRect(rl, 0, roadW, H);
    // patches for a sense of speed
    g.fillStyle = amb.patch;
    const TILE = 220;
    const k0 = Math.floor((dist - 240) / TILE), k1 = Math.ceil((dist + H + 240) / TILE);
    for (let k = k0; k <= k1; k++) {
      const h1 = hash(k + 101);
      if (h1 < 0.5) continue;
      const y = H + dist - k * TILE;
      g.fillRect(rl + 10 + h1 * (roadW - 90), y, 40 + h1 * 30, 18 + h1 * 30);
    }
    // edge lines
    g.fillStyle = '#F4F8FB';
    g.fillRect(rl + 5, 0, 4, H); g.fillRect(rr - 9, 0, 4, H);
    // lane dashes
    const period = amb.dash + amb.gap;
    const off = dist % period;
    for (let i = 1; i < LANES; i++) {
      const x = rl + laneW * i - 3;
      for (let y = off - period; y < H; y += period) g.fillRect(x, y, 6, amb.dash);
    }
  }

  // ---------------------------------------------------------------- render: entities
  function drawVehicle(g, e) {
    const w = e.w, h = e.h, x = e.x, top = e.y;
    g.save();
    if (e.rot) { g.translate(x, top + h / 2); g.rotate(e.rot); g.translate(-x, -(top + h / 2)); }
    g.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(g, x - w / 2 + 5, top + 7, w, h, 10); g.fill();

    if (e.id === 'tracteur') {
      g.fillStyle = '#111';
      g.fillRect(x - w / 2 - 4, top + h * 0.55, 16, h * 0.36); g.fillRect(x + w / 2 - 12, top + h * 0.55, 16, h * 0.36);
      g.fillRect(x - w / 2 + 4, top + 6, 10, 22); g.fillRect(x + w / 2 - 14, top + 6, 10, 22);
      g.fillStyle = '#2E8B3A';
      roundRect(g, x - w * 0.28, top, w * 0.56, h * 0.55, 6); g.fill();
      roundRect(g, x - w * 0.42, top + h * 0.5, w * 0.84, h * 0.46, 6); g.fill();
      g.fillStyle = '#F4D03F';
      g.fillRect(x - w / 2 + 1, top + h * 0.68, 6, 10); g.fillRect(x + w / 2 - 7, top + h * 0.68, 6, 10);
      g.fillStyle = '#BFE3FF';
      roundRect(g, x - w * 0.3, top + h * 0.56, w * 0.6, h * 0.3, 4); g.fill();
      g.fillStyle = '#245F2C';
      g.fillRect(x - w * 0.2, top + h * 0.58, w * 0.4, h * 0.22);
      g.fillStyle = Math.sin(T * 12) > 0 ? '#FF9F1C' : '#B86A00';
      g.beginPath(); g.arc(x, top + h * 0.68, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#333';
      g.fillRect(x - 3, top + 8, 6, 10);                       // exhaust
    } else if (e.id === 'camping_car') {
      g.fillStyle = '#111';
      g.fillRect(x - w / 2 - 3, top + 22, 6, 24); g.fillRect(x + w / 2 - 3, top + 22, 6, 24);
      g.fillRect(x - w / 2 - 3, top + h - 54, 6, 26); g.fillRect(x + w / 2 - 3, top + h - 54, 6, 26);
      g.fillStyle = '#F4F1EA';
      roundRect(g, x - w / 2, top, w, h, 12); g.fill();
      g.fillStyle = '#C8A26B';
      g.fillRect(x - w / 2, top + 50, 6, h - 70); g.fillRect(x + w / 2 - 6, top + 50, 6, h - 70);
      g.fillStyle = '#1E3A5F';
      roundRect(g, x - w * 0.38, top + 8, w * 0.76, 18, 5); g.fill();
      g.fillStyle = '#DCD6CA';
      g.fillRect(x - 14, top + 60, 28, 22); g.fillRect(x - 10, top + 112, 20, 20);
      g.strokeStyle = '#8A8478'; g.lineWidth = 2;
      g.strokeRect(x - 20, top + h - 18, 40, 12);             // bike rack
      g.fillStyle = '#E74C3C';
      g.fillRect(x - w / 2 + 4, top + h - 6, 10, 4); g.fillRect(x + w / 2 - 14, top + h - 6, 10, 4);
    } else {
      // cars and SUVs
      const suv = e.id === 'suv_paris';
      g.fillStyle = '#111';
      g.fillRect(x - w / 2 - 3, top + h * 0.14, 6, h * 0.18); g.fillRect(x + w / 2 - 3, top + h * 0.14, 6, h * 0.18);
      g.fillRect(x - w / 2 - 3, top + h * 0.68, 6, h * 0.18); g.fillRect(x + w / 2 - 3, top + h * 0.68, 6, h * 0.18);
      g.fillStyle = e.color;
      roundRect(g, x - w / 2, top, w, h, w * (suv ? 0.18 : 0.3)); g.fill();
      g.fillStyle = '#1E3A5F';
      roundRect(g, x - w * 0.36, top + h * 0.2, w * 0.72, h * 0.16, 4); g.fill();
      g.fillStyle = e.roof;
      roundRect(g, x - w * 0.36, top + h * 0.38, w * 0.72, h * (suv ? 0.38 : 0.3), 6); g.fill();
      if (suv) {
        g.fillStyle = '#9AA3AE';
        g.fillRect(x - w * 0.3, top + h * 0.4, 3, h * 0.34); g.fillRect(x + w * 0.3 - 3, top + h * 0.4, 3, h * 0.34);
      }
      g.fillStyle = '#1E3A5F';
      g.fillRect(x - w * 0.3, top + h * (suv ? 0.78 : 0.7), w * 0.6, h * 0.08);
      g.fillStyle = '#FFF6D5';
      g.fillRect(x - w / 2 + 4, top + 2, 9, 5); g.fillRect(x + w / 2 - 13, top + 2, 9, 5);
      g.fillStyle = '#E74C3C';
      g.fillRect(x - w / 2 + 3, top + h - 6, 10, 4); g.fillRect(x + w / 2 - 13, top + h - 6, 10, 4);
      if (suv) { g.fillStyle = '#F4F8FB'; g.fillRect(x - 9, top + h - 5, 18, 4); }
    }
    g.restore();
  }

  function drawBolt(g, x, y, s, color) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x + 2 * s, y - 10 * s); g.lineTo(x - 6 * s, y + 1 * s); g.lineTo(x - 0.5 * s, y + 1 * s);
    g.lineTo(x - 2 * s, y + 10 * s); g.lineTo(x + 6 * s, y - 1 * s); g.lineTo(x + 0.5 * s, y - 1 * s);
    g.closePath(); g.fill();
  }

  /** Flat illustration of a pickup, centred on (0,0), fits a ~26 px radius at scale 1. */
  function drawIcon(g, id, kind) {
    switch (id) {
      case 'brioche': {
        // braided Vendée brioche: 3 golden strands, glaze shine, sugar grains
        g.fillStyle = '#8E5521'; g.beginPath(); g.ellipse(0, 4, 25, 15, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#D98E36';
        for (let i = -1; i <= 1; i++) { g.beginPath(); g.ellipse(i * 13, 0, 10, 13, i * 0.35, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#F2B65E';
        for (let i = -1; i <= 1; i++) { g.beginPath(); g.ellipse(i * 13 - 2, -4, 5, 6, i * 0.35, 0, Math.PI * 2); g.fill(); }
        g.strokeStyle = '#8E5521'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(-7, -10); g.lineTo(-5, 10); g.moveTo(6, -10); g.lineTo(7, 10); g.stroke();
        g.fillStyle = '#FFF6DE';
        for (let i = 0; i < 7; i++) g.fillRect(-17 + i * 5.5, -8 + (i % 2) * 8, 2.4, 2.4);
        break;
      }
      case 'prefou': {
        // garlic bread stick + a garlic bulb
        g.save(); g.rotate(-0.45);
        g.fillStyle = '#A8682A'; roundRect(g, -27, -9, 54, 18, 9); g.fill();
        g.fillStyle = '#E9B96E'; roundRect(g, -24, -6, 48, 9, 5); g.fill();
        g.fillStyle = '#3E8A44';
        g.fillRect(-14, -3, 3, 3); g.fillRect(-2, -5, 3, 3); g.fillRect(10, -3, 3, 3);
        g.fillStyle = '#FFF3C4'; g.fillRect(-20, 0, 30, 3);
        g.restore();
        g.fillStyle = '#F7F1E6'; g.strokeStyle = '#C9B9A0'; g.lineWidth = 1.5;
        g.beginPath(); g.ellipse(12, 12, 10, 9, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(12, 4); g.lineTo(12, 20); g.moveTo(6, 6); g.quadraticCurveTo(9, 13, 6, 19); g.stroke();
        g.fillStyle = '#C9B9A0'; g.fillRect(11, 0, 3, 4);
        break;
      }
      case 'mogettes': {
        // bowl of white beans, seen from the side, with steam
        g.fillStyle = '#F4EBD8'; g.beginPath(); g.ellipse(0, -4, 24, 8, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#FFFFFF'; g.strokeStyle = '#CFC3A8'; g.lineWidth = 1;
        for (let i = 0; i < 7; i++) {
          const bx = -16 + i * 5.4, by = -5 + ((i * 7) % 3) - 1;
          g.beginPath(); g.ellipse(bx, by, 4.2, 2.8, i * 0.6, 0, Math.PI * 2); g.fill(); g.stroke();
        }
        g.fillStyle = '#2F6FB0';
        g.beginPath(); g.moveTo(-25, -3); g.quadraticCurveTo(-23, 20, 0, 20); g.quadraticCurveTo(23, 20, 25, -3); g.closePath(); g.fill();
        g.fillStyle = '#F4F8FB';
        g.fillRect(-20, 4, 40, 3);
        g.fillStyle = '#1F4F82'; roundRect(g, -9, 18, 18, 4, 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2;
        g.beginPath();
        g.moveTo(-6, -14); g.quadraticCurveTo(-10, -19, -6, -24);
        g.moveTo(5, -14); g.quadraticCurveTo(1, -19, 5, -25);
        g.stroke();
        break;
      }
      case 'trouspinette': {
        // home-made liqueur bottle: dark glass, red label, cork
        g.save(); g.rotate(0.18);
        g.fillStyle = '#3A1248'; roundRect(g, -12, -8, 24, 32, 7); g.fill();
        g.fillRect(-5, -22, 10, 16);
        g.fillStyle = '#A0784C'; g.fillRect(-5, -28, 10, 7);
        g.fillStyle = '#C0392B'; roundRect(g, -10, 2, 20, 14, 3); g.fill();
        g.fillStyle = '#F4D03F'; g.fillRect(-7, 6, 14, 2); g.fillRect(-5, 10, 10, 2);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-9, -6, 3, 24);
        g.restore();
        break;
      }
      default:
        if (kind === 'battery') {
          // EV charging post (borne de Trémentines)
          g.fillStyle = '#F4F8FB'; roundRect(g, -13, -24, 26, 46, 7); g.fill();
          g.fillStyle = '#217346'; g.fillRect(-13, 14, 26, 8);
          g.fillStyle = '#0B1020'; roundRect(g, -9, -18, 18, 22, 4); g.fill();
          drawBolt(g, 0, -7, 0.85, '#7CFFB2');
          g.strokeStyle = '#0B1020'; g.lineWidth = 3.5;
          g.beginPath(); g.moveTo(13, 4); g.quadraticCurveTo(28, 10, 20, 22); g.stroke();
          g.fillStyle = '#0B1020'; roundRect(g, 15, 20, 10, 7, 2); g.fill();
        } else {
          g.fillStyle = '#F4D03F'; g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.fill();
        }
    }
  }

  const labelW = new Map();
  function pillLabel(g, text, x, y, bg, fg) {
    g.font = 'bold 19px Arial';
    let w = labelW.get(text);
    if (w == null) { w = g.measureText(text).width + 18; labelW.set(text, w); }
    g.fillStyle = bg;
    roundRect(g, x - w / 2, y - 13, w, 26, 13); g.fill();
    g.fillStyle = fg;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, x, y + 1);
    g.textBaseline = 'alphabetic';
  }

  let GA = 1;                    // base alpha (double-vision ghost pass draws everything at GA < 1)
  function drawPickup(g, e) {
    const x = e.x, y = e.y + e.h / 2;
    const col = GLOW[e.kind] ?? '#F4D03F';
    if (e.kind === 'bump') {
      const w = e.w, top = e.y;
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - w / 2, top + 5, w, e.h);
      g.fillStyle = '#F4D03F'; roundRect(g, x - w / 2, top, w, e.h, 8); g.fill();
      g.fillStyle = '#111';
      for (let i = 0; i < 5; i++) {
        const sx = x - w / 2 + 6 + i * (w - 12) / 5;
        g.beginPath(); g.moveTo(sx, top + e.h); g.lineTo(sx + 10, top); g.lineTo(sx + 20, top); g.lineTo(sx + 10, top + e.h); g.closePath(); g.fill();
      }
      if (e.ev.short) pillLabel(g, e.ev.short, x, top + e.h + 16, col, '#fff');
      return;
    }
    const s = 1 + Math.sin(T * 5 + e.seed * 6) * 0.05;
    // pulsing halo + solid disc + coloured ring
    g.fillStyle = col;
    g.globalAlpha = GA * (0.22 + 0.14 * Math.sin(T * 7));
    g.beginPath(); g.arc(x, y, 44 * s, 0, Math.PI * 2); g.fill();
    g.globalAlpha = GA * 0.9;
    g.fillStyle = '#0B1020';
    g.beginPath(); g.arc(x, y, 33, 0, Math.PI * 2); g.fill();
    g.globalAlpha = GA;
    g.strokeStyle = col; g.lineWidth = 4;
    g.beginPath(); g.arc(x, y, 33, 0, Math.PI * 2); g.stroke();
    g.save();
    g.translate(x, y);
    g.scale(s * 0.95, s * 0.95);
    drawIcon(g, e.id, e.kind);
    g.restore();
    // name tag under the disc
    pillLabel(g, e.ev.short ?? e.ev.label, x, y + 48, col, e.kind === 'malus' ? '#fff' : '#0B1020');
  }

  function drawZone(g, e) {
    const lx = rl + laneW * e.lane;
    if (e.kind === 'flood') {
      g.fillStyle = '#2F78A8';
      roundRect(g, lx + 2, e.y, laneW - 4, e.h, 22); g.fill();
      g.fillStyle = '#4C97C8';
      roundRect(g, lx + 10, e.y + 10, laneW - 20, e.h - 20, 16); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2;
      g.beginPath();
      for (let yy = e.y + 30; yy < e.y + e.h - 20; yy += 46) {
        if (yy < -40 || yy > app.H + 40) continue;
        const o = Math.sin(T * 4 + yy * 0.05) * 8;
        g.moveTo(lx + 18 + o, yy); g.quadraticCurveTo(lx + laneW / 2 + o, yy - 8, lx + laneW - 18 + o, yy);
      }
      g.stroke();
      return;
    }
    // narrowing (roundabout): chevrons at the entrance, grass island, big round island
    const bottom = e.y + e.h;
    g.fillStyle = '#7DA453';
    roundRect(g, lx + 4, e.y, laneW - 8, e.h - 90, 20); g.fill();
    g.strokeStyle = '#F4F8FB'; g.lineWidth = 4;
    roundRect(g, lx + 4, e.y, laneW - 8, e.h - 90, 20); g.stroke();
    // chevron hatch
    g.fillStyle = '#F4F8FB'; g.fillRect(lx + 4, bottom - 90, laneW - 8, 86);
    g.fillStyle = '#E74C3C';
    for (let i = 0; i < 3; i++) {
      const cy = bottom - 80 + i * 28;
      g.beginPath();
      g.moveTo(lx + 10, cy + 14); g.lineTo(lx + laneW / 2, cy); g.lineTo(lx + laneW - 10, cy + 14);
      g.lineTo(lx + laneW - 10, cy + 24); g.lineTo(lx + laneW / 2, cy + 10); g.lineTo(lx + 10, cy + 24);
      g.closePath(); g.fill();
    }
    // round island centred on the outer road edge
    const outerX = e.lane === 0 ? rl : rr;
    const cy = e.y + (e.h - 90) * 0.5;
    if (cy > -laneW * 1.2 && cy < app.H + laneW * 1.2) {
      g.fillStyle = '#F4F8FB';
      g.beginPath(); g.arc(outerX, cy, laneW * 1.0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#5E8C3A';
      g.beginPath(); g.arc(outerX, cy, laneW * 0.9, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#E74C3C';
      for (let i = 0; i < 8; i++) { const a = i * 0.785; g.fillRect(outerX + Math.cos(a) * laneW * 0.6 - 3, cy + Math.sin(a) * laneW * 0.6 - 3, 6, 6); }
      treeTop(g, outerX + (e.lane === 0 ? 20 : -20), cy, 22, '#2F6B35', '#4A9A4F');
    }
  }

  function drawBarrier(g, e) {
    const top = e.y, h = e.h;
    // orange télépéage approach marking
    const ox = rl + laneW * e.open;
    g.globalAlpha = 0.45;
    g.fillStyle = '#FF9F1C';
    g.fillRect(ox + 8, top + h, laneW - 16, 320);
    g.globalAlpha = 1;
    // concrete islands + booths
    for (let i = 0; i <= LANES; i++) {
      const bx = rl + laneW * i;
      g.fillStyle = '#C9CED6';
      roundRect(g, bx - 9, top - 50, 18, h + 100, 8); g.fill();
      g.fillStyle = '#F4F8FB';
      g.fillRect(bx - 7, top - 20, 14, 30);
      g.fillStyle = '#E74C3C';
      g.fillRect(bx - 7, top - 50, 14, 6);
    }
    for (let l = 0; l < LANES; l++) {
      const lx = rl + laneW * l;
      if (l === e.open) {
        // open télépéage lane: raised arm, green light, orange "t" badge
        g.fillStyle = '#2ECC71';
        g.beginPath(); g.arc(lx + 18, top + h / 2, 6, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#FF9F1C';
        roundRect(g, lx + laneW / 2 - 20, top + h + 40, 40, 40, 8); g.fill();
        g.fillStyle = '#fff';
        g.font = 'bold 30px Arial';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('t', lx + laneW / 2, top + h + 61);
        g.fillStyle = '#F4F8FB';
        g.fillRect(lx + 6, top + h / 2 - 18, 6, 22);
      } else if (e.broken & (1 << l)) {
        g.fillStyle = '#E74C3C';
        g.save(); g.translate(lx + 14, top + h / 2); g.rotate(0.9); g.fillRect(0, -3, 40, 6); g.restore();
      } else {
        // closed: striped barrier arm + red light
        for (let i = 0; i < 6; i++) {
          g.fillStyle = i % 2 ? '#F4F8FB' : '#E74C3C';
          g.fillRect(lx + 8 + i * ((laneW - 16) / 6), top + h / 2 - 5, (laneW - 16) / 6 + 0.5, 10);
        }
        g.fillStyle = Math.sin(T * 10) > 0 ? '#E74C3C' : '#7A1E15';
        g.beginPath(); g.arc(lx + 18, top + h / 2 - 16, 6, 0, Math.PI * 2); g.fill();
      }
    }
  }

  function drawGull(g, x, y, s, flap) {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    const wy = Math.sin(flap) * 10;
    g.fillStyle = '#C9D3DD';
    g.beginPath(); g.moveTo(-4, 0); g.quadraticCurveTo(-22, -6 + wy, -38, 4 + wy); g.lineTo(-6, 8); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(4, 0); g.quadraticCurveTo(22, -6 + wy, 38, 4 + wy); g.lineTo(6, 8); g.closePath(); g.fill();
    g.fillStyle = '#F4F8FB';
    g.beginPath(); g.ellipse(0, 2, 8, 16, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#F4A300';
    g.beginPath(); g.moveTo(-3, 16); g.lineTo(0, 24); g.lineTo(3, 16); g.closePath(); g.fill();
    g.fillStyle = '#111';
    g.fillRect(-4, 10, 2, 2); g.fillRect(2, 10, 2, 2);
    g.restore();
  }

  function drawDiver(g, e) {
    const k = clamp(e.t / e.dive, 0, 1);
    if (!e.resolved) {
      // telegraph: growing shadow + blinking target on the lane at car height
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.globalAlpha = 0.4 + 0.5 * k;
      g.beginPath(); g.ellipse(e.x, carY - 10, 14 + 30 * k, 8 + 16 * k, 0, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      if (Math.sin(T * 18) > -0.2) {
        g.strokeStyle = '#E74C3C'; g.lineWidth = 3;
        g.beginPath(); g.arc(e.x, carY - 10, 36, 0, Math.PI * 2); g.stroke();
      }
      const ease = k * k;
      const gx = e.x + 140 * (1 - ease) * Math.cos(T * 2);
      const gy = carY - 10 - 560 * (1 - ease);
      drawGull(g, gx, gy, 0.8 + 0.6 * ease, T * 14);
    } else {
      const f = e.t - e.dive;
      drawGull(g, e.x - 220 * f, carY - 20 - 700 * f, 1.4 - f * 0.5, T * 20);
    }
  }

  function drawWarnings(g) {
    // blinking warning at the top of the lane for hazards still off screen
    const blink = Math.sin(T * 12) > -0.3;
    if (!blink) return;
    for (const e of ents) {
      if (!e.active) continue;
      if (e.kind !== 'narrowing' && e.kind !== 'flood' && e.kind !== 'barrier') continue;
      const b = e.y + e.h;
      if (b > HUD_H + 40 || b < -900) continue;
      const x = e.kind === 'barrier' ? laneX(e.open) : laneX(e.lane);
      const y = HUD_H + 124 + Math.sin(T * 6) * 3;    // below the message channel
      const col = e.kind === 'flood' ? '#4C97C8' : e.kind === 'barrier' ? '#FF9F1C' : '#F4D03F';
      g.fillStyle = col;
      g.strokeStyle = '#111'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, y - 24); g.lineTo(x + 26, y + 20); g.lineTo(x - 26, y + 20); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#111'; g.strokeStyle = '#111';
      if (e.kind === 'barrier') {
        // arrow pointing down into the open (télépéage) lane
        g.fillRect(x - 3, y - 10, 6, 14);
        g.beginPath(); g.moveTo(x - 9, y + 3); g.lineTo(x + 9, y + 3); g.lineTo(x, y + 14); g.closePath(); g.fill();
      } else if (e.kind === 'flood') {
        // waves
        g.lineWidth = 2.5;
        g.beginPath();
        for (let k = 0; k < 2; k++) {
          const wy = y + 1 + k * 8;
          g.moveTo(x - 12, wy); g.quadraticCurveTo(x - 6, wy - 5, x, wy); g.quadraticCurveTo(x + 6, wy + 5, x + 12, wy);
        }
        g.stroke();
      } else {
        // roundabout: circular arrow
        g.lineWidth = 3;
        g.beginPath(); g.arc(x, y + 6, 8, -0.4, Math.PI * 1.5); g.stroke();
        g.beginPath(); g.moveTo(x + 2, y - 7); g.lineTo(x + 9, y - 2); g.lineTo(x + 1, y + 1); g.closePath(); g.fill();
      }
      // chevrons pointing away from the blocked lane
      if (e.kind !== 'barrier') {
        const dir = e.lane === 0 ? 1 : e.lane === LANES - 1 ? -1 : (carX < x ? -1 : 1);
        g.fillStyle = col;
        for (let k = 0; k < 2; k++) {
          const cx = x + dir * (36 + k * 14);
          g.beginPath(); g.moveTo(cx, y - 8); g.lineTo(cx + dir * 9, y); g.lineTo(cx, y + 8); g.lineTo(cx + dir * 3, y); g.closePath(); g.fill();
        }
      }
    }
  }

  // ---------------------------------------------------------------- render: HUD & overlays
  function drawHeart(g, x, y, r, full) {
    g.beginPath();
    g.moveTo(x, y + r * 0.9);
    g.bezierCurveTo(x - r * 1.4, y - r * 0.1, x - r * 0.7, y - r * 1.2, x, y - r * 0.4);
    g.bezierCurveTo(x + r * 0.7, y - r * 1.2, x + r * 1.4, y - r * 0.1, x, y + r * 0.9);
    g.closePath();
    if (full) { g.fillStyle = '#E74C3C'; g.fill(); }
    else { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.stroke(); }
  }
  function drawWrench(g, x, y) {
    g.save();
    g.translate(x, y); g.rotate(-0.7);
    g.fillStyle = '#8E99A8';
    g.fillRect(-2.5, -2, 5, 14);
    g.beginPath(); g.arc(0, -5, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(11,16,32,1)';
    g.fillRect(-2, -12, 4, 7);
    g.restore();
  }

  function drawHud(g) {
    g.fillStyle = 'rgba(11,16,32,0.74)';
    g.fillRect(0, 0, W, HUD_H);
    g.fillStyle = 'rgba(0,81,255,0.8)';
    g.fillRect(0, HUD_H - 3, W, 3);

    // score
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.font = 'bold 16px Arial';
    g.fillText(LBL.score, 16, 22);
    g.fillStyle = '#fff';
    g.font = '28px "Arial Black", Arial';
    g.fillText(String(Math.max(0, Math.round(score))), 16, 52, 150);

    // timer pill
    const rem = Math.max(0, Math.ceil(dur - elapsed));
    const low = mode === 'play' && rem <= 5;
    g.fillStyle = low ? '#E74C3C' : 'rgba(255,255,255,0.12)';
    roundRect(g, 214, 10, 112, 42, 21); g.fill();
    g.fillStyle = '#fff';
    g.font = '26px "Arial Black", Arial';
    g.textAlign = 'center';
    g.fillText(`${rem}s`, 270, 42);

    // carrosserie (hearts / wrenches)
    g.textAlign = 'right';
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.font = 'bold 16px Arial';
    // kept left of x≈455: the #mute button (CSS px, top-right) covers ~x>470 on phones
    g.fillText(LBL.lives, 452, 22);
    for (let i = 0; i < maxHealth; i++) {
      const hx = 442 - (maxHealth - 1 - i) * 28, hy = 40;
      const full = i < health;
      const pk = i === lostHeart && heartPulse > 0 ? heartPulse / 0.5 : 0;   // the heart just lost pops + shakes
      if (pk > 0) {
        g.save();
        g.translate(hx + Math.sin(RTm * 60) * 4 * pk, hy); g.scale(1 + 0.6 * pk, 1 + 0.6 * pk); g.translate(-hx, -hy);
        drawHeart(g, hx, hy, 10, pk > 0.5);
        g.restore();
      } else drawHeart(g, hx, hy, 10, full);
      if (!full && pk <= 0.5) drawWrench(g, hx, hy - 2);
    }

    drawEtech(g);

    // trouspinette: tipsy indicator (controls are NOT inverted)
    if (drunkT > 0) {
      const wob = Math.sin(T * 7) * 0.1;
      g.save();
      g.translate(166, 34); g.rotate(wob);
      g.fillStyle = '#8E44AD';
      roundRect(g, -38, -15, 76, 30, 15); g.fill();
      g.fillStyle = '#fff';
      g.font = 'bold 18px Arial';
      g.textAlign = 'center';
      g.fillText(`${RT.hudDrunk} ${Math.ceil(drunkT)}`, 0, 6, 70);
      g.restore();
    }
  }

  // ---------------------------------------------------------------- render: E-Tech energy-flow widget
  /** Dashed flow along a segment, dots running from (x0,y0) to (x1,y1) + arrow head at the end. */
  function flowLine(g, x0, y0, x1, y1, color, active) {
    g.strokeStyle = active ? color : FLOW.idle;
    g.globalAlpha = active ? 0.4 : 1;
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.globalAlpha = 1;
    if (!active) return;
    const len = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
    g.fillStyle = color;
    for (let i = 0; i < 3; i++) {
      const f = ((RTm * 70) / len + i / 3) % 1;
      g.beginPath(); g.arc(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 4, 0, Math.PI * 2); g.fill();
    }
    g.beginPath();
    g.moveTo(x1 + Math.cos(a) * 4, y1 + Math.sin(a) * 4);
    g.lineTo(x1 + Math.cos(a + 2.5) * 11, y1 + Math.sin(a + 2.5) * 11);
    g.lineTo(x1 + Math.cos(a - 2.5) * 11, y1 + Math.sin(a - 2.5) * 11);
    g.closePath(); g.fill();
  }
  function drawEtech(g) {
    const state = sportT > 0 ? 'electric' : regenT > 0 ? 'regen' : 'engine';
    const moving = scroll > 20 || mode === 'lesson';
    const full = battery >= 100 && sportT <= 0;
    const col = FLOW[state];
    // panel
    g.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(g, 6, 58, W - 12, 86, 14); g.fill();
    g.strokeStyle = col; g.globalAlpha = 0.5; g.lineWidth = 2;
    roundRect(g, 6, 58, W - 12, 86, 14); g.stroke();
    g.globalAlpha = 1;

    // schematic: engine (top left), battery (bottom left) <-> e-motor <-> wheels (right)
    const E = [40, 80], B = [40, 122], M = [118, 122], Wh = [200, 101];
    const engOn = state !== 'electric';
    flowLine(g, E[0] + 22, E[1] + 2, Wh[0] - 20, Wh[1] - 4, FLOW.engine, moving && engOn);
    if (state === 'regen') {
      flowLine(g, Wh[0] - 16, Wh[1] + 8, M[0] + 17, M[1] - 5, FLOW.regen, moving);
      flowLine(g, M[0] - 16, M[1], B[0] + 24, B[1], FLOW.regen, moving);
    } else {
      const ok = state === 'electric' && moving;
      flowLine(g, B[0] + 24, B[1], M[0] - 16, M[1], FLOW.electric, ok);
      flowLine(g, M[0] + 17, M[1] - 5, Wh[0] - 16, Wh[1] + 8, FLOW.electric, ok);
    }
    // engine icon (greyed + OFF in 100 % electric)
    const ec = engOn ? FLOW.engine : '#4A505C';
    g.fillStyle = ec;
    roundRect(g, E[0] - 17, E[1] - 8, 34, 20, 4); g.fill();
    g.fillRect(E[0] - 13, E[1] - 15, 7, 8); g.fillRect(E[0] - 3, E[1] - 15, 7, 8); g.fillRect(E[0] + 7, E[1] - 15, 7, 8);
    g.fillStyle = '#0B1020';
    g.fillRect(E[0] - 11, E[1] - 2, 22, 3); g.fillRect(E[0] - 11, E[1] + 4, 22, 3);
    if (!engOn) {
      g.strokeStyle = '#E74C3C'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(E[0] - 20, E[1] + 14); g.lineTo(E[0] + 20, E[1] - 18); g.stroke();
      g.fillStyle = '#FF8A7A'; g.font = 'bold 12px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(ET.engineOff ?? '', E[0], E[1] + 22);
    }
    // battery icon
    g.strokeStyle = '#C9D3E6'; g.lineWidth = 2;
    roundRect(g, B[0] - 18, B[1] - 10, 34, 20, 4); g.stroke();
    g.fillStyle = '#C9D3E6'; g.fillRect(B[0] + 16, B[1] - 4, 4, 8);
    const bw = 30 * battery / 100;
    if (bw > 1) { g.fillStyle = state === 'electric' ? FLOW.electric : '#2ECC71'; g.fillRect(B[0] - 16, B[1] - 8, bw, 16); }
    // electric motor icon
    const mc = state === 'engine' ? 'rgba(255,255,255,0.45)' : col;
    g.fillStyle = '#0B1020';
    g.beginPath(); g.arc(M[0], M[1], 14, 0, Math.PI * 2); g.fill();
    g.strokeStyle = mc; g.lineWidth = 3;
    g.beginPath(); g.arc(M[0], M[1], 14, 0, Math.PI * 2); g.stroke();
    drawBolt(g, M[0], M[1], 0.8, mc);
    // wheel icon (turns with the road)
    g.fillStyle = '#0A0A0C';
    g.beginPath(); g.arc(Wh[0], Wh[1], 18, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#C9D3E6'; g.lineWidth = 2;
    g.beginPath(); g.arc(Wh[0], Wh[1], 18, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#3A3F48';
    g.beginPath(); g.arc(Wh[0], Wh[1], 10, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#C9D3E6'; g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = dist / 18 + i * 1.2566;
      g.moveTo(Wh[0], Wh[1]); g.lineTo(Wh[0] + Math.cos(a) * 10, Wh[1] + Math.sin(a) * 10);
    }
    g.stroke();

    // state line + battery gauge
    const tx = 240;
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = 'bold 20px Arial';
    let label = state === 'electric' ? ET.stateElectric : state === 'regen' ? ET.stateRegen : ET.stateEngine;
    let lc = col;
    if (full && state === 'engine') { label = ET.stateFull; lc = Math.sin(T * 8) > 0 ? '#F4D03F' : '#FFFFFF'; }
    if (state === 'electric') g.globalAlpha = 0.75 + 0.25 * Math.sin(RTm * 12);
    g.fillStyle = lc;
    g.fillText(label ?? '', tx, 82, 456 - tx);   // stays left of the #mute button (top-right on phones)
    g.globalAlpha = 1;
    const gx = tx, gy = 102, gw = W - tx - 14, gh = 32;
    g.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(g, gx, gy, gw, gh, 12); g.fill();
    const fillW = Math.max(0, (gw - 4) * battery / 100);
    if (fillW > 2) {
      g.fillStyle = state === 'electric' ? FLOW.electric : full ? (Math.sin(T * 10) > 0 ? '#F4D03F' : '#0051FF') : battery > 60 ? '#2ECC71' : '#217346';
      roundRect(g, gx + 2, gy + 2, fillW, gh - 4, 10); g.fill();
    }
    g.textAlign = 'center';
    g.font = 'bold 16px Arial';
    const btxt = `${ET.batteryLabel ?? ''} ${Math.floor(battery)} %`;
    g.lineWidth = 4; g.strokeStyle = 'rgba(11,16,32,0.85)';
    g.strokeText(btxt, gx + gw / 2, gy + gh / 2 + 1, gw - 12);
    g.fillStyle = '#fff';
    g.fillText(btxt, gx + gw / 2, gy + gh / 2 + 1, gw - 12);
    g.textBaseline = 'alphabetic';
  }

  /** Blue energy ribbon left behind the car in 100 % electric. */
  function drawTrail(g) {
    g.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      g.strokeStyle = pass ? '#D6F2FF' : FLOW.electric;
      for (let k = 0; k < TRAIL_N - 1; k++) {
        const a = trail[(trailIdx - 1 - k + TRAIL_N * 2) % TRAIL_N];
        const b = trail[(trailIdx - 2 - k + TRAIL_N * 2) % TRAIL_N];
        if (a.life <= 0 || b.life <= 0) break;
        const f = b.life / 0.5;
        g.globalAlpha = (pass ? 0.8 : 0.4) * f;
        g.lineWidth = (pass ? 5 : 20) * f + 1;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      }
    }
    g.globalAlpha = 1;
    g.lineCap = 'butt';
  }

  // ---------------------------------------------------------------- render: guided lesson cards
  const wrapCache = new Map();
  function wrap(g, text, maxW) {
    const key = `${g.font}|${maxW}|${text}`;
    let r = wrapCache.get(key);
    if (r) return r;
    r = [];
    let line = '';
    for (const w of String(text).split(' ')) {
      const t = line ? `${line} ${w}` : w;
      if (line && g.measureText(t).width > maxW) { r.push(line); line = w; } else line = t;
    }
    if (line) r.push(line);
    wrapCache.set(key, r);
    return r;
  }
  function lessonSpot(id) {
    const H = app.H;
    if (id === 'right') return { x: W / 2, y: HUD_H, w: W / 2, h: H - HUD_H };
    if (id === 'left') return { x: 0, y: HUD_H, w: W / 2, h: H - HUD_H };
    if (id === 'regenInfo' || id === 'etechInfo') return { x: 4, y: 54, w: W - 8, h: HUD_H - 54 };
    if (id === 'etech') return { x: W / 2 - 162, y: H - 86, w: 324, h: 82 };
    return null;
  }
  /** Big rounded card: title (gold) / text (big white) / sub (grey) / "tap to continue". cy = centre. */
  function drawCard(g, st, cy, k, tap) {
    const w = 484;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 30px Arial';
    const tl = wrap(g, st.text ?? '', w - 48);
    g.font = 'bold 21px Arial';
    const sl = st.sub ? wrap(g, st.sub.replace('{s}', String(dur)), w - 56) : [];
    const h = 26 + (st.title ? 34 : 0) + tl.length * 38 + (sl.length ? 8 + sl.length * 28 : 0) + (tap ? 44 : 0) + 12;
    const top = cy - h / 2;
    g.save();
    g.translate(W / 2, cy); g.scale(k, k); g.translate(-W / 2, -cy);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(g, (W - w) / 2 + 4, top + 6, w, h, 22); g.fill();
    g.fillStyle = '#121A33';
    roundRect(g, (W - w) / 2, top, w, h, 22); g.fill();
    g.strokeStyle = '#F4D03F'; g.lineWidth = 4;
    roundRect(g, (W - w) / 2 + 2, top + 2, w - 4, h - 4, 20); g.stroke();
    let y = top + 26;
    if (st.title) {
      g.fillStyle = '#F4D03F'; g.font = 'bold 20px Arial';
      g.fillText(st.title.toUpperCase(), W / 2, y + 4, w - 40);
      y += 34;
    }
    g.fillStyle = '#fff'; g.font = 'bold 30px Arial';
    for (const l of tl) { g.fillText(l, W / 2, y + 12); y += 38; }
    if (sl.length) {
      y += 8;
      g.fillStyle = '#C9D3E6'; g.font = 'bold 21px Arial';
      for (const l of sl) { g.fillText(l, W / 2, y + 10); y += 28; }
    }
    if (tap) {
      g.globalAlpha = lesson.t >= 0.6 ? 0.6 + 0.4 * Math.sin(RTm * 5) : 0.25;
      g.fillStyle = '#7CFFB2'; g.font = 'bold 20px Arial';
      g.fillText(LT.tapToContinue ?? '', W / 2, y + 22, w - 40);
      g.globalAlpha = 1;
    }
    g.restore();
    g.textBaseline = 'alphabetic';
  }
  function drawLesson(g) {
    if (!lesson) return;
    const L = lesson, id = lessonId(), H = app.H;
    if (id === 'etechRun') return;
    const st = LT.steps?.[id] ?? {};
    const info = !!LESSON_INFO[id];
    const fade = L.wait > 0 ? clamp(L.wait / 0.4, 0, 1) : 1;
    const inK = clamp(L.t / 0.25, 0, 1);
    const spot = lessonSpot(id);
    g.save();
    // dim + spotlight on what matters now
    if (info || spot) {
      g.globalAlpha = (spot && !info ? 0.5 : 0.66) * fade * inK;
      g.fillStyle = '#05070F';
      g.beginPath(); g.rect(0, 0, W, H);
      if (spot) g.rect(spot.x, spot.y, spot.w, spot.h);
      g.fill('evenodd');
      if (spot) {
        g.globalAlpha = fade * inK * (0.7 + 0.3 * Math.sin(RTm * 6));
        g.strokeStyle = '#F4D03F'; g.lineWidth = 4;
        roundRect(g, spot.x + 2, spot.y + 2, spot.w - 4, spot.h - 4, 14); g.stroke();
      }
      g.globalAlpha = 1;
    }
    const k = easeOutBack(clamp(L.t / 0.35, 0, 1)) * fade;
    if (k > 0.01) {
      let cy;
      if (id === 'regenInfo' || id === 'etechInfo') cy = HUD_H + 150;
      else if (id === 'etech') cy = H - 420;               // above the car and the button
      else if (info) cy = H * 0.45;
      else cy = HUD_H + 70;                                   // task banner, just under the HUD
      drawCard(g, st, cy, k, info);
    }
    // animated hand on the side to tap
    if ((id === 'right' || id === 'left') && L.wait <= 0) {
      const ph = (RTm * 1.1) % 1;
      const wig = L.nudge > 0 ? Math.sin(RTm * 40) * 10 : 0;
      const hx = (id === 'right' ? W * 0.76 : W * 0.24) + wig, hy = carY - 40;
      g.globalAlpha = (1 - ph) * inK;
      g.strokeStyle = '#F4D03F'; g.lineWidth = 4;
      g.beginPath(); g.arc(hx, hy - 34, 14 + 40 * ph, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = inK;
      g.font = '64px Arial';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(LT.handIcon ?? '', hx, hy + 6 * Math.sin(RTm * 6.3));
      g.textBaseline = 'alphabetic';
    }
    // bouncing arrow toward the E-Tech button
    if (id === 'etech' && battery >= 100 && L.wait <= 0) {
      const ay = H - 98 + 6 * Math.sin(RTm * 7) + (L.nudge > 0 ? Math.sin(RTm * 40) * 8 : 0);   // between the car's rear and the button
      g.fillStyle = '#F4D03F';
      g.beginPath(); g.moveTo(W / 2 - 20, ay - 16); g.lineTo(W / 2 + 20, ay - 16); g.lineTo(W / 2, ay + 6); g.closePath(); g.fill();
    }
    g.restore();
  }

  /** The single message channel (road sign / info card / sport flash). */
  function drawMsg(g) {
    if (!msg || show) return;
    const inK = easeOutBack(clamp(msg.t / 0.35, 0, 1));
    const outK = clamp((msg.t - (msg.dur - 0.3)) / 0.3, 0, 1);
    const w = 476, x = (W - w) / 2;
    const h = msg.style === 'sign' ? 58 : msg.style === 'sport' ? 62 : msg.title ? (msg.sub ? 104 : 82) : 56;
    const y = MSG_Y - (h + 20) * (1 - inK) - (h + 20) * outK;
    g.save();
    g.globalAlpha = 1 - outK * 0.6;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (msg.style === 'sign') {
      const highway = ambId === 'highway';
      g.fillStyle = highway ? '#1F4FB4' : '#F4F8FB';
      roundRect(g, x, y, w, h, 8); g.fill();
      g.strokeStyle = highway ? '#F4F8FB' : '#111';
      g.lineWidth = 3;
      roundRect(g, x + 5, y + 5, w - 10, h - 10, 5); g.stroke();
      g.fillStyle = highway ? '#F4F8FB' : '#111';
      g.font = 'bold 22px Arial';
      g.fillText(msg.text, W / 2, y + h / 2 + 1, w - 30);
    } else if (msg.style === 'sport') {
      g.fillStyle = 'rgba(0,81,255,0.92)';
      roundRect(g, x, y, w, h, 16); g.fill();
      g.strokeStyle = '#F4D03F'; g.lineWidth = 3;
      roundRect(g, x + 2, y + 2, w - 4, h - 4, 14); g.stroke();
      g.fillStyle = '#fff';
      g.font = '32px "Arial Black", Arial';
      g.fillText(msg.text, W / 2, y + h / 2 + 2, w - 30);
    } else {
      g.fillStyle = 'rgba(11,16,32,0.9)';
      roundRect(g, x, y, w, h, 16); g.fill();
      g.fillStyle = msg.color ?? '#F4D03F';
      roundRect(g, x, y, 8, h, 4); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 2;
      roundRect(g, x + 1, y + 1, w - 2, h - 2, 15); g.stroke();
      if (msg.title) {
        g.fillStyle = msg.color ?? '#F4D03F';
        g.font = 'bold 19px Arial';
        g.fillText(msg.title.toUpperCase(), W / 2, y + 22, w - 40);
        g.fillStyle = '#fff';
        g.font = 'bold 23px Arial';
        g.fillText(msg.text, W / 2, y + 53, w - 36);
        if (msg.sub) {
          g.fillStyle = '#FFE9A8';
          g.font = 'italic bold 18px Arial';
          g.fillText(`« ${msg.sub} »`, W / 2, y + 83, w - 36);
        }
      } else {
        g.fillStyle = '#fff';
        g.font = 'bold 23px Arial';
        g.fillText(msg.text, W / 2, y + h / 2 + 1, w - 36);
      }
    }
    g.restore();
  }

  function drawCountdown(g) {
    if (cdT > 3.6 || mode === 'lesson') return;
    let txt, local;
    if (cdT < 0.9) { txt = UI.ready; local = cdT / 0.9; }
    else if (cdT < 3.0) { const i = Math.floor((cdT - 0.9) / 0.7); txt = String(3 - i); local = ((cdT - 0.9) % 0.7) / 0.7; }
    else { txt = UI.go; local = (cdT - 3.0) / 0.6; }
    const s = easeOutBack(clamp(local * 2.5, 0, 1));
    const alpha = cdT >= 3.0 ? 1 - clamp((local - 0.5) * 2, 0, 1) : 1;
    g.save();
    g.globalAlpha = alpha;
    g.translate(W / 2, app.H * 0.4);
    g.scale(s, s);
    g.font = '84px "Arial Black", Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 12;
    g.strokeStyle = '#0B1020';
    g.strokeText(txt, 0, 0);
    g.fillStyle = cdT >= 3.0 ? '#2ECC71' : '#F4D03F';
    g.fillText(txt, 0, 0);
    g.restore();
  }

  function drawArrival(g) {
    if (mode !== 'arrival') return;
    const k = easeOutBack(clamp(arrivalT / 0.5, 0, 1));
    g.save();
    g.translate(W / 2, app.H * 0.32);
    g.scale(k, k);
    // French town-entry sign: white panel, red border
    const w = 440, h = 120;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    roundRect(g, -w / 2 + 6, -h / 2 + 8, w, h, 14); g.fill();
    g.fillStyle = '#F4F8FB';
    roundRect(g, -w / 2, -h / 2, w, h, 14); g.fill();
    g.strokeStyle = '#E74C3C'; g.lineWidth = 10;
    roundRect(g, -w / 2 + 10, -h / 2 + 10, w - 20, h - 20, 8); g.stroke();
    g.fillStyle = '#0B1020';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '32px "Arial Black", Arial';
    g.fillText(arrivalText, 0, -8, w - 60);
    g.font = 'bold 20px Arial';
    g.fillText(`(${locDept})`, 0, 30);
    g.restore();
    // leg score under the sign
    if (arrivalT > 0.6 && score >= 1) {             // nothing to brag about at 0: no "+0 pts"
      const pk = clamp((arrivalT - 0.6) / 0.25, 0, 1);
      g.save();
      g.globalAlpha = pk;
      g.translate(W / 2, app.H * 0.32 + 100);
      g.scale(0.8 + 0.2 * easeOutBack(pk), 0.8 + 0.2 * easeOutBack(pk));
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '40px "Arial Black", Arial';
      const txt = (RT.arrivalScore ?? '+{n} pts').replace('{n}', String(arrivalShown));
      g.lineWidth = 8; g.strokeStyle = '#0B1020';
      g.strokeText(txt, 0, 0);
      g.fillStyle = '#F4D03F';
      g.fillText(txt, 0, 0);
      g.restore();
    }
    g.textBaseline = 'alphabetic';
  }

  // ---------------------------------------------------------------- render: first-pickup showcase
  function drawShowcase(g) {
    if (!show) return;
    const H = app.H;
    const ev = show.ev;
    const col = GLOW[ev.kind] ?? '#F4D03F';
    const inK = clamp(show.t / 0.25, 0, 1);
    const outK = show.out < 0 ? 0 : clamp(show.out / SHOW_OUT, 0, 1);
    const a = inK * (1 - outK);
    const cardK = easeOutBack(clamp((show.t - 0.1) / 0.35, 0, 1)) * (1 - outK);
    const cw = 440, ch = 410, cx = W / 2, top = Math.round(H * 0.43) - ch / 2;
    const iconY = top + 122;
    const fly = clamp((show.t - 0.05) / 0.4, 0, 1), flyE = fly * fly * (3 - 2 * fly);

    g.save();
    // dim the world, spotlight where the object was picked up
    const sr = 66 + 6 * Math.sin(RTm * 8);
    g.globalAlpha = 0.74 * a;
    g.fillStyle = '#05070F';
    g.beginPath(); g.rect(0, 0, W, H); g.arc(show.x, show.y, sr, 0, Math.PI * 2, true); g.fill('evenodd');
    g.globalAlpha = a * (1 - flyE);
    g.strokeStyle = col; g.lineWidth = 4;
    g.beginPath(); g.arc(show.x, show.y, sr, 0, Math.PI * 2); g.stroke();

    // card
    if (cardK > 0.01) {
      g.globalAlpha = 1;
      g.save();
      g.translate(cx, top + ch / 2);
      g.scale(cardK, cardK);
      g.translate(-cx, -(top + ch / 2));
      g.fillStyle = '#121A33';
      roundRect(g, cx - cw / 2, top, cw, ch, 24); g.fill();
      g.strokeStyle = col; g.lineWidth = 4;
      roundRect(g, cx - cw / 2 + 2, top + 2, cw - 4, ch - 4, 22); g.stroke();
      // rotating rays behind the object
      g.globalAlpha = 0.16;
      g.fillStyle = col;
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const an = RTm * 0.9 + i * Math.PI / 5;
        g.moveTo(cx, iconY);
        g.lineTo(cx + Math.cos(an - 0.13) * 150, iconY + Math.sin(an - 0.13) * 150);
        g.lineTo(cx + Math.cos(an + 0.13) * 150, iconY + Math.sin(an + 0.13) * 150);
        g.closePath();
      }
      g.fill();
      g.globalAlpha = 1;
      // "new!" ribbon
      pillLabel(g, RT.newItem, cx, top, col, ev.kind === 'malus' ? '#fff' : '#0B1020');
      // name / effect / funny line
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.font = '30px "Arial Black", Arial';
      g.fillText(ev.label, cx, top + 248, cw - 40);
      if (ev.effect) {
        g.font = 'bold 22px Arial';
        const ew = Math.min(cw - 40, g.measureText(ev.effect).width + 32);
        g.fillStyle = col;
        roundRect(g, cx - ew / 2, top + 274, ew, 36, 18); g.fill();
        g.fillStyle = ev.kind === 'malus' ? '#fff' : '#0B1020';
        g.fillText(ev.effect, cx, top + 293, ew - 20);
      }
      g.fillStyle = '#FFE9A8';
      g.font = 'italic bold 22px Arial';
      g.fillText(`« ${ev.toast} »`, cx, top + 344, cw - 36);
      if (show.t >= SHOW_SKIP && show.out < 0) {
        g.globalAlpha = 0.85 + 0.15 * Math.sin(RTm * 6);
        g.fillStyle = '#7CFFB2';
        g.font = 'bold 20px Arial';
        g.fillText(RT.tapToContinue, cx, top + 386, cw - 40);
        g.globalAlpha = 1;
      }
      g.textBaseline = 'alphabetic';
      g.restore();
    }

    // the object itself flies from the road into the card and grows
    const ix = show.x + (cx - show.x) * flyE, iy = show.y + (iconY - show.y) * flyE;
    const is = (1 + 1.6 * flyE) * (outK > 0 ? cardK : 1);
    if (is > 0.02) {
      g.globalAlpha = 1;
      g.fillStyle = col;
      g.globalAlpha = 0.3 * a;
      g.beginPath(); g.arc(ix, iy, 46 * is, 0, Math.PI * 2); g.fill();
      g.globalAlpha = a;
      g.fillStyle = '#0B1020';
      g.beginPath(); g.arc(ix, iy, 34 * is, 0, Math.PI * 2); g.fill();
      g.strokeStyle = col; g.lineWidth = 3 * is;
      g.beginPath(); g.arc(ix, iy, 34 * is, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      g.translate(ix, iy);
      g.scale(is, is);
      g.rotate(Math.sin(RTm * 3) * 0.08);
      drawIcon(g, ev.id, ev.kind);
    }
    g.restore();
  }

  // ---------------------------------------------------------------- render: trouspinette (tipsy, no ctx.filter)
  function drunkAmount() {
    if (drunkT <= 0) return 0;
    return clamp(Math.min(drunkT / 0.7, (drunkDur - drunkT) / 0.4), 0, 1);
  }
  function drawDrunkOverlay(g, dk, H) {
    // purple tint
    g.globalAlpha = dk * (0.1 + 0.04 * Math.sin(T * 5));
    g.fillStyle = '#8E44AD';
    g.fillRect(0, 0, W, H);
    // wavy vignette on both sides (two bands)
    g.fillStyle = '#4A1466';
    for (let band = 0; band < 2; band++) {
      const base = band ? 70 : 40, amp = band ? 26 : 16;
      g.globalAlpha = dk * (band ? 0.16 : 0.34);
      g.beginPath(); g.moveTo(0, 0);
      for (let y = 0; y <= H + 40; y += 40) g.lineTo(base + amp * Math.sin(y * 0.016 + T * 3.3), y);
      g.lineTo(0, H); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(W, 0);
      for (let y = 0; y <= H + 40; y += 40) g.lineTo(W - base - amp * Math.sin(y * 0.016 - T * 2.9 + 1.7), y);
      g.lineTo(W, H); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- render
  function drawPlayerCar(g, sport) {
    g.save();
    g.translate(carX, carY);
    g.scale(1 + 0.08 * squash, 1 - 0.06 * squash);
    drawAlpineTop(g, 0, 0, CAR_SCALE, { tilt, sport, damage: (maxHealth - health) / maxHealth });
    g.restore();
  }

  function render(g) {
    const H = app.H;
    const dk = drunkAmount();
    // grass under everything: the tipsy sway / tilt must never uncover the canvas edges
    if (dk > 0) { g.fillStyle = amb.grass; g.fillRect(0, 0, W, H); }
    g.save();
    // trouspinette: the whole world sways gently
    if (dk > 0) {
      g.translate(W / 2, H / 2);
      g.rotate(Math.sin(T * 1.7) * 0.045 * dk);
      g.scale(1 + 0.05 * dk, 1 + 0.05 * dk);
      g.translate(-W / 2 + Math.sin(T * 1.1) * 12 * dk, -H / 2);
    }

    drawScenery(g, H);
    drawRoad(g, H);

    // coast finale: road whitening under the snow
    const snow = snowLast > 0 ? clamp((elapsed - (dur - snowLast)) / snowLast, 0, 1) : 0;
    if (snow > 0) {
      g.globalAlpha = snow * 0.65;
      g.fillStyle = '#F4F8FB';
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }

    // ground-level entities first, vehicles above
    for (const e of ents) {
      if (!e.active || e.y > H + 10 || e.y + e.h < -60) continue;
      if (e.kind === 'flood' || e.kind === 'narrowing') drawZone(g, e);
      else if (e.kind === 'barrier') drawBarrier(g, e);
      else if (e.kind === 'bump') drawPickup(g, e);
    }
    drawRadar(g);   // above the roundabout island
    for (const e of ents) {
      if (!e.active || e.y > H + 10 || e.y + e.h < -80) continue;
      if (PICKUP_KINDS[e.kind] && e.kind !== 'bump') drawPickup(g, e);
    }
    for (const e of ents) {
      if (!e.active || e.kind !== 'obstacle' || e.y > H + 10 || e.y + e.h < -20) continue;
      drawVehicle(g, e);
    }

    // particles (below car for exhaust feel)
    for (const p of parts) {
      if (!p.on) continue;
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.globalAlpha = 1;

    // player car (blink while invulnerable)
    const carVisible = !(invuln > 0 && Math.floor(T * 14) % 2 === 0);
    drawTrail(g);
    if (carVisible) drawPlayerCar(g, sportT > 0);

    // trouspinette double vision: key sprites drawn a second time, offset and translucent
    if (dk > 0) {
      GA = 0.38 * dk;
      g.save();
      g.translate((12 + 8 * Math.sin(T * 2.3)) * dk, Math.cos(T * 1.7) * 7 * dk);
      g.globalAlpha = GA;
      for (const e of ents) {
        if (!e.active || e.y > H + 10 || e.y + e.h < -80) continue;
        if (e.kind === 'obstacle') drawVehicle(g, e);
        else if (PICKUP_KINDS[e.kind] && e.kind !== 'bump') { drawPickup(g, e); g.globalAlpha = GA; }
      }
      if (carVisible) { g.globalAlpha = GA; drawPlayerCar(g, false); }
      g.restore();
      GA = 1;
      g.globalAlpha = 1;
    }

    // gulls fly above everything on the road
    for (const e of ents) if (e.active && e.kind === 'diver') drawDiver(g, e);

    // snowflakes
    if (snow > 0) {
      const n = Math.floor(MAX_FLAKES * snow);
      g.fillStyle = '#FFFFFF';
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const f = flakes[i];
        const fy = (f.y + T * f.s + dist * 0.15) % (H + 20) - 10;
        const fx = f.x + Math.sin(T * 1.5 + f.ph) * 14;
        g.moveTo(fx + f.r, fy);
        g.arc(fx, fy, f.r, 0, Math.PI * 2);
      }
      g.fill();
    }

    // sport: speed lines + blue edge glow
    if (sportT > 0) {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      for (const l of lines) {
        const y = ((l.off * (H + 200) + T * 1800) % (H + 200)) - 100;
        g.fillRect(l.x, y, 2, l.len);
      }
      g.fillStyle = '#0051FF';
      for (let i = 0; i < 4; i++) {
        g.globalAlpha = 0.09;
        const t = 8 + i * 10;
        g.fillRect(0, 0, t, H); g.fillRect(W - t, 0, t, H);
      }
      g.globalAlpha = 1;
    }
    g.restore();

    if (dk > 0) drawDrunkOverlay(g, dk, H);

    // floating popups
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const p of pops) {
      if (!p.on) continue;
      const k = 1 - p.life;
      const s = k < 0.15 ? easeOutBack(k / 0.15) : 1;
      g.globalAlpha = clamp(p.life * 2, 0, 1);
      g.font = `${Math.round(p.size * s)}px "Arial Black", Arial`;
      g.lineWidth = 5;
      g.strokeStyle = '#0B1020';
      g.strokeText(p.text, p.x, p.y);
      g.fillStyle = p.color;
      g.fillText(p.text, p.x, p.y);
    }
    g.globalAlpha = 1;
    g.textBaseline = 'alphabetic';

    // crash: red flash on the screen edges
    if (flashT > 0) {
      g.fillStyle = '#E74C3C';
      for (let i = 0; i < 4; i++) {
        g.globalAlpha = 0.16 * (flashT / 0.25);
        const t = 10 + i * 14;
        g.fillRect(0, 0, t, H); g.fillRect(W - t, 0, t, H);
        g.fillRect(0, H - t, W, t);
      }
      g.globalAlpha = 1;
    }

    if (radarFlash > 0) {   // one soft white flash, never a strobe
      g.globalAlpha = 0.8 * (radarFlash / 0.45);
      g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }

    drawWarnings(g);
    drawHud(g);
    drawMsg(g);
    drawLesson(g);
    drawShowcase(g);
    drawCountdown(g);
    drawArrival(g);
  }

  function destroy() {
    for (const id of timers) clearTimeout(id);
    app.sfx?.music?.duck?.(false, 'showcase');
    app.sfx?.engine?.setElectric?.(false);
    app.sfx?.engine?.stop?.();
    app.state.battery = battery;
    app.state.carHealth = health;
  }

  const scene = { update, render, onInput, destroy };
  // debug-only handle (console testing with ?debug=true)
  if (app.debug) scene.dbg = { ents, startShowcase, get show() { return show; }, get msg() { return msg; }, msgQueue,
    get drunkT() { return drunkT; }, set drunkT(v) { drunkT = v; }, get score() { return score; }, get elapsed() { return elapsed; }, evById, setLane,
    get lesson() { return lesson; }, get radar() { return radar; }, get radarFlash() { return radarFlash; }, set sportT(v) { sportT = v; }, get battery() { return battery; }, set battery(v) { battery = v; }, get mode() { return mode; } };
  return scene;
}
