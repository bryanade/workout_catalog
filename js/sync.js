// Two-way sync with one Google Sheet in the owner's Drive.
// The device is always the working copy; the sheet is the off-device copy that other devices merge with.
import * as db from './db.js';
import * as store from './store.js';
import { mergeRows, rowToCells, cellsToRow, programTable, logTable } from './merge.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file'; // only files this app created or was given
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const DATA_TABS = db.STORES.map(s => `data_${s}`);
const VIEW_TABS = ['Programs', 'Log'];
const LS = 'workout-catalog-sync';

/* ---------- device-only sync settings (never synced themselves) ---------- */
export function config() {
  try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; }
}
export function setConfig(patch) {
  const next = { ...config(), ...patch };
  try { localStorage.setItem(LS, JSON.stringify(next)); } catch { /* private mode */ }
  emit();
  return next;
}
export const sheetUrl = () => (config().sheetId ? `https://docs.google.com/spreadsheets/d/${config().sheetId}/edit` : '');
export function sheetIdFromUrl(text) {
  const m = String(text || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/) || String(text || '').trim().match(/^([a-zA-Z0-9_-]{30,})$/);
  return m ? m[1] : null;
}

export const status = { busy: false, error: '', needsSignIn: false };
const listeners = new Set();
export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) fn(); }

/* ---------- Google sign-in (access token only, kept for this app session) ---------- */
let token = null;
function cachedToken() {
  if (!token) { try { token = JSON.parse(sessionStorage.getItem(`${LS}-token`)); } catch { token = null; } }
  return token && token.expires > Date.now() + 60000 ? token.value : null;
}

function loadGoogle() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); reject(new Error('Could not reach Google. Check your connection.')); };
    document.head.append(s);
  });
}

