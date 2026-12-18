import * as store from '../store.js';
import { esc, toast, ask, chips } from '../ui.js';
import { norm, KINDS, BODY_PARTS, EQUIPMENT, formatEntry, fmtDate, exerciseSeries, chartMetric, formatTop } from '../model.js';
import { lineChart } from '../chart.js';

const listState = { q: '' };

export function exercisesView(root) {
  const counts = new Map();
  for (const s of store.cache.sessions) for (const e of s.entries || []) if (!e.skipped) counts.set(e.exerciseId, (counts.get(e.exerciseId) || 0) + 1);
  root.innerHTML = `
    <header class="top"><h1>Exercises</h1></header>
    <div class="tools"><input id="q" type="search" placeholder="Search exercises" value="${esc(listState.q)}" aria-label="Search exercises"></div>
    <div id="list" class="list"></div>`;
  function draw() {
    const q = norm(listState.q);
    const rows = store.cache.exercises
      .filter(x => !q || norm([x.name, ...(x.aliases || []), ...(x.bodyParts || []), ...(x.equipment || [])].join(' ')).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    root.querySelector('#list').innerHTML = rows.length
      ? rows.map(x => `<a class="card link slim" href="#/exercise/${x.id}"><div class="row"><h3>${esc(x.name)}</h3><span class="muted">${counts.get(x.id) || 0} logged</span></div>
          <div class="muted">${esc([KINDS[x.kind], ...(x.bodyParts || []), ...(x.equipment || [])].join(' · '))}</div></a>`).join('')
      : `<div class="empty"><h2>${store.cache.exercises.length ? 'No exercises match' : 'No exercises yet'}</h2><p>Exercises appear here as you add them to programs or workouts.</p></div>`;
  }
  root.querySelector('#q').addEventListener('input', e => { listState.q = e.target.value; draw(); });
  draw();
}

const pageState = { group: 'workout', gym: {}, workout: {} };

export function exerciseView(root, id) {
  function rowsFor(ex) {
    const rows = [];
    for (const s of store.sessionsSorted()) {
      if (s.status === 'active') continue;
      for (const e of s.entries || []) {
        if (e.exerciseId === ex.id) rows.push({ s, e, text: formatEntry(e, ex.kind) || 'nothing logged' });
        // A slot planned for this exercise that was done with a substitute.
        else if (e.plannedExerciseId === ex.id && !e.skipped) rows.push({ s, e, swappedFor: store.exName(e.exerciseId) });
      }
    }
    return rows;
  }

  function draw() {
    const ex = store.exercise(id);
    if (!ex) { root.innerHTML = `<p class="pad">This exercise no longer exists. <a href="#/exercises">Back to Exercises</a></p>`; return; }
    const rows = rowsFor(ex);
    const line = ({ s, e, text, swappedFor }, showWorkout) => `
      <a class="hist" href="#/log/${s.id}">
        <span class="d">${esc(fmtDate(s.date, { month: 'short', day: 'numeric', year: '2-digit' }))}</span>
        <span class="t">${swappedFor ? `<i>Swapped for ${esc(swappedFor)}</i>` : esc(text)}
          <small>${esc([showWorkout && [s.programName, s.workoutName].filter(Boolean).join(' · '), ex.machine && store.gymName(s.gymId), e.swapped && !swappedFor && `in place of ${store.exName(e.plannedExerciseId)}`, e.notes].filter(Boolean).join(' · '))}</small></span>
      </a>`;
    let history;
    if (!rows.length) history = `<p class="muted">Nothing logged for this exercise yet.</p>`;
    else if (pageState.group === 'date') history = `<div class="card">${rows.map(r => line(r, true)).join('')}</div>`;
    else {
      const groups = new Map();
      for (const r of rows) {
        const key = [r.s.programName, r.s.workoutName].filter(Boolean).join(' · ') || 'One-off workouts';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      history = [...groups].map(([key, list]) => `<section class="card"><h3>${esc(key)}</h3>${list.map(r => line(r, false)).join('')}</section>`).join('');
    }
    // Progress: machine and cable lifts are charted one gym at a time, since stacks differ.
    const all = exerciseSeries(store.cache.sessions, ex.id, ex.kind);
    const gymIds = ex.machine ? [...new Set(all.map(p => p.gymId).filter(Boolean))] : [];
    let gym = null;
    if (gymIds.length > 1) {
      gym = gymIds.includes(pageState.gym[ex.id]) ? pageState.gym[ex.id]
        : gymIds.includes(store.cache.settings.defaultGymId) ? store.cache.settings.defaultGymId : gymIds[0];
    }
    const inGym = gym ? all.filter(p => p.gymId === gym) : all;
    // The same lift in two workouts (say 5s and 12s) is charted one workout at a time, newest workout first.
    const workouts = [...new Set([...inGym].reverse().map(p => p.workout))];
    const picked = pageState.workout[ex.id];
    const workout = workouts.length < 2 ? null : picked === '*' ? '*' : workouts.includes(picked) ? picked : workouts[0];
    const series = workout && workout !== '*' ? inGym.filter(p => p.workout === workout) : inGym;
    const metric = chartMetric(ex.kind, series.map(p => p.top));
    let progress = '';
    if (series.length) {
      const best = series.reduce((a, b) => ((b.top[metric.key] || 0) > (a.top[metric.key] || 0)
        || ((b.top[metric.key] || 0) === (a.top[metric.key] || 0) && (b.top.reps || 0) > (a.top.reps || 0)) ? b : a));
      const latest = series[series.length - 1];
      progress = `<section class="card"><div class="row"><h2>Progress</h2>
          ${gymIds.length > 1 ? `<select id="ex-gym" aria-label="Gym" style="width:auto">${gymIds.map(g => `<option value="${g}" ${g === gym ? 'selected' : ''}>${esc(store.gymName(g) || 'Unknown gym')}</option>`).join('')}</select>` : ''}</div>
        ${workout ? `<select id="ex-workout" aria-label="Workout to chart">${workouts.map(w => `<option value="${esc(w)}" ${w === workout ? 'selected' : ''}>${esc(w)}</option>`).join('')}<option value="*" ${workout === '*' ? 'selected' : ''}>All workouts together</option></select>` : ''}
        <div class="stats">
          <div class="stat"><b>${esc(formatTop(best.top, ex.kind))}</b><span>Best, ${esc(fmtDate(best.date, { month: 'short', day: 'numeric', year: '2-digit' }))}</span></div>
          <div class="stat"><b>${esc(formatTop(latest.top, ex.kind))}</b><span>Latest, ${esc(fmtDate(latest.date, { month: 'short', day: 'numeric' }))}</span></div>
          <div class="stat"><b>${series.length}</b><span>Session${series.length === 1 ? '' : 's'}</span></div>
        </div>
        ${lineChart(series.map(p => ({ date: p.date, value: p.top[metric.key] || 0 })), metric.label)}
      </section>`;
    }
    root.innerHTML = `
      <header class="top"><a class="back" href="#/exercises">Exercises</a><button class="btn" data-act="rename">Rename</button></header>
      <h1>${esc(ex.name)}</h1>
      ${ex.aliases?.length ? `<p class="muted">Also written as: ${esc(ex.aliases.join(', '))}</p>` : ''}
      <details class="card"><summary>Type and tags</summary>
        <label class="f"><span>Logged as</span><select id="ex-kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === ex.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" id="ex-machine" ${ex.machine ? 'checked' : ''}> Machine or cable: keep history separate for each gym</label>
        <div class="muted">Body part</div><div class="chips">${chips(BODY_PARTS, ex.bodyParts || [], 'data-bp')}</div>
        <div class="muted">Equipment</div><div class="chips">${chips(EQUIPMENT, ex.equipment || [], 'data-eq')}</div>
      </details>
      ${progress}
      <div class="row"><h2 class="grow">History</h2>
        <div class="seg" role="group" aria-label="Group history">
          <button data-group="workout" aria-pressed="${pageState.group === 'workout'}">By workout</button>
          <button data-group="date" aria-pressed="${pageState.group === 'date'}">By date</button>
        </div></div>
      ${history}`;
  }

  root.addEventListener('click', async e => {
    const ex = store.exercise(id);
    const g = e.target.closest('[data-group]');
    if (g) { pageState.group = g.dataset.group; return draw(); }
    const chip = e.target.closest('.chip');
    if (chip) {
      const key = chip.dataset.bp !== undefined ? 'bodyParts' : 'equipment';
      const t = chip.dataset.bp ?? chip.dataset.eq;
      const cur = ex[key] || [];
      await store.saveExercise({ ...ex, [key]: cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t] });
      chip.classList.toggle('on');
      return;
    }
    if (e.target.closest('[data-act="rename"]')) {
      const name = await ask('Rename exercise', { value: ex.name, okLabel: 'Rename' });
      if (!name || name === ex.name) return;
      const clash = store.findExerciseByName(name);
      if (clash && clash.id !== ex.id) return toast('Another exercise already has that name');
      await store.saveExercise({ ...ex, name });
      draw();
    }
  });
  root.addEventListener('change', async e => {
    const ex = store.exercise(id);
    if (e.target.id === 'ex-workout') { pageState.workout[ex.id] = e.target.value; draw(); }
    if (e.target.id === 'ex-gym') { pageState.gym[ex.id] = e.target.value; draw(); }
    if (e.target.id === 'ex-kind') { await store.saveExercise({ ...ex, kind: e.target.value }); toast('Updated'); draw(); }
    if (e.target.id === 'ex-machine') { await store.saveExercise({ ...ex, machine: e.target.checked }); toast('Updated'); draw(); }
  });
  draw();
}
