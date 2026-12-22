/**
 * Tri Express (Cholet) — sort household items into 4 bins before time runs out.
 * Controls: drag the card into a bin, tap a bin directly, or arrows / 1-4 keys.
 * All text & tuning comes from content.minigameTriExpress / content.ui.
 *
 * Scoring: each correct sort = pointsPerSort + comboBonus * (combo - 1).
 * Combo goes up by one every `comboEvery` consecutive correct sorts (max maxCombo).
 * A wrong bin costs errorPenalty and resets the combo to x1.
 *
 * Items show a big icon + their Vendée patois name (item.label). After each sort an
 * info pill under the card teaches the French word ("Gâche = brioche" + joke, or the
 * right bin on a mistake). item.iconDraw ('wheelbarrow' | 'apron') swaps the emoji for
 * a hand-drawn vector icon when no clear emoji exists.
 */
import { clamp, rand, shuffle, easeOutBack, easeOutCubic } from '../engine/app.js';
import { roundRect } from '../ui/backdrop.js';
import { drawAlpineSide } from '../components/alpineCar.js';

const FONT = '"Arial Black", "Segoe UI Black", system-ui, sans-serif';
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const C = { blue: '#0051FF', green: '#217346', yellow: '#F4D03F', red: '#E74C3C', snow: '#F4F8FB', ink: '#0B1020' };

const MAX_PARTICLES = 90;
const MAX_POPUPS = 8;
const MAX_FLYERS = 4;
// Keyboard: arrows map to the 2x2 grid [TL, TR, BL, BR]
const KEY_TO_BIN = { left: 0, up: 1, down: 2, right: 3 };
const KEY_GLYPHS = ['←', '↑', '↓', '→'];

