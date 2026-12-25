/**
 * Menu-type scenes: letter (welcome), title, route map, how-to cards,
 * flash info, end screen, leaderboard.
 */
import { el, clamp, easeOutCubic, easeOutBack } from '../engine/app.js';
import { AvatarSvg, avatarImage } from '../components/AvatarSvg.js';
import { drawAlpineSide } from '../components/alpineCar.js';
import { drawBackdrop, roundRect } from './backdrop.js';
import { submitScore, fetchBoard, readBoard, exportCsv } from '../services/leaderboard.js';

const FAMILY = ['christophe', 'wife', 'parent_1', 'parent_2', 'brother', 'kid_1', 'kid_2', 'kid_3'];

// ------------------------------------------------------------------ title
export function titleScene(app, done) {
  const { ui, meta } = app.content;
  let t = 0;
  const family = el('div', { class: 'family' }, FAMILY.map((id) => AvatarSvg(app.character(id), { size: 58 })));
  const subtitle = el('div', { class: 'subtitle' }, meta.subtitle);
  const start = (skipTutorial) => { app.sfx?.play?.('horn'); done({ action: 'start', skipTutorial }); };
  // "skip tutorial" only once a full run has been played (avoids a stray tap skipping step 1 on the first go)
  let played = false;
  try { played = localStorage.getItem('op85_played') === '1'; } catch { /* storage blocked */ }
  app.layer.append(el('div', { class: 'screen title-screen' }, [
    meta.kicker ? el('div', { class: 'title-kicker' }, meta.kicker) : null,
    el('h1', { class: 'title-h1-festive' }, meta.title),
    subtitle,
    family,
    el('div', { class: 'buttons' }, [
      el('button', { class: 'btn', onclick: () => start(false) }, ui.start),
      el('button', { class: 'btn small excel title-board', onclick: () => { app.sfx?.play?.('confirm'); done({ action: 'leaderboard' }); } }, ui.leaderboard),
      el('div', { class: 'title-links' }, [
        el('button', { class: 'link-btn', onclick: () => { app.sfx?.play?.('click'); done({ action: 'letter' }); } }, ui.rereadLetter),
        played ? el('button', { class: 'link-btn', onclick: () => start(true) }, ui.skipTutorial) : null,
      ]),
    ]),
  ]));
  // DOM layout read once (and on resize), not every frame: offsetTop forces a reflow
  let lay = null;
  const onResize = () => { lay = null; };
  window.addEventListener('resize', onResize);
  return {
    update(dt) { t += dt; },
    destroy() { window.removeEventListener('resize', onResize); },
    render(g) {
      const { W, H } = app;
      const grd = g.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, '#0B1020'); grd.addColorStop(0.55, '#1B2A6B'); grd.addColorStop(1, '#0051FF');
      g.fillStyle = grd; g.fillRect(0, 0, W, H);
      drawSnow(g, W, H * 0.52, t, 40);
      drawGarland(g, W, t);
      // retro sun + grid road
      const hz = H * 0.52;
      g.fillStyle = '#F4D03F';
      g.beginPath(); g.arc(W / 2, hz, 120, Math.PI, 0); g.fill();
      g.fillStyle = '#0B1020';
      for (let i = 0; i < 6; i++) g.fillRect(W / 2 - 130, hz - 14 - i * 18, 260, 4 + i * 0.6);
      g.fillStyle = '#0B1020'; g.fillRect(0, hz, W, H - hz);
      g.strokeStyle = 'rgba(0,81,255,0.7)'; g.lineWidth = 2;
      for (let i = -10; i <= 10; i++) { g.beginPath(); g.moveTo(W / 2 + i * 20, hz); g.lineTo(W / 2 + i * 160, H); g.stroke(); }
      for (let i = 0; i < 10; i++) {
        const p = ((i + (t * 0.8) % 1) / 10) ** 2;
        const y = hz + p * (H - hz);
        g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      }
      // park the car just above the avatar row (it used to sit behind it): fit the gap under the subtitle
      if (!lay || !lay.ok) {
        const ft = family.offsetTop;
        lay = { ok: ft > 0, famTop: ft || hz + 110, gap: (ft || hz + 110) - (subtitle.offsetTop + subtitle.offsetHeight) };
      }
      const { famTop, gap } = lay;
      const s = clamp((gap - 8) / 130, 0.55, 1.2);
      drawAlpineSide(g, W / 2, Math.min(hz + 110, famTop - 4) + Math.sin(t * 8) * 1.5, s, { wheelAngle: t * 12 });
    },
    // keyboard: Space/Enter starts (app.js preventDefaults those keys, so focused buttons can't be "clicked")
    onInput(e) { if (e.type === 'key' && e.key === 'action') start(false); },
  };
}

// ------------------------------------------------------------------ festive helpers
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Gentle falling snow in the band [0, H]. */
function drawSnow(g, W, H, t, n = 50) {
  g.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < n; i++) {
    const x = (i * 83 + Math.sin(t * 0.9 + i) * 18 + 1000) % W;
    const y = (i * 47 + t * (22 + (i % 5) * 8)) % H;
    g.beginPath(); g.arc(x, y, 1.2 + (i % 3) * 0.9, 0, Math.PI * 2); g.fill();
  }
}

