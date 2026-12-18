import * as store from '../store.js';
import { esc, toast, chips, confirmAction } from '../ui.js';
import { BODY_PARTS, EQUIPMENT } from '../model.js';

export function editorView(root, id) {
  const existing = id !== 'new' ? store.program(id) : null;
  if (id !== 'new' && !existing) { root.innerHTML = `<p class="pad">This program no longer exists. <a href="#/catalog">Back to the catalog</a></p>`; return; }
  const draft = existing ? structuredClone(existing) : store.newProgram();
  // While editing, slots carry names; they are turned back into exercise ids on save.
  for (const w of draft.workouts) for (const s of w.slots) {
    s.exerciseName = s.exerciseId ? store.exName(s.exerciseId) : '';
    s.subNames = (s.substitutes || []).map(store.exName).join(', ');
  }

  const field = (label, attrs, value, extra = '') =>
    `<label class="f ${extra}"><span>${label}</span><input ${attrs} value="${esc(value)}" autocomplete="off"></label>`;

  function draw() {
    root.innerHTML = `
      <header class="top"><button class="btn ghost" data-act="cancel">Cancel</button><h1 class="grow">${existing ? 'Edit program' : 'New program'}</h1><button class="btn primary" data-act="save">Save</button></header>
      <section class="card">
        ${field('Program name', 'data-f="name" id="p-name" placeholder="e.g. Upper/Lower, block 3"', draft.name)}
        <div class="grid2">
          ${field('Trainer or source', 'data-f="source" id="p-source"', draft.source)}
          ${field('Date received', 'data-f="receivedOn" id="p-received" type="date"', draft.receivedOn)}
        </div>
        <label class="f"><span>Notes</span><textarea data-f="notes" id="p-notes" rows="2">${esc(draft.notes)}</textarea></label>
        <details ${draft.bodyParts.length || draft.equipment.length ? 'open' : ''}><summary>Tags</summary>
          <div class="muted">Body part</div><div class="chips">${chips(BODY_PARTS, draft.bodyParts, 'data-bp')}</div>
          <div class="muted">Equipment</div><div class="chips">${chips(EQUIPMENT, draft.equipment, 'data-eq')}</div>
        </details>
      </section>
      ${draft.workouts.map((w, wi) => `
        <section class="card">
          <div class="row">
            ${field('Workout name', `data-w="${wi}" data-f="name" id="w${wi}-name" placeholder="e.g. Day 1: Push"`, w.name, 'grow')}
            <button class="btn icon" data-act="w-up" data-w="${wi}" aria-label="Move workout up" ${wi === 0 ? 'disabled' : ''}>↑</button>
            <button class="btn icon" data-act="w-del" data-w="${wi}" aria-label="Delete workout">✕</button>
          </div>
          <label class="f"><span>Workout notes</span><input data-w="${wi}" data-f="notes" id="w${wi}-notes" value="${esc(w.notes)}"></label>
          ${w.slots.map((s, si) => {
            const a = `data-w="${wi}" data-s="${si}"`, pid = `w${wi}s${si}`;
            return `<div class="slot-edit">
              <div class="row">
                ${field('Group', `${a} data-f="group" id="${pid}-group" placeholder="A1" autocapitalize="characters"`, s.group, 'w-group')}
                ${field('Exercise', `${a} data-f="exerciseName" id="${pid}-ex" list="ex-list" placeholder="Exercise name"`, s.exerciseName, 'grow')}
              </div>
              <div class="grid4">
                ${field('Sets', `${a} data-f="sets" id="${pid}-sets" inputmode="numeric" placeholder="4"`, s.sets)}
                ${field('Reps / time', `${a} data-f="reps" id="${pid}-reps" placeholder="8-12"`, s.reps)}
                ${field('Load', `${a} data-f="load" id="${pid}-load" placeholder="135 lb"`, s.load)}
                ${field('Rest', `${a} data-f="rest" id="${pid}-rest" placeholder="90s"`, s.rest)}
              </div>
              <details ${s.tempo || s.rpe || s.dropSet || s.subNames || s.notes ? 'open' : ''}><summary>Tempo, RPE, substitutes, notes</summary>
                <div class="grid2">
                  ${field('Tempo', `${a} data-f="tempo" id="${pid}-tempo" placeholder="3-1-1-0"`, s.tempo)}
                  ${field('RPE', `${a} data-f="rpe" id="${pid}-rpe" placeholder="8"`, s.rpe)}
                </div>
                <label class="check"><input type="checkbox" ${a} data-f="dropSet" id="${pid}-drop" ${s.dropSet ? 'checked' : ''}> Drop set</label>
                ${field('Substitutes (separate with commas)', `${a} data-f="subNames" id="${pid}-subs" placeholder="Dumbbell bench press, Push-up"`, s.subNames)}
                ${field('Notes', `${a} data-f="notes" id="${pid}-notes"`, s.notes)}
              </details>
              <div class="row end">
                <button class="btn icon" data-act="s-up" ${a} aria-label="Move exercise up" ${si === 0 ? 'disabled' : ''}>↑</button>
                <button class="btn icon" data-act="s-down" ${a} aria-label="Move exercise down" ${si === w.slots.length - 1 ? 'disabled' : ''}>↓</button>
                <button class="btn icon" data-act="s-del" ${a} aria-label="Remove exercise">✕</button>
              </div>
            </div>`;
          }).join('')}
          <button class="btn" data-act="s-add" data-w="${wi}">Add exercise</button>
        </section>`).join('')}
      <button class="btn wide" data-act="w-add">Add workout day</button>
      <p class="muted pad">Tip: give exercises the same group letter (A1, A2) to make a superset, or three or more for a circuit.</p>
      <datalist id="ex-list">${store.cache.exercises.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>`;
  }

  root.addEventListener('input', e => {
    const t = e.target, f = t.dataset.f;
    if (!f) return;
    const val = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.s !== undefined) draft.workouts[t.dataset.w].slots[t.dataset.s][f] = val;
    else if (t.dataset.w !== undefined) draft.workouts[t.dataset.w][f] = val;
    else draft[f] = val;
  });

  root.addEventListener('click', async e => {
    const chip = e.target.closest('.chip');
    if (chip) {
      const key = chip.dataset.bp !== undefined ? 'bodyParts' : 'equipment';
      const t = chip.dataset.bp ?? chip.dataset.eq;
      draft[key] = draft[key].includes(t) ? draft[key].filter(x => x !== t) : [...draft[key], t];
      chip.classList.toggle('on');
      chip.setAttribute('aria-pressed', chip.classList.contains('on'));
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const wi = Number(b.dataset.w), si = Number(b.dataset.s), act = b.dataset.act;
    const swap = (arr, i, j) => { [arr[i], arr[j]] = [arr[j], arr[i]]; };
    if (act === 'cancel') { history.length > 1 ? history.back() : (location.hash = '#/catalog'); return; }
    if (act === 'save') return save();
    if (act === 'w-add') draft.workouts.push(store.newWorkout(`Day ${draft.workouts.length + 1}`));
    if (act === 'w-up') swap(draft.workouts, wi, wi - 1);
    if (act === 'w-del') {
      if (draft.workouts[wi].slots.length && !await confirmAction('Delete this workout day?', 'Delete workout')) return;
      draft.workouts.splice(wi, 1);
    }
    if (act === 's-add') draft.workouts[wi].slots.push({ ...store.newSlot(), exerciseName: '', subNames: '' });
    if (act === 's-up') swap(draft.workouts[wi].slots, si, si - 1);
    if (act === 's-down') swap(draft.workouts[wi].slots, si, si + 1);
    if (act === 's-del') draft.workouts[wi].slots.splice(si, 1);
    draw();
    if (act === 's-add') root.querySelector(`#w${wi}s${draft.workouts[wi].slots.length - 1}-ex`)?.focus();
  });

  async function save() {
    if (!draft.name.trim()) { toast('Give the program a name first'); root.querySelector('#p-name')?.focus(); return; }
    const out = structuredClone(draft);
    out.name = out.name.trim();
    for (const w of out.workouts) {
      const slots = [];
      for (const s of w.slots) {
        const ex = await store.ensureExercise(s.exerciseName);
        if (!ex) continue;
        s.exerciseId = ex.id;
        s.substitutes = [];
        for (const name of String(s.subNames || '').split(',')) {
          const sub = await store.ensureExercise(name);
          if (sub && sub.id !== ex.id && !s.substitutes.includes(sub.id)) s.substitutes.push(sub.id);
        }
        delete s.exerciseName; delete s.subNames;
        slots.push(s);
      }
      w.slots = slots;
    }
    await store.saveProgram(out);
    toast('Program saved');
    location.replace(`#/program/${out.id}`);
  }

  draw();
  if (!existing) root.querySelector('#p-name')?.focus();
}
