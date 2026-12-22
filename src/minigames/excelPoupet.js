/**
 * Mini-game "Excel Panic" (Festival de Poupet, Mallièvre).
 *
 * A DOM parody of a spreadsheet app: cells randomly break (#REF!, #DIV/0!…),
 * tap them to fix them (combo multiplier), avoid tapping valid cells, and hit
 * the yellow "MACRO EXPRESS" banner before it expires (it also fixes every
 * broken cell, without awarding their individual points).
 *
 * Flow: illustrated rules card (tap / Space) -> 3-2-1 countdown -> play -> end.
 * All feedback is shown where the action happens (floating text at the tapped
 * cell, result stamp on the macro banner) — nothing is announced at the bottom.
 *
 * Keyboard (PC): arrows move the selection cursor; Space/Enter = "action":
 *   - if the yellow banner is active, it triggers it (priority);
 *   - otherwise it taps the selected cell.
 *
 * All text comes from content.minigameExcelPoupet / content.ui.
 * Result: done({ score })
 */
import { el, clamp, rand, pick, easeOutBack } from '../engine/app.js';

// ------------------------------------------------------------------ layout constants (logical px)
const TOP_H = 40;        // title bar (file name) — mute button lives on its right
const RIBBON_H = 22;     // ribbon tabs (decorative)
const HUD_H = 68;        // HUD strip (time / score / combo)
const FBAR_H = 40;       // formula bar
const COLHDR_H = 26;     // column letters
const SHEETS_H = 30;     // sheet tabs (decorative)
const STATUS_H = 22;     // status bar (decorative)
const PAD_MIN = 36;      // at least a sliver of empty decorative rows under the data
const ROWHDR_W = 40;
const HDRROW_H = 40;     // row 1 (column names) — decorative, kept short
const GRID_TOP = TOP_H + RIBBON_H + HUD_H + FBAR_H;
const FIXED_H = GRID_TOP + COLHDR_H + HDRROW_H + SHEETS_H + STATUS_H;
const ALERT_TOP = GRID_TOP + 6;            // macro banner overlays the top of the sheet
const LETTERS = 'ABCDEFGHIJ';
const PAD_ROWS = 3;                        // decorative empty rows (clipped)

const GREEN = '#217346';
const OK_GREEN = '#2ecc71';
const YELLOW = '#F4D03F';
const RED = '#E74C3C';
const INK = '#0b1020';
const DISPLAY_FONT = '"Arial Black", "Segoe UI Black", system-ui, sans-serif';

const CELL_ANIMS = ['fixed', 'bad', 'sweep'];
const ALERT_ANIMS = ['show', 'miss', 'win'];
const POP_LIFE = 1.05;
const RES_LIFE = 1.3;

const OUTLINE = `0 3px 0 ${INK},3px 0 0 ${INK},-3px 0 0 ${INK},0 -3px 0 ${INK},2px 2px 0 ${INK},-2px 2px 0 ${INK},2px -2px 0 ${INK},-2px -2px 0 ${INK}`;

