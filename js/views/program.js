import * as store from '../store.js';
import { esc, toast, ask, choose, confirmAction } from '../ui.js';
import { blocksOf, prescription, fmtDate, fmtNum, programSummary, formatTop } from '../model.js';

// The workout after the most recently logged (or skipped) one, so a program picks up where it left off.
export function nextWorkoutId(p) {
  if (!p.workouts.length) return null;
  const last = store.sessionsSorted().find(s => s.programId === p.id && s.status !== 'active');
  const i = last ? p.workouts.findIndex(w => w.id === last.workoutId) : -1;
  return p.workouts[(i + 1) % p.workouts.length].id;
}

const UNIT = { load: ' lb', reps: ' reps', seconds: 's', minutes: ' min', distance: '' };

// What happened when this program was run, built from the logs.
function summaryHtml(p) {
  const sum = programSummary(store.cache.sessions, p, store.exKind);
  if (!sum.first) return '';
  const range = sum.first === sum.last ? fmtDate(sum.first) : `${fmtDate(sum.first, { month: 'short', day: 'numeric', year: 'numeric' })} to ${fmtDate(sum.last)}`;
  const lifts = [...sum.lifts].sort((a, b) => b.delta - a.delta);
  return `<details class="card" open><summary>Summary of your runs</summary>
    <p class="muted">${esc(range)}</p>
    <div class="stats">
      <div class="stat"><b>${sum.done}</b><span>Completed</span></div>
      <div class="stat"><b>${sum.partial}</b><span>Partial</span></div>
      <div class="stat"><b>${sum.skipped}</b><span>Skipped</span></div>
    </div>
    ${lifts.length ? lifts.map(l => `<div class="gain">
        <span class="t">${esc(store.exName(l.exerciseId))}<small>${esc(l.workoutName || '')} · ${esc(formatTop(l.from, l.kind))} to ${esc(formatTop(l.to, l.kind))}</small></span>
        <span class="${l.delta > 0 ? 'up' : 'flat'}">${l.delta > 0 ? '+' : ''}${esc(fmtNum(l.delta))}${UNIT[l.metric]}</span></div>`).join('')
      : '<p class="muted">Lift changes appear once an exercise has been logged in two sessions.</p>'}
  </details>`;
}

export function programView(root, id) {
  function draw() {
    const p = store.program(id);
    if (!p) { root.innerHTML = `<header class="top"><a class="back" href="#/catalog">Catalog</a></header><p class="pad">This program no longer exists.</p>`; return; }
    const use = store.programUsage(p.id);
    const next = nextWorkoutId(p);
    const meta = [p.source, p.receivedOn && `received ${fmtDate(p.receivedOn)}`].filter(Boolean).join(' · ');
    const tags = [...(p.bodyParts || []), ...(p.equipment || [])];
    root.innerHTML = `
      <header class="top"><a class="back" href="#/catalog">Catalog</a>
        <button class="btn icon" data-act="fav" aria-pressed="${!!p.favorite}" aria-label="Favorite">${p.favorite ? '★' : '☆'}</button>
        <button class="btn" data-act="more">More</button>
        <a class="btn" href="#/edit/${p.id}">Edit</a></header>
      <h1>${esc(p.name)}</h1>
      ${meta ? `<p class="muted">${esc(meta)}</p>` : ''}
      <p class="muted">${use.count ? `Done ${use.count} session${use.count === 1 ? '' : 's'}${use.skipped ? `, skipped ${use.skipped}` : ''} · last ${fmtDate(use.last)}` : 'No sessions logged yet'}</p>
      ${tags.length ? `<div class="tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      ${p.notes ? `<p class="note">${esc(p.notes)}</p>` : ''}
      ${summaryHtml(p)}
      ${p.workouts.map(w => `
        <section class="card ${w.id === next ? 'next' : ''}">
          <div class="row"><h2>${esc(w.name || 'Workout')}</h2>${w.id === next && use.count + use.skipped ? '<span class="pill accent">Up next</span>' : ''}</div>
          ${w.notes ? `<p class="note">${esc(w.notes)}</p>` : ''}
          ${blocksOf(w.slots).map(b => `
            <div class="block ${b.type}">
              ${b.type !== 'single' ? `<div class="block-label">${b.type === 'superset' ? 'Superset' : 'Circuit'} ${esc(b.key)}</div>` : ''}
              ${b.slots.map(s => `
                <div class="slot">
                  <div><a href="#/exercise/${s.exerciseId}">${esc(store.exName(s.exerciseId))}</a></div>
                  <div class="muted">${esc(prescription(s))}</div>
                  ${s.substitutes?.length ? `<div class="muted">Or: ${s.substitutes.map(x => esc(store.exName(x))).join(', ')}</div>` : ''}
                  ${s.notes ? `<div class="note">${esc(s.notes)}</div>` : ''}
                </div>`).join('')}
            </div>`).join('') || '<p class="muted">No exercises yet.</p>'}
          <div class="row actions">
            <button class="btn primary" data-act="start" data-w="${w.id}">Start workout</button>
            <button class="btn" data-act="skip" data-w="${w.id}">Mark skipped</button>
          </div>
        </section>`).join('')}`;
  }

  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const p = store.program(id);
    const act = b.dataset.act;
    if (act === 'fav') { await store.saveProgram({ ...p, favorite: !p.favorite }); draw(); }
    if (act === 'start') {
      const active = store.activeSession();
      if (active) {
        const go = await choose('You already have a workout in progress', [{ label: `Resume ${active.workoutName}`, value: 'resume', primary: true }], 'Finish or discard it before starting another.');
        if (go) location.hash = `#/log/${active.id}`;
        return;
      }
      const s = await store.startSession(p.id, b.dataset.w);
      location.hash = `#/log/${s.id}`;
    }
    if (act === 'skip') {
      const reason = await ask('Mark this workout as skipped?', { placeholder: 'Reason (optional)', options: ['Time', 'Travel', 'Sick', 'Injury', 'Rest day'], okLabel: 'Mark skipped' });
      if (reason === null) return;
      await store.skipWorkout(p.id, b.dataset.w, undefined, reason);
      toast('Marked as skipped');
      draw();
    }
    if (act === 'more') {
      const pick = await choose(p.name, [{ label: 'Duplicate program', value: 'dup' }, { label: 'Delete program', value: 'del', danger: true }]);
      if (pick === 'dup') { const copy = await store.duplicateProgram(p.id); toast('Program duplicated'); location.hash = `#/edit/${copy.id}`; }
      if (pick === 'del' && await confirmAction('Delete this program?', 'Delete program', 'Your logged sessions for it are kept in History.')) {
        await store.deleteProgram(p.id);
        location.hash = '#/catalog';
      }
    }
  });
  draw();
}
