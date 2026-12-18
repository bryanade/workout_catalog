import * as store from '../store.js';
import { esc, toast, ask, chips, confirmAction } from '../ui.js';
import { norm, KINDS, BODY_PARTS, EQUIPMENT, formatEntry, fmtDate, exerciseSeries, chartMetric, formatTop, duplicatePairs, pairKey } from '../model.js';
import { lineChart } from '../chart.js';

const listState = { q: '' };

export function exercisesView(root) {
  const counts = new Map();
  for (const s of store.cache.sessions) for (const e of s.entries || []) if (!e.skipped) counts.set(e.exerciseId, (counts.get(e.exerciseId) || 0) + 1);
  root.innerHTML = `
    <header class="top"><h1>Exercises</h1></header>
    <div class="tools"><input id="q" type="search" placeholder="Search exercises" value="${esc(listState.q)}" aria-label="Search exercises"></div>
    <div id="dupes"></div>
    <div id="list" class="list"></div>`;
  const dupes = duplicatePairs(store.cache.exercises, store.cache.settings.notDuplicates);
  if (dupes.length) root.querySelector('#dupes').innerHTML = `<a class="banner" href="#/duplicates"><b>${dupes.length} possible duplicate${dupes.length === 1 ? '' : 's'}</b><span>The same exercise may be written two ways</span><span class="go">Review</span></a>`;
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
      <header class="top"><a class="back" href="#/exercises">Exercises</a><button class="btn" data-act="merge">Merge</button><button class="btn" data-act="rename">Rename</button></header>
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
    if (e.target.closest('[data-act="merge"]')) {
      const name = await ask(`Merge ${ex.name} into…`, { placeholder: 'Exercise to keep', options: store.cache.exercises.filter(x => x.id !== ex.id).map(x => x.name), okLabel: 'Next',
        message: 'All history and programs move to the exercise you pick. This cannot be undone.' });
      if (!name) return;
      const into = store.findExerciseByName(name);
      if (!into || into.id === ex.id) return toast('Pick an existing exercise from the list');
      if (!await confirmAction(`Merge into ${into.name}?`, 'Merge', `"${ex.name}" becomes another name for "${into.name}".`)) return;
      await store.mergeExercises(ex.id, into.id);
      toast('Merged');
      return location.replace(`#/exercise/${into.id}`);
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

// Review exercises that look like duplicates. Nothing is merged without a tap.
export function duplicatesView(root) {
  function draw() {
    const pairs = duplicatePairs(store.cache.exercises, store.cache.settings.notDuplicates);
    const uses = id => store.cache.sessions.reduce((n, s) => n + (s.entries || []).filter(e => e.exerciseId === id).length, 0)
      + store.cache.programs.reduce((n, p) => n + p.workouts.reduce((k, w) => k + w.slots.filter(sl => sl.exerciseId === id).length, 0), 0);
    root.innerHTML = `
      <header class="top"><a class="back" href="#/exercises">Exercises</a></header>
      <h1>Possible duplicates</h1>
      <p class="muted">Merging joins the history of both and keeps the other name as an alias, so future imports match. It cannot be undone.</p>
      ${pairs.length ? pairs.map(({ a, b }) => `<section class="card">
          <h3>${esc(a.name)}</h3><div class="muted">used ${uses(a.id)} time${uses(a.id) === 1 ? '' : 's'}</div>
          <h3>${esc(b.name)}</h3><div class="muted">used ${uses(b.id)} time${uses(b.id) === 1 ? '' : 's'}</div>
          <div class="stack" style="margin-top:10px">
            <button class="btn" data-keep="${a.id}" data-drop="${b.id}">Merge, keep "${esc(a.name)}"</button>
            <button class="btn" data-keep="${b.id}" data-drop="${a.id}">Merge, keep "${esc(b.name)}"</button>
            <button class="btn ghost" data-no="${pairKey(a.id, b.id)}">Not the same exercise</button>
          </div></section>`).join('')
        : '<div class="empty"><h2>No duplicates found</h2><p>You can still merge two exercises from either one\'s page.</p></div>'}`;
  }
  root.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.no) await store.rejectDuplicate(b.dataset.no);
    else if (b.dataset.keep) { await store.mergeExercises(b.dataset.drop, b.dataset.keep); toast('Merged'); }
    else return;
    draw();
  });
  draw();
}