const CSS = `
.xp{position:absolute;left:0;top:0;width:540px;display:flex;flex-direction:column;background:#fff;color:#1d1d1d;font-family:var(--font);overflow:hidden}
.xp-top{height:${TOP_H}px;flex:none;background:${GREEN};display:flex;align-items:center;gap:10px;padding:0 64px 0 12px;color:#fff}
.xp-logo{width:28px;height:28px;flex:none;border-radius:5px;background:#fff;color:${GREEN};font:900 18px/28px ${DISPLAY_FONT};text-align:center}
.xp-file{font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.xp-ribbon{height:${RIBBON_H}px;flex:none;background:#1b6640;display:flex;gap:16px;padding:0 12px;align-items:flex-end;font-size:12px;color:rgba(255,255,255,.7)}
.xp-ribbon span{padding:0 2px 3px}
.xp-ribbon span.on{border-bottom:3px solid #fff;color:#fff;font-weight:700}
.xp-hud{height:${HUD_H}px;flex:none;background:${INK};display:flex;gap:8px;padding:6px 10px}
.xp-stat{flex:1;position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1c2440;border-radius:10px;color:#fff}
.xp-stat small{font:800 14px var(--font);letter-spacing:1.5px;text-transform:uppercase;color:#9fb0d0}
.xp-stat b{font:900 30px/1.05 ${DISPLAY_FONT};color:#fff}
.xp-stat.score b{color:${YELLOW}}
.xp-stat.time b.low{color:#ff6b5e}
.xp-stat.combo.hot{background:#6b5300}
.xp-stat.combo.hot b{color:${YELLOW}}
.xp-stat.pop{animation:xp-pop .25s ease-out}
.xp-tbar{position:absolute;left:0;bottom:0;width:100%;height:5px;background:#7fd89f;transform-origin:left center}
.xp-tbar.low{background:#ff6b5e}
.xp-fbar{height:${FBAR_H}px;flex:none;display:flex;align-items:center;border-bottom:1px solid #c8c6c4;background:#fff}
.xp-ref{width:62px;height:30px;margin:0 6px;flex:none;border:1px solid #c8c6c4;font:700 15px/28px var(--font-mono);text-align:center}
.xp-fx{width:34px;flex:none;color:#7a7a7a;font-style:italic;font-weight:700;text-align:center;border-right:1px solid #e1dfdd;line-height:28px}
.xp-fval{flex:1;padding:0 10px;font:15px var(--font-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.xp-fval.err{color:${RED};font-weight:800}
.xp-grid{display:grid;flex:none;background:#fff}
.xp-h{background:#f3f2f1;color:#605e5c;font-size:13px;display:flex;align-items:center;justify-content:center;border-right:1px solid #d4d4d4;border-bottom:1px solid #d4d4d4;height:${COLHDR_H}px}
.xp-h.row{height:var(--rh)}
.xp-h.row.hdrrow{height:${HDRROW_H}px}
.xp-c.hdr{height:${HDRROW_H}px;font-size:15px}
.xp-h.on{background:#d3e7dc;color:${GREEN};font-weight:800}
.xp-c{position:relative;height:var(--rh);border-right:1px solid #e1dfdd;border-bottom:1px solid #e1dfdd;display:flex;align-items:center;padding:0 8px;font-size:17px;cursor:pointer;touch-action:manipulation;background:#fff}
.xp-c>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.xp-c.hdr{font-weight:800;background:#e9f3ee;color:#14502f;cursor:default}
.xp-c.num{justify-content:flex-end;font-family:var(--font-mono)}
.xp-ico{display:none;position:absolute;left:4px;top:4px;width:20px;height:20px;border-radius:50%;background:${RED};color:#fff;font:900 14px/20px ${DISPLAY_FONT};text-align:center;font-style:normal}
.xp-ok{position:absolute;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;background:#fff;color:${GREEN};font:900 26px/40px ${DISPLAY_FONT};text-align:center;opacity:0;pointer-events:none}
.xp-c.broken{justify-content:center;padding:0 4px;background:#ffe1dd;color:#b03a2e;font:900 20px var(--font-mono);box-shadow:inset 0 0 0 3px ${RED};animation:xp-pulse .8s ease-in-out infinite}
.xp-c.broken .xp-ico{display:block}
.xp-c.broken.spreading{animation-duration:.3s}
.xp-c.fixed{animation:xp-fix .7s ease-out}
.xp-c.fixed .xp-ok{animation:xp-ok .7s ease-out}
.xp-c.bad{animation:xp-bad .35s}
.xp-c.sweep{animation:xp-sweep .5s ease-out both}
.xp-c.sel::after{content:'';position:absolute;inset:0;border:3px solid ${GREEN};pointer-events:none}
.xp-c.sel::before{content:'';position:absolute;right:-1px;bottom:-1px;width:8px;height:8px;background:${GREEN};border:1px solid #fff;z-index:1}
.xp-c.broken.sel::after{border-color:#7a1d14}
.xp-pad{flex:1;min-height:0;overflow:hidden;pointer-events:none}
.xp-pad .xp-h{color:#b3b0ad}
.xp-pad .xp-c{cursor:default}
.xp-sheets{height:${SHEETS_H}px;flex:none;display:flex;align-items:flex-end;background:#f3f2f1;border-top:1px solid #c8c6c4;padding:0 8px;gap:2px;font-size:13px;color:#8a8886;white-space:nowrap;overflow:hidden}
.xp-sheets span{padding:6px 12px}
.xp-sheets span.on{background:#fff;color:${GREEN};font-weight:700;border-bottom:2px solid ${GREEN}}
.xp-status{height:${STATUS_H}px;flex:none;background:${GREEN};color:rgba(255,255,255,.75);display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 12px;font-size:12px;white-space:nowrap}
.xp-dim{position:absolute;left:0;right:0;top:${GRID_TOP}px;bottom:0;background:rgba(11,16,32,.55);pointer-events:none;transition:opacity .3s}
.xp-dim.off{opacity:0}
.xp-qdim{position:absolute;left:0;right:0;top:${TOP_H}px;bottom:0;background:rgba(11,16,32,.38);pointer-events:none;opacity:0;transition:opacity .2s}
.xp-qdim.on{opacity:1}
.xp-rules{position:absolute;left:22px;right:22px;top:${GRID_TOP + 14}px;background:#fff;color:#1d1d1d;border-radius:16px;border-top:8px solid ${GREEN};box-shadow:0 14px 30px rgba(0,0,0,.4);padding:14px 16px 16px;text-align:center;pointer-events:none;animation:pop-in .35s ease-out}
.xp-rules h2{margin:0;font:900 34px ${DISPLAY_FONT};color:${GREEN};letter-spacing:1px}
.xp-rules .sub{font-size:14px;color:#605e5c;margin-top:2px}
.xp-rules .goal{display:inline-block;margin-top:8px;padding:4px 14px;border-radius:999px;background:#fff6cc;border:2px solid #b7950b;font:900 18px ${DISPLAY_FONT};color:${INK}}
.xp-rules h3{margin:12px 0 6px;font:800 15px var(--font);color:#605e5c;text-transform:uppercase;letter-spacing:1px}
.xp-rule{display:flex;align-items:center;gap:10px;padding:9px 4px;border-top:1px solid #edebe9;text-align:left}
.xp-rv{width:156px;flex:none;display:flex;align-items:center;justify-content:center;gap:6px}
.xp-rt{flex:1;font-size:17px;font-weight:800;line-height:1.2}
.xp-rt small{display:block;font-size:14px;font-weight:600;color:#8a8886;margin-top:2px}
.xp-rp{width:62px;flex:none;text-align:right;font:900 22px ${DISPLAY_FONT}}
.xp-rp.plus{color:${GREEN}}.xp-rp.minus{color:${RED}}.xp-rp.gold{color:#b7950b}
.xp-mc{position:relative;width:62px;height:36px;border:1px solid #c8c6c4;display:flex;align-items:center;justify-content:center;font:800 13px var(--font-mono);background:#fff;color:#1d1d1d}
.xp-mc.err{background:#ffe1dd;color:#b03a2e;box-shadow:inset 0 0 0 3px ${RED};animation:xp-pulse .8s ease-in-out infinite}
.xp-mc.err .xp-ico{display:block;left:-8px;top:-8px;width:18px;height:18px;font-size:12px;line-height:18px}
.xp-mc.ok{background:${OK_GREEN};color:#fff;font:900 22px ${DISPLAY_FONT};border-color:${GREEN}}
.xp-mc .no{position:absolute;right:-9px;top:-9px;width:20px;height:20px;border-radius:50%;background:${RED};color:#fff;font:900 13px/20px ${DISPLAY_FONT};text-align:center}
.xp-arrow{font-size:22px;line-height:1}
.xp-mq{width:140px;height:40px;border-radius:8px;background:${YELLOW};box-shadow:0 3px 0 #b7950b;display:flex;flex-direction:column;justify-content:center;padding:0 8px;gap:4px;font:900 15px ${DISPLAY_FONT};color:${INK}}
.xp-mq i{display:block;height:5px;border-radius:3px;background:${RED};transform-origin:left center;animation:xp-drain 2s linear infinite}
.xp-start{margin-top:12px;font:900 22px ${DISPLAY_FONT};color:#fff;background:${GREEN};border-radius:12px;padding:12px;animation:xp-breathe 1s ease-in-out infinite}
.xp-rules .kb{font-size:12px;color:#8a8886;margin-top:8px}
.xp-alert{position:absolute;left:12px;right:12px;top:${ALERT_TOP}px;background:${YELLOW};border-radius:16px;padding:0 14px 12px;box-shadow:0 6px 0 #b7950b,0 12px 26px rgba(0,0,0,.35);color:${INK};display:none;flex-direction:column;gap:8px;overflow:hidden;cursor:pointer;touch-action:manipulation}
.xp-alert.show,.xp-alert.miss,.xp-alert.win{display:flex}
.xp-alert.show{animation:xp-alert-in .3s cubic-bezier(.2,1.6,.4,1)}
.xp-alert.miss{animation:xp-alert-out .3s forwards;pointer-events:none}
.xp-alert.win{animation:xp-alert-win .3s forwards;pointer-events:none}
.xp-alert-stripe{height:10px;margin:0 -14px;background:repeating-linear-gradient(-45deg,${INK} 0 12px,${YELLOW} 12px 24px)}
.xp-alert-head{display:flex;align-items:center;gap:10px}
.xp-alert-ico{width:42px;height:42px;flex:none;border-radius:50%;background:${INK};color:${YELLOW};font:900 24px/42px ${DISPLAY_FONT};text-align:center}
.xp-alert-title{flex:1;font:900 28px ${DISPLAY_FONT};letter-spacing:.5px;white-space:nowrap}
.xp-alert-secs{font:900 24px var(--font-mono)}
.xp-alert-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:88px;background:${INK};color:#fff;border:none;border-radius:12px;padding:10px;cursor:pointer;touch-action:manipulation;animation:xp-breathe .6s ease-in-out infinite}
.xp-alert-btn .tap{font:900 26px ${DISPLAY_FONT};color:${YELLOW}}
.xp-alert-btn .lbl{max-width:100%;font:700 16px var(--font-mono);color:#c9d3ea;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.xp-alert-bar{height:12px;background:rgba(0,0,0,.2);border-radius:6px;overflow:hidden}
.xp-alert-bar i{display:block;height:100%;background:${RED};transform-origin:left center}
.xp-res{position:absolute;left:0;right:0;top:${ALERT_TOP + 30}px;text-align:center;pointer-events:none;display:none}
.xp-res.on{display:block;animation:xp-res ${RES_LIFE}s ease-out forwards}
.xp-res b{display:block;font:900 60px/1.1 ${DISPLAY_FONT};color:#7fd89f;text-shadow:${OUTLINE}}
.xp-res span{display:inline-block;margin-top:6px;padding:8px 16px;border-radius:12px;background:${GREEN};color:#fff;font:900 24px ${DISPLAY_FONT};box-shadow:0 4px 0 #0e3d22}
.xp-res.miss b{color:#ff6b5e}
.xp-res.miss span{background:${RED};box-shadow:0 4px 0 #7a1d14;font-size:20px}
.xp-fxc{position:absolute;left:0;top:0;width:540px;pointer-events:none}
.xp-dim,.xp-qdim,.xp-rules,.xp-alert,.xp-res,.xp-fxc{z-index:2}
@keyframes xp-pop{50%{transform:scale(1.12)}}
@keyframes xp-pulse{50%{background:#ff9f94;box-shadow:inset 0 0 0 5px ${RED}}}
@keyframes xp-fix{0%{background:${OK_GREEN};transform:scale(.9)}30%{transform:scale(1.06)}60%{background:#b9f0c9;transform:none}100%{background:#fff}}
@keyframes xp-ok{0%{opacity:0;transform:scale(.3)}25%{opacity:1;transform:scale(1.2)}70%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1)}}
@keyframes xp-bad{0%,100%{transform:none}20%{transform:translateX(-6px);background:#ffd6d1}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
@keyframes xp-sweep{0%{background:#fff}35%{background:#b9f0c9;transform:translateY(-3px)}100%{background:#fff;transform:none}}
@keyframes xp-alert-in{from{transform:translateY(-30px) scale(.8);opacity:0}to{transform:none;opacity:1}}
@keyframes xp-alert-out{to{opacity:0;transform:translateY(-16px)}}
@keyframes xp-alert-win{0%{background:${YELLOW}}100%{background:#7fd89f;opacity:0;transform:scale(1.05)}}
@keyframes xp-res{0%{opacity:0;transform:scale(.5)}15%{opacity:1;transform:scale(1.12)}25%{transform:scale(1)}80%{opacity:1}100%{opacity:0;transform:translateY(-14px)}}
@keyframes xp-breathe{50%{transform:scale(1.03)}}
@keyframes xp-drain{from{transform:scaleX(1)}to{transform:scaleX(0)}}
`;