// Must be called from a tap when interactive, because it can open Google's sign-in window.
async function getToken(interactive) {
  const have = cachedToken();
  if (have) return have;
  if (!interactive) return null;
  const { clientId } = config();
  if (!clientId) throw new Error('Add your Google client ID first.');
  await loadGoogle();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: r => {
        if (!r.access_token) return reject(new Error(r.error_description || 'Google sign-in was cancelled.'));
        token = { value: r.access_token, expires: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        try { sessionStorage.setItem(`${LS}-token`, JSON.stringify(token)); } catch { /* ignore */ }
        resolve(token.value);
      },
      error_callback: e => reject(new Error(e?.type === 'popup_failed_to_open' ? 'The Google sign-in window was blocked. Allow pop-ups and try again.' : 'Google sign-in was closed before it finished.')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function call(tok, path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${tok}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Could not reach Google Sheets. Check your connection.'); }
  if (res.status === 401) { token = null; try { sessionStorage.removeItem(`${LS}-token`); } catch { /* ignore */ } const e = new Error('Google sign-in expired. Tap Sync now.'); e.signIn = true; throw e; }
  if (res.status === 404) throw new Error('The Google Sheet was not found. It may have been deleted, or this app has no access to it.');
  if (!res.ok) {
    let msg = `Google Sheets answered ${res.status}.`;
    try { msg = (await res.json()).error?.message || msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return res.json();
}

const a1 = tab => `'${tab}'`;

// Make sure every tab exists and is big enough for what we are about to write.
async function prepareTabs(tok, id, sizes) {
  const meta = await call(tok, `/${id}?fields=sheets.properties`);
  const have = new Map(meta.sheets.map(s => [s.properties.title, s.properties]));
  const requests = [];
  for (const [title, { rows, cols }] of Object.entries(sizes)) {
    const p = have.get(title);
    if (!p) requests.push({ addSheet: { properties: { title, gridProperties: { rowCount: Math.max(rows, 100), columnCount: Math.max(cols, 8) } } } });
    else if (p.gridProperties.rowCount < rows || p.gridProperties.columnCount < cols) {
      requests.push({ updateSheetProperties: { properties: { sheetId: p.sheetId, gridProperties: { rowCount: Math.max(rows, p.gridProperties.rowCount), columnCount: Math.max(cols, p.gridProperties.columnCount) } }, fields: 'gridProperties(rowCount,columnCount)' } });
    }
  }
  if (requests.length) await call(tok, `/${id}:batchUpdate`, { method: 'POST', body: { requests } });
}

async function createSheet(tok) {
  const made = await call(tok, '', { method: 'POST', body: { properties: { title: 'Workout Catalog data' }, sheets: [...VIEW_TABS, ...DATA_TABS].map(title => ({ properties: { title } })) } });
  return made.spreadsheetId;
}

async function hasUnsyncedChanges() {
  const since = config().lastSyncAt || 0;
  for (const s of db.STORES) if ((await db.all(s, { includeDeleted: true })).some(r => (r.updatedAt || 0) > since)) return true;
  return false;
}

let running = null;

/**
 * Sync now. interactive = started by a tap (may show Google sign-in).
 * Resolves { pulled, pushed } counts, or null when a background sync had nothing it could do.
 */
export function sync({ interactive = false } = {}) {
  if (running) return running;
  running = (async () => {
    const cfg = config();
    if (!cfg.clientId || !navigator.onLine && !interactive) return null;
    const tok = await getToken(interactive);
    if (!tok) { status.needsSignIn = !!cfg.sheetId; emit(); return null; }
    status.busy = true; status.error = ''; status.needsSignIn = false; emit();
    try {
      const startedAt = Date.now();
      let id = cfg.sheetId;
      if (!id) { id = await createSheet(tok); setConfig({ sheetId: id }); }

      // Pull
      await prepareTabs(tok, id, Object.fromEntries(DATA_TABS.map(t => [t, { rows: 1, cols: 4 }])));
      const got = await call(tok, `/${id}/values:batchGet?${DATA_TABS.map(t => `ranges=${encodeURIComponent(`${a1(t)}!A2:ZZ`)}`).join('&')}`);
      let pulled = 0, pushed = 0;
      const merged = {};
      for (const [i, s] of db.STORES.entries()) {
        const remote = (got.valueRanges?.[i]?.values || []).map(cellsToRow).filter(Boolean);
        const local = await db.all(s, { includeDeleted: true });
        const m = mergeRows(local, remote);
        merged[s] = m.merged;
        for (const row of m.toLocal) await db.put(s, row, { touch: false });
        pulled += m.toLocal.length;
        if (m.remoteChanged) pushed += local.filter(l => !remote.some(r => r.id === l.id && (r.updatedAt || 0) >= (l.updatedAt || 0))).length;
      }
      if (pulled) await store.load();

      // Push: rewrite the data tabs and the readable views whenever anything changed either way.
      if (pushed || pulled || !cfg.lastSyncAt) {
        const tables = {};
        for (const s of db.STORES) tables[`data_${s}`] = [['id', 'updatedAt', 'deleted', 'json'], ...merged[s].map(rowToCells)];
        const live = rows => rows.filter(r => !r.deleted);
        const exNames = new Map(live(merged.exercises).map(e => [e.id, e]));
        const gymNames = new Map(live(merged.gyms).map(g => [g.id, g.name]));
        const exName = x => exNames.get(x)?.name || '';
        tables.Programs = programTable(merged.programs, exName);
        tables.Log = logTable(merged.sessions, exName, x => exNames.get(x)?.kind || 'weight', g => gymNames.get(g) || '');
        await prepareTabs(tok, id, Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, { rows: rows.length + 1, cols: Math.max(...rows.map(r => r.length)) }])));
        const tabs = Object.keys(tables);
        await call(tok, `/${id}/values:batchClear`, { method: 'POST', body: { ranges: tabs.map(a1) } });
        await call(tok, `/${id}/values:batchUpdate`, { method: 'POST', body: { valueInputOption: 'RAW', data: tabs.map(t => ({ range: `${a1(t)}!A1`, values: tables[t] })) } });
      }
      setConfig({ lastSyncAt: startedAt, lastSyncOk: Date.now() });
      return { pulled, pushed };
    } catch (e) {
      status.error = e.message; status.needsSignIn = !!e.signIn;
      throw e;
    } finally { status.busy = false; emit(); }
  })();
  const done = running;
  running.finally(() => { running = null; }).catch(() => {});
  return done;
}

// Quiet background sync: only when set up, online, already signed in, and something changed or it has been a while.
let autoTimer = null;
export function scheduleAuto(delay = 4000) {
  clearTimeout(autoTimer);
  autoTimer = setTimeout(async () => {
    const cfg = config();
    if (!cfg.clientId || !cfg.sheetId || !navigator.onLine) return;
    if (!cachedToken()) { if (!status.needsSignIn && await hasUnsyncedChanges()) { status.needsSignIn = true; emit(); } return; }
    if (!(await hasUnsyncedChanges()) && Date.now() - (cfg.lastSyncOk || 0) < 10 * 60000) return;
    sync().catch(() => {});
  }, delay);
}

export async function pendingChanges() { return hasUnsyncedChanges(); }

export function disconnect() {
  token = null;
  try { sessionStorage.removeItem(`${LS}-token`); } catch { /* ignore */ }
  setConfig({ sheetId: null, lastSyncAt: 0, lastSyncOk: 0 });
}