/** String of Christmas lights across the top of the screen. */
function drawGarland(g, W, t) {
  const cols = ['#E74C3C', '#F4D03F', '#21A35A', '#0051FF'];
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= W; x += 10) { const y = 14 + Math.sin((x / W) * Math.PI * 3) * 8; x ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  for (let i = 0; i < 14; i++) {
    const x = (i + 0.5) * (W / 14);
    const y = 18 + Math.sin((x / W) * Math.PI * 3) * 8;
    const on = (Math.floor(t * 2) + i) % 3 !== 0;
    g.fillStyle = cols[i % 4];
    g.globalAlpha = on ? 1 : 0.35;
    g.beginPath(); g.ellipse(x, y + 6, 4, 6, 0, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}

/** Hold off taps for a moment so a tap from the previous screen can't skip this one. */
function tapGuard(delay) {
  const t0 = performance.now();
  return () => performance.now() - t0 > delay * 1000;
}

// ------------------------------------------------------------------ welcome letter
/**
 * Short welcome letter.
 * Content: content.intro.letter. done() when Christophe accepts the mission.
 */
export function letterScene(app, done) {
  const L = app.content.intro.letter;
  let t = 0;
  const ready = tapGuard(0.5);
  const paper = el('div', { class: 'letter-paper scrollable' });
  const hint = el('div', { class: 'letter-hint passthrough' }, L.next ?? '');
  app.layer.append(el('div', { class: 'screen letter-screen' + (L.next ? '' : ' letter-short') }, [paper, hint]));

  // reveal queue (a short letter is a single block); optional parts are skipped when absent
  const blocks = [
    () => [
      L.stamp ? el('div', { class: 'letter-stamp' }, L.stamp) : null,
      L.date ? el('div', { class: 'letter-date' }, L.date) : null,
      el('div', { class: 'letter-greeting' }, L.greeting),
      ...L.paragraphs.map((p) => el('p', { class: 'letter-p' }, p)),
      L.closing ? el('p', { class: 'letter-closing' }, L.closing) : null,
      !L.signatures ? null : el('div', { class: 'letter-sigs' }, L.signatures.map((s) => {
        const ch = app.character(s.id);
        return el('div', { class: 'letter-sig' }, [
          ch ? AvatarSvg(ch, { size: 54, badge: false }) : null,
          el('span', { class: 'letter-sig-name' }, s.signature),
        ]);
      })),
      L.ps ? el('p', { class: 'letter-ps' }, L.ps) : null,
      el('button', { class: 'btn letter-accept', onclick: accept }, L.accept),
    ],
  ];
  let shown = 0;
  let lastTap = 0;
  let completeAt = 0;   // a double tap must not hit the button that has just appeared
  function reveal() {
    if (shown >= blocks.length) return;
    const nodes = blocks[shown++]().filter(Boolean);
    nodes.forEach((n) => n.classList.add('letter-reveal'));
    paper.append(...nodes);
    if (shown >= blocks.length) { hint.style.visibility = 'hidden'; completeAt = performance.now(); }
    requestAnimationFrame(() => paper.scrollTo({ top: paper.scrollHeight, behavior: 'smooth' }));
    app.sfx?.play?.('page');
  }
  function accept() { if (performance.now() - completeAt < 900) return; app.sfx?.play?.('horn'); done(); }
  reveal();

  return {
    update(dt) { t += dt; },
    render(g) {
      const { W, H } = app;
      const grd = g.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, '#0B1020'); grd.addColorStop(1, '#1B2A6B');
      g.fillStyle = grd; g.fillRect(0, 0, W, H);
      drawSnow(g, W, H, t, 60);
      drawGarland(g, W, t);
    },
    onInput(e) {
      if (!ready()) return;
      if (e.type !== 'tap' && e.type !== 'key') return;
      // reflex double-tap: one paragraph per deliberate tap
      const now = performance.now();
      if (now - lastTap < 350) return;
      lastTap = now;
      const complete = shown >= blocks.length;
      if (e.type === 'tap' && !complete) reveal();
      else if (e.type === 'key' && e.key === 'action') { if (complete) accept(); else reveal(); }
    },
  };
}

// ------------------------------------------------------------------ how-to card
/**
 * Simple illustrated rules card: content.howTo[key] = { kicker?, title, rows:[{icon, text}], button, location }.
 * Big icons, a few short lines, "J'ai compris !" button (or tap anywhere after a short delay).
 */
export function howToScene(app, done, { key }) {
  const C = app.content.howTo[key];
  let t = 0;
  // rows appear one by one, the button last; "tap anywhere" only once the card has had time to be read
  const STAGGER = 0.35, FIRST = 0.45;
  const btnAt = FIRST + C.rows.length * STAGGER + 0.2;
  const ready = tapGuard(Math.max(2.5, btnAt + 1.2));
  let gone = false;   // button click fires after the tap event: play the click sound once
  const go = () => { if (gone) return; gone = true; app.sfx?.play?.('confirm'); done(); };
  const btn = el('button', { class: 'btn howto-btn howto-stagger', onclick: () => { if (t >= btnAt) go(); } }, C.button);
  btn.style.animationDelay = btnAt + 's';
  app.layer.append(el('div', { class: 'screen howto-screen' }, [
    el('div', { class: 'howto-card' }, [
      C.kicker ? el('div', { class: 'howto-kicker' }, C.kicker) : null,
      el('div', { class: 'howto-title' }, C.title),
      ...C.rows.map((r, i) => {
        const row = el('div', { class: 'howto-row howto-stagger' }, [
          el('div', { class: 'howto-icon' }, r.icon),
          el('div', { class: 'howto-text' }, r.text),
        ]);
        row.style.animationDelay = (FIRST + i * STAGGER) + 's';
        return row;
      }),
      btn,
    ]),
  ]));
  app.sfx?.play?.('notify');
  return {
    update(dt) { t += dt; },
    render(g) {
      drawBackdrop(g, app, C.location ?? 'maurepas', t, { sign: false });
      g.fillStyle = 'rgba(11,16,32,0.62)'; g.fillRect(0, 0, app.W, app.H);
    },
    onInput(e) {
      if (!ready()) return;
      if (e.type === 'tap' || (e.type === 'key' && e.key === 'action')) go();
    },
  };
}

// ------------------------------------------------------------------ route map
/**
 * "Carnet de route" card shown before each step: stylised itinerary map,
 * car moving to the next stop, "Étape n/N", one-sentence preview, total score.
 * params: { stepId } -> content.routeMap.steps[stepId]
 *   step: { mode:'drive'|'ski'|'stop', from, to | at, icon?, next }
 */
export function routeMapScene(app, done, { stepId }) {
  const R = app.content.routeMap;
  const S = R.steps[stepId];
  const n = R.order.indexOf(stepId) + 1;
  const stops = R.stops;
  const locs = app.content.locations;
  const total = Math.max(0, Math.round(Object.values(app.state.scores).reduce((a, v) => a + (+v || 0), 0)));
  const { W, H } = app;

  // layout (logical px)
  const mapH = clamp(H - 490, 400, 580);
  const contentH = 130 + mapH + 215;
  const top = Math.max(66, Math.round((H - contentH) / 2));
  const map = { x: 40, y: top + 124, w: W - 80, h: mapH };
  const P = (i) => ({ x: map.x + stops[i].x * map.w, y: map.y + stops[i].y * map.h });

  // quadratic segment i -> i+1 (alternating bend)
  const ctrl = (i) => {
    const a = P(i), b = P(i + 1);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const k = (i % 2 ? -1 : 1) * 0.18 * len;
    return { x: (a.x + b.x) / 2 - (dy / len) * k, y: (a.y + b.y) / 2 + (dx / len) * k };
  };
  const segPt = (i, u) => {
    const a = P(i), b = P(i + 1), c = ctrl(i), v = 1 - u;
    return { x: v * v * a.x + 2 * v * u * c.x + u * u * b.x, y: v * v * a.y + 2 * v * u * c.y + u * u * b.y };
  };

  const moving = S.mode === 'drive' || S.mode === 'ski';
  const segIdx = moving ? S.from : S.at;      // segments before this one are done

  // stop steps: park the car and float the icon in the free space around the pin
  // (away from the label and from the route segments touching this stop)
  let parkPos = null, iconPos = null;
  if (!moving) {
    const i = S.at, p = P(i);
    const blocked = [stops[i].side === 'left' ? Math.PI : 0];
    if (i > 0) { const c = ctrl(i - 1); blocked.push(Math.atan2(c.y - p.y, c.x - p.x)); }
    if (i < stops.length - 1) { const c = ctrl(i); blocked.push(Math.atan2(c.y - p.y, c.x - p.x)); }
    const angDist = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
    const best = (r, prefUp) => {
      let bestA = -Math.PI / 2, bestS = -1;
      for (let k = 0; k < 16; k++) {
        const a = -Math.PI + (k / 16) * Math.PI * 2;
        const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
        if (x < map.x + 34 || x > map.x + map.w - 34 || y < map.y + 30 || y > map.y + map.h - 24) continue;
        const sc = Math.min(...blocked.map((b) => angDist(a, b))) + (prefUp ? -Math.sin(a) * 0.15 : 0);
        if (sc > bestS) { bestS = sc; bestA = a; }
      }
      blocked.push(bestA);
      return { x: p.x + Math.cos(bestA) * r, y: p.y + Math.sin(bestA) * r };
    };
    iconPos = best(64, true);
    parkPos = best(50, false);
  }
  const ANIM_START = 0.5, ANIM_LEN = moving ? 2.4 : 0.6;
  const animEnd = ANIM_START + ANIM_LEN;
  let t = 0;
  const ready = tapGuard(0.4);

  // what the previous step earned: shown in green, total rolls up from the old value while the car moves
  const prevId = R.order[n - 2];
  const gain = Math.max(0, Math.round(+(app.state.scores[prevId] ?? 0) || 0));
  const fromTotal = Math.max(0, total - gain);
  const fmtTotal = (v) => R.scoreLabel.replace('{s}', Math.round(v).toLocaleString('fr-FR'));
  const scoreEl = total > 0 ? el('div', { class: 'route-score' }, fmtTotal(gain > 0 ? fromTotal : total)) : null;
  const gainEl = gain > 0 && R.gainLabel ? el('div', { class: 'route-gain' }, R.gainLabel.replace('{s}', gain.toLocaleString('fr-FR'))) : null;
  const footer = el('div', { class: 'route-footer' }, [
    el('div', { class: 'route-next' }, S.next),
    gainEl,
    scoreEl,
    el('div', { class: 'route-tap' }, app.content.ui.tapToContinue + ' ▶'),
  ]);
  footer.style.top = (map.y + map.h + 22) + 'px';
  app.layer.append(el('div', { class: 'route-screen passthrough' }, [
    el('div', { class: 'route-title', style: `top:${top + 6}px` }, R.title),
    el('div', { class: 'route-step', style: `top:${top + 62}px` }, R.stepLabel.replace('{n}', n).replace('{total}', R.order.length)),
    footer,
  ]));

  function drawMap(g, u) {
    // land + sea
    g.save();
    roundRect(g, map.x, map.y, map.w, map.h, 18); g.clip();
    g.fillStyle = '#E8EFD9'; g.fillRect(map.x, map.y, map.w, map.h);
    // bocage dots
    g.fillStyle = 'rgba(94,140,58,0.25)';
    for (let i = 0; i < 40; i++) {
      const x = map.x + ((i * 97) % 100) / 100 * map.w, y = map.y + ((i * 61) % 100) / 100 * map.h;
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#9CC9E8';
    g.beginPath(); g.moveTo(map.x, map.y);
    R.coast.forEach(([cx, cy]) => g.lineTo(map.x + cx * map.w, map.y + cy * map.h));
    g.lineTo(map.x, map.y + map.h); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const y = map.y + map.h * (0.12 + i * 0.15), x = map.x + 10 + ((i * 7) % 3) * 6 + Math.sin(t * 1.5 + i) * 3;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 7, y - 5, x + 14, y); g.stroke();
    }
    g.restore();
    g.strokeStyle = 'rgba(11,16,32,0.25)'; g.lineWidth = 2;
    roundRect(g, map.x, map.y, map.w, map.h, 18); g.stroke();
    g.save();
    g.translate(map.x + 30, map.y + map.h * 0.5); g.rotate(-Math.PI / 2);
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = 'italic 15px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(R.seaLabel, 0, 0);
    g.restore();

    // route
    g.lineCap = 'round';
    for (let i = 0; i < stops.length - 1; i++) {
      const c = ctrl(i), a = P(i), b = P(i + 1);
      const done_ = i < segIdx, cur = moving && i === segIdx;
      g.setLineDash([]);
      if (done_ || (cur && u >= 1)) {
        g.strokeStyle = '#0051FF'; g.lineWidth = 6;
        g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(c.x, c.y, b.x, b.y); g.stroke();
        continue;
      }
      g.strokeStyle = '#8A93A6'; g.lineWidth = 4; g.setLineDash([2, 12]);
      g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(c.x, c.y, b.x, b.y); g.stroke();
      if (cur && u > 0) {
        g.setLineDash([]); g.strokeStyle = S.mode === 'ski' ? '#5DADE2' : '#0051FF'; g.lineWidth = 6;
        g.beginPath(); g.moveTo(a.x, a.y);
        for (let k = 1; k <= 24; k++) { const p = segPt(i, (k / 24) * u); g.lineTo(p.x, p.y); }
        g.stroke();
      }
    }
    g.setLineDash([]);

    // vehicle / icon
    if (moving) {
      const p = segPt(S.from, u);
      const a = P(S.from), b = P(S.from + 1);
      const bob = Math.sin(t * 10) * 1.2;
      if (S.mode === 'ski') {
        g.font = `44px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('⛷️', p.x, p.y - 30 + bob);
      } else {
        g.save(); g.translate(p.x, p.y - 20 + bob);
        if (b.x < a.x) g.scale(-1, 1);
        drawAlpineSide(g, 0, 0, 0.26, { wheelAngle: t * 12, glow: false });
        g.restore();
      }
    } else {
      drawAlpineSide(g, parkPos.x, parkPos.y, 0.26, { glow: false });
      if (S.icon) {
        const k = clamp((t - ANIM_START) / 0.5, 0, 1);
        g.globalAlpha = k;
        g.font = `48px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(S.icon, iconPos.x, iconPos.y + Math.sin(t * 3) * 5 - (1 - k) * 20);
        g.globalAlpha = 1;
      }
    }
    // stops (labels drawn over the vehicle so names stay readable)
    const target = moving ? S.to : S.at;
    stops.forEach((s, i) => {
      const p = P(i);
      const visited = i <= segIdx || (moving && i === target && u >= 1);
      if (i === target) {
        const pr = 16 + (Math.sin(t * 4) * 0.5 + 0.5) * 8;
        g.strokeStyle = 'rgba(244,208,63,0.9)'; g.lineWidth = 4;
        g.beginPath(); g.arc(p.x, p.y, pr, 0, Math.PI * 2); g.stroke();
      }
      g.fillStyle = visited ? '#0051FF' : '#fff';
      g.strokeStyle = '#0B1020'; g.lineWidth = 3;
      g.beginPath(); g.arc(p.x, p.y, 11, 0, Math.PI * 2); g.fill(); g.stroke();
      const loc = locs[s.loc];
      const right = s.side !== 'left';
      g.textAlign = right ? 'left' : 'right'; g.textBaseline = 'middle';
      const lx = p.x + (right ? 20 : -20), ly = p.y + (s.dy ?? 0);
      g.font = '900 20px "Arial Black", Arial, sans-serif';
      g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineJoin = 'round';
      g.strokeText(loc.name, lx, ly - 9); g.fillStyle = '#0B1020'; g.fillText(loc.name, lx, ly - 9);
      g.font = 'bold 15px Arial, sans-serif';
      g.strokeText(`(${loc.dept})`, lx, ly + 12); g.fillStyle = '#5B6478'; g.fillText(`(${loc.dept})`, lx, ly + 12);
    });

    if (S.mode === 'ski' || S.snow) {
      g.save(); roundRect(g, map.x, map.y, map.w, map.h, 18); g.clip(); g.translate(map.x, map.y);
      drawSnow(g, map.w, map.h, t, 30);
      g.restore();
    }
  }

  let sndStage = 0;   // 0: waiting, 1: car moving, 2: arrived, 3: score counted
  let shownTotal = -1;
  return {
    update(dt) {
      t += dt;
      if (sndStage === 0 && t >= ANIM_START) {
        sndStage = 1;
        if (moving && t < animEnd) app.sfx?.play?.('mapDrive', { dur: ANIM_LEN });
      }
      if (sndStage === 1 && t >= animEnd) { sndStage = 2; app.sfx?.play?.('pin'); }
      if (sndStage === 2 && gain > 0 && t >= animEnd + 0.3) { sndStage = 3; app.sfx?.play?.('coin', { level: 3 }); }
      if (scoreEl && gain > 0) {
        const k = easeOutCubic(clamp((t - ANIM_START) / ANIM_LEN, 0, 1));
        const v = fromTotal + gain * k;
        if (Math.round(v) !== shownTotal) { shownTotal = Math.round(v); scoreEl.textContent = fmtTotal(v); }
      }
    },
    render(g) {
      const grd = g.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, '#0B1020'); grd.addColorStop(1, '#1B2A6B');
      g.fillStyle = grd; g.fillRect(0, 0, W, H);
      drawSnow(g, W, H, t, 40);
      // paper card
      g.fillStyle = '#FBF6EA';
      roundRect(g, 18, top - 10, W - 36, contentH + 20, 24); g.fill();
      g.strokeStyle = '#C0392B'; g.lineWidth = 5; g.setLineDash([16, 10]);
      roundRect(g, 26, top - 2, W - 52, contentH + 4, 18); g.stroke();
      g.setLineDash([]);
      const u = easeOutCubic(clamp((t - ANIM_START) / ANIM_LEN, 0, 1));
      g.save(); drawMap(g, u); g.restore();
    },
    onInput(e) {
      if (!ready()) return;
      if (e.type === 'tap' || (e.type === 'key' && e.key === 'action')) {
        if (t < animEnd) { t = animEnd; return; }
        app.sfx?.play?.('click');
        done();
      }
    },
  };
}

