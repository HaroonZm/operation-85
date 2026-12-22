/**
 * Leaderboard service — Supabase REST (PostgREST) with a localStorage fallback.
 * Config: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (Vite) else src/config.js.
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

const LOCAL_KEY = 'op85_scores';
const LOCAL_MAX = 200;
const TIMEOUT_MS = 6000;
const NAME_MAX = 20;

// import.meta.env only exists under Vite: access it defensively.
let env = {};
try { env = import.meta.env || {}; } catch { env = {}; }

const BASE_URL = String(env.VITE_SUPABASE_URL || SUPABASE_URL || '').trim().replace(/\/+$/, '');
const ANON_KEY = String(env.VITE_SUPABASE_ANON_KEY || SUPABASE_ANON_KEY || '').trim();

/** True when a Supabase project is configured. */
export function isOnline() {
  return !!(BASE_URL && ANON_KEY);
}

// ------------------------------------------------------------------ helpers

function sanitizeName(name) {
  // Array.from: slice by code point so an emoji is never cut in half (lone surrogate -> rejected by Postgres)
  const s = Array.from(String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, NAME_MAX).join('').trim();
  return s || '???';
}

function normalizeRow(r) {
  return {
    id: r.id,
    player_name: sanitizeName(r.player_name),
    score: Math.max(0, Math.round(Number(r.score) || 0)),
    rank_title: r.rank_title ?? '',
    relays_hit: Math.max(0, Math.min(3, Math.round(Number(r.relays_hit) || 0))),
    created_at: r.created_at || new Date().toISOString(),
  };
}

const byScoreDesc = (a, b) => b.score - a.score || String(a.created_at).localeCompare(String(b.created_at));

function headers(extra = {}) {
  return {
    apikey: ANON_KEY,
    Authorization: `Bearer ${ANON_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function fetchWithTimeout(url, opts = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, { ...opts, signal: ctrl?.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ local storage

function readLocal() {
  try {
    const arr = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
    return Array.isArray(arr) ? arr.map(normalizeRow) : [];
  } catch { return []; }
}

function writeLocal(rows) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(rows.slice(0, LOCAL_MAX))); } catch { /* quota / private mode */ }
}

function saveLocal(entry) {
  const row = normalizeRow({
    ...entry,
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: new Date().toISOString(),
  });
  const rows = readLocal();
  rows.push(row);
  rows.sort(byScoreDesc);
  writeLocal(rows);
  return row;
}

// ------------------------------------------------------------------ public API

/** Insert a score. Returns the inserted row (with id). Never throws. */
export async function submitScore({ player_name, score, rank_title, relays_hit }) {
  const entry = normalizeRow({ player_name, score, rank_title, relays_hit });
  const payload = {
    player_name: entry.player_name,
    score: Math.min(100000, entry.score),
    rank_title: entry.rank_title,
    relays_hit: entry.relays_hit,
  };
  if (isOnline()) {
    try {
      const res = await fetchWithTimeout(`${BASE_URL}/rest/v1/scores`, {
        method: 'POST',
        headers: headers({ Prefer: 'return=representation' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      const row = Array.isArray(data) ? data[0] : data;
      if (row && row.id != null) return normalizeRow(row);
      throw new Error('empty response');
    } catch (err) {
      console.warn('[leaderboard] online submit failed, saving locally', err);
    }
  }
  return saveLocal(payload);
}

/** Top scores sorted by score desc. Falls back to local storage on any failure. */
export async function fetchScores(limit = 50) {
  const n = Math.max(1, Math.min(1000, Math.floor(limit) || 50));
  if (isOnline()) {
    try {
      const res = await fetchWithTimeout(
        `${BASE_URL}/rest/v1/scores?select=*&order=score.desc&limit=${n}`,
        { method: 'GET', headers: headers() },
      );
      const data = await res.json();
      if (Array.isArray(data)) return data.map(normalizeRow).sort(byScoreDesc).slice(0, n);
      throw new Error('bad response');
    } catch (err) {
      console.warn('[leaderboard] online fetch failed, using local scores', err);
    }
  }
  return readLocal().sort(byScoreDesc).slice(0, n);
}

/** Download rows as a French-Excel-friendly CSV (BOM, ';', CRLF). */
export function exportCsv(rows, filename = 'classement.csv') {
  try {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const fmtDate = (d) => {
      const dt = new Date(d);
      return isNaN(dt) ? '' : dt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    };
    const lines = [['Rang', 'Joueur', 'Score', 'Titre', 'Relais', 'Date'].map(q).join(';')];
    (rows || []).forEach((r, i) => {
      lines.push([i + 1, r.player_name, r.score, r.rank_title, r.relays_hit ?? 0, fmtDate(r.created_at)].map(q).join(';'));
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
