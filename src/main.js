/**
 * Opération 85 — game flow orchestrator.
 * No narrative text here: everything lives in src/data/gameContent.json.
 */
import { createApp, el } from './engine/app.js';
import { sfx } from './audio/sfx.js';
import { dialogueScene } from './ui/dialogue.js';
import { phoneCallScene } from './ui/phoneCall.js';
import { titleScene, letterScene, routeMapScene, howToScene, flashInfoScene, endScene, leaderboardScene, familyPhotoScene, computeRank } from './ui/screens.js';
import { syncScores } from './services/leaderboard.js';
import { roadScene } from './engine/roadEngine.js';
import { triExpressScene } from './minigames/triExpress.js';
import { excelPoupetScene } from './minigames/excelPoupet.js';
import { skiRelayScene } from './minigames/skiRelay.js';

// Everything (scores, name, progress, letter seen) is stored on each device. Changing DATA_VERSION wipes it
// once per device at the next launch. Do NOT change it after the gift is given: real scores would be lost.
const DATA_VERSION = '2026-12-24';
try {
  if (localStorage.getItem('op85_dataVersion') !== DATA_VERSION) {
    for (const k of Object.keys(localStorage)) if (k.startsWith('op85_') && k !== 'op85_muted') localStorage.removeItem(k);
    localStorage.setItem('op85_dataVersion', DATA_VERSION);
  }
} catch { /* storage blocked */ }

const content = await fetch(new URL('./data/gameContent.json', import.meta.url)).then((r) => r.json());
const app = createApp({ content, sfx });
document.getElementById('rotate').textContent = content.ui.rotateHint;
syncScores();          // send the scores this device still holds
window.addEventListener('online', () => syncScores());
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncScores(); });
window.__booted?.();   // hides the loading message of index.html

// ------------------------------------------------------------------ mute
const muteBtn = document.getElementById('mute');
const syncMute = () => { muteBtn.textContent = sfx.isMuted() ? '🔇' : '🔊'; };
muteBtn.setAttribute('aria-label', content.ui.mute);
muteBtn.addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); sfx.setMuted(!sfx.isMuted()); syncMute(); });
syncMute();
// soft tactile tick on every DOM button press (the button's own action adds its confirm sound)
app.layer.addEventListener('pointerdown', (e) => { if (e.target.closest?.('button')) sfx.play('press'); }, true);
const music = (id, opts) => sfx.music.play(id, opts);

// ------------------------------------------------------------------ steps
const D = content.dialogues;
const say = (...groups) => app.runScene(dialogueScene, { lines: [].concat(...groups) });
/** "Carnet de route" card shown at the start of each step (content.routeMap). */
const routeCard = (stepId) => app.runScene(routeMapScene, { stepId });
/** Illustrated rules / "Nouveau sur la route" card (content.howTo[key]). */
const howTo = (key) => app.runScene(howToScene, { key });