// ------------------------------------------------------------------ flash info
export function flashInfoScene(app, done) {
  const fi = app.content.dialogues.jardArrivalFlashNews;
  let t = 0;
  const SKIP_AT = 1.6;   // banner + message have landed
  let shook = false;
  app.sfx?.play?.('flash');
  const msg = el('div', { class: 'passthrough flash-msg', style: 'position:absolute;left:30px;right:30px;top:560px;font-size:24px;line-height:1.35;text-align:center;color:#fff;text-shadow:0 2px 4px #000' }, fi.message);
  const hint = el('div', { class: 'passthrough flash-hint' }, el('span', { class: 'route-tap' }, app.content.ui.tapToContinue + ' ▶'));
  app.layer.append(msg, hint);
  return {
    update(dt) {
      t += dt;
      if (!shook && t >= 0.32) { shook = true; app.shake?.(); app.vibrate?.(40); }
      if (t >= SKIP_AT) hint.classList.add('ready');
    },
    render(g) {
      const { W, H } = app;
      drawBackdrop(g, app, 'jard', t, { sign: false });
      g.fillStyle = 'rgba(8,12,30,0.72)'; g.fillRect(0, 0, W, H);
      // snow
      g.fillStyle = '#fff';
      for (let i = 0; i < 70; i++) {
        const x = (i * 83 + Math.sin(t * 1.3 + i) * 25 + 1000) % W;
        const y = (i * 41 + t * (50 + (i % 5) * 15)) % H;
        g.beginPath(); g.arc(x, y, 1.5 + (i % 3), 0, Math.PI * 2); g.fill();
      }
      // channel bug
      g.fillStyle = '#E74C3C'; g.fillRect(24, 60, 210, 40);
      g.fillStyle = '#fff'; g.font = 'bold 20px Arial'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(fi.channel, 34, 80);
      if (Math.floor(t * 2) % 2 === 0) { g.fillStyle = '#E74C3C'; g.beginPath(); g.arc(W - 150, 80, 8, 0, 7); g.fill(); }
      g.fillStyle = '#fff'; g.fillText(fi.live, W - 134, 80);
      // headline
      g.textAlign = 'center';
      g.font = '900 38px "Arial Black", Arial';
      g.fillStyle = '#F4D03F';
      g.fillText(fi.headline, W / 2, 200, W - 40);
      // blinking red banner, slides in from the left
      const on = Math.floor(t * 3) % 2 === 0;
      const bx = -(1 - easeOutBack(clamp((t - 0.05) / 0.3, 0, 1))) * W;
      g.save(); g.translate(bx, 0);
      g.fillStyle = on ? '#E74C3C' : '#B03A2E';
      roundRect(g, 16, 260, W - 32, 220, 14); g.fill();
      g.fillStyle = '#fff'; g.font = '900 34px "Arial Black", Arial';
      wrap(g, fi.banner, W / 2, 330, W - 70, 44);
      g.restore();
      // ticker
      g.fillStyle = '#F4D03F'; g.fillRect(0, H - 120, W, 50);
      g.fillStyle = '#0B1020'; g.font = 'bold 22px Arial'; g.textAlign = 'left';
      const tw = g.measureText(fi.ticker + '   •   ').width;
      const off = (t * 140) % tw;
      for (let x = -off; x < W; x += tw) g.fillText(fi.ticker + '   •   ', x, H - 95);
    },
    onInput(e) { if (t >= SKIP_AT && (e.type === 'tap' || (e.type === 'key' && e.key === 'action'))) { app.sfx?.play?.('click'); done(); } },
  };
}

