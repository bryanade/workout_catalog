import * as store from '../store.js';
import { esc, statusLabel } from '../ui.js';
import { fmtDate, weeklyCounts } from '../model.js';
import { weekBars } from '../chart.js';

export function historyView(root) {
  const sessions = store.sessionsSorted();
  const months = new Map();
  for (const s of sessions) {
    const key = (s.date || '').slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(s);
  }
  root.innerHTML = `
    <header class="top"><h1>History</h1><button class="btn" id="free">One-off workout</button></header>
    ${sessions.length ? '' : `<div class="empty"><h2>No workouts logged yet</h2><p>Open a program in the Catalog and tap Start workout, or log a one-off workout here.</p></div>`}
    ${sessions.length ? (() => {
      const weeks = weeklyCounts(sessions);
      const total = weeks.reduce((t, w) => t + w.done, 0);
      return `<section class="card"><div class="row"><h2>Last 12 weeks</h2><span class="muted">${total} workout${total === 1 ? '' : 's'} · ${(total / 12).toFixed(1)} a week</span></div>${weekBars(weeks)}</section>`;
    })() : ''}
    ${[...months].map(([key, list]) => `
      <h2 class="month">${esc(fmtDate(`${key}-01`, { month: 'long', year: 'numeric' }))}</h2>
      <div class="list">${list.map(s => {
        const n = (s.entries || []).filter(e => !e.skipped).length;
        const bits = [s.programName, store.gymName(s.gymId), s.status !== 'skipped' && `${n} exercise${n === 1 ? '' : 's'}`].filter(Boolean);
        return `<a class="card link" href="#/log/${s.id}">
          <div class="row"><h3>${esc(s.workoutName || 'Workout')}</h3><span class="pill ${s.status}">${statusLabel[s.status] || ''}</span></div>
          <div class="muted">${esc(fmtDate(s.date, { weekday: 'short', month: 'short', day: 'numeric' }))}${bits.length ? ` · ${esc(bits.join(' · '))}` : ''}</div>
          ${s.status === 'skipped' && s.notes ? `<div class="muted">${esc(s.notes)}</div>` : ''}
        </a>`;
      }).join('')}</div>`).join('')}`;

  root.querySelector('#free').addEventListener('click', async () => {
    const active = store.activeSession();
    const s = active || await store.startFreeSession();
    location.hash = `#/log/${s.id}`;
  });
}