/** Ordered steps of a run. Each returns a promise. Keys match score keys. */
const STEPS = [
  { id: 'tutorial', run: async () => {
    music('road', { phase: 'tutorial' });
    await routeCard('tutorial');
    await say(D.tutorialStart);
    // private joke: Guy always calls before a trip to warn about the speed cameras
    await app.runScene(phoneCallScene, { call: D.phoneCall, from: 'parent_1' });
    await say(D.phoneCall.lines);
    await say(D.departureTease);
    const r = await app.runScene(roadScene, { phaseId: 'tutorial' });
    app.state.scores.tutorial = r?.score ?? 0;
  } },
  { id: 'tri', run: async () => {
    music('tri');
    await routeCard('tri');
    await say(D.choletIntro);
    await howTo('tri');
    const r = await app.runScene(triExpressScene);
    app.state.scores.tri = r?.score ?? 0;
  } },
  { id: 'bocage', run: async () => {
    music('road', { phase: 'bocage' });
    await routeCard('bocage');
    await howTo('bocage');
    const r = await app.runScene(roadScene, { phaseId: 'bocage' });
    app.state.scores.bocage = r?.score ?? 0;
  } },
  { id: 'excel', run: async () => {
    music('excel');
    await routeCard('excel');
    await say(D.mallievreIntro);
    const r = await app.runScene(excelPoupetScene);
    app.state.scores.excel = r?.score ?? 0;
  } },
  { id: 'coast', run: async () => {
    music('road', { phase: 'coast' });
    await routeCard('coast');
    await howTo('coast');
    const r = await app.runScene(roadScene, { phaseId: 'coast' });
    app.state.scores.coast = r?.score ?? 0;
  } },
  { id: 'flash', run: async () => {
    music('road', { phase: 'coast' });
    await routeCard('flash');
    sfx.music.stop({ fade: 0.3 });          // the news jingle plays alone
    await app.runScene(flashInfoScene);
    music('ski', { fade: 1.5 });
    await say({ speaker: D.jardArrivalFlashNews.speaker, location: D.jardArrivalFlashNews.location, text: D.jardArrivalFlashNews.text });
  } },
  { id: 'ski', run: async () => {
    music('ski');
    await routeCard('ski');
    await say(D.skiIntro);
    await howTo('ski');
    const r = await app.runScene(skiRelayScene);
    app.state.scores.ski = r?.score ?? 0;
    app.state.scores.relays = r?.relayBonus ?? 0;
    app.state.relaysHit = r?.relaysHit ?? 0;
  } },
];

function scoreRows() {
  const c = content;
  const s = app.state.scores;
  return [
    { label: c.roadPhases.tutorial.scoreLabel, score: s.tutorial ?? 0 },
    { label: c.minigameTriExpress.scoreLabel, score: s.tri ?? 0 },
    { label: c.roadPhases.bocage.scoreLabel, score: s.bocage ?? 0 },
    { label: c.minigameExcelPoupet.scoreLabel, score: s.excel ?? 0 },
    { label: c.roadPhases.coast.scoreLabel, score: s.coast ?? 0 },
    { label: c.skiRelay.scoreLabel, score: s.ski ?? 0 },
    { label: `${c.skiRelay.relayBonusLabel} ${app.state.relaysHit}/3`, score: s.relays ?? 0 },
  ];
}

// Progress is saved after each step: a phone may reload the page after a long call.
const RUN_KEY = 'op85_run';
const RUN_MAX_AGE = 12 * 3600 * 1000;
function clearRun() { try { localStorage.removeItem(RUN_KEY); } catch { /* storage blocked */ } }
function saveRun(next) {
  if (app.debug) return;
  try { localStorage.setItem(RUN_KEY, JSON.stringify({ next, state: app.state, at: Date.now() })); } catch { /* storage blocked */ }
}
function loadRun() {
  if (app.debug) return null;
  try {
    const r = JSON.parse(localStorage.getItem(RUN_KEY));
    const ok = r && Number.isInteger(r.next) && r.next > 0 && r.next <= STEPS.length
      && r.state && typeof r.state.scores === 'object' && r.state.scores && Date.now() - r.at < RUN_MAX_AGE;
    return ok ? r : null;
  } catch { return null; }
}

async function playRun(startIndex = 0, saved = null) {
  app.resetState();
  if (saved) Object.assign(app.state, saved.state);
  else clearRun();
  for (let i = startIndex; i < STEPS.length; i++) { await STEPS[i].run(); saveRun(i + 1); }
  try { localStorage.setItem('op85_played', '1'); } catch { /* storage blocked */ }   // unlocks "Passer le tutoriel"
  const rows = scoreRows();
  const total = Math.max(0, Math.round(rows.reduce((a, r) => a + r.score, 0)));
  clearRun();
  music('end', { fade: 0.4 });
  return app.runScene(endScene, { rows, total, rankTitle: computeRank(content, total), relaysHit: app.state.relaysHit });
}

// Welcome letter from the family: shown on first launch, then via "Relire la lettre".
const LETTER_KEY = 'op85_letterSeen';
function letterSeen() { try { return localStorage.getItem(LETTER_KEY) === '1'; } catch { return false; } }
async function showLetter() {
  music('letter', { fade: 1.2 });
  await app.runScene(letterScene);
  try { localStorage.setItem(LETTER_KEY, '1'); } catch { /* storage blocked */ }
}