function wrap(g, text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width > maxW && line) { g.fillText(line, x, yy); line = w; yy += lh; }
    else line = test;
  }
  if (line) g.fillText(line, x, yy);
}

// ------------------------------------------------------------------ end
export function computeRank(content, total) {
  let r = content.ranks[0];
  for (const k of content.ranks) if (total >= k.min) r = k;
  return r.title;
}

/** params: { rows: [{label, score}], total, rankTitle, relaysHit } */
export function endScene(app, done, { rows, total, rankTitle, relaysHit }) {
  const { ui } = app.content;
  let t = 0;
  let alive = true;
  app.sfx?.play?.('victory');

  // ---- saving: the score is never lost by tapping Rejouer / Classement
  let savedRow = null, saving = null, warned = false;
  const input = el('input', { class: 'text-input', type: 'text', maxlength: '20', placeholder: ui.endNamePlaceholder, autocomplete: 'off' });
  try { input.value = localStorage.getItem('op85_name') ?? ''; } catch { /* storage blocked */ }
  const status = el('div', { class: 'end-status' });
  const submit = el('button', { class: 'btn', style: 'width:100%' }, ui.endSubmit);
  const shakeInput = () => { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 400); };
  /** Save once (re-entrant). Resolves with the row, or null on failure. */
  function save(name) {
    if (savedRow) return Promise.resolve(savedRow);
    if (saving) return saving;
    submit.disabled = true; submit.textContent = ui.endSubmitting;
    try { localStorage.setItem('op85_name', name); } catch { /* storage blocked */ }
    saving = submitScore({ player_name: name, score: total, relays_hit: relaysHit })
      .then((row) => { savedRow = row ?? { id: null }; return savedRow; })
      .catch((err) => {
        console.error(err);
        if (alive) { status.textContent = ui.endSaveError; submit.disabled = false; submit.textContent = ui.endSubmit; }
        return null;
      })
      .finally(() => { saving = null; });
    return saving;
  }
  submit.addEventListener('click', async () => {
    const name = input.value.trim().slice(0, 20);
    if (!name) { input.focus(); shakeInput(); return; }
    const row = await save(name);
    if (!row || !alive) return;
    app.sfx?.play?.('bonus');
    done({ action: 'leaderboard', highlight: row.id ?? null });
  });
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !submit.disabled) submit.click(); });
  /** Rejouer / Classement: auto-save when a name is typed, else warn once before leaving. */
  async function leave(action) {
    if (saving) return;
    const name = input.value.trim().slice(0, 20);
    if (!savedRow && name) { await save(name); if (!alive || !savedRow) return; }
    if (!alive) return;
    if (!savedRow && !name && !warned) {
      warned = true;
      status.textContent = ui.endUnsavedWarn;
      shakeInput();
      app.sfx?.play?.('error');
      return;
    }
    app.sfx?.play?.('confirm');
    done({ action, highlight: savedRow?.id ?? null });
  }

  // ---- layout
  const rowEls = rows.map((r) => el('tr', { class: 'end-pending' }, [el('td', {}, r.label), el('td', {}, r.score.toLocaleString('fr-FR'))]));
  const totalCell = el('td', {}, '0');
  const totalRow = el('tr', { class: 'total end-pending' }, [el('td', {}, ui.endTotal), totalCell]);
  const table = el('table', { class: 'score-table' }, [...rowEls, totalRow]);
  const family = el('div', { style: 'display:flex;flex-wrap:wrap;justify-content:center;gap:2px;flex-shrink:0' },
    FAMILY.map((id) => AvatarSvg(app.character(id), { size: 34 })));
  const actions = el('div', { class: 'end-actions' }, [
    el('div', { class: 'panel no-game-input', style: 'display:flex;flex-direction:column;gap:10px' }, [input, submit, status]),
    el('div', { style: 'display:flex;gap:12px;width:100%' }, [
      el('button', { class: 'btn secondary end-btn', onclick: () => leave('replay') }, ui.endReplay),
      el('button', { class: 'btn excel end-btn', onclick: () => leave('leaderboard') }, ui.endSeeBoard),
    ]),
  ]);
  app.layer.append(el('div', { class: 'screen scrollable', style: 'padding-top:52px;gap:8px;overflow-y:auto;touch-action:pan-y' }, [
    el('div', { style: 'font-family:var(--font-display);font-size:38px;text-shadow:0 3px 0 #0051FF' }, ui.endTitle),
    ui.endSubtitle ? el('div', { style: 'font-size:26px;font-weight:700;color:#F4D03F;text-align:center' }, ui.endSubtitle) : null,
    app.H >= 1000 ? family : null,   // short phones (H 900): no room, keep Rejouer/Classement on screen
    el('div', { class: 'panel' }, table),
    actions,
  ]));

  // ---- reveal timeline: rows one by one, total rolls up, rank pops, then the buttons
  const ROW0 = 0.6, STEP = 0.28;
  const COUNT_AT = ROW0 + rows.length * STEP + 0.15, COUNT_LEN = 1.2;
  const RANK_AT = COUNT_AT + COUNT_LEN + 0.2, UI_AT = RANK_AT + 0.6;
  let rowsShown = 0, stage = 0, silent = false, shownTotal = -1;
  const confetti = [];
  const CONF_COLS = ['#E74C3C', '#F4D03F', '#21A35A', '#0051FF', '#ffffff'];
  function burst() {
    for (let i = 0; i < 90; i++) {
      confetti.push({
        x: app.W * (0.15 + Math.random() * 0.7), y: app.H * 0.35 + (Math.random() - 0.5) * 80,
        vx: (Math.random() - 0.5) * 520, vy: -260 - Math.random() * 420,
        r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, w: 6 + Math.random() * 6, h: 10 + Math.random() * 8,
        c: CONF_COLS[i % CONF_COLS.length], flake: i % 6 === 0,
      });
    }
  }
  // a reflex tap carried over from the last dialogue must not skip the payoff
  function skipReveal() { if (t > 0.8 && t < RANK_AT) { silent = true; t = RANK_AT; } }

  return {
    update(dt) {
      t += dt;
      while (rowsShown < rowEls.length && t >= ROW0 + rowsShown * STEP) {
        rowEls[rowsShown].classList.replace('end-pending', 'end-shown');
        if (!silent) app.sfx?.play?.('coin', { level: rowsShown + 1 });
        rowsShown++;
      }
      if (stage === 0 && t >= COUNT_AT) { stage = 1; totalRow.classList.replace('end-pending', 'end-shown'); }
      if (stage >= 1) {
        const k = easeOutCubic(clamp((t - COUNT_AT) / COUNT_LEN, 0, 1));
        const v = Math.round(total * k);
        if (v !== shownTotal) {
          shownTotal = v; totalCell.textContent = v.toLocaleString('fr-FR');
          if (!silent && k < 1) app.sfx?.play?.('tick', { n: 5 * (1 - k) });
        }
      }
      if (stage === 1 && t >= RANK_AT) {
        stage = 2;
        app.sfx?.play?.('bonus');
        app.shake?.(); app.vibrate?.(40);
        burst();
      }
      if (stage === 2 && t >= UI_AT) { stage = 3; actions.classList.add('shown'); }
      for (const p of confetti) {
        p.vy += 520 * dt; p.vx *= 0.985; p.vy = Math.min(p.vy, p.flake ? 90 : 240);
        p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      }
      for (let i = confetti.length - 1; i >= 0; i--) if (confetti[i].y > app.H + 30) confetti.splice(i, 1);
    },
    render(g) {
      drawBackdrop(g, app, 'sainthilaire', t, { sign: false });
      g.fillStyle = 'rgba(11,16,32,0.55)'; g.fillRect(0, 0, app.W, app.H);
      drawSnow(g, app.W, app.H, t, 30);
      for (const p of confetti) {
        g.save(); g.translate(p.x, p.y); g.rotate(p.r);
        g.fillStyle = p.c;
        if (p.flake) { g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill(); }
        else g.fillRect(-p.w / 2, -p.h / 2, p.w, Math.abs(Math.cos(p.r)) * p.h + 2);
        g.restore();
      }
    },
    onInput(e) {
      if (t < UI_AT) { if (e.type === 'tap' || (e.type === 'key' && e.key === 'action')) skipReveal(); return; }
      if (e.type === 'key' && e.key === 'escape') leave('leaderboard');
    },
    destroy() { alive = false; },
  };
}

