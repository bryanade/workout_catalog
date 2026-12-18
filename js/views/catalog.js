import * as store from '../store.js';
import { esc, chips } from '../ui.js';
import { norm, programSearchText, fmtDate } from '../model.js';

const state = { q: '', tags: [], fav: false, sort: 'recent' };

export function catalogView(root) {
  root.innerHTML = `
    <header class="top"><h1>Catalog</h1><a class="btn primary" href="#/edit/new">New program</a></header>
    <div id="resume"></div>
    <div class="tools">
      <input id="q" type="search" placeholder="Search programs, exercises, notes" value="${esc(state.q)}" aria-label="Search the catalog">
      <select id="sort" aria-label="Sort programs">
        <option value="recent">Recently done</option>
        <option value="received">Date received</option>
        <option value="name">Name</option>
      </select>
    </div>
    <div id="chips" class="chips scroll"></div>
    <div id="list" class="list"></div>`;
  root.querySelector('#sort').value = state.sort;

  const active = store.activeSession();
  if (active) {
    root.querySelector('#resume').innerHTML = `<a class="banner" href="#/log/${active.id}"><b>Workout in progress</b><span>${esc(active.workoutName)}${active.programName ? ` · ${esc(active.programName)}` : ''}</span><span class="go">Resume</span></a>`;
  }

  function draw() {
    const programs = store.cache.programs;
    const usedTags = [...new Set(programs.flatMap(p => [...(p.bodyParts || []), ...(p.equipment || [])]))].sort();
    state.tags = state.tags.filter(t => usedTags.includes(t));
    root.querySelector('#chips').innerHTML = programs.length
      ? `<button type="button" class="chip ${state.fav ? 'on' : ''}" data-fav aria-pressed="${state.fav}">Favorites</button>` + chips(usedTags, state.tags, 'data-tag')
      : '';

    const q = norm(state.q);
    const rows = programs
      .map(p => ({ p, use: store.programUsage(p.id) }))
      .filter(({ p }) => (!state.fav || p.favorite)
        && state.tags.every(t => (p.bodyParts || []).includes(t) || (p.equipment || []).includes(t))
        && (!q || q.split(' ').every(word => programSearchText(p, store.exName).includes(word))));
    const sorters = {
      recent: (a, b) => (b.use.last || '').localeCompare(a.use.last || '') || (b.p.createdAt || 0) - (a.p.createdAt || 0),
      received: (a, b) => (b.p.receivedOn || '').localeCompare(a.p.receivedOn || ''),
      name: (a, b) => a.p.name.localeCompare(b.p.name),
    };
    rows.sort(sorters[state.sort]);

    const list = root.querySelector('#list');
    if (!programs.length) {
      list.innerHTML = `<div class="empty"><h2>No programs yet</h2><p>Add a program by hand, or import a programs file from Settings.</p><a class="btn primary" href="#/edit/new">New program</a> <a class="btn" href="#/settings">Open Settings</a></div>`;
      return;
    }
    if (!rows.length) { list.innerHTML = `<p class="muted pad">No programs match.</p>`; return; }
    list.innerHTML = rows.map(({ p, use }) => {
      const meta = [p.source, p.receivedOn && fmtDate(p.receivedOn)].filter(Boolean).join(' · ');
      const days = p.workouts.length;
      const usage = use.count ? `Done ${use.count} time${use.count === 1 ? '' : 's'} · last ${fmtDate(use.last, { month: 'short', day: 'numeric' })}` : 'Not started';
      const tags = [...(p.bodyParts || []), ...(p.equipment || [])];
      return `<a class="card link" href="#/program/${p.id}">
        <div class="row"><h3>${esc(p.name)}</h3>${p.favorite ? '<span class="star" aria-label="Favorite">★</span>' : ''}</div>
        ${meta ? `<div class="muted">${esc(meta)}</div>` : ''}
        <div class="muted">${days} workout${days === 1 ? '' : 's'} · ${usage}</div>
        ${tags.length ? `<div class="tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      </a>`;
    }).join('');
  }

  root.querySelector('#q').addEventListener('input', e => { state.q = e.target.value; draw(); });
  root.querySelector('#sort').addEventListener('change', e => { state.sort = e.target.value; draw(); });
  root.querySelector('#chips').addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (b.hasAttribute('data-fav')) state.fav = !state.fav;
    else { const t = b.dataset.tag; state.tags = state.tags.includes(t) ? state.tags.filter(x => x !== t) : [...state.tags, t]; }
    draw();
  });
  draw();
}