async function mainLoop(startStep) {
  let pending = startStep;
  let letterShown = false;
  let saved = startStep == null ? loadRun() : null;
  for (;;) {
    let res;
    if (saved) { const s = saved; saved = null; res = await playRun(s.next, s); }
    else if (pending != null) { res = await playRun(pending); pending = null; }
    else {
      if (!letterShown && !letterSeen()) { letterShown = true; await showLetter(); }
      music('title', { fade: 1.2 });
      const t = await app.runScene(titleScene);
      if (t.action === 'letter') { await showLetter(); continue; }
      if (t.action === 'leaderboard') { await app.runScene(leaderboardScene); continue; }
      res = await playRun(t.skipTutorial ? 1 : 0);
    }
    if (res?.action === 'replay') { pending = 0; continue; }
    if (res?.action === 'leaderboard') await app.runScene(leaderboardScene, { highlight: res.highlight });
  }
}

// ------------------------------------------------------------------ debug
const params = new URLSearchParams(location.search);
let startStep = null;
if (app.debug) {
  window.__app = app; // console access for testing
  const bar = el('div', { id: 'debugbar', class: 'collapsed' }, [el('span', { onclick: () => bar.classList.toggle('collapsed') }, content.ui.debugTitle + ' ☰')]);
  const go = (q) => { const u = new URL(location.href); u.searchParams.set('debug', 'true'); for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v); location.href = u.toString(); };
  STEPS.forEach((s, i) => bar.append(el('button', { onclick: () => go({ step: String(i), only: '' }) }, s.id)));
  STEPS.forEach((s, i) => bar.append(el('button', { onclick: () => go({ step: String(i), only: '1' }) }, `▶${s.id}`)));
  bar.append(el('button', { onclick: () => go({ step: 'letter', only: '' }) }, 'letter'));
  bar.append(el('button', { onclick: () => go({ step: 'photo', only: '' }) }, 'photo'));
  bar.append(el('button', { onclick: () => go({ step: 'end', only: '' }) }, 'end'));
  bar.append(el('button', { onclick: () => go({ step: 'board', only: '' }) }, 'board'));
  document.body.append(bar);

  const step = params.get('step');
  if (step === 'photo') {
    music('end');
    await app.runScene(familyPhotoScene);
  }
  if (step === 'end' || step === 'photo') {
    app.state.scores = { tutorial: 900, tri: 1200, bocage: 1100, excel: 2000, coast: 1300, ski: 1500, relays: 1200 };
    app.state.relaysHit = 3;
    const rows = scoreRows(); const total = rows.reduce((a, r) => a + r.score, 0);
    music('end');
    const res = await app.runScene(endScene, { rows, total, rankTitle: computeRank(content, total), relaysHit: 3 });
    if (res?.action === 'leaderboard') await app.runScene(leaderboardScene, { highlight: res.highlight });
  } else if (step === 'board') {
    await app.runScene(leaderboardScene);
  } else if (step === 'letter') {
    await showLetter();
  } else if (step != null && STEPS[+step]) {
    if (params.get('only') === '1') {
      // play just this step, then show its score and loop it
      for (;;) {
        app.resetState();
        await STEPS[+step].run();
        console.log('[debug] scores', { ...app.state.scores });
        await say({ speaker: 'christophe', text: `DEBUG ${STEPS[+step].id} → ${JSON.stringify(app.state.scores)}` });
      }
    }
    startStep = +step;
  }
}

// Android: an edge swipe is the system Back gesture and would close the page mid-game. Absorb it
// with one history entry, armed on touch (iOS is left alone: an entry would create a back swipe there).
if (/Android/i.test(navigator.userAgent)) {
  let armed = false;
  window.addEventListener('pointerup', () => {
    if (armed) return;
    armed = true;
    try { history.pushState({ game: 1 }, ''); } catch { /* ignore */ }
  }, true);
  window.addEventListener('popstate', () => { armed = false; });
}

mainLoop(startStep);
