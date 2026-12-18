import * as store from '../store.js';
import { esc, toast, ask, choose, confirmAction, openSheet, statusLabel } from '../ui.js';
import { blocksOf, prescription, lastForSlot, lastForExercise, formatEntry, setHasData, entryHasData, sessionStatus, blankSet, loadNumber, fmtDate, fmtNum } from '../model.js';

const NUMERIC = new Set(['weight', 'reps', 'amount']);

export function logView(root, id) {
  const saved = store.session(id);
  if (!saved) { root.innerHTML = `<p class="pad">This workout log no longer exists. <a href="#/history">Back to History</a></p>`; return; }
  const s = structuredClone(saved);
  const program = store.program(s.programId);
  const workout = program?.workouts.find(w => w.id === s.workoutId);
  const slotOf = e => workout?.slots.find(x => x.id === e.slotId) || null;
  const isActive = () => s.status === 'active';

  /* ---------- saving ---------- */
  let timer = null, gone = false;
  async function flush() {
    clearTimeout(timer); timer = null;
    if (gone) return;
    if (!isActive()) s.status = sessionStatus(s, store.exKind);
    await store.saveSession(structuredClone(s));
  }
  const save = () => { clearTimeout(timer); timer = setTimeout(flush, 500); };
  const onHide = () => { if (timer) flush(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onHide);

  /* ---------- history lookups ---------- */
  function lastFor(e) {
    const ex = store.exercise(e.exerciseId);
    const q = { exerciseId: e.exerciseId, gymId: s.gymId, machine: !!ex?.machine, kind: ex?.kind || 'weight', excludeSessionId: s.id };
    const slotHit = e.slotId && s.programId ? lastForSlot(store.cache.sessions, { ...q, programId: s.programId, workoutId: s.workoutId, slotId: e.slotId }) : null;
    if (slotHit) return { ...slotHit, scope: 'slot' };
    // Outside a program slot (one-off workouts, extras), fall back to the exercise's latest log anywhere.
    const any = !e.slotId || !s.programId ? lastForExercise(store.cache.sessions, q) : null;
    return any ? { ...any, scope: 'any' } : null;
  }

  /* ---------- rendering ---------- */
  function setRow(e, i, set, j, last) {
    const kind = store.exKind(e.exerciseId);
    const a = `data-e="${i}" data-k="${j}"`, pid = `e${i}k${j}`;
    const prev = last?.entry.sets?.[j] || {};
    const ph = (v, fallback) => esc(v !== undefined && v !== '' && v !== null ? fmtNum(v) : fallback);
    if (set.skipped) {
      return `<div class="set skipped"><span class="n">${j + 1}</span><span class="grow muted">Skipped</span><button class="btn small" data-act="set-unskip" ${a}>Undo</button></div>`;
    }
    let fields;
    if (kind === 'cardio') {
      fields = `<input ${a} data-f="duration" id="${pid}-dur" placeholder="${ph(prev.duration, 'Time')}" value="${esc(set.duration)}" aria-label="Duration">
        <input ${a} data-f="distance" id="${pid}-dist" placeholder="${ph(prev.distance, 'Distance')}" value="${esc(set.distance)}" aria-label="Distance">
        <input ${a} data-f="pace" id="${pid}-pace" placeholder="${ph(prev.pace, 'Pace')}" value="${esc(set.pace)}" aria-label="Pace or speed">
        <input ${a} data-f="incline" id="${pid}-inc" placeholder="${ph(prev.incline, 'Incline')}" value="${esc(set.incline)}" aria-label="Incline or level">`;
    } else if (kind === 'timed') {
      fields = `<input ${a} data-f="duration" id="${pid}-dur" placeholder="${ph(prev.duration, 'Time')}" value="${esc(set.duration)}" aria-label="Duration">
        <input ${a} data-f="weight" id="${pid}-w" inputmode="decimal" placeholder="${ph(prev.weight, '+ lb')}" value="${esc(set.weight)}" aria-label="Added weight in pounds">`;
    } else if (kind === 'bodyweight') {
      fields = `<select ${a} data-f="mode" id="${pid}-mode" aria-label="Bodyweight, assisted or added weight">
          <option value="bw" ${set.mode === 'bw' ? 'selected' : ''}>Bodyweight</option>
          <option value="assist" ${set.mode === 'assist' ? 'selected' : ''}>Assisted</option>
          <option value="added" ${set.mode === 'added' ? 'selected' : ''}>Added</option>
        </select>
        ${set.mode === 'bw' ? '' : `<input ${a} data-f="amount" id="${pid}-amt" inputmode="decimal" placeholder="${ph(prev.mode === set.mode ? prev.amount : '', 'lb')}" value="${esc(set.amount)}" aria-label="${set.mode === 'assist' ? 'Pounds of assistance' : 'Pounds added'}">`}
        <span class="x">×</span>
        <input ${a} data-f="reps" id="${pid}-r" inputmode="numeric" placeholder="${ph(prev.reps, 'reps')}" value="${esc(set.reps)}" aria-label="Reps">`;
    } else {
      const planned = loadNumber(slotOf(e)?.load);
      fields = `<input ${a} data-f="weight" id="${pid}-w" inputmode="decimal" placeholder="${ph(prev.weight, planned ?? 'lb')}" value="${esc(set.weight)}" aria-label="Weight in pounds">
        <span class="x">×</span>
        <input ${a} data-f="reps" id="${pid}-r" inputmode="numeric" placeholder="${ph(prev.reps, 'reps')}" value="${esc(set.reps)}" aria-label="Reps">`;
    }
    const drops = kind === 'weight' ? (set.drops || []).map((d, di) => `
      <div class="set drop"><span class="n">↳</span>
        <input ${a} data-d="${di}" data-f="weight" id="${pid}d${di}-w" inputmode="decimal" placeholder="lb" value="${esc(d.weight)}" aria-label="Drop ${di + 1} weight">
        <span class="x">×</span>
        <input ${a} data-d="${di}" data-f="reps" id="${pid}d${di}-r" inputmode="numeric" placeholder="reps" value="${esc(d.reps)}" aria-label="Drop ${di + 1} reps">
        <button class="btn icon small" data-act="drop-del" ${a} data-d="${di}" aria-label="Remove drop">✕</button>
      </div>`).join('') : '';
    const showDrop = kind === 'weight' && (slotOf(e)?.dropSet || set.drops?.length);
    return `<div class="set ${kind} ${setHasData(set, kind) ? 'has' : ''}"><span class="n">${j + 1}</span>${fields}
        <button class="btn icon small ok" data-act="set-fill" ${a} aria-label="Same as last time" title="Same as last time">✓</button>
        <button class="btn icon small" data-act="set-menu" ${a} aria-label="Set options">⋯</button>
      </div>${drops}${showDrop ? `<button class="btn small text" data-act="drop-add" ${a}>Add a drop</button>` : ''}`;
  }

  function entryHtml(e, i) {
    const slot = slotOf(e);
    const ex = store.exercise(e.exerciseId);
    const kind = ex?.kind || 'weight';
    const last = lastFor(e);
    const rx = slot && !e.swapped ? prescription(slot) : slot ? prescription({ ...slot, load: '' }) : '';
    const lastLine = last
      ? `<div class="last"><b>${last.scope === 'slot' ? 'Last time here' : 'Last logged'}</b> (${fmtDate(last.session.date, { month: 'short', day: 'numeric' })}${last.otherGym ? `, at ${esc(store.gymName(last.session.gymId) || 'another gym')}` : ''}${last.scope === 'any' && last.session.workoutName ? `, ${esc(last.session.workoutName)}` : ''}): ${esc(formatEntry(last.entry, kind))}</div>`
      : `<div class="last muted">${e.slotId ? 'No history for this exercise in this workout yet' : 'No history yet'}</div>`;
    return `<article class="entry ${e.skipped ? 'is-skipped' : ''}" data-entry="${i}">
      <div class="row"><h3><a href="#/exercise/${e.exerciseId}">${esc(ex?.name || 'Unknown exercise')}</a></h3>
        <button class="btn icon small" data-act="entry-menu" data-e="${i}" aria-label="Exercise options">⋯</button></div>
      ${e.swapped ? `<div class="pill">Swapped from ${esc(store.exName(e.plannedExerciseId))}</div>` : ''}
      ${rx ? `<div class="rx">${esc(rx)}</div>` : ''}
      ${slot?.notes ? `<div class="note">${esc(slot.notes)}</div>` : ''}
      ${lastLine}
      ${e.skipped
        ? `<div class="row"><span class="grow muted">Skipped${e.skipReason ? `: ${esc(e.skipReason)}` : ''}</span><button class="btn small" data-act="entry-unskip" data-e="${i}">Undo</button></div>`
        : `<div class="sets">${e.sets.map((set, j) => setRow(e, i, set, j, last)).join('')}</div>
           <div class="row wrap">
             <button class="btn small" data-act="set-add" data-e="${i}">Add set</button>
             ${slot ? `<button class="btn small" data-act="swap" data-e="${i}">Swap</button>` : ''}
             <button class="btn small" data-act="entry-skip" data-e="${i}">Skip</button>
           </div>
           <input class="entry-note" data-e="${i}" data-f="notes" id="e${i}-notes" placeholder="Note for this exercise" value="${esc(e.notes)}" aria-label="Note for this exercise">`}
    </article>`;
  }

  function draw() {
    const pseudo = s.entries.map((e, i) => ({ group: slotOf(e)?.group || '', i }));
    const blocks = blocksOf(pseudo);
    root.innerHTML = `
      <header class="top"><a class="back" href="${program ? `#/program/${program.id}` : '#/history'}">Back</a>
        ${isActive() ? '' : `<span class="pill">${statusLabel[s.status]}</span>`}</header>
      <h1>${esc(s.workoutName || 'Workout')}</h1>
      ${s.programName ? `<p class="muted">${esc(s.programName)}</p>` : ''}
      ${isActive() ? '' : '<p class="muted">Editing a past log. Changes save automatically.</p>'}
      <div class="grid2">
        <label class="f"><span>Date</span><input type="date" id="s-date" value="${esc(s.date)}"></label>
        <label class="f"><span>Gym</span><select id="s-gym">
          <option value="">Not set</option>
          ${store.cache.gyms.map(g => `<option value="${g.id}" ${g.id === s.gymId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          <option value="__add">Add a gym…</option></select></label>
      </div>
      ${workout?.notes ? `<p class="note">${esc(workout.notes)}</p>` : ''}
      <div id="entries">
        ${blocks.map(b => `<div class="block ${b.type}">
          ${b.type !== 'single' ? `<div class="block-label">${b.type === 'superset' ? 'Superset' : 'Circuit'} ${esc(b.key)}</div>` : ''}
          ${b.slots.map(x => entryHtml(s.entries[x.i], x.i)).join('')}</div>`).join('')}
      </div>
      <button class="btn wide" data-act="entry-add">Add an exercise</button>
      <label class="f"><span>Session notes</span><textarea id="s-notes" rows="2" placeholder="How did it go?">${esc(s.notes)}</textarea></label>
      ${isActive()
        ? `<button class="btn primary wide big" data-act="finish">Finish workout</button>
           <button class="btn ghost wide" data-act="discard">Discard this workout</button>`
        : `<button class="btn ghost wide danger-text" data-act="delete">Delete this log</button>`}`;
  }

  function redrawEntry(i) {
    const el = root.querySelector(`[data-entry="${i}"]`);
    if (el) el.outerHTML = entryHtml(s.entries[i], i); else draw();
  }

  /* ---------- events ---------- */
  root.addEventListener('input', ev => {
    const t = ev.target;
    if (t.id === 's-notes') { s.notes = t.value; return save(); }
    const f = t.dataset.f;
    if (!f || t.dataset.e === undefined) return;
    const e = s.entries[t.dataset.e];
    const val = NUMERIC.has(f) ? (t.value.trim() === '' || !Number.isFinite(Number(t.value)) ? t.value.trim() : Number(t.value)) : t.value;
    if (t.dataset.k === undefined) e[f] = val;
    else if (t.dataset.d !== undefined) e.sets[t.dataset.k].drops[t.dataset.d][f] = val;
    else e.sets[t.dataset.k][f] = val;
    t.closest('.set')?.classList.toggle('has', t.dataset.k !== undefined && t.dataset.d === undefined && setHasData(e.sets[t.dataset.k], store.exKind(e.exerciseId)));
    save();
  });

  root.addEventListener('change', async ev => {
    const t = ev.target;
    if (t.id === 's-date' && t.value) { s.date = t.value; save(); }
    if (t.id === 's-gym') {
      if (t.value === '__add') {
        const name = await ask('Add a gym', { placeholder: 'Gym name', okLabel: 'Add gym' });
        const gym = name ? await store.ensureGym(name) : null;
        if (gym) s.gymId = gym.id;
      } else s.gymId = t.value || null;
      await flush();
      draw(); // history lines can depend on the gym
    }
    if (t.dataset.f === 'mode') redrawEntry(Number(t.dataset.e));
  });

  root.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, i = Number(b.dataset.e), j = Number(b.dataset.k);
    const e = s.entries[i];
    const kind = e ? store.exKind(e.exerciseId) : 'weight';

    if (act === 'set-fill') {
      // Fill blanks from the same set last time, or from the set above.
      const set = e.sets[j], src = lastFor(e)?.entry.sets?.[j] || e.sets[j - 1] || {};
      let filled = false;
      for (const f of Object.keys(blankSet(kind))) {
        if (f === 'drops' || f === 'done') continue;
        const empty = set[f] === '' || set[f] === undefined || (f === 'mode' && set.mode === 'bw' && src.mode && src.mode !== 'bw' && set.reps === '');
        if (empty && src[f] !== undefined && src[f] !== '') { set[f] = src[f]; filled = true; }
      }
      if (!filled && !setHasData(set, kind)) return toast('Nothing to copy yet. Type your numbers in.');
      redrawEntry(i); return save();
    }
    if (act === 'set-add') { e.sets.push(blankSet(kind)); redrawEntry(i); return save(); }
    if (act === 'set-unskip') { delete e.sets[j].skipped; redrawEntry(i); return save(); }
    if (act === 'set-menu') {
      const opts = [];
      if (kind === 'weight') opts.push({ label: 'Add a drop to this set', value: 'drop' });
      opts.push({ label: 'Mark set as skipped', value: 'skip' }, { label: 'Remove set', value: 'del', danger: true });
      const pick = await choose(`Set ${j + 1}`, opts);
      if (pick === 'drop') (e.sets[j].drops ||= []).push({ weight: '', reps: '' });
      if (pick === 'skip') e.sets[j] = { ...blankSet(kind), skipped: true };
      if (pick === 'del') e.sets.splice(j, 1);
      if (pick) { redrawEntry(i); save(); }
      return;
    }
    if (act === 'drop-add') { (e.sets[j].drops ||= []).push({ weight: '', reps: '' }); redrawEntry(i); return save(); }
    if (act === 'drop-del') { e.sets[j].drops.splice(Number(b.dataset.d), 1); redrawEntry(i); return save(); }

    if (act === 'entry-skip') {
      const reason = await ask('Skip this exercise?', { placeholder: 'Reason (optional)', options: ['Time', 'Injury or pain', 'Equipment taken', 'Fatigue'], okLabel: 'Skip exercise' });
      if (reason === null) return;
      e.skipped = true; e.skipReason = reason;
      redrawEntry(i); return save();
    }
    if (act === 'entry-unskip') { e.skipped = false; e.skipReason = ''; redrawEntry(i); return save(); }
    if (act === 'entry-menu') {
      const opts = [{ label: 'See full history', value: 'history' }];
      if (slotOf(e)) opts.push({ label: 'Swap exercise', value: 'swap' });
      opts.push({ label: 'Remove from this workout', value: 'del', danger: true });
      const pick = await choose(store.exName(e.exerciseId), opts);
      if (pick === 'history') { await flush(); location.hash = `#/exercise/${e.exerciseId}`; }
      if (pick === 'swap') swapSheet(i);
      if (pick === 'del') { s.entries.splice(i, 1); draw(); save(); }
      return;
    }
    if (act === 'swap') return swapSheet(i);
    if (act === 'entry-add') {
      const name = await ask('Add an exercise', { placeholder: 'Exercise name', options: store.cache.exercises.map(x => x.name), okLabel: 'Add' });
      const ex = name ? await store.ensureExercise(name) : null;
      if (!ex) return;
      s.entries.push({ slotId: null, plannedExerciseId: null, exerciseId: ex.id, swapped: false, skipped: false, skipReason: '', sets: store.blankSets(ex.kind), notes: '' });
      draw(); return save();
    }
    if (act === 'finish') return finish();
    if (act === 'discard') {
      if (!await confirmAction('Discard this workout?', 'Discard workout', 'Nothing from it will be saved.')) return;
      return leaveAfterDelete();
    }
    if (act === 'delete') {
      if (!await confirmAction('Delete this log?', 'Delete log', 'It will be removed from your history.')) return;
      return leaveAfterDelete();
    }
  });

  async function leaveAfterDelete() {
    clearTimeout(timer); gone = true;
    await store.deleteSession(s.id);
    location.replace(program ? `#/program/${program.id}` : '#/history');
  }

  function swapSheet(i) {
    const e = s.entries[i], slot = slotOf(e);
    const options = [...new Set([slot.exerciseId, ...(slot.substitutes || [])])].filter(x => x !== e.exerciseId);
    const d = openSheet(`
      <h2>Swap ${esc(store.exName(e.exerciseId))}</h2>
      <p class="muted">The swap applies to today only. What you do is logged under the exercise you actually did.</p>
      <div class="stack">
        ${options.map(x => `<button class="btn" data-x="${x}">${esc(store.exName(x))}${x === slot.exerciseId ? ' (original)' : ''}</button>`).join('')}
        <label class="f"><span>Or another exercise</span><input id="swap-name" list="swap-list" placeholder="Exercise name" autocomplete="off"></label>
        <datalist id="swap-list">${store.cache.exercises.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
        <label class="check"><input type="checkbox" id="swap-default"> Make this the default in this program</label>
        <button class="btn primary" data-x="__name">Use this exercise</button>
        <button class="btn ghost" data-x="">Cancel</button>
      </div>`);
    d.addEventListener('click', async ev => {
      const b = ev.target.closest('button[data-x]');
      if (!b) return;
      let exId = b.dataset.x;
      if (exId === '__name') {
        const ex = await store.ensureExercise(d.querySelector('#swap-name').value);
        if (!ex) return toast('Type an exercise name first');
        exId = ex.id;
      }
      const makeDefault = d.querySelector('#swap-default').checked;
      d.close();
      if (!exId) return;
      const oldKind = store.exKind(e.exerciseId), newKind = store.exKind(exId);
      if (exId !== e.exerciseId) {
        if (oldKind !== newKind || !entryHasData(e, oldKind)) e.sets = store.blankSets(newKind, slot);
        e.exerciseId = exId;
      }
      if (makeDefault && program && exId !== slot.exerciseId) {
        // Promote the swap: the old default becomes a listed substitute.
        slot.substitutes = [...new Set([slot.exerciseId, ...(slot.substitutes || [])])].filter(x => x !== exId);
        slot.exerciseId = exId;
        await store.saveProgram(program);
        e.plannedExerciseId = exId;
        toast('Program updated');
      }
      e.swapped = e.exerciseId !== e.plannedExerciseId;
      redrawEntry(i);
      save();
    });
  }

  async function finish() {
    const kindOf = store.exKind;
    let logged = 0, missing = 0;
    for (const e of s.entries) {
      if (e.skipped) continue;
      for (const set of e.sets) { if (setHasData(set, kindOf(e.exerciseId))) logged++; else if (!set.skipped) missing++; }
    }
    if (!logged) {
      const pick = await choose('Nothing was logged', [
        ...(s.programId ? [{ label: 'Save as a skipped session', value: 'skip' }] : []),
        { label: 'Discard this workout', value: 'discard', danger: true }], 'Keep going by tapping Cancel.');
      if (pick === 'discard') return leaveAfterDelete();
      if (pick !== 'skip') return;
    } else if (missing) {
      const ok = await choose(`${missing} set${missing === 1 ? ' was' : 's were'} left empty`, [{ label: 'Finish as a partial session', value: true, primary: true }],
        'Empty sets are saved as skipped, not as zeros, so they stay out of your history and charts.');
      if (!ok) return;
    }
    // Empty sets become explicit skips; an exercise with nothing logged is skipped as a whole.
    for (const e of s.entries) {
      const kind = kindOf(e.exerciseId);
      if (!e.skipped && !entryHasData(e, kind)) e.skipped = true;
      for (const set of e.sets) if (!setHasData(set, kind)) set.skipped = true;
    }
    clearTimeout(timer); gone = true;
    const done = await store.finishSession(structuredClone(s));
    toast(done.status === 'done' ? 'Workout saved' : done.status === 'partial' ? 'Saved as a partial session' : 'Saved as skipped');
    location.replace(program ? `#/program/${program.id}` : '#/history');
  }

  draw();
  return () => {
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onHide);
    if (timer) flush();
  };
}
