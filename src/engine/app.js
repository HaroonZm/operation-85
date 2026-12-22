/**
 * Core runtime shared by every scene.
 *
 * Coordinate system: every scene works in LOGICAL pixels.
 *   app.W = 540 (fixed), app.H = 900..1170 (depends on the phone's aspect ratio).
 *   The canvas context passed to render() is already scaled: draw in logical px.
 *   app.layer is a DOM overlay sized 540 × app.H in logical px (CSS-scaled to fit).
 *
 * Scene contract (see runScene):
 *   factory(app, done, params) -> {
 *     update(dt),            // dt in seconds (clamped to 0.05)
 *     render(g),             // g = CanvasRenderingContext2D, logical px
 *     onInput(e)?,           // normalized input event (see Input below)
 *     destroy()?             // cleanup; app.layer is emptied automatically
 *   }
 *   Call done(result) exactly once to finish; runScene() resolves with result.
 */

export const W = 540;
const MIN_H = 900;
const MAX_H = 1170;

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function rand(a, b) { return a + Math.random() * (b - a); }
export function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
export function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
export function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

/** Create a DOM element: el('div', {class:'x', style:'...', onclick: fn}, [children|text]) */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function createApp({ content, sfx }) {
  const frame = document.getElementById('frame');
  const canvas = document.getElementById('game');
  const layer = document.getElementById('layer');
  const g = canvas.getContext('2d');

  const app = {
    W,
    H: 960,
    scale: 1,
    dpr: 1,
    canvas,
    g,
    frame,
    layer,
    content,
    sfx,
    time: 0,
    debug: new URLSearchParams(location.search).get('debug') === 'true',
    /** Persistent run state shared between phases. */
    state: null,
    scene: null,
    input: null,
  };

  app.resetState = () => {
    app.state = {
      scores: {},          // key -> points (see main.js PHASE keys)
      battery: 0,          // 0..100, persists across road phases
      carHealth: content.roadRules.carHealth,
      relaysHit: 0,
      seenPickups: {},     // road: pickup ids already showcased (slow-motion card shown once per run)
      seenHints: {},       // road: hazards / hints already announced once per run
    };
  };
  app.resetState();

  // ---------------------------------------------------------------- layout
  function resize() {
    // Don't shrink the whole game when the on-screen keyboard opens (name input).
    if (document.activeElement instanceof HTMLInputElement) return;
    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    const aspect = clamp(vh / vw, MIN_H / W, MAX_H / W);
    let fw = vw, fh = vw * aspect;
    if (fh > vh) { fh = vh; fw = vh / aspect; }
    app.H = Math.round(W * aspect);
    app.scale = fw / W;
    app.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    frame.style.width = fw + 'px';
    frame.style.height = fh + 'px';
    canvas.width = Math.round(fw * app.dpr);
    canvas.height = Math.round(fh * app.dpr);
    layer.style.height = app.H + 'px';
    layer.style.transform = `scale(${app.scale})`;
  }
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  document.addEventListener('focusout', () => setTimeout(resize, 300));
  resize();

  // ---------------------------------------------------------------- input
  /**
   * Normalized input events delivered to scene.onInput(e):
   *  {type:'down', x, y, id}   pointer pressed (logical coords)
   *  {type:'move', x, y, id}   pointer moved while pressed
   *  {type:'up',   x, y, id}
   *  {type:'tap',  x, y}       short press with little movement
   *  {type:'swipe', dir:'left'|'right'|'up'|'down', x, y}  (x,y = start)
   *  {type:'key', key:'left'|'right'|'up'|'down'|'action'|'escape'}   keydown (no repeat)
   *  {type:'keyup', key}
   * Held state: app.input.keys (Set of key names), app.input.pointer {down,x,y}
   */
  const input = {
    keys: new Set(),
    pointer: { down: false, x: 0, y: 0, startX: 0, startY: 0, startT: 0, id: null },
  };
  app.input = input;

  function toLogical(ev) {
    const r = frame.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / app.scale, y: (ev.clientY - r.top) / app.scale };
  }
  function emit(e) { app.scene?.onInput?.(e); }
  /** Pointer held across a scene change: its move/up/tap/swipe must not leak into the new scene. */
  let stalePointer = null;

  frame.addEventListener('pointerdown', (ev) => {
    sfx?.unlock?.();
    if (ev.target.closest?.('#mute, .no-game-input')) return;            // UI chrome, not gameplay
    if (input.pointer.down && ev.pointerId !== input.pointer.id) return; // single pointer
    stalePointer = null;
    const p = toLogical(ev);
    Object.assign(input.pointer, { down: true, x: p.x, y: p.y, startX: p.x, startY: p.y, startT: performance.now(), id: ev.pointerId });
    emit({ type: 'down', x: p.x, y: p.y, id: ev.pointerId, target: ev.target });
  });
  window.addEventListener('pointermove', (ev) => {
    if (!input.pointer.down || ev.pointerId !== input.pointer.id) return;
    const p = toLogical(ev);
    input.pointer.x = p.x; input.pointer.y = p.y;
    if (ev.pointerId === stalePointer) return;
    emit({ type: 'move', x: p.x, y: p.y, id: ev.pointerId });
  });
  const onUp = (ev) => {
    if (!input.pointer.down || ev.pointerId !== input.pointer.id) return;
    const p = toLogical(ev);
    const P = input.pointer;
    P.down = false; P.x = p.x; P.y = p.y; P.id = null;
    if (ev.pointerId === stalePointer) { stalePointer = null; return; }
    emit({ type: 'up', x: p.x, y: p.y, id: ev.pointerId });
    const dx = p.x - P.startX, dy = p.y - P.startY;
    const dist = Math.hypot(dx, dy);
    const dtMs = performance.now() - P.startT;
    if (dist > 40 && dtMs < 600) {
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      emit({ type: 'swipe', dir, x: P.startX, y: P.startY });
    } else if (dist <= 24 && ev.type === 'pointerup') {
      emit({ type: 'tap', x: P.startX, y: P.startY });
    }
  };
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', KeyQ: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up', KeyZ: 'up',
    ArrowDown: 'down', KeyS: 'down',
    Space: 'action', Enter: 'action',
    Escape: 'escape',
  };
  window.addEventListener('keydown', (ev) => {
    if (ev.target instanceof HTMLInputElement) return;
    const k = KEYMAP[ev.code];
    if (!k) return;
    ev.preventDefault();
    sfx?.unlock?.();
    if (ev.repeat) return;
    input.keys.add(k);
    emit({ type: 'key', key: k });
  });
  window.addEventListener('keyup', (ev) => {
    const k = KEYMAP[ev.code];
    if (!k) return;
    input.keys.delete(k);
    emit({ type: 'keyup', key: k });
  });
  window.addEventListener('blur', () => { input.keys.clear(); input.pointer.down = false; });

  // Block iOS gestures / double-tap zoom / context menu.
  ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu'].forEach((t) =>
    document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => {
    if (!(e.target instanceof HTMLInputElement) && !e.target.closest?.('.scrollable')) e.preventDefault();
  }, { passive: false });

  // ---------------------------------------------------------------- loop
  let last = performance.now();
  function frameLoop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    app.time += dt;
    const s = app.scene;
    if (s) {
      try { s.update?.(dt); } catch (err) { console.error(err); }
      g.setTransform(app.dpr * app.scale, 0, 0, app.dpr * app.scale, 0, 0);
      g.clearRect(0, 0, W, app.H);
      try { s.render?.(g); } catch (err) { console.error(err); }
    }
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);
  document.addEventListener('visibilitychange', () => { last = performance.now(); });

  // ---------------------------------------------------------------- scenes
  app.runScene = (factory, params = {}) => new Promise((resolve) => {
    let finished = false;
    const done = (result) => {
      if (finished) return;
      finished = true;
      const sc = app.scene;
      app.scene = null;
      try { sc?.destroy?.(); } catch (err) { console.error(err); }
      app.clearLayer();
      resolve(result);
    };
    app.clearLayer();
    input.keys.clear();
    stalePointer = input.pointer.down ? input.pointer.id : null;
    app.scene = factory(app, done, params);
  });

  app.clearLayer = () => { layer.replaceChildren(); };

  // ---------------------------------------------------------------- helpers
  /** Floating DOM toast in the layer (auto-removed). y in logical px. */
  app.toast = (text, { y = 150, color, bg, size } = {}) => {
    if (!text) return;
    const t = el('div', { class: 'toast passthrough' }, text);
    t.style.top = y + 'px';
    if (color) t.style.color = color;
    if (bg) t.style.background = bg;
    if (size) t.style.fontSize = size + 'px';
    layer.append(t);
    setTimeout(() => t.remove(), 1700);
  };

  /** Shake the whole frame (CSS). */
  app.shake = () => {
    frame.classList.remove('shake');
    void frame.offsetWidth;
    frame.classList.add('shake');
  };

  /** Haptic tick when available. */
  app.vibrate = (ms = 30) => {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;   // avoids Chrome console spam before the first tap
    try { navigator.vibrate?.(ms); } catch { /* ignore */ }
  };

  app.character = (id) => content.characters[id];

  return app;
}