/** Restart a CSS animation class on a node (removes sibling animation classes first). */
function restartAnim(node, cls, group) {
  node.classList.remove(...group);
  void node.offsetWidth; // reflow so the animation replays
  node.classList.add(cls);
}

const fill = (tpl, vars) => String(tpl ?? '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));

export function excelPoupetScene(app, done) {
  const C = app.content.minigameExcelPoupet;
  const UI = app.content.ui;
  const R = C.rules ?? {};

  // ---------------------------------------------------------------- config
  const DURATION = C.duration ?? 25;
  const COLS = C.columns;
  const ROWS = C.rowsSample;
  const NR = ROWS.length;
  const NC = COLS.length;
  const MAX_COMBO = C.maxCombo ?? 5;
  const COMBO_STEP = C.comboStep ?? 0.2;
  const SPAWN_START = C.spawnIntervalStart ?? 2.0;
  const SPAWN_END = C.spawnIntervalEnd ?? 1.0;
  const MAXB_START = C.maxBrokenStart ?? 3;
  const MAXB_END = C.maxBrokenEnd ?? 5;
  const SPREAD_DELAY = C.spreadDelay ?? 4.5;
  const QA_INTERVAL = C.quickActionInterval ?? 6;
  const QA_WINDOW = C.quickActionWindow ?? 3.5;
  const QA_FIRST = C.quickActionFirst ?? 8;
  const FIX_PTS = C.fixPoints ?? 80;
  const QA_PTS = C.quickActionPoints ?? 250;
  const PENALTY = C.validCellPenalty ?? 30;
  const GOAL = C.successThreshold ?? 0;
  const COUNT_STEP = 0.8;                  // seconds per countdown number
  const END_HOLD = 2.6;                    // seconds showing "time up" before done()

  const COL_W = NC === 4 ? [138, 138, 116, 108] : Array(NC).fill(Math.floor((540 - ROWHDR_W) / NC));
  const COL_X = [];                        // left edge of each data column
  { let x = ROWHDR_W; for (const w of COL_W) { COL_X.push(x); x += w; } }
  const GRID_COLS = `${ROWHDR_W}px ${COL_W.map((w) => w + 'px').join(' ')}`;

  // ---------------------------------------------------------------- state
  let phase = 'rules';                     // rules | intro (countdown) | play | end
  let phaseT = 0;
  let elapsed = 0;
  let score = 0;
  let combo = 0;
  let spawnT = 0.5;
  let nextQa = QA_FIRST;
  let lastTimeShown = -1;
  let lastTick = -1;
  let lastCount = -1;
  let lastSecs = -1;
  let goT = 0;                             // "GO!" banner timer
  let resT = 0;                            // macro result stamp timer
  let finished = false;
  let goalOk = false;                      // computed at endGame
  let brokenCount = 0;
  let rh = 80;                             // row height, recomputed with app.H
  let layoutH = 0;
  const sel = { r: 0, c: 0 };
  const alert = { active: false, t: 0, fade: 0, label: '' };

  // ---------------------------------------------------------------- DOM
  const root = el('div', { class: 'xp' });
  root.append(el('style', {}, CSS));

  root.append(el('div', { class: 'xp-top' }, [
    el('div', { class: 'xp-logo' }, 'X'),
    el('div', { class: 'xp-file' }, C.sheetTitle),
  ]));
  root.append(el('div', { class: 'xp-ribbon' },
    (C.ribbonTabs ?? []).map((t, i) => el('span', { class: i === 1 ? 'on' : null }, t))));

  // HUD: three big readable stats
  const timeVal = el('b', {}, String(DURATION));
  const timeBar = el('i', { class: 'xp-tbar' });
  const scoreVal = el('b', {}, '0');
  const comboVal = el('b', {}, '×1.0');
  const timeStat = el('div', { class: 'xp-stat time' }, [el('small', {}, C.hudTime ?? 'Temps'), timeVal, timeBar]);
  const scoreStat = el('div', { class: 'xp-stat score' }, [el('small', {}, UI.score), scoreVal]);
  const comboStat = el('div', { class: 'xp-stat combo' }, [el('small', {}, UI.combo), comboVal]);
  root.append(el('div', { class: 'xp-hud' }, [timeStat, scoreStat, comboStat]));

  // Formula bar
  const refBox = el('div', { class: 'xp-ref' }, 'A2');
  const fval = el('div', { class: 'xp-fval' });
  root.append(el('div', { class: 'xp-fbar' }, [refBox, el('div', { class: 'xp-fx' }, C.formulaFx ?? 'fx'), fval]));

  // Grid: corner + column letters, then row 1 = headers, rows 2.. = data
  const grid = el('div', { class: 'xp-grid' });
  grid.style.gridTemplateColumns = GRID_COLS;
  grid.append(el('div', { class: 'xp-h' }));
  const colHdrs = COLS.map((_, c) => el('div', { class: 'xp-h' }, LETTERS[c]));
  grid.append(...colHdrs);
  grid.append(el('div', { class: 'xp-h row hdrrow' }, '1'));
  COLS.forEach((name, c) => grid.append(el('div', { class: 'xp-c hdr' + (c === NC - 1 ? ' num' : '') }, [el('span', {}, name)])));

  const rowHdrs = [];
  /** cells[r][c] = { r, c, value, broken, err, brokenT, cool, warned, node, txt } */
  const cells = [];
  const flat = [];
  for (let r = 0; r < NR; r++) {
    const rh_ = el('div', { class: 'xp-h row' }, String(r + 2));
    rowHdrs.push(rh_);
    grid.append(rh_);
    const row = [];
    for (let c = 0; c < NC; c++) {
      const txt = el('span', {}, ROWS[r][c]);
      const node = el('div', { class: 'xp-c' + (c === NC - 1 ? ' num' : '') }, [
        el('i', { class: 'xp-ico' }, '!'), txt, el('b', { class: 'xp-ok' }, '✓'),
      ]);
      const cell = { r, c, value: ROWS[r][c], broken: false, err: '', brokenT: 0, cool: 0, warned: false, node, txt };
      node.addEventListener('pointerdown', (ev) => { ev.preventDefault(); hitCell(cell); });
      grid.append(node);
      row.push(cell);
      flat.push(cell);
    }
    cells.push(row);
  }
  root.append(grid);

  // Decorative empty rows filling the remaining height (quiet, non-interactive)
  const pad = el('div', { class: 'xp-grid xp-pad' });
  pad.style.gridTemplateColumns = GRID_COLS;
  pad.style.gridAutoRows = 'max-content';
  for (let r = 0; r < PAD_ROWS; r++) {
    pad.append(el('div', { class: 'xp-h row' }, String(NR + 2 + r)));
    for (let c = 0; c < NC; c++) pad.append(el('div', { class: 'xp-c' }));
  }
  root.append(pad);

  // Sheet tabs + status bar (decorative)
  const tabs = C.sheetTabs ?? [];
  root.append(el('div', { class: 'xp-sheets' }, tabs.map((t, i) => el('span', { class: i === tabs.length - 1 ? 'on' : null }, t))));
  const sumVal = el('span');
  root.append(el('div', { class: 'xp-status' }, [el('span', {}, C.statusBar), sumVal]));

  // Macro banner (overlays the top of the sheet) + its dim + result stamp
  const qdim = el('div', { class: 'xp-qdim' });
  const alertLabel = el('span', { class: 'lbl' });
  const alertSecs = el('span', { class: 'xp-alert-secs' });
  const alertFill = el('i');
  const alertBox = el('div', { class: 'xp-alert' }, [
    el('div', { class: 'xp-alert-stripe' }),
    el('div', { class: 'xp-alert-head' }, [
      el('span', { class: 'xp-alert-ico' }, '⚡'),
      el('span', { class: 'xp-alert-title' }, C.quickActionTitle ?? 'MACRO EXPRESS !'),
      alertSecs,
    ]),
    el('button', { class: 'xp-alert-btn' }, [
      el('span', { class: 'tap' }, fill(C.quickActionTap ?? 'Tape vite : +{pts}', { pts: QA_PTS })),
      alertLabel,
    ]),
    el('div', { class: 'xp-alert-bar' }, [alertFill]),
  ]);
  alertBox.addEventListener('pointerdown', (ev) => { ev.preventDefault(); triggerAlert(); });
  const resMain = el('b');
  const resSub = el('span');
  const res = el('div', { class: 'xp-res' }, [resMain, resSub]);

  // Rules card (before the countdown) — illustrated, tap to start
  const dim = el('div', { class: 'xp-dim' });
  const miniErr = () => el('div', { class: 'xp-mc err' }, [el('i', { class: 'xp-ico' }, '!'), C.errors?.[0] ?? '#REF!']);
  const ruleRow = (visual, text, note, pts, cls) => el('div', { class: 'xp-rule' }, [
    el('div', { class: 'xp-rv' }, visual),
    el('div', { class: 'xp-rt' }, [text, note ? el('small', {}, note) : null]),
    el('div', { class: 'xp-rp ' + cls }, pts),
  ]);
  const RULES_READ = 2.5;   // s before a tap can dismiss the only explanation of this game
  const startLbl = el('div', { class: 'xp-start' }, R.start ?? UI.tapToStart);
  startLbl.style.visibility = 'hidden';
  const rulesCard = el('div', { class: 'xp-rules' }, [
    el('h2', {}, C.title),
    el('div', { class: 'sub' }, C.subtitle),
    GOAL && C.goalLabel ? el('div', { class: 'goal' }, fill(C.goalLabel, { pts: GOAL })) : null,
    el('h3', {}, R.heading ?? ''),
    ruleRow([miniErr(), el('span', { class: 'xp-arrow' }, '👆'), el('div', { class: 'xp-mc ok' }, '✓')],
      R.fix, R.fixNote, '+' + FIX_PTS, 'plus'),
    ruleRow([el('div', { class: 'xp-mc' }, [ROWS[0]?.[NC - 1] ?? '1200', el('span', { class: 'no' }, '✕')])],
      R.valid, R.validNote, '-' + PENALTY, 'minus'),
    ruleRow([el('div', { class: 'xp-mq' }, ['⚡ ' + (R.macroChip ?? 'MACRO'), el('i')])],
      R.macro, R.macroNote, '+' + QA_PTS, 'gold'),
    startLbl,
    C.keyboardHint ? el('div', { class: 'kb' }, C.keyboardHint) : null,
  ]);
  root.append(qdim, alertBox, res, dim, rulesCard);

  // FX canvas on top of the DOM (particles, popups, countdown, end banner)
  const fxc = el('canvas', { class: 'xp-fxc' });
  const fx = fxc.getContext('2d');
  root.append(fxc);
  app.layer.append(root);

  // ---------------------------------------------------------------- layout
  function relayout() {
    layoutH = app.H;
    rh = clamp(Math.floor((app.H - FIXED_H - PAD_MIN) / NR), 64, 130);
    root.style.height = app.H + 'px';
    root.style.setProperty('--rh', rh + 'px');
  }
  relayout();

  const cellCX = (c) => COL_X[c] + COL_W[c] / 2;
  const cellCY = (r) => GRID_TOP + COLHDR_H + HDRROW_H + r * rh + rh / 2; // r = data row index

  // ---------------------------------------------------------------- particles & popups (pooled)
  const parts = Array.from({ length: 140 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, s: 4, col: '#fff' }));
  const pops = Array.from({ length: 12 }, () => ({ on: false, x: 0, y: 0, text: '', sub: '', col: '#fff', life: 0 }));
  let liveFx = 0;

  function burst(x, y, n, colors, speed = 260) {
    for (const p of parts) {
      if (n <= 0) break;
      if (p.on) continue;
      const a = rand(0, Math.PI * 2), v = rand(speed * 0.35, speed);
      p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v - 120;
      p.max = p.life = rand(0.4, 0.8); p.s = rand(3, 7); p.col = pick(colors);
      n--;
    }
  }
  /** Floating feedback right at the tapped cell: big value + short explanation. */
  function popup(x, y, text, sub, col) {
    let p = pops.find((q) => !q.on);
    if (!p) { p = pops[0]; for (const q of pops) if (q.life < p.life) p = q; }
    p.on = true; p.x = clamp(x, 150, 390); p.y = y; p.text = text; p.sub = sub || ''; p.col = col; p.life = POP_LIFE;
  }

  // ---------------------------------------------------------------- HUD helpers
  const mult = () => 1 + COMBO_STEP * (Math.max(1, combo) - 1);
  function updateScore() {
    scoreVal.textContent = String(Math.round(score));
    restartAnim(scoreStat, 'pop', ['pop']);
  }
  function updateCombo() {
    comboVal.textContent = '×' + (combo > 0 ? mult() : 1).toFixed(1);
    comboStat.classList.toggle('hot', combo >= MAX_COMBO);
    restartAnim(comboStat, 'pop', ['pop']);
  }
  function updateStatus() {
    let sum = 0;
    for (let r = 0; r < NR; r++) {
      const cell = cells[r][NC - 1];
      if (!cell.broken) sum += parseFloat(cell.value) || 0;
    }
    sumVal.textContent = `${C.statusSumLabel ?? ''} : ${sum}`;
  }
  function updateFormula() {
    const cell = cells[sel.r][sel.c];
    refBox.textContent = LETTERS[sel.c] + (sel.r + 2);
    fval.textContent = cell.broken ? cell.err : cell.value;
    fval.classList.toggle('err', cell.broken);
  }
  function select(r, c) {
    cells[sel.r][sel.c].node.classList.remove('sel');
    colHdrs[sel.c].classList.remove('on');
    rowHdrs[sel.r].classList.remove('on');
    sel.r = r; sel.c = c;
    cells[r][c].node.classList.add('sel');
    colHdrs[c].classList.add('on');
    rowHdrs[r].classList.add('on');
    updateFormula();
  }
  select(0, 0);
  updateStatus();

  // ---------------------------------------------------------------- cell logic
  function breakCell(cell, err) {
    cell.broken = true;
    cell.err = err;
    cell.brokenT = 0;
    cell.warned = false;
    cell.node.style.animationDelay = '';
    cell.node.classList.remove(...CELL_ANIMS);
    cell.node.classList.add('broken');
    cell.txt.textContent = err;
    brokenCount++;
    if (phase === 'play') app.sfx?.play?.('cellbreak');
    if (cell.r === sel.r && cell.c === sel.c) updateFormula();
    updateStatus();
  }

  function repairCell(cell) {
    cell.broken = false;
    cell.brokenT = 0;
    cell.cool = 0.8;                         // don't re-break right under the finger
    cell.node.classList.remove('broken', 'spreading');
    cell.txt.textContent = cell.value;
    brokenCount--;
    if (cell.r === sel.r && cell.c === sel.c) updateFormula();
    updateStatus();
  }

  function spawnError() {
    let n = 0;
    for (const c of flat) if (!c.broken && c.cool <= 0) n++;
    if (!n) return;
    let k = Math.floor(Math.random() * n);
    for (const c of flat) {
      if (c.broken || c.cool > 0) continue;
      if (k-- === 0) { breakCell(c, pick(C.errors)); return; }
    }
  }

  function hitCell(cell) {
    if (phase !== 'play') return;
    select(cell.r, cell.c);
    cell.node.style.animationDelay = ''; // clear any leftover sweep stagger
    const x = cellCX(cell.c), y = cellCY(cell.r);
    if (cell.broken) {
      repairCell(cell);
      restartAnim(cell.node, 'fixed', CELL_ANIMS);
      const prev = combo;
      combo = Math.min(combo + 1, MAX_COMBO);
      const m = mult();
      const pts = Math.round(FIX_PTS * m);
      score += pts;
      updateScore(); updateCombo();
      let sub;
      if (combo === MAX_COMBO && prev < MAX_COMBO) { sub = C.comboMaxLabel ?? 'COMBO MAX !'; app.sfx?.play?.('combo', { level: combo }); }
      else if (combo >= 2) sub = fill(C.comboSubLabel ?? 'Combo ×{mult}', { mult: m.toFixed(1) });
      else sub = pick(C.feedbackFix);
      popup(x, y - 14, '+' + pts, sub, GREEN);
      burst(x, y, combo >= MAX_COMBO ? 16 : 10, [GREEN, '#7fd89f', '#ffffff', YELLOW]);
      app.sfx?.play?.('coin', { combo });
      app.vibrate(15);
    } else {
      // Just-fixed cell (double tap, or fixed by the macro sweep): ignore, no penalty
      if (cell.cool > 0) return;
      // Penalty for tapping a valid cell
      restartAnim(cell.node, 'bad', CELL_ANIMS);
      score = Math.max(0, score - PENALTY);
      combo = Math.max(0, combo - 2);       // lose a bit of combo, not all of it
      updateScore(); updateCombo();
      popup(x, y - 14, '-' + PENALTY, pick(C.feedbackBad), RED);
      app.sfx?.play?.('error');
      app.vibrate(30);
    }
  }

  // ---------------------------------------------------------------- macro banner
  function showResult(win) {
    if (win) {
      resMain.textContent = '+' + QA_PTS;
      resSub.textContent = C.quickActionSuccess ?? 'MACRO RÉUSSIE !';
    } else {
      resMain.textContent = C.quickActionMiss ?? 'Trop tard !';
      resSub.textContent = pick(C.feedbackMiss ?? ['…']);
    }
    res.classList.toggle('miss', !win);
    restartAnim(res, 'on', ['on']);
    resT = RES_LIFE;
  }

  function showAlert() {
    let label = pick(C.quickActions);
    if (label === alert.label && C.quickActions.length > 1) label = pick(C.quickActions.filter((q) => q !== alert.label));
    alert.label = label;
    alert.active = true;
    alert.t = QA_WINDOW;
    alert.fade = 0;
    lastSecs = -1;
    alertLabel.textContent = label;
    alertFill.style.transform = 'scaleX(1)';
    restartAnim(alertBox, 'show', ALERT_ANIMS);
    qdim.classList.add('on');
    app.sfx?.play?.('alert');
    app.vibrate(25);
  }

  function closeAlert(cls) {
    alert.active = false;
    alert.fade = 0.35;
    restartAnim(alertBox, cls, ALERT_ANIMS);
    qdim.classList.remove('on');
  }

  function triggerAlert() {
    if (phase !== 'play' || !alert.active) return;
    closeAlert('win');
    score += QA_PTS;
    updateScore();
    showResult(true);
    burst(270, ALERT_TOP + 90, 28, [YELLOW, '#ffffff', GREEN], 400);
    app.sfx?.play?.('macroWin');
    app.vibrate(30);
    // "Macro" sweep: every broken cell is auto-fixed (no per-cell points, combo kept)
    for (const cell of flat) {
      if (cell.broken) {
        repairCell(cell);
        burst(cellCX(cell.c), cellCY(cell.r), 6, [GREEN, '#7fd89f']);
      }
      cell.node.style.animationDelay = (cell.r * 55 + cell.c * 25) + 'ms';
      restartAnim(cell.node, 'sweep', CELL_ANIMS);
    }
  }

  function missAlert() {
    closeAlert('miss');
    showResult(false);
    app.sfx?.play?.('macroFail');
  }

  // ---------------------------------------------------------------- phases
  function startCountdown() {
    phase = 'intro';
    phaseT = 0;
    rulesCard.remove();
    app.sfx?.play?.('confirm');
  }

  function startPlay() {
    phase = 'play';
    phaseT = 0;
    goT = 0.7;
    dim.classList.add('off');
    app.sfx?.play?.('go');
    // Kick off with two errors so there is something to do right away
    spawnError(); spawnError();
  }

  function endGame() {
    phase = 'end';
    phaseT = 0;
    if (alert.active) closeAlert('miss');
    dim.classList.remove('off');
    timeVal.textContent = '0';
    timeBar.style.transform = 'scaleX(0)';
    goalOk = score >= GOAL;
    app.sfx?.play?.(goalOk ? 'victory' : 'macroFail');
    // Final auto-repair sweep so the sheet ends clean (no points)
    for (const cell of flat) {
      if (cell.broken) repairCell(cell);
      cell.node.style.animationDelay = (cell.r * 55 + cell.c * 25) + 'ms';
      restartAnim(cell.node, 'sweep', CELL_ANIMS);
    }
  }

  // ---------------------------------------------------------------- update
  function update(dt) {
    if (app.H !== layoutH) relayout();
    phaseT += dt;
    if (goT > 0) goT -= dt;

    // FX simulation
    liveFx = 0;
    for (const p of parts) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      liveFx++;
    }
    for (const p of pops) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.y -= 40 * dt;
      liveFx++;
    }

    // Banner fade-out / result stamp cleanup
    if (alert.fade > 0) {
      alert.fade -= dt;
      if (alert.fade <= 0) alertBox.classList.remove(...ALERT_ANIMS);
    }
    if (resT > 0) {
      resT -= dt;
      if (resT <= 0) res.classList.remove('on');
    }

    if (phase === 'rules') { if (phaseT > RULES_READ) startLbl.style.visibility = 'visible'; return; }

    if (phase === 'intro') {
      const n = Math.floor(phaseT / COUNT_STEP);
      if (n !== lastCount && n < 3) { lastCount = n; app.sfx?.play?.('countdown'); }
      if (phaseT >= COUNT_STEP * 3) startPlay();
      return;
    }

    if (phase === 'end') {
      if (!finished && phaseT >= END_HOLD) {
        finished = true;
        done({ score: Math.max(0, Math.round(score)) });
      }
      return;
    }

    // ---- play
    elapsed += dt;
    const timeLeft = Math.max(0, DURATION - elapsed);
    const shown = Math.ceil(timeLeft);
    if (shown !== lastTimeShown) {
      lastTimeShown = shown;
      timeVal.textContent = String(shown);
      const low = shown <= 5;
      timeVal.classList.toggle('low', low);
      timeBar.classList.toggle('low', low);
      if (low && shown > 0 && shown !== lastTick) { lastTick = shown; app.sfx?.play?.('tick', { n: shown }); }
    }
    timeBar.style.transform = `scaleX(${(timeLeft / DURATION).toFixed(3)})`;

    const p = clamp(elapsed / DURATION, 0, 1);
    const interval = SPAWN_START + (SPAWN_END - SPAWN_START) * p;
    const maxBroken = Math.round(MAXB_START + (MAXB_END - MAXB_START) * p);

    // Spawning
    // (paused while the macro banner hides the top rows: no invisible new errors under it)
    if (!alert.active) spawnT -= dt;
    if (spawnT <= 0) {
      if (brokenCount < maxBroken) spawnError();
      spawnT = interval * rand(0.8, 1.2);
    }

    // Broken cells age, warn, then spread to a neighbour (respecting the cap).
    // While the macro banner is up, the sheet is frozen (cells under it are hidden).
    for (const cell of flat) {
      if (cell.cool > 0) cell.cool -= dt;
      if (!cell.broken || alert.active) continue;
      cell.brokenT += dt;
      if (!cell.warned && cell.brokenT >= SPREAD_DELAY - 1.2) { cell.warned = true; cell.node.classList.add('spreading'); }
      if (cell.brokenT >= SPREAD_DELAY) {
        cell.brokenT = SPREAD_DELAY * 0.4;
        cell.warned = false;
        cell.node.classList.remove('spreading');
        if (brokenCount < maxBroken) {
          const { r, c } = cell;
          const nb = [cells[r - 1]?.[c], cells[r + 1]?.[c], cells[r][c - 1], cells[r][c + 1]]
            .filter((n) => n && !n.broken && n.cool <= 0);
          if (nb.length) breakCell(pick(nb), cell.err);
        }
      }
    }

    // Macro banner
    if (!alert.active && elapsed >= nextQa) {
      nextQa += QA_INTERVAL;
      if (timeLeft > QA_WINDOW + 0.5 && resT <= 0) showAlert();
    }
    if (alert.active) {
      alert.t -= dt;
      const k = Math.max(0, alert.t / QA_WINDOW);
      alertFill.style.transform = `scaleX(${k.toFixed(3)})`;
      const secs = Math.max(0, Math.ceil(alert.t * 10));
      if (secs !== lastSecs) { lastSecs = secs; alertSecs.textContent = (secs / 10).toFixed(1) + 's'; }
      if (alert.t <= 0) missAlert();
    }

    if (timeLeft <= 0) endGame();
  }

  // ---------------------------------------------------------------- render
  let fxW = 0, fxH = 0, fxDirty = false;
  const bgCache = { h: 0, grad: null };

  function bigText(text, x, y, size, fillCol, stroke, scale = 1, alpha = 1, maxW = 520) {
    fx.save();
    fx.globalAlpha = alpha;
    fx.translate(x, y);
    fx.scale(scale, scale);
    fx.font = `900 ${size}px ${DISPLAY_FONT}`;
    fx.textAlign = 'center';
    fx.textBaseline = 'middle';
    fx.lineJoin = 'round';
    fx.lineWidth = Math.max(4, size * 0.14);
    fx.strokeStyle = stroke;
    fx.strokeText(text, 0, 0, maxW);
    fx.fillStyle = fillCol;
    fx.fillText(text, 0, 0, maxW);
    fx.restore();
  }

  function render(g) {
    // Main canvas: dark desk behind the sheet (mostly hidden by the DOM)
    if (bgCache.h !== app.H) {
      bgCache.h = app.H;
      bgCache.grad = g.createLinearGradient(0, 0, 0, app.H);
      bgCache.grad.addColorStop(0, '#1c2440');
      bgCache.grad.addColorStop(1, '#0b1020');
    }
    g.fillStyle = bgCache.grad;
    g.fillRect(0, 0, app.W, app.H);

    // FX canvas sizing (follows app scale / dpr / height)
    const k = app.scale * app.dpr;
    const wantW = Math.round(540 * k), wantH = Math.round(app.H * k);
    if (wantW !== fxW || wantH !== fxH) {
      fxW = fxc.width = wantW;
      fxH = fxc.height = wantH;
      fxc.style.height = app.H + 'px';
    }

    const needs = liveFx > 0 || phase === 'intro' || phase === 'end' || goT > 0;
    if (!needs && !fxDirty) return;          // nothing to draw, canvas already clear
    fx.setTransform(k, 0, 0, k, 0, 0);
    fx.clearRect(0, 0, 540, app.H);
    fxDirty = needs;

    // Particles
    for (const p of parts) {
      if (!p.on) continue;
      fx.globalAlpha = p.life / p.max;
      fx.fillStyle = p.col;
      fx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    fx.globalAlpha = 1;

    // Floating feedback at the tapped cell
    for (const p of pops) {
      if (!p.on) continue;
      const t = 1 - p.life / POP_LIFE;
      const a = Math.min(1, p.life * 3);
      bigText(p.text, p.x, p.y, 34, p.col, '#ffffff', 0.7 + 0.3 * easeOutBack(Math.min(1, t * 4)), a);
      if (p.sub) bigText(p.sub, p.x, p.y + 30, 18, INK, '#ffffff', 1, a, 2 * Math.min(p.x, 540 - p.x) - 16);
    }

    const cy = app.H * 0.62;
    if (phase === 'intro') {
      const n = Math.floor(phaseT / COUNT_STEP);
      const local = (phaseT % COUNT_STEP) / COUNT_STEP;
      bigText(UI.ready, 270, cy - 110, 34, '#ffffff', INK);
      if (n < 3) bigText(String(3 - n), 270, cy, 140, YELLOW, INK, easeOutBack(Math.min(1, local * 2.5)), 1 - Math.max(0, local - 0.75) * 3);
    } else if (phase === 'play' && goT > 0) {
      const t = 1 - goT / 0.7;
      bigText(UI.go, 270, cy, 110, '#7fd89f', INK, 0.8 + 0.5 * t, Math.min(1, goT * 3));
    } else if (phase === 'end') {
      const t = Math.min(1, phaseT * 3);
      fx.fillStyle = GREEN;
      fx.globalAlpha = 0.95;
      fx.fillRect(0, app.H / 2 - 95 * t, 540, 190 * t);
      fx.globalAlpha = 1;
      bigText(UI.timeUp, 270, app.H / 2 - 50, 42, '#ffffff', INK, easeOutBack(t));
      if (phaseT > 0.35) {
        const k = clamp((phaseT - 0.35) / 0.9, 0, 1);
        const shownScore = Math.round(score * (1 - (1 - k) * (1 - k)));
        bigText(`${UI.score} : ${shownScore}`, 270, app.H / 2 + 6, 32, YELLOW, INK);
      }
      if (GOAL && phaseT > 1.35) {
        const tg = Math.min(1, (phaseT - 1.35) * 4);
        const txt = fill(goalOk ? C.goalReached : C.goalMissed, { pts: GOAL });
        if (txt) bigText(txt, 270, app.H / 2 + 56, 26, goalOk ? '#7fd89f' : '#ffffff', INK, easeOutBack(tg), tg);
      }
    }
  }

  // ---------------------------------------------------------------- input (pointer on cells/banner handled by DOM listeners)
  function onInput(e) {
    if (phase === 'rules') {
      if (phaseT > RULES_READ && (e.type === 'tap' || (e.type === 'key' && e.key === 'action'))) startCountdown();
      return;
    }
    if (e.type !== 'key' || phase !== 'play') return;
    switch (e.key) {
      case 'left': select(sel.r, clamp(sel.c - 1, 0, NC - 1)); break;
      case 'right': select(sel.r, clamp(sel.c + 1, 0, NC - 1)); break;
      case 'up': select(clamp(sel.r - 1, 0, NR - 1), sel.c); break;
      case 'down': select(clamp(sel.r + 1, 0, NR - 1), sel.c); break;
      case 'action':
        if (alert.active) triggerAlert();
        else hitCell(cells[sel.r][sel.c]);
        break;
      default: break;
    }
  }

  function destroy() {
    finished = true;
    if (fxc.width) { fxc.width = 0; fxc.height = 0; } // free the backing store
  }

  return { update, render, onInput, destroy };
}
