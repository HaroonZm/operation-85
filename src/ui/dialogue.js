/**
 * Dialogue scene: location backdrop on canvas + speech bubble (DOM) with avatar.
 *   await app.runScene(dialogueScene, { lines: [{speaker, text, location?}], location })
 * Tap / Space / Enter: finish typewriter, then advance.
 */
import { el } from '../engine/app.js';
import { AvatarSvg } from '../components/AvatarSvg.js';
import { drawBackdrop } from './backdrop.js';

export function dialogueScene(app, done, { lines, location = 'maurepas' }) {
  const list = [].concat(lines).filter(Boolean);
  let idx = -1;
  let shown = 0;
  let full = '';
  let textNode = null;
  let t = 0;
  let loc = location;
  let lastAdvance = 0;
  let fullAt = 0;                         // when the current line became fully visible
  const startAt = performance.now();      // ignore a reflex tap carried over from the previous screen
  let nextPill = null;
  const CHARS_PER_SEC = 36;   // slow, readable typewriter
  // per-speaker voice pitch for the typewriter blips (kids higher, grandparents lower)
  const VOICE = { christophe: 1, wife: 1.22, parent_1: 0.84, parent_2: 1.06, brother: 0.94, kid_1: 1.38, kid_2: 1.5, kid_3: 1.62 };
  let pitch = 1;
  let blipChar = 0;
  app.sfx?.music?.duck?.(true, 'dialogue');

  function showLine() {
    idx++;
    if (idx >= list.length) { done(); return; }
    app.clearLayer();
    const line = list[idx];
    const ch = app.character(line.speaker) ?? { name: line.speaker, role: '', avatar: null };
    loc = line.location ?? loc;
    const right = line.speaker === 'christophe';
    full = line.text;
    shown = 0;
    fullAt = 0;
    textNode = el('span');
    nextPill = el('span', { class: 'next-pill' }, app.content.ui.tapToContinue + ' ▶');
    const bubble = el('div', { class: 'bubble big' }, [
      el('span', { class: 'who' }, [ch.name, el('span', { class: 'role' }, line.via ?? ch.role ?? '')]),
      textNode,
      nextPill,
    ]);
    const box = el('div', { class: 'dialogue' + (right ? ' right' : '') }, [
      ch.avatar ? AvatarSvg(ch, { size: 130 }) : null,
      bubble,
    ]);
    box.style.setProperty('--badge', ch.avatar?.badgeColor ?? '#0051FF');
    app.layer.append(box);
    pitch = VOICE[line.speaker] ?? 1;
    blipChar = 0;
    app.sfx?.play?.('blip', { pitch });
  }

  function markFull() { if (!fullAt) fullAt = performance.now(); nextPill?.classList.add('ready'); }

  function advance() {
    const now = performance.now();
    if (now - startAt < 350 || now - lastAdvance < 180) return;
    if (shown < full.length) { lastAdvance = now; shown = full.length; textNode.textContent = full; markFull(); return; }
    if (now - fullAt < 400) return;       // the full line stays readable for a moment before it can be skipped
    lastAdvance = now;
    app.sfx?.play?.('click');
    showLine();
  }

  showLine();

  return {
    update(dt) {
      t += dt;
      if (textNode && shown < full.length) {
        const prev = Math.floor(shown);
        shown = Math.min(full.length, shown + dt * CHARS_PER_SEC);
        if (Math.floor(shown) !== prev) {
          textNode.textContent = full.slice(0, Math.floor(shown));
          // soft voice blip every 3 letters (skips spaces / punctuation)
          const ch = full[Math.floor(shown) - 1] ?? ' ';
          if (/[\p{L}\p{N}]/u.test(ch) && ++blipChar % 3 === 0) app.sfx?.play?.('blip', { pitch });
        }
        if (shown >= full.length) markFull();
      }
    },
    render(g) { drawBackdrop(g, app, loc, t); },
    onInput(e) {
      if (e.type === 'tap' || (e.type === 'key' && (e.key === 'action' || e.key === 'right'))) advance();
    },
    destroy() { app.sfx?.music?.duck?.(false, 'dialogue'); },
  };
}
