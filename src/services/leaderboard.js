/**
 * Family leaderboard: one line per name, with that name's best score.
 * Every device keeps a full copy and merges it with the shared text (config.js) on each visit. Merging only ever
 * keeps the best score per name, so two players saving together, a network cut or a wiped shared text all repair
 * themselves the next time a device opens the game.
 */
import { BOARD_URL } from '../config.js';

const LOCAL_KEY = 'op85_scores';
const MAX_ROWS = 100;
const NAME_MAX = 20;
const SCORE_MAX = 100000;
const TIMEOUT_MS = 6000;

// ------------------------------------------------------------------ rows

function cleanName(name) {
  // Array.from: slice by code point so an emoji is never cut in half
  const s = String(name ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('').trim() || '???';
}
const int = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
/** "Odile", "odile " and "ODILE" are the same player. */
const nameId = (name) => cleanName(name).toLocaleLowerCase('fr');

function cleanRow(r) {
  const at = new Date(r.created_at ?? NaN);
  return {
    id: nameId(r.player_name),
    player_name: cleanName(r.player_name),
    score: int(r.score, SCORE_MAX),
    relays_hit: int(r.relays_hit, 3),
    created_at: (isNaN(at) ? new Date(0) : at).toISOString(),
  };
}

// total order: every device must pick the same winner, whatever the order of the merge
const best = (a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at)
  || b.relays_hit - a.relays_hit || (a.player_name < b.player_name ? -1 : a.player_name > b.player_name ? 1 : 0);

/** Best score of each name, highest first. */
function merge(...lists) {
  const byName = new Map();
  for (const raw of lists.flat()) {
    if (!raw || typeof raw !== 'object') continue;
    let row;
    try { row = cleanRow(raw); } catch { continue; }   // damaged line: ignore it
    const old = byName.get(row.id);
    if (!old || best(row, old) < 0) byName.set(row.id, row);
  }
  return [...byName.values()].sort(best).slice(0, MAX_ROWS);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ device copy

let memory = [];   // used when the browser blocks storage
function readLocal() {
  try {
    const arr = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
    return merge(memory, Array.isArray(arr) ? arr : []);
  } catch { return merge(memory); }
}
function keepLocal(rows) {
  memory = merge(readLocal(), rows);
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(memory)); } catch { /* storage blocked */ }
  return memory;
}

// ------------------------------------------------------------------ shared text

async function request(opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(BOARD_URL, { cache: 'no-store', ...opts, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally { clearTimeout(timer); }
}
async function readShared() {
  const text = (await request()).trim();
  if (!text) return [];
  const rows = JSON.parse(text);             // an error page is not a board: throws, so nothing is overwritten
  if (!Array.isArray(rows)) throw new Error('unexpected board');
  return rows;
}

let last = Promise.resolve();
/** Merge this device with the shared board. Resolves to true when both hold the same scores. One at a time. */
function sync() {
  last = last.then(async () => {
    try {
      for (let i = 0; i < 4; i++) {
        const shared = await readShared();
        const all = keepLocal(shared);
        if (same(all, merge(shared))) return true;
        // text/plain keeps this a simple request; read again afterwards in case someone saved at the same moment
        await request({ method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(all) });
        await new Promise((r) => setTimeout(r, 150 + Math.random() * 350));
      }
    } catch (err) { console.warn('[leaderboard] shared board unreachable, will retry', err); }
    return false;
  });
  return last;
}

// ------------------------------------------------------------------ public API

/** Send what this device holds (called when the game opens or the network is back). Never throws. */
export const syncScores = () => sync();

/** Save a score on the device; it is sent in the background. Returns the row. Never throws. */
export async function submitScore({ player_name, score, relays_hit }) {
  const row = cleanRow({ player_name, score, relays_hit, created_at: new Date().toISOString() });
  keepLocal([row]);
  sync();
  setTimeout(sync, 10000);                   // checks: another phone may have saved over it, or the network was weak
  setTimeout(sync, 30000);
  return row;
}

/** What this device already knows, at once. */
export const readBoard = (limit = 50) => readLocal().slice(0, limit);

/** { rows, shared }: shared = false when only this device's copy could be read. Never throws. */
export async function fetchBoard(limit = 50) {
  const shared = await sync();
  return { rows: readBoard(limit), shared };
}

/** Download rows as a French-Excel-friendly CSV (BOM, ';', CRLF). */
export function exportCsv(rows, filename = 'classement.csv') {
  try {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const fmtDate = (d) => {
      const dt = new Date(d);
      return isNaN(dt) ? '' : dt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    };
    const lines = [['Rang', 'Joueur', 'Score', 'Relais', 'Date'].map(q).join(';')];
    (rows || []).forEach((r, i) => {
      lines.push([i + 1, r.player_name, r.score, r.relays_hit ?? 0, fmtDate(r.created_at)].map(q).join(';'));
    });
    const csv = '﻿' + lines.join('\r\n') + '\r\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a); // required by iOS Safari / Firefox
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
  } catch (err) {
    console.warn('[leaderboard] CSV export failed', err);
  }
}
