/**
 * Incoming phone call: ringing phone over the location backdrop.
 *   await app.runScene(phoneCallScene, { call: dialogues.phoneCall, from: 'parent_1', location })
 * "Refuser" never works: the caller rings straight back. done() once the call is answered.
 */
import { el } from '../engine/app.js';
import { AvatarSvg } from '../components/AvatarSvg.js';
import { drawBackdrop } from './backdrop.js';

const RING_EVERY = 1.6;

export function phoneCallScene(app, done, { call, from, location = 'maurepas' }) {
  const caller = app.character(from);
  const startAt = performance.now();
  let t = 0;
  let ringT = 0;
  let pause = 0;                        // short silence after a refused call
  app.sfx?.music?.duck?.(true, 'phone');

  const status = el('div', { class: 'call-status' }, call.incoming);
  const guard = () => performance.now() - startAt > 450;   // ignore a tap carried over from the previous line
  const answer = () => { if (!guard()) return; app.sfx?.play?.('confirm'); done(); };
  const refuse = () => {
    if (!guard() || pause > 0) return;
    app.sfx?.play?.('back');
    pause = 0.9;
    phone.classList.add('off');
  };
  const phone = el('div', { class: 'call-phone' }, [
    status,
    AvatarSvg(caller, { size: 170, badge: false }),
    el('div', { class: 'call-name' }, call.contact),
    el('div', { class: 'call-buttons' }, [
      el('button', { class: 'call-btn no', onclick: refuse }, [el('span', { class: 'call-icon' }, '✕'), call.decline]),
      el('button', { class: 'call-btn yes', onclick: answer }, [el('span', { class: 'call-icon' }, '📞'), call.accept]),
    ]),
  ]);
  app.layer.append(el('div', { class: 'screen call-screen' }, phone));

  return {
    update(dt) {
      t += dt;
      if (pause > 0) {
        pause -= dt;
        if (pause > 0) return;
        phone.classList.remove('off');
        status.textContent = call.callsBack;
        ringT = 0;
      }
      ringT -= dt;
      if (ringT <= 0) { ringT = RING_EVERY; app.sfx?.play?.('ring'); app.vibrate(120); }
    },
    render(g) {
      drawBackdrop(g, app, location, t);
      g.fillStyle = 'rgba(11,16,32,0.45)'; g.fillRect(0, 0, app.W, app.H);
    },
    onInput(e) { if (e.type === 'key' && e.key === 'action') answer(); },
    destroy() { app.sfx?.music?.duck?.(false, 'phone'); },
  };
}