export function triExpressScene(app, done) {
  const cfg = app.content.minigameTriExpress;
  const ui = app.content.ui;
  const W = app.W;
  const binsCfg = cfg.bins.slice(0, 4);
  const comboEvery = cfg.comboEvery ?? 1;
  const comboBonus = cfg.comboBonus ?? cfg.pointsPerSort;
  const showKeys = typeof matchMedia === 'function' && matchMedia('(pointer:fine)').matches;

  // ------------------------------------------------------------ icon cache
  // Emoji are pre-rendered once into small canvases (fillText of emoji each frame is costly).
  function makeIcon(ch, size) {
    const c = document.createElement('canvas');
    c.width = c.height = size * 2;
    const x = c.getContext('2d');
    x.font = `${Math.round(size * 1.5)}px ${EMOJI_FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(ch, size, size * 1.08);
    return c;
  }
  // Vector icons for objects without a clear emoji (drawn in a 128x128 box, same as makeIcon(_, 64)).
  function makeDrawnIcon(kind) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    x.lineJoin = 'round'; x.lineCap = 'round';
    x.strokeStyle = C.ink; x.lineWidth = 5;
    if (kind === 'wheelbarrow') {
      // handles + leg
      x.strokeStyle = '#8D6E63'; x.lineWidth = 7;
      x.beginPath(); x.moveTo(40, 92); x.lineTo(70, 78); x.lineTo(120, 56); x.stroke();
      x.beginPath(); x.moveTo(88, 80); x.lineTo(94, 106); x.stroke();
      // tray
      x.strokeStyle = C.ink; x.lineWidth = 5;
      x.fillStyle = '#2E9D5B';
      x.beginPath(); x.moveTo(14, 44); x.lineTo(98, 44); x.lineTo(86, 80); x.lineTo(34, 80); x.closePath(); x.fill(); x.stroke();
      x.fillStyle = 'rgba(255,255,255,0.3)'; x.fillRect(22, 49, 70, 6);
      // wheel
      x.fillStyle = '#3B3F48'; x.beginPath(); x.arc(38, 98, 16, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = '#C9CFD6'; x.beginPath(); x.arc(38, 98, 5, 0, Math.PI * 2); x.fill();
    } else if (kind === 'apron') {
      // neck strap + waist ties
      x.strokeStyle = '#1C3F8C'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(46, 30); x.quadraticCurveTo(64, -2, 82, 30); x.stroke();
      x.beginPath(); x.moveTo(30, 62); x.lineTo(10, 74); x.moveTo(98, 62); x.lineTo(118, 74); x.stroke();
      // body
      x.strokeStyle = C.ink;
      x.fillStyle = '#2F6FE0';
      x.beginPath();
      x.moveTo(44, 28); x.lineTo(84, 28); x.lineTo(84, 56); x.lineTo(100, 60);
      x.lineTo(96, 116); x.lineTo(32, 116); x.lineTo(28, 60); x.lineTo(44, 56);
      x.closePath(); x.fill(); x.stroke();
      // pocket + stitch
      x.fillStyle = '#5B8FF0'; x.fillRect(48, 76, 32, 22); x.strokeRect(48, 76, 32, 22);
      x.fillStyle = C.yellow; x.fillRect(32, 106, 64, 4);
    }
    return c;
  }
  const iconCache = new Map();
  const icon = (ch) => { let c = iconCache.get(ch); if (!c) { c = makeIcon(ch, 64); iconCache.set(ch, c); } return c; };
  const itemIcon = (item) => {
    if (!item.iconDraw) return icon(item.icon);
    const key = `draw:${item.iconDraw}`;
    let c = iconCache.get(key);
    if (!c) { c = makeDrawnIcon(item.iconDraw); iconCache.set(key, c); }
    return c;
  };

  // ------------------------------------------------------------ bins & layout
  const bins = binsCfg.map((b, i) => ({
    ...b, index: i, x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0,
    bounce: 0, flash: 0, flashColor: C.red, hover: 0, img: icon(b.icon),
  }));
  const L = { hudH: 104, cardX: W / 2, cardY: 330, cardW: 230, cardH: 210, lastH: 0 };

  function layout() {
    const H = app.H;
    if (H === L.lastH) return;
    L.lastH = H;
    const m = 16, gap = 14;
    const bw = (W - m * 2 - gap) / 2;
    const bh = clamp(H * 0.17, 150, 196);
    const yBottom = H - 22 - bh;
    const yTop = yBottom - gap - bh;
    bins.forEach((b, i) => {
      b.w = bw; b.h = bh;
      b.x = m + (i % 2) * (bw + gap);
      b.y = i < 2 ? yTop : yBottom;
      b.cx = b.x + bw / 2; b.cy = b.y + bh / 2;
    });
    L.cardH = clamp(yTop - L.hudH - 70, 180, 230);
    // Keep the card just above the bins (short thumb travel on tall phones), room for the info pill between.
    L.cardY = Math.max(L.hudH + L.cardH / 2 + 60, yTop - L.cardH / 2 - 110);
    L.floorY = yTop - 40;
    bgCanvas = null; // force background rebuild
  }

  function binAt(x, y, pad = 0) {
    for (const b of bins) {
      if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return b;
    }
    return null;
  }

  // ------------------------------------------------------------ item bag
  let bag = [];
  let lastItem = null;
  function nextItem() {
    if (!bag.length) {
      bag = shuffle(cfg.items);
      if (bag.length > 1 && bag[bag.length - 1] === lastItem) {
        const t = bag[0]; bag[0] = bag[bag.length - 1]; bag[bag.length - 1] = t;
      }
    }
    lastItem = bag.pop();
    return lastItem;
  }

  // ------------------------------------------------------------ state
  const S = {
    phase: 'countdown',   // countdown | play | end
    t: 0,                 // time in phase
    timeLeft: cfg.duration,
    score: 0,
    combo: 1,
    streak: 0,            // consecutive correct sorts
    sorted: 0,
    errors: 0,
    redFlash: 0,
    comboPulse: 0,
    lastTick: -1,
    countStep: -1,
    endBurst: false,
  };

  // Single info pill (replaced on each sort, never stacked): line1 = "Patois = français".
  // On a mistake the right bin goes on line 1 (big), the translation on line 2.
  const info = { on: false, life: 0, max: 1, line1: '', line2: '', good: true, img: null };
  function showInfo(item, good, bin) {
    info.on = true; info.good = good;
    info.img = itemIcon(item);
    info.life = info.max = (cfg.infoDuration ?? 1.6) + (good ? 0 : 0.6);
    const trad = (cfg.infoLine ?? '{label} = {french}').replace('{label}', item.label).replace('{french}', item.french ?? '');
    if (good) { info.line1 = trad; info.line2 = item.gloss ?? ''; }
    else { info.line1 = (cfg.wrongInfo ?? '{bin}').replace('{bin}', bin ? bin.label : ''); info.line2 = trad; }
  }

  const card = {
    item: null, img: null,
    x: L.cardX, y: L.cardY, vx: 0, vy: 0,
    dragging: false, offX: 0, offY: 0,
    pop: 0,            // 0..1 pop-in progress
    shake: 0,          // wrong-answer shake timer
    lock: 0,           // input lock timer (after wrong answer)
    tilt: 0,
    hoverBin: null,
    idle: 0,           // seconds on screen without being sorted (-> French hint)
    wrongBin: null,    // correct bin to fly to once the wrong-answer lock ends
  };
  const LOCK_WRONG = 0.6;

  function spawnCard() {
    card.item = nextItem();
    card.img = itemIcon(card.item);
    card.x = L.cardX; card.y = L.cardY; card.vx = card.vy = 0;
    card.pop = 0; card.shake = 0; card.tilt = 0;
    card.dragging = false; card.hoverBin = null;
    card.idle = 0; card.wrongBin = null;
  }
  // Hover feedback while dragging: soft blip pitched per bin.
  function setHover(b) {
    if (b !== card.hoverBin && b) app.sfx?.play?.('blip', { pitch: 1.2 + b.index * 0.18 });
    card.hoverBin = b;
  }
  // Drop/hover target: finger, card centre, or the card's lower part overlapping a bin.
  function dropTarget(px, py) {
    return binAt(px, py, 6) || binAt(card.x, card.y) || binAt(card.x, card.y + L.cardH * 0.35, 10);
  }

  // ------------------------------------------------------------ pools (no per-frame allocation)
  const particles = Array.from({ length: MAX_PARTICLES }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 4, color: '#fff' }));
  const popups = Array.from({ length: MAX_POPUPS }, () => ({ on: false, x: 0, y: 0, text: '', color: '#fff', size: 30, life: 0, max: 1 }));
  const flyers = Array.from({ length: MAX_FLYERS }, () => ({ on: false, img: null, label: '', sx: 0, sy: 0, tx: 0, ty: 0, t: 0 }));

  function burst(x, y, color, n = 16, speed = 360) {
    for (let k = 0; k < n; k++) {
      const p = particles.find((q) => !q.on);
      if (!p) return;
      const a = rand(0, Math.PI * 2), s = rand(speed * 0.35, speed);
      p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s - 120;
      p.life = p.max = rand(0.4, 0.8); p.size = rand(4, 9);
      p.color = k % 3 === 0 ? C.yellow : k % 3 === 1 ? '#FFFFFF' : color;
    }
  }
  function popup(x, y, text, color, size = 32) {
    let p = popups.find((q) => !q.on);
    if (!p) p = popups.reduce((a, b) => (a.life < b.life ? a : b));
    p.on = true; p.x = x; p.y = y; p.text = text; p.color = color; p.size = size; p.life = p.max = 0.9;
  }
  function fly(fromX, fromY, bin) {
    const f = flyers.find((q) => !q.on) || flyers[0];
    f.on = true; f.img = card.img; f.label = card.item.label;
    f.sx = fromX; f.sy = fromY; f.tx = bin.cx; f.ty = bin.cy - 10; f.t = 0;
  }

  // ------------------------------------------------------------ sorting
  function sortInto(bin) {
    if (S.phase !== 'play' || !card.item || card.lock > 0 || !bin) return;
    const fromX = card.x, fromY = card.y;
    if (card.item.bin === bin.id) {
      S.streak++;
      S.sorted++;
      const prevCombo = S.combo;
      S.combo = Math.min(cfg.maxCombo, 1 + Math.floor(S.streak / comboEvery));
      const pts = cfg.pointsPerSort + comboBonus * (S.combo - 1);
      S.score += pts;
      bin.bounce = 1; bin.flash = 0.35; bin.flashColor = '#FFFFFF';
      fly(fromX, fromY, bin);
      burst(bin.cx, bin.y + 20, bin.color, 14 + S.combo * 3);
      popup(bin.cx, bin.cy, `+${pts}`, C.yellow, 34);
      if (S.combo > prevCombo) {
        S.comboPulse = 1;
        popup(W / 2, L.cardY - L.cardH / 2 - 8, `${cfg.comboText ?? ui.combo} x${S.combo}`, '#FF8A1F', 34);
        app.sfx?.play?.('combo', { level: S.combo });
      } else {
        app.sfx?.play?.('coin', { combo: Math.min(7, S.streak) });
      }
      showInfo(card.item, true);
      app.vibrate?.(15);
      spawnCard();
    } else {
      S.errors++;
      S.streak = 0;
      S.combo = 1;
      S.score = Math.max(0, S.score - cfg.errorPenalty);
      bin.flash = 0.45; bin.flashColor = C.red; bin.bounce = 0.5;
      S.redFlash = 1;
      card.shake = 0.32; card.lock = LOCK_WRONG;
      card.dragging = false; card.hoverBin = null;
      card.wrongBin = bins.find((b) => b.id === card.item.bin) || null;
      popup(bin.cx, bin.cy, `-${cfg.errorPenalty}`, C.red, 32);
      showInfo(card.item, false, card.wrongBin);
      app.sfx?.play?.('error');
      app.shake?.();
      app.vibrate?.(60);
    }
  }

  // ------------------------------------------------------------ input
  function cardHit(x, y) {
    return Math.abs(x - card.x) < L.cardW / 2 + 20 && Math.abs(y - card.y) < L.cardH / 2 + 20;
  }

  function onInput(e) {
    if (S.phase === 'end') {
      if ((e.type === 'tap' || (e.type === 'key' && e.key === 'action')) && S.t > 1.2) finish();
      return;
    }
    if (S.phase !== 'play') return;
    if (e.type === 'down') {
      if (card.lock > 0) return;
      if (cardHit(e.x, e.y)) {
        card.dragging = true;
        card.offX = card.x - e.x; card.offY = card.y - e.y;
        card.vx = card.vy = 0;
        app.sfx?.play?.('pick');
      } else {
        const b = binAt(e.x, e.y);
        if (b) sortInto(b);
      }
    } else if (e.type === 'move' && card.dragging) {
      const nx = e.x + card.offX, ny = e.y + card.offY;
      card.tilt = clamp((nx - card.x) * 0.02, -0.3, 0.3);
      card.x = nx; card.y = ny;
      setHover(dropTarget(e.x, e.y));
    } else if (e.type === 'up' && card.dragging) {
      card.dragging = false;
      const b = dropTarget(e.x, e.y);
      card.hoverBin = null;
      if (b) sortInto(b);
      else app.sfx?.play?.('drop'); // springs back in update()
    } else if (e.type === 'key' && e.key in KEY_TO_BIN) {
      if (!card.dragging) sortInto(bins[KEY_TO_BIN[e.key]]);
    }
  }

  // Extra keys 1-4 for PC testing.
  const onKeyDown = (ev) => {
    if (ev.repeat) return;
    const n = '1234'.indexOf(ev.key);
    if (n >= 0 && S.phase === 'play' && !card.dragging) sortInto(bins[n]);
  };
  window.addEventListener('keydown', onKeyDown);

  let finished = false;
  let victoryTimer = 0;
  function finish() {
    if (finished) return;
    finished = true;
    done({ score: Math.round(S.score) });
  }

  // ------------------------------------------------------------ update
  function update(dt) {
    layout();
    S.t += dt;
    S.redFlash = Math.max(0, S.redFlash - dt * 3);
    S.comboPulse = Math.max(0, S.comboPulse - dt * 2.5);

    if (S.phase === 'countdown') {
      // 0: PRÊT ? (0.9s), 1..3: 3-2-1 (0.6s each), then GO
      const step = S.t < 0.9 ? 0 : 1 + Math.floor((S.t - 0.9) / 0.6);
      if (step !== S.countStep) {
        S.countStep = step;
        if (step >= 1 && step <= 3) app.sfx?.play?.('countdown');
        if (step === 4) {
          app.sfx?.play?.('go');
          S.phase = 'play'; S.t = 0;
          spawnCard();
        }
      }
    } else if (S.phase === 'play') {
      S.timeLeft = Math.max(0, S.timeLeft - dt);
      const sec = Math.ceil(S.timeLeft);
      if (sec <= 5 && sec !== S.lastTick && sec > 0) { S.lastTick = sec; app.sfx?.play?.('tick', { n: sec }); }
      if (S.timeLeft <= 0) {
        S.phase = 'end'; S.t = 0;
        card.dragging = false;
        app.sfx?.play?.('horn');
        if (S.score >= cfg.successThreshold) {
          victoryTimer = setTimeout(() => { if (!finished) app.sfx?.play?.('victory'); }, 500);
        }
      }
    } else if (S.phase === 'end') {
      if (!S.endBurst && S.t > 0.6) {
        S.endBurst = true;
        if (S.score >= cfg.successThreshold) { burst(W / 2, L.cardY + 40, C.yellow, 30, 460); burst(W / 2, L.cardY + 40, C.green, 24, 380); }
      }
      if (S.t > 8) finish(); // safety net; normally the player taps to continue
    }

    // card physics: spring back home when not dragged
    if (card.item) {
      card.pop = Math.min(1, card.pop + dt * 5);
      card.shake = Math.max(0, card.shake - dt);
      // Pointer lost without an 'up' (window blur, notification): release the card.
      if (card.dragging && !app.input?.pointer?.down) { card.dragging = false; card.hoverBin = null; }
      if (S.phase === 'play' && card.lock <= 0) card.idle += dt;
      if (card.lock > 0) {
        card.lock -= dt;
        if (card.lock <= 0 && S.phase === 'play') {
          // Teach: send the card to the bin it belonged to, then serve the next one.
          const cb = card.wrongBin;
          if (cb) { fly(card.x, card.y, cb); cb.bounce = 1; cb.flash = 0.5; cb.flashColor = '#FFFFFF'; }
          spawnCard();
        }
      }
      if (!card.dragging) {
        const k = 260, d = 22;
        card.vx += ((L.cardX - card.x) * k - card.vx * d) * dt;
        card.vy += ((L.cardY - card.y) * k - card.vy * d) * dt;
        card.x += card.vx * dt; card.y += card.vy * dt;
        card.tilt *= Math.max(0, 1 - dt * 10);
      }
    }

    for (const b of bins) {
      b.bounce = Math.max(0, b.bounce - dt * 3);
      b.flash = Math.max(0, b.flash - dt);
      const target = (card.dragging && card.hoverBin === b) || (card.lock > 0 && card.wrongBin === b) ? 1 : 0;
      b.hover += (target - b.hover) * Math.min(1, dt * 14);
    }
    for (const p of particles) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (const p of popups) {
      if (!p.on) continue;
      p.life -= dt; p.y -= 60 * dt;
      if (p.life <= 0) p.on = false;
    }
    if (info.on) { info.life -= dt; if (info.life <= 0) info.on = false; }
    for (const f of flyers) {
      if (!f.on) continue;
      f.t += dt / 0.26;
      if (f.t >= 1) f.on = false;
    }
  }

  // ------------------------------------------------------------ background (cached offscreen)
  let bgCanvas = null, bgKey = 0;
  function buildBackground() {
    const H = app.H;
    const k = Math.max(1, app.dpr * app.scale);
    const c = document.createElement('canvas');
    c.width = Math.round(W * k); c.height = Math.round(H * k);
    const g = c.getContext('2d');
    g.scale(k, k);
    const floorY = L.floorY;

    // back wall (warm garage beige) + skirting
    g.fillStyle = '#E9E1D3'; g.fillRect(0, 0, W, floorY);
    g.fillStyle = '#DDD3C2';
    for (let y = 40; y < floorY; y += 46) g.fillRect(0, y, W, 2); // cinder-block lines
    g.fillStyle = '#C9BBA4'; g.fillRect(0, floorY - 10, W, 10);

    // garage door (right) with slats + small windows
    const dx = 330, dw = 200, dy = 120;
    g.fillStyle = '#B9C3CE'; g.fillRect(dx - 8, dy - 8, dw + 16, floorY - dy);
    g.fillStyle = '#D5DDE6'; g.fillRect(dx, dy, dw, floorY - dy - 10);
    g.fillStyle = '#B9C3CE';
    for (let y = dy + 34; y < floorY - 10; y += 34) g.fillRect(dx, y, dw, 3);
    g.fillStyle = '#8FB8E8';
    for (let i = 0; i < 4; i++) g.fillRect(dx + 14 + i * 47, dy + 8, 36, 18);

    // pegboard with tool silhouettes (left)
    const px = 22, py = 128, pw = 200, ph = 130;
    g.fillStyle = '#C49A6C'; roundRect(g, px, py, pw, ph, 8); g.fill();
    g.fillStyle = '#A97F55';
    for (let yy = py + 12; yy < py + ph; yy += 18) for (let xx = px + 12; xx < px + pw; xx += 18) g.fillRect(xx, yy, 3, 3);
    g.fillStyle = '#4A505C';
    g.fillRect(px + 24, py + 20, 10, 70); g.fillRect(px + 16, py + 18, 26, 12);       // hammer
    g.fillRect(px + 62, py + 24, 8, 80); g.beginPath(); g.arc(px + 66, py + 22, 12, 0, Math.PI * 2); g.fill(); // wrench
    g.fillStyle = C.red; g.fillRect(px + 100, py + 22, 14, 44); g.fillStyle = '#4A505C'; g.fillRect(px + 105, py + 66, 4, 40); // screwdriver
    g.fillStyle = C.green; roundRect(g, px + 132, py + 30, 50, 70, 6); g.fill(); // saw handle-ish
    g.fillStyle = '#9AA3AE'; g.fillRect(px + 140, py + 46, 34, 40);

    // shelf with boxes (left, above pegboard)
    g.fillStyle = '#8D6E63'; g.fillRect(16, 112, 216, 6);
    g.fillStyle = '#D7A86E'; g.fillRect(30, 80, 50, 32); g.fillRect(88, 90, 40, 22);
    g.fillStyle = C.yellow; g.fillRect(140, 86, 34, 26);
    g.fillStyle = C.blue; g.fillRect(182, 94, 36, 18);

    // hanging lamp
    g.fillStyle = '#3B3F48'; g.fillRect(W / 2 - 1, 0, 2, 96);
    g.fillStyle = '#2E7D9A';
    g.beginPath(); g.moveTo(W / 2 - 28, 118); g.lineTo(W / 2 - 12, 96); g.lineTo(W / 2 + 12, 96); g.lineTo(W / 2 + 28, 118); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255, 240, 180, 0.22)';
    g.beginPath(); g.moveTo(W / 2 - 26, 118); g.lineTo(W / 2 + 26, 118); g.lineTo(W / 2 + 150, floorY); g.lineTo(W / 2 - 150, floorY); g.closePath(); g.fill();

    // concrete floor
    const grd = g.createLinearGradient(0, floorY, 0, H);
    grd.addColorStop(0, '#9EA5AE'); grd.addColorStop(1, '#6F7782');
    g.fillStyle = grd; g.fillRect(0, floorY, W, H - floorY);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < 6; i++) g.fillRect(0, floorY + 30 + i * 70, W, 2);
    g.fillStyle = C.yellow; g.fillRect(0, floorY + 16, W, 5); // painted parking line

    // Christophe's BLACK Alpine peeking in from the right
    drawAlpineSide(g, W + 40, floorY + 30, 0.95, { glow: true });

    // soft vignette
    g.fillStyle = 'rgba(11,16,32,0.10)'; g.fillRect(0, 0, W, 96);
    return c;
  }

  // ------------------------------------------------------------ render
  function render(g) {
    layout();
    const H = app.H;
    const key = H * 1000 + Math.round(app.dpr * app.scale * 100);
    if (!bgCanvas || key !== bgKey) { bgCanvas = buildBackground(); bgKey = key; }
    g.drawImage(bgCanvas, 0, 0, W, H);

    drawBins(g);
    drawFlyers(g);
    if (card.item && S.phase !== 'end') drawCard(g);
    drawParticles(g);
    drawPopups(g);
    if (info.on && S.phase === 'play') drawInfo(g);

    if (S.redFlash > 0) { g.fillStyle = `rgba(231,76,60,${0.28 * S.redFlash})`; g.fillRect(0, 0, W, H); }
    drawHud(g);
    if (S.phase === 'countdown') drawCountdown(g);
    if (S.phase === 'play' && S.t < 3.2 && !info.on) drawHint(g, 1 - clamp((S.t - 2.4) / 0.8, 0, 1));
    if (S.phase === 'play' && S.t < 0.6) {
      bigText(g, ui.go, L.cardY - L.cardH / 2 - 30, 72, C.yellow, easeOutBack(clamp(S.t * 4, 0, 1)), 1 - clamp((S.t - 0.35) * 4, 0, 1));
    }
    if (S.phase === 'end') drawEnd(g);
  }

  function drawBins(g) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const b of bins) {
      const bounce = Math.sin(b.bounce * Math.PI) * b.bounce;
      const sx = 1 + bounce * 0.10 + b.hover * 0.05, sy = 1 - bounce * 0.08 + b.hover * 0.05;
      g.save();
      g.translate(b.cx, b.y + b.h);
      g.scale(sx, sy);
      const x = -b.w / 2, y = -b.h;
      // shadow + body
      g.fillStyle = 'rgba(0,0,0,0.25)'; roundRect(g, x + 4, y + 8, b.w, b.h, 22); g.fill();
      g.fillStyle = b.color; roundRect(g, x, y, b.w, b.h, 22); g.fill();
      // rim (open box top)
      g.fillStyle = 'rgba(0,0,0,0.22)'; roundRect(g, x + 14, y + 12, b.w - 28, 22, 11); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(g, x, y, b.w, 8, 4); g.fill();
      if (b.hover > 0.02) {
        g.strokeStyle = `rgba(255,255,255,${0.9 * b.hover})`; g.lineWidth = 6;
        roundRect(g, x + 3, y + 3, b.w - 6, b.h - 6, 20); g.stroke();
      }
      if (b.flash > 0) {
        g.globalAlpha = clamp(b.flash * 2, 0, 0.7);
        g.fillStyle = b.flashColor; roundRect(g, x, y, b.w, b.h, 22); g.fill();
        g.globalAlpha = 1;
      }
      // icon + label
      const isz = Math.min(76, b.h * 0.44);
      g.drawImage(b.img, -isz / 2, y + b.h * 0.2, isz, isz);
      g.fillStyle = '#FFFFFF';
      g.font = `bold 24px ${FONT}`;
      g.fillText(b.label, 0, y + b.h * 0.8, b.w - 20);
      if (showKeys) {
        g.fillStyle = 'rgba(11,16,32,0.45)'; roundRect(g, x + b.w - 56, y + 12, 44, 28, 8); g.fill();
        g.fillStyle = '#FFFFFF'; g.font = `bold 16px ${FONT}`;
        g.fillText(`${KEY_GLYPHS[b.index]}${b.index + 1}`, x + b.w - 34, y + 27);
      }
      g.restore();
    }
  }

  function drawCardBody(g, img, label, w, h, hint = '', hintA = 0) {
    g.fillStyle = 'rgba(0,0,0,0.28)'; roundRect(g, -w / 2 + 5, -h / 2 + 9, w, h, 24); g.fill();
    g.fillStyle = C.snow; roundRect(g, -w / 2, -h / 2, w, h, 24); g.fill();
    g.strokeStyle = C.ink; g.lineWidth = 4; roundRect(g, -w / 2, -h / 2, w, h, 24); g.stroke();
    const isz = h * 0.56;
    g.drawImage(img, -isz / 2, -h / 2 + h * 0.08, isz, isz);
    g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold 30px ${FONT}`;
    g.fillText(label, 0, h / 2 - h * 0.16, w - 24);
    if (hint && hintA > 0) {
      g.globalAlpha *= hintA;
      g.fillStyle = '#5A6270'; g.font = `bold 20px ${FONT}`;
      g.fillText(hint, 0, h / 2 - 12, w - 24);
      g.globalAlpha = 1;
    }
  }

  function drawCard(g) {
    const w = L.cardW, h = L.cardH;
    const pop = easeOutBack(card.pop);
    let ox = 0;
    if (card.shake > 0) ox = Math.sin(card.shake * 70) * 14 * (card.shake / 0.32);
    const lift = card.dragging ? 1.08 : 1;
    // squash/stretch from spring velocity
    const sp = clamp(Math.hypot(card.vx, card.vy) / 3000, 0, 0.12);
    g.save();
    g.translate(card.x + ox, card.y);
    g.rotate(card.tilt);
    g.scale(pop * lift * (1 + sp), pop * lift * (1 - sp));
    const hintDelay = cfg.hintDelay ?? 2.5;
    const hintA = S.phase === 'play' && card.lock <= 0 ? clamp((card.idle - hintDelay) / 0.5, 0, 1) : 0;
    const hint = hintA > 0 ? (cfg.hintFormat ?? '({french})').replace('{french}', card.item.french ?? '') : '';
    drawCardBody(g, card.img, card.item.label, w, h, hint, hintA);
    if (card.shake > 0) {
      g.globalAlpha = 0.35 * (card.shake / 0.32);
      g.fillStyle = C.red; roundRect(g, -w / 2, -h / 2, w, h, 24); g.fill();
      g.globalAlpha = 1;
    }
    g.restore();
  }

  function drawFlyers(g) {
    for (const f of flyers) {
      if (!f.on) continue;
      const t = easeOutCubic(clamp(f.t, 0, 1));
      const x = f.sx + (f.tx - f.sx) * t;
      const y = f.sy + (f.ty - f.sy) * t - Math.sin(t * Math.PI) * 60;
      const s = 1 - t * 0.75;
      g.save();
      g.translate(x, y); g.rotate(t * 0.6); g.scale(s, s);
      g.globalAlpha = 1 - t * 0.4;
      drawCardBody(g, f.img, f.label, L.cardW, L.cardH);
      g.restore();
    }
    g.globalAlpha = 1;
  }

  function drawParticles(g) {
    for (const p of particles) {
      if (!p.on) continue;
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.globalAlpha = 1;
  }

  function drawPopups(g) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const p of popups) {
      if (!p.on) continue;
      const k = p.life / p.max;
      const s = k > 0.8 ? 1 + (k - 0.8) * 2.5 : 1;
      g.globalAlpha = clamp(k * 2, 0, 1);
      g.font = `bold ${Math.round(p.size * s)}px ${FONT}`;
      g.strokeStyle = C.ink; g.lineWidth = 6;
      g.strokeText(p.text, p.x, p.y);
      g.fillStyle = p.color; g.fillText(p.text, p.x, p.y);
    }
    g.globalAlpha = 1;
  }

  function drawFlame(g, x, y, size) {
    const f = 1 + Math.sin(app.time * 22) * 0.08;
    g.save();
    g.translate(x, y); g.scale(size * f, size);
    g.fillStyle = '#FF5A1F';
    g.beginPath(); g.moveTo(0, -1.2); g.quadraticCurveTo(0.9, -0.3, 0.6, 0.4); g.quadraticCurveTo(0, 1, -0.6, 0.4); g.quadraticCurveTo(-0.9, -0.3, 0, -1.2); g.fill();
    g.fillStyle = C.yellow;
    g.beginPath(); g.moveTo(0, -0.5); g.quadraticCurveTo(0.5, 0.1, 0.3, 0.5); g.quadraticCurveTo(0, 0.8, -0.3, 0.5); g.quadraticCurveTo(-0.5, 0.1, 0, -0.5); g.fill();
    g.restore();
  }

  function drawHud(g) {
    // timer bar (kept left of the mute button, x < 480)
    const bx = 16, by = 16, bw = 462, bh = 20;
    const frac = clamp(S.timeLeft / cfg.duration, 0, 1);
    g.fillStyle = 'rgba(11,16,32,0.55)'; roundRect(g, bx, by, bw, bh, 10); g.fill();
    const low = S.timeLeft <= 5 && S.phase === 'play';
    g.fillStyle = low ? (Math.sin(app.time * 14) > 0 ? C.red : '#FF8A7A') : C.green;
    if (frac > 0) { roundRect(g, bx + 3, by + 3, Math.max(14, (bw - 6) * frac), bh - 6, 7); g.fill(); }
    g.fillStyle = '#FFFFFF'; g.font = `bold 18px ${FONT}`; g.textAlign = 'right'; g.textBaseline = 'middle';
    g.fillText(`${Math.ceil(S.timeLeft)}s`, bx + bw - 10, by + bh / 2 + 1);

    // score panel
    g.fillStyle = 'rgba(11,16,32,0.72)'; roundRect(g, 16, 46, 290, 48, 14); g.fill();
    g.textAlign = 'left';
    g.fillStyle = C.yellow; g.font = `bold 14px ${FONT}`;
    g.fillText(ui.score.toUpperCase(), 30, 70);
    g.fillStyle = '#FFFFFF'; g.font = `bold 28px ${FONT}`;
    const scoreTxt = String(Math.round(S.score));
    g.fillText(scoreTxt, 96, 71);
    if (cfg.goalLabel) {
      const sw = g.measureText(scoreTxt).width;
      g.fillStyle = S.score >= cfg.successThreshold ? C.yellow : 'rgba(255,255,255,0.65)';
      g.font = `bold 18px ${FONT}`;
      g.fillText(cfg.goalLabel.replace('{s}', cfg.successThreshold), 96 + sw + 8, 72, 296 - sw - 104);
    }

    // combo panel with growing flame
    const pulse = 1 + S.comboPulse * 0.25;
    g.fillStyle = 'rgba(11,16,32,0.72)'; roundRect(g, 330, 46, 148, 48, 14); g.fill();
    if (S.combo > 1) drawFlame(g, 356, 72, (8 + S.combo * 3) * pulse);
    g.textAlign = 'right';
    g.fillStyle = S.combo > 1 ? '#FF8A1F' : 'rgba(255,255,255,0.6)';
    g.font = `bold ${Math.round(28 * pulse)}px ${FONT}`;
    g.fillText(`x${S.combo}`, 466, 71);
    g.font = `bold 12px ${FONT}`; g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText(ui.combo.toUpperCase(), 424, 71);
  }

  function bigText(g, text, y, size, color, scale = 1, alpha = 1) {
    g.save();
    g.globalAlpha = alpha;
    g.translate(W / 2, y); g.scale(scale, scale);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${size}px ${FONT}`;
    g.lineJoin = 'round'; g.strokeStyle = C.ink; g.lineWidth = 10;
    g.strokeText(text, 0, 0, W - 40);
    g.fillStyle = color; g.fillText(text, 0, 0, W - 40);
    g.restore();
  }

  function drawInfo(g) {
    const k = info.life / info.max;
    const a = clamp(k * 4, 0, 1);                       // fade out in the last quarter
    const s = 1 + Math.max(0, k - 0.88) * 1.5;          // tiny pop on appear
    const y = L.cardY + L.cardH / 2 + 46;
    g.save();
    g.globalAlpha = a;
    g.translate(W / 2, y); g.scale(s, s);
    const pw = W - 48, ph = info.line2 ? 70 : 44;
    g.fillStyle = 'rgba(11,16,32,0.82)'; roundRect(g, -pw / 2, -ph / 2, pw, ph, 14); g.fill();
    g.fillStyle = info.good ? C.green : C.red; roundRect(g, -pw / 2, -ph / 2, 8, ph, 4); g.fill();
    // icon of the object this pill talks about (the next card is already on screen)
    const isz = 48, ix = -pw / 2 + 14;
    if (info.img) g.drawImage(info.img, ix, -isz / 2, isz, isz);
    const tx = (ix + isz + pw / 2) / 2, tw = pw - isz - 34;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const l1y = info.line2 ? -15 : 1;
    g.fillStyle = info.good ? C.yellow : '#FF8A7A'; g.font = `bold 22px ${FONT}`;
    g.fillText(info.line1, tx, l1y, tw);
    if (info.line2) {
      g.fillStyle = '#FFFFFF'; g.font = `bold 20px ${FONT}`;
      g.fillText(info.line2, tx, 17, tw);
    }
    g.restore();
  }

  function drawHint(g, alpha) {
    if (alpha <= 0) return;
    const y = L.cardY + L.cardH / 2 + 30;
    g.globalAlpha = alpha;
    g.fillStyle = 'rgba(11,16,32,0.78)'; roundRect(g, 24, y - 22, W - 48, 44, 14); g.fill();
    g.fillStyle = '#FFFFFF'; g.font = `bold 19px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(ui.controlsTri, W / 2, y + 1, W - 70);
    g.globalAlpha = 1;
  }

  function drawCountdown(g) {
    g.fillStyle = 'rgba(11,16,32,0.35)'; g.fillRect(0, 0, W, app.H);
    const step = S.countStep;
    const local = step === 0 ? S.t / 0.9 : ((S.t - 0.9) % 0.6) / 0.6;
    const sc = easeOutBack(clamp(local * 2.2, 0, 1));
    const y = L.cardY;
    bigText(g, cfg.title, y - 120, 40, C.yellow);
    if (step <= 0) bigText(g, ui.ready, y, 64, '#FFFFFF', sc);
    else if (step <= 3) bigText(g, String(4 - step), y, 120, step === 3 ? C.red : '#FFFFFF', sc);
    drawHint(g, 1);
  }

  function drawEnd(g) {
    const t = S.t;
    g.fillStyle = `rgba(11,16,32,${Math.min(0.6, t * 1.5)})`; g.fillRect(0, 0, W, app.H);
    const y = L.cardY;
    bigText(g, ui.timeUp, y - 60, 52, C.yellow, easeOutBack(clamp(t * 3, 0, 1)));
    if (t > 0.5) {
      const a = clamp((t - 0.5) * 3, 0, 1);
      bigText(g, cfg.summary.replace('{n}', S.sorted).replace('{e}', S.errors), y + 20, 26, '#FFFFFF', 1, a);
      bigText(g, cfg.summaryScore.replace('{s}', Math.round(S.score)), y + 74, 38, C.yellow, 1, a);
    }
    if (t > 0.8) {
      const good = S.score >= cfg.successThreshold;
      const v = (good ? cfg.verdictGood : cfg.verdictOk) ?? '';
      if (v) bigText(g, v.replace('{s}', cfg.successThreshold), y + 128, 30, good ? '#7CFFB0' : '#FFFFFF', easeOutBack(clamp((t - 0.8) * 3, 0, 1)));
    }
    if (t > 1.2) {
      g.globalAlpha = 0.6 + Math.sin(t * 5) * 0.3;
      g.fillStyle = '#FFFFFF'; g.font = `bold 20px ${FONT}`; g.textAlign = 'center';
      g.fillText(ui.tapToContinue, W / 2, y + 186);
      g.globalAlpha = 1;
    }
  }

  function destroy() {
    window.removeEventListener('keydown', onKeyDown);
    clearTimeout(victoryTimer);
  }

  layout();
  return { update, render, onInput, destroy };
}