// ------------------------------------------------------------------ leaderboard
export function leaderboardScene(app, done, { highlight = null } = {}) {
  const { ui } = app.content;
  let t = 0;
  let rows = [];
  const body = el('tbody');
  const info = el('div', { style: 'font-size:17px;opacity:.8;text-align:center' }, '…');
  const csvBtn = el('button', { class: 'btn excel small', style: 'width:100%' }, '📊 ' + ui.csvExport);
  csvBtn.addEventListener('click', () => { app.sfx?.play?.('bonus'); exportCsv(rows, ui.csvFilename); });
  const table = el('table', { class: 'board' }, [
    el('thead', {}, el('tr', {}, (ui.boardHeaders ?? ['#', 'Joueur', 'Score', 'Relais']).map((h) => el('th', {}, h)))),
    body,
  ]);
  const boardPanel = el('div', { class: 'panel scrollable', style: 'flex:1;overflow:auto;padding:8px;touch-action:pan-y;position:relative' }, table);
  app.layer.append(el('div', { class: 'screen', style: 'padding-top:60px' }, [
    el('div', { style: 'font-family:var(--font-display);font-size:34px;text-shadow:0 3px 0 #217346' }, ui.boardTitle),
    info,
    boardPanel,
    csvBtn,
    el('button', { class: 'btn secondary small', style: 'width:100%', onclick: () => { app.sfx?.play?.('back'); done({ action: 'back' }); } }, ui.boardBack),
  ]));
  let alive = true;
  function show(r) {
    rows = r;
    body.replaceChildren();
    if (!r.length) { body.append(el('tr', {}, el('td', { colspan: '4' }, ui.boardEmpty))); return; }
    r.forEach((row, i) => {
      const medal = ['🥇', '🥈', '🥉'][i] ?? String(i + 1);
      body.append(el('tr', { class: row.id != null && row.id === highlight ? 'me' : '' }, [
        el('td', {}, medal),
        el('td', { style: 'font-weight:700' }, row.player_name),
        el('td', { class: 'num' }, Number(row.score).toLocaleString('fr-FR')),
        el('td', { class: 'num' }, `${row.relays_hit ?? 0}/3`),
      ]));
    });
    // bring the highlighted row into view inside the panel only (scrollIntoView could also scroll the frame)
    requestAnimationFrame(() => {
      const me = body.querySelector('tr.me');
      if (me) boardPanel.scrollTop = Math.max(0, me.offsetTop + table.offsetTop - boardPanel.clientHeight / 2 + me.offsetHeight / 2);
    });
  }
  // the device's own copy first, then the whole family once the network answers
  const known = readBoard(50);
  if (known.length) show(known); else body.append(el('tr', {}, el('td', { colspan: '4' }, '…')));
  fetchBoard(50).then(({ rows: r, shared }) => {
    if (!alive) return;
    info.textContent = shared ? ui.boardOnline : ui.boardUnreachable;
    show(r);
  }).catch((err) => { body.replaceChildren(el('tr', {}, el('td', { colspan: '4' }, String(err?.message ?? err)))); });
  return {
    update(dt) { t += dt; },
    onInput(e) { if (e.type === 'key' && e.key === 'escape') done({ action: 'back' }); },
    destroy() { alive = false; },
    render(g) {
      const grd = g.createLinearGradient(0, 0, 0, app.H);
      grd.addColorStop(0, '#0B1020'); grd.addColorStop(1, '#14502f');
      g.fillStyle = grd; g.fillRect(0, 0, app.W, app.H);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      for (let x = 0; x < app.W; x += 36) g.fillRect(x, 0, 1, app.H);
      for (let y = (t * 10) % 24; y < app.H; y += 24) g.fillRect(0, y, app.W, 1);
    },
  };
}

