// Backup, restore, and program import.
import * as db from './db.js';
import * as store from './store.js';

export async function buildBackup() {
  const data = {};
  for (const s of db.STORES) data[s] = await db.all(s, { includeDeleted: true });
  return { type: 'workout-catalog-backup', version: 1, exportedAt: new Date().toISOString(), data };
}

// Merge a backup in: a row is written if it is missing locally or newer in the backup.
export async function restoreBackup(backup) {
  if (backup?.type !== 'workout-catalog-backup' || !backup.data) throw new Error('This is not a Workout Catalog backup file.');
  let written = 0;
  for (const s of db.STORES) {
    const local = new Map((await db.all(s, { includeDeleted: true })).map(r => [r.id, r]));
    for (const row of backup.data[s] || []) {
      if (!row?.id) continue;
      const mine = local.get(row.id);
      if (!mine || (row.updatedAt || 0) > (mine.updatedAt || 0)) { await db.put(s, row, { touch: false }); written++; }
    }
  }
  await store.load();
  return written;
}

/**
 * Import programs written with exercise names instead of ids:
 * { type: "workout-catalog-programs", programs: [{ name, source, receivedOn, notes, bodyParts, equipment,
 *   workouts: [{ name, notes, slots: [{ group, exercise, sets, reps, load, rest, tempo, rpe, dropSet, notes, substitutes: [names] }] }] }] }
 */
export async function importPrograms(payload) {
  const list = Array.isArray(payload) ? payload : payload?.programs;
  if (!Array.isArray(list) || !list.length) throw new Error('No programs found in this file.');
  const str = v => (v === undefined || v === null ? '' : String(v));
  let count = 0;
  for (const src of list) {
    if (!src?.name) continue;
    const p = store.newProgram();
    Object.assign(p, {
      name: str(src.name), source: str(src.source), receivedOn: str(src.receivedOn), notes: str(src.notes),
      bodyParts: [...(src.bodyParts || [])], equipment: [...(src.equipment || [])], workouts: [],
    });
    for (const w of src.workouts || []) {
      const workout = store.newWorkout(str(w.name));
      workout.notes = str(w.notes);
      for (const sl of w.slots || []) {
        const ex = await store.ensureExercise(sl.exercise);
        if (!ex) continue;
        const slot = store.newSlot();
        Object.assign(slot, {
          group: str(sl.group), exerciseId: ex.id, sets: str(sl.sets), reps: str(sl.reps), load: str(sl.load),
          rest: str(sl.rest), tempo: str(sl.tempo), rpe: str(sl.rpe), dropSet: !!sl.dropSet, notes: str(sl.notes),
        });
        for (const name of sl.substitutes || []) {
          const sub = await store.ensureExercise(name);
          if (sub && sub.id !== ex.id) slot.substitutes.push(sub.id);
        }
        workout.slots.push(slot);
      }
      p.workouts.push(workout);
    }
    await store.saveProgram(p);
    count++;
  }
  return count;
}

// Hand a file to the user: share sheet on iPhone when possible, otherwise a normal download.
export async function saveFile(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