// ------------------------------------------------------------------ family photo finale
/**
 * "Photo de famille" — the true ending, after the ski finale and before the score.
 *  setup     : the 8 avatars hop one by one into a 2-row group photo in front of the lit house
 *  countdown : « Souriez ! 3… 2… 1… » -> white flash + shutter
 *  photo     : the shot becomes a Polaroid (develops, handwritten caption, confetti, family cheers)
 *  message   : personal card from the family (content.familyPhoto.message) -> « Voir mon score » -> done()
 * Every beat waits for the player (tap / Space / Enter), with minimum display times.
 */
const PHOTO_BACK = ['kid_1', 'kid_2', 'kid_3', 'brother'];
const PHOTO_FRONT = ['parent_1', 'christophe', 'wife', 'parent_2'];
const PHOTO_ORDER = ['parent_1', 'parent_2', 'wife', 'kid_1', 'kid_2', 'kid_3', 'brother', 'christophe'];
const PHOTO_SLOT_X = [-192, -64, 64, 192];
const HAND_FONT = '"Segoe Print","Bradley Hand","Noteworthy","Comic Sans MS",cursive';
const PH_FW = 600;                    // polaroid frame width in stage units (30 px border, 110 px caption strip)
const ARRIVE_DUR = 0.75;

export function familyPhotoScene(app, done) {
  const P = app.content.familyPhoto;
  const W = app.W;
  const horizon = () => app.H * 0.5;
  const extra = () => clamp((app.H - 900) * 0.35, 0, 100);   // tall phones: the group stands lower
  const cropY = () => horizon() - 205;
  const cropH = () => 550 + extra();          // stage height that becomes the photo
  const frameH = () => cropH() + 140;

  // ---- cast
  const people = PHOTO_ORDER.map((id, k) => {
    const ch = app.character(id);
    const back = PHOTO_BACK.includes(id);
    const slot = back ? PHOTO_BACK.indexOf(id) : PHOTO_FRONT.indexOf(id);
    const hero = id === 'christophe';
    return {
      id, ch, img: avatarImage(ch.avatar), back, slot, hero,
      size: hero ? 132 : back ? 104 : 118,
      arriveAt: 0.7 + k * 0.55 + (hero ? 0.45 : 0),
      side: slot < 2 ? -1 : 1,
      landed: false,
      phase: k * 0.9,
    };
  });
  const drawList = [...people].sort((a, b) => (a.back === b.back ? 0 : a.back ? -1 : 1));   // back row first
  const hero = people.find((p) => p.hero);
  const CROWN_AT = hero.arriveAt + ARRIVE_DUR + 0.15;
  const READY_AT = CROWN_AT + 0.9;

  // ---- static background (pre-rendered once per canvas size)
  let bg = null, bgKey = '';
  function ensureBg() {
    const r = app.dpr * app.scale;
    const key = `${app.H}|${r.toFixed(3)}`;
    if (bg && key === bgKey) return;
    bgKey = key;
    bg = bg || document.createElement('canvas');
    bg.width = Math.max(1, Math.round(W * r));
    bg.height = Math.max(1, Math.round(app.H * r));
    const o = bg.getContext('2d');
    o.setTransform(r, 0, 0, r, 0, 0);
    drawBackdrop(o, app, 'sainthilaire', 0, { sign: false });
    const hz = horizon();
    // the black Austral, parked by the house with a big red ribbon
    const cx = 452, cy = hz + 62, s = 0.52;
    drawAlpineSide(o, cx, cy, s, { glow: false });
    o.save(); o.translate(cx, cy); o.scale(s, s);
    o.fillStyle = '#D62828';
    o.fillRect(2, -121, 16, 101);                          // ribbon wrapped around the body
    o.fillStyle = 'rgba(255,255,255,0.25)'; o.fillRect(4, -121, 3, 101);
    o.translate(10, -124);
    o.fillStyle = '#E63946';
    for (const sgn of [-1, 1]) {                            // bow loops
      o.beginPath(); o.ellipse(sgn * 22, -14, 24, 14, sgn * -0.5, 0, Math.PI * 2); o.fill();
    }
    o.fillStyle = '#B71C1C';
    for (const sgn of [-1, 1]) { o.beginPath(); o.moveTo(0, -4); o.lineTo(sgn * 26, 22); o.lineTo(sgn * 14, 24); o.closePath(); o.fill(); }
    o.fillStyle = '#C62828'; o.beginPath(); o.arc(0, -6, 9, 0, Math.PI * 2); o.fill();
    o.restore();
    // wreath on the door
    const hx = W * 0.3, hw = 220, hy = hz + 60;
    o.strokeStyle = '#1E7B3A'; o.lineWidth = 6;
    o.beginPath(); o.arc(hx + hw / 2, hy - 38, 11, 0, Math.PI * 2); o.stroke();
    o.fillStyle = '#E74C3C'; o.beginPath(); o.arc(hx + hw / 2, hy - 27, 4, 0, Math.PI * 2); o.fill();
  }

  /** Fairy lights along the roof and the eave of the house (twinkling). */
  function drawFairyLights(g, tt) {
    const hz = horizon();
    const hx = W * 0.3, hw = 220, eave = hz + 60 - 150, apex = eave - hw * 0.45;
    const pts = [];
    const seg = (x0, y0, x1, y1, n) => { for (let i = 0; i < n; i++) { const u = i / n; pts.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 4]); } };
    seg(hx - 8, eave, hx + hw / 2, apex, 8);
    seg(hx + hw / 2, apex, hx + hw + 8, eave, 8);
    pts.push([hx + hw + 8, eave]);
    seg(hx, eave + 6, hx + hw, eave + 6, 10);
    const cols = ['#FF5A4F', '#FFD54F', '#4CD964', '#5AB4FF'];
    g.strokeStyle = 'rgba(20,30,20,0.7)'; g.lineWidth = 1.5;
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    pts.forEach(([x, y], i) => {
      const on = 0.55 + 0.45 * Math.sin(tt * 3 + i * 1.7);
      g.fillStyle = cols[i % 4];
      g.globalAlpha = 0.25 * on;
      g.beginPath(); g.arc(x, y + 4, 8, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.6 + 0.4 * on;
      g.beginPath(); g.arc(x, y + 4, 3.2, 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;
  }

  function drawCrown(g, x, y, s = 1) {
    g.save(); g.translate(x, y); g.scale(s, s);
    g.fillStyle = '#F4D03F'; g.strokeStyle = '#B7950B'; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-24, 0); g.lineTo(-26, -24); g.lineTo(-13, -12); g.lineTo(0, -30); g.lineTo(13, -12); g.lineTo(26, -24); g.lineTo(24, 0);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#E74C3C'; g.beginPath(); g.arc(0, -8, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2E86DE'; g.beginPath(); g.arc(-13, -6, 3, 0, Math.PI * 2); g.arc(13, -6, 3, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; for (const [cx, cy] of [[-26, -24], [0, -30], [26, -24]]) { g.beginPath(); g.arc(cx, cy, 3, 0, Math.PI * 2); g.fill(); }
    g.restore();
  }

  function drawBadge(g, text, x, y, color, dark = false) {
    g.font = 'bold 16px system-ui, "Segoe UI", Arial, sans-serif';
    const w = g.measureText(text).width + 20;
    g.fillStyle = color;
    roundRect(g, x - w / 2, y - 12, w, 24, 12); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = dark ? '#0B1020' : '#fff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, x, y + 1);
  }

  /** Whole "stage" (background + family) in screen coordinates; cheer = bounce amount 0..1. */
  function drawStage(g, st, tt, cheer) {
    g.drawImage(bg, 0, 0, W, app.H);
    drawFairyLights(g, tt);
    const hz = horizon();
    // snow-shadow under the group
    g.fillStyle = 'rgba(60,80,120,0.18)';
    g.beginPath(); g.ellipse(W / 2, hz + extra() + 330, 250, 26, 0, 0, Math.PI * 2); g.fill();
    for (const p of drawList) {
      const u = clamp((st - p.arriveAt) / ARRIVE_DUR, 0, 1);
      if (u <= 0) continue;
      const tx = W / 2 + PHOTO_SLOT_X[p.slot];
      const ty = hz + extra() + (p.back ? 138 : 255) + (p.hero ? 8 : 0);
      const sx = p.side < 0 ? -90 : W + 90;
      let x = sx + (tx - sx) * easeOutBack(u);
      let y = ty - Math.abs(Math.sin(u * Math.PI * 3)) * (1 - u) * 56;
      let sqx = 1, sqy = 1;
      const land = st - p.arriveAt - ARRIVE_DUR;
      if (land >= 0 && land < 0.3) { const q = Math.sin((land / 0.3) * Math.PI) * 0.09; sqx = 1 + q; sqy = 1 - q; }
      if (u >= 1) y += cheer > 0 ? -Math.abs(Math.sin(tt * 6 + p.phase)) * 13 * cheer : Math.sin(tt * 2 + p.phase) * 2;
      const s = p.size;
      // shadow
      g.fillStyle = 'rgba(20,30,60,0.22)';
      g.beginPath(); g.ellipse(tx, ty + s * 0.5, s * 0.36, 7, 0, 0, Math.PI * 2); g.fill();
      if (p.img.complete && p.img.naturalWidth) {
        g.save(); g.translate(x, y + s / 2); g.scale(sqx, sqy);
        g.drawImage(p.img, -s / 2, -s, s, s);
        g.restore();
      }
      if (u >= 1) {
        if (p.back) drawBadge(g, p.ch.name, x, y - s / 2 - 12, p.ch.avatar.badgeColor);
        else if (p.hero) drawBadge(g, `${p.ch.name} · ${P.heroBadge}`, x, y + s / 2 - 2, '#F4D03F', true);
        else drawBadge(g, p.ch.name, x, y + s / 2 - 4, p.ch.avatar.badgeColor);
      }
      if (p.hero && st >= CROWN_AT) {
        const c = clamp((st - CROWN_AT) / 0.5, 0, 1);
        const cy = y - s / 2 + 6;
        drawCrown(g, x, cy - (1 - easeOutBack(c)) * 160, 0.85);
      }
    }
  }

  // ---- polaroid transform: frame centre (cx, cy), scale k, rotation rot
  const poseFull = () => ({ cx: W / 2, cy: cropY() + frameH() / 2 - 30, k: 1, rot: 0 });
  const posePhoto = () => { const k = Math.min(440 / PH_FW, (app.H * 0.6) / frameH()); return { cx: W / 2, cy: app.H * 0.46, k, rot: -0.05 }; };
  const MSG_TOP = 18;
  const msgFrameH = () => clamp(app.H * 0.35, 300, 430);
  const poseMsg = () => { const fh = msgFrameH(); return { cx: W / 2, cy: MSG_TOP + fh / 2, k: fh / frameH(), rot: 0.035 }; };
  const mix = (a, b, u) => ({ cx: a.cx + (b.cx - a.cx) * u, cy: a.cy + (b.cy - a.cy) * u, k: a.k + (b.k - a.k) * u, rot: a.rot + (b.rot - a.rot) * u });

  function drawPolaroid(g, pose, frameA, develop, captionU, st, tt, cheer) {
    g.save();
    g.translate(pose.cx, pose.cy); g.rotate(pose.rot); g.scale(pose.k, pose.k);
    const fh = frameH(), sh = cropH(), top = -fh / 2, py = top + 30;
    if (frameA > 0) {
      g.globalAlpha = frameA;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(g, -PH_FW / 2 + 10, top + 16, PH_FW, fh, 8); g.fill();
      g.fillStyle = '#FBFAF4';
      roundRect(g, -PH_FW / 2, top, PH_FW, fh, 8); g.fill();
      g.globalAlpha = 1;
    }
    g.save();
    g.beginPath(); g.rect(-270, py, 540, sh); g.clip();
    g.translate(-270, py - cropY());
    drawStage(g, st, tt, cheer);
    g.restore();
    if (develop < 1) {                       // instant photo developing: milky veil fades out
      g.fillStyle = `rgba(235,230,215,${(1 - develop) * 0.85})`;
      g.fillRect(-270, py, 540, sh);
    }
    if (captionU > 0) {                      // handwritten caption, "written" left to right
      g.save();
      g.font = `bold 34px ${HAND_FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = Math.min(540, g.measureText(P.caption).width);
      g.beginPath(); g.rect(-tw / 2 - 10, py + sh, (tw + 20) * captionU, 110); g.clip();
      g.fillStyle = '#23306B';
      g.fillText(P.caption, 0, py + sh + 56, 540);
      g.restore();
    }
    g.restore();
  }

  // ---- confetti
  const confetti = [];
  const CONF_COLS = ['#E74C3C', '#F4D03F', '#21A35A', '#0051FF', '#ffffff'];
  function burst(n = 110) {
    for (let i = 0; i < n; i++) {
      confetti.push({
        x: W * (0.1 + Math.random() * 0.8), y: app.H * 0.4 + (Math.random() - 0.5) * 120,
        vx: (Math.random() - 0.5) * 560, vy: -280 - Math.random() * 440,
        r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, w: 6 + Math.random() * 6, h: 10 + Math.random() * 8,
        c: CONF_COLS[i % CONF_COLS.length], flake: i % 6 === 0,
      });
    }
  }

  // ---- DOM: hint pill + message card
  const hintText = el('span', { class: 'route-tap' }, P.readyHint);
  const hint = el('div', { class: 'passthrough flash-hint' }, hintText);
  app.layer.append(hint);
  let card = null, cardBtn = null;
  function buildCard() {
    cardBtn = el('button', { class: 'btn photo-card-btn', onclick: finish }, P.button);
    const fs = clamp(17 + (app.H - 900) / 110, 17, 20).toFixed(1);
    card = el('div', { class: 'photo-card no-game-input', style: `top:${Math.round(MSG_TOP + msgFrameH() + 14)}px;--photo-fs:${fs}px` }, [
      el('div', { class: 'photo-card-body scrollable' }, [
        el('div', { class: 'photo-card-title' }, P.title),
        ...P.message.map((m, i) => el('p', { class: 'photo-card-p', style: `animation-delay:${0.35 + i * 0.25}s` }, m)),
        el('div', { class: 'photo-card-sig', style: `animation-delay:${0.35 + P.message.length * 0.25}s` }, P.signature.replace(/-/g, '\u2011')),   // no line break inside « Jean-Philippe »
      ]),
      cardBtn,
    ]);
    app.layer.append(card);
  }

  // ---- beats
  let t = 0, st = 0, bt = 0, beat = 'setup';
  let flash = 0, countN = -1, clapped = false, ducked = false, skipT = -1;
  const COUNT_STEP = 0.85, COUNT0 = 1.0, FLASH_AT = COUNT0 + 3 * COUNT_STEP;
  const PHOTO_READY = 2.3, MSG_BTN = 1.8;
  const setBeat = (b) => { beat = b; bt = 0; hint.classList.remove('ready'); };
  let finished = false;
  function finish() {
    if (finished || beat !== 'message' || bt < MSG_BTN) return;
    finished = true;
    app.sfx?.play?.('confirm');
    done();
  }

  return {
    update(dt) {
      t += dt; bt += dt;
      if (beat === 'setup') {
        st += dt;
        for (const p of people) {
          if (!p.landed && st >= p.arriveAt + ARRIVE_DUR * 0.8) {
            p.landed = true;
            app.sfx?.play?.('pop', { level: PHOTO_ORDER.indexOf(p.id) + 1 });
          }
        }
        if (!hero.crowned && st >= CROWN_AT + 0.35) { hero.crowned = true; app.sfx?.play?.('bonus'); app.vibrate?.(30); }
        if (st >= READY_AT && !hint.classList.contains('ready')) { hintText.textContent = P.readyHint; hint.classList.add('ready'); }
      } else if (beat === 'countdown') {
        const n = bt < COUNT0 ? -1 : Math.floor((bt - COUNT0) / COUNT_STEP);
        if (n !== countN && n >= 0 && n < 3) { countN = n; app.sfx?.play?.('countdown'); }
        if (bt >= FLASH_AT) {
          setBeat('photo');
          flash = 1;
          app.sfx?.play?.('shutter');
          app.vibrate?.(50);
        }
      } else if (beat === 'photo') {
        if (!clapped && bt >= 0.45) { clapped = true; burst(); app.sfx?.play?.('clap'); app.sfx?.play?.('bonus'); }
        if (ducked && bt >= 0.9) { ducked = false; app.sfx?.music?.duck?.(false, 'photo'); }
        if (bt >= PHOTO_READY && !hint.classList.contains('ready')) { hintText.textContent = P.photoHint; hint.classList.add('ready'); }
      } else if (beat === 'message') {
        if (bt >= MSG_BTN) cardBtn?.classList.add('shown');
      }
      flash = Math.max(0, flash - dt * 1.6);
      for (const p of confetti) {
        p.vy += 520 * dt; p.vx *= 0.985; p.vy = Math.min(p.vy, p.flake ? 90 : 220);
        p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      }
      for (let i = confetti.length - 1; i >= 0; i--) if (confetti[i].y > app.H + 30) confetti.splice(i, 1);
    },
    render(g) {
      ensureBg();
      const { H } = app;
      if (beat === 'setup' || beat === 'countdown') {
        drawStage(g, st, t, 0);
        drawSnow(g, W, H, t, 45);
        drawGarland(g, W, t);
        g.textAlign = 'center'; g.textBaseline = 'middle';
        if (beat === 'setup') {
          g.font = `bold 19px ${'system-ui, "Segoe UI", Arial, sans-serif'}`;
          g.fillStyle = '#F4D03F';
          g.fillText(P.setupKicker, W / 2, 80);
          g.font = '900 30px "Arial Black", Arial, sans-serif';
          g.lineWidth = 6; g.strokeStyle = 'rgba(11,16,32,0.75)'; g.lineJoin = 'round';
          g.strokeText(P.setupTitle, W / 2, 120, W - 40);
          g.fillStyle = '#fff'; g.fillText(P.setupTitle, W / 2, 120, W - 40);
        } else {
          // camera + « Souriez ! » + big 3-2-1
          const top = Math.max(70, cropY() * 0.28);
          g.font = `52px ${EMOJI_FONT}`;
          g.fillText('📷', W / 2 - 120, top + 26);
          g.font = '900 40px "Arial Black", Arial, sans-serif';
          g.lineWidth = 7; g.strokeStyle = 'rgba(11,16,32,0.8)'; g.lineJoin = 'round';
          g.strokeText(P.smile, W / 2 + 30, top + 28); g.fillStyle = '#F4D03F'; g.fillText(P.smile, W / 2 + 30, top + 28);
          if (countN >= 0) {
            const local = (bt - COUNT0 - countN * COUNT_STEP) / COUNT_STEP;
            const sc = 0.6 + 0.4 * easeOutBack(clamp(local / 0.35, 0, 1));
            g.save(); g.translate(W / 2, top + 120); g.scale(sc, sc);
            g.globalAlpha = 1 - clamp((local - 0.75) / 0.25, 0, 1) * 0.6;
            g.font = '900 96px "Arial Black", Arial, sans-serif';
            g.lineWidth = 10; g.strokeStyle = 'rgba(11,16,32,0.85)';
            g.strokeText(P.countdown[countN], 0, 0); g.fillStyle = '#fff'; g.fillText(P.countdown[countN], 0, 0);
            g.restore();
          }
        }
      } else {
        // dimmed scene behind the polaroid
        g.drawImage(bg, 0, 0, W, H);
        drawFairyLights(g, t);
        g.fillStyle = `rgba(11,16,32,${0.62 * clamp(beat === 'photo' ? bt / 0.6 : 1, 0, 1)})`;
        g.fillRect(0, 0, W, H);
        drawSnow(g, W, H, t, 40);
        drawGarland(g, W, t);
        let pose, develop, captionU;
        if (beat === 'photo') {
          pose = mix(poseFull(), posePhoto(), easeOutBack(clamp(bt / 0.8, 0, 1)));
          develop = clamp(bt / 1.6, 0, 1);
          captionU = clamp((bt - 0.9) / 1.2, 0, 1);
        } else {
          pose = mix(posePhoto(), poseMsg(), easeOutCubic(clamp(bt / 0.7, 0, 1)));
          develop = 1; captionU = 1;
        }
        const frameA = beat === 'photo' ? clamp(bt / 0.35, 0, 1) : 1;
        drawPolaroid(g, pose, frameA, develop, captionU, st, t, beat === 'photo' ? clamp((bt - 0.4) / 0.4, 0, 1) : 1);
        if (beat === 'photo' && bt < 1.2) {   // « Clic ! » stamp
          g.save(); g.globalAlpha = 1 - clamp((bt - 0.8) / 0.4, 0, 1);
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.font = '900 34px "Arial Black", Arial, sans-serif';
          g.fillStyle = '#F4D03F'; g.fillText(P.click, W / 2, Math.max(60, posePhoto().cy - frameH() * posePhoto().k / 2 - 34));
          g.restore();
        }
      }
      for (const p of confetti) {
        g.save(); g.translate(p.x, p.y); g.rotate(p.r);
        g.fillStyle = p.c;
        if (p.flake) { g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fill(); }
        else g.fillRect(-p.w / 2, -p.h / 2, p.w, Math.abs(Math.cos(p.r)) * p.h + 2);
        g.restore();
      }
      if (flash > 0) { g.fillStyle = `rgba(255,255,255,${Math.min(1, flash * 1.3)})`; g.fillRect(0, 0, W, H); }
    },
    onInput(e) {
      const advance = e.type === 'tap' || (e.type === 'key' && e.key === 'action');
      if (!advance) return;
      if (beat === 'setup') {
        if (t < 1) return;
        if (st < READY_AT) {               // fast-forward the arrivals (silently)
          for (const p of people) p.landed = true;
          hero.crowned = true;
          st = READY_AT;
          skipT = t;
          return;
        }
        if (t - skipT < 0.6) return;       // a double-tap must not also fire the camera
        app.sfx?.play?.('click');
        app.sfx?.music?.duck?.(true, 'photo'); ducked = true;
        setBeat('countdown');
      } else if (beat === 'photo') {
        if (bt < PHOTO_READY) return;
        app.sfx?.play?.('page');
        setBeat('message');
        buildCard();
      } else if (beat === 'message') {
        if (e.type === 'key') finish();
      }
    },
    destroy() { if (ducked) app.sfx?.music?.duck?.(false, 'photo'); },
  };
}
