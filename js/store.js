// App-level data operations on top of db.js. Keeps an in-memory cache for fast rendering.
import * as db from './db.js';
import { norm, guessKind, guessMachine, blankSet, plannedSetCount, today, sessionStatus } from './model.js';

export const cache = { programs: [], exercises: [], sessions: [], gyms: [], settings: {} };
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) fn(); }

export async function load() {
  const [programs, exercises, sessions, gyms, meta] = await Promise.all(
    ['programs', 'exercises', 'sessions', 'gyms', 'meta'].map(s => db.all(s)));
  Object.assign(cache, { programs, exercises, sessions, gyms });
  cache.settings = meta.find(m => m.id === 'settings') || { id: 'settings' };
  emit();
}

async function save(store, row) {
  const rec = await db.put(store, row);
  const list = cache[store];
  const i = list.findIndex(r => r.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  emit();
  return rec;
}

async function drop(store, id) {
  await db.remove(store, id);
  cache[store] = cache[store].filter(r => r.id !== id);
  emit();
}

/* ---------- settings ---------- */
export async function saveSettings(patch) {
  cache.settings = await db.put('meta', { ...cache.settings, ...patch, id: 'settings' });
  emit();
}

/* ---------- exercises ---------- */
export function exercise(id) { return cache.exercises.find(e => e.id === id) || null; }
export function exName(id) { return exercise(id)?.name || 'Unknown exercise'; }
export function exKind(id) { return exercise(id)?.kind || 'weight'; }

export function findExerciseByName(name) {
  const n = norm(name);
  if (!n) return null;
  return cache.exercises.find(e => norm(e.name) === n || (e.aliases || []).some(a => norm(a) === n)) || null;
}

export async function ensureExercise(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const found = findExerciseByName(clean);
  if (found) return found;
  return save('exercises', {
    id: db.uid(), name: clean, aliases: [], kind: guessKind(clean), machine: guessMachine(clean),
    bodyParts: [], equipment: [], createdAt: Date.now(),
  });
}

export const saveExercise = ex => save('exercises', ex);

/* ---------- gyms ---------- */
export async function ensureGym(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const found = cache.gyms.find(g => norm(g.name) === norm(clean));
  return found || save('gyms', { id: db.uid(), name: clean, createdAt: Date.now() });
}
export function gymName(id) { return cache.gyms.find(g => g.id === id)?.name || ''; }

/* ---------- programs ---------- */
export function program(id) { return cache.programs.find(p => p.id === id) || null; }

export function newProgram() {
  return {
    id: db.uid(), name: '', source: '', receivedOn: today(), notes: '', bodyParts: [], equipment: [],
    favorite: false, workouts: [newWorkout('Day 1')], createdAt: Date.now(),
  };
}
export function newWorkout(name = '') { return { id: db.uid(), name, notes: '', slots: [] }; }
export function newSlot() {
  return { id: db.uid(), group: '', exerciseId: null, sets: '', reps: '', load: '', rest: '', tempo: '', rpe: '', dropSet: false, notes: '', substitutes: [] };
}

export const saveProgram = p => save('programs', p);
export const deleteProgram = id => drop('programs', id);

export async function duplicateProgram(id) {
  const p = structuredClone(program(id));
  p.id = db.uid();
  p.name = `${p.name} (copy)`;
  p.createdAt = Date.now();
  p.favorite = false;
  // Fresh slot ids so the copy builds its own per-slot history.
  for (const w of p.workouts) { w.id = db.uid(); for (const s of w.slots) s.id = db.uid(); }
  return saveProgram(p);
}

/* ---------- sessions ---------- */
export function session(id) { return cache.sessions.find(s => s.id === id) || null; }
export function activeSession() { return cache.sessions.find(s => s.status === 'active') || null; }
export function sessionsSorted() {
  return [...cache.sessions].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
}

export function blankSets(kind, slot) {
  const n = kind === 'cardio' ? 1 : slot ? plannedSetCount(slot) : 3;
  return Array.from({ length: n }, () => blankSet(kind));
}

export function entryForSlot(slot, exerciseId = slot.exerciseId) {
  return {
    slotId: slot.id, plannedExerciseId: slot.exerciseId, exerciseId, swapped: exerciseId !== slot.exerciseId,
    skipped: false, skipReason: '', sets: blankSets(exKind(exerciseId), slot), notes: '',
  };
}

export async function startSession(programId, workoutId) {
  const p = program(programId);
  const w = p?.workouts.find(x => x.id === workoutId);
  const s = {
    id: db.uid(), date: today(), programId: p?.id || null, workoutId: w?.id || null,
    programName: p?.name || '', workoutName: w?.name || 'Workout',
    gymId: cache.settings.defaultGymId || null, status: 'active', notes: '',
    entries: (w?.slots || []).filter(sl => sl.exerciseId).map(sl => entryForSlot(sl)), createdAt: Date.now(),
  };
  return save('sessions', s);
}

export async function startFreeSession() {
  return save('sessions', {
    id: db.uid(), date: today(), programId: null, workoutId: null, programName: '', workoutName: 'One-off workout',
    gymId: cache.settings.defaultGymId || null, status: 'active', notes: '', entries: [], createdAt: Date.now(),
  });
}

export const saveSession = s => save('sessions', s);
export const deleteSession = id => drop('sessions', id);

export async function finishSession(s) {
  const status = sessionStatus(s, exKind);
  if (s.gymId) await saveSettings({ defaultGymId: s.gymId });
  return save('sessions', { ...s, status, finishedAt: Date.now() });
}

// Record a planned workout as skipped without logging anything.
export async function skipWorkout(programId, workoutId, date = today(), reason = '') {
  const p = program(programId);
  const w = p?.workouts.find(x => x.id === workoutId);
  return save('sessions', {
    id: db.uid(), date, programId, workoutId, programName: p?.name || '', workoutName: w?.name || '',
    gymId: null, status: 'skipped', notes: reason, entries: [], createdAt: Date.now(), finishedAt: Date.now(),
  });
}

/* ---------- program stats used by the catalog ---------- */
export function programUsage(programId) {
  const list = cache.sessions.filter(s => s.programId === programId && s.status !== 'active');
  const done = list.filter(s => s.status !== 'skipped');
  const last = done.map(s => s.date).sort().pop() || null;
  return { count: done.length, skipped: list.length - done.length, last };
}

/* ---------- merging duplicate exercises ---------- */
// Fold `fromId` into `intoId`: history and programs move over, and the old name is kept as an alias
// so future imports written that way land on the same exercise.
export async function mergeExercises(fromId, intoId) {
  const from = exercise(fromId), into = exercise(intoId);
  if (!from || !into || fromId === intoId) return;
  const swap = x => (x === fromId ? intoId : x);
  for (const p of [...cache.programs]) {
    let touched = false;
    const next = structuredClone(p);
    for (const w of next.workouts || []) for (const sl of w.slots || []) {
      if (sl.exerciseId === fromId || (sl.substitutes || []).includes(fromId)) {
        touched = true;
        sl.exerciseId = swap(sl.exerciseId);
        sl.substitutes = [...new Set((sl.substitutes || []).map(swap))].filter(x => x !== sl.exerciseId);
      }
    }
    if (touched) await save('programs', next);
  }
  for (const ses of [...cache.sessions]) {
    if (!(ses.entries || []).some(e => e.exerciseId === fromId || e.plannedExerciseId === fromId)) continue;
    const next = structuredClone(ses);
    for (const e of next.entries) {
      e.exerciseId = swap(e.exerciseId);
      if (e.plannedExerciseId) { e.plannedExerciseId = swap(e.plannedExerciseId); e.swapped = e.exerciseId !== e.plannedExerciseId; }
    }
    await save('sessions', next);
  }
  const aliases = [...new Set([...(into.aliases || []), from.name, ...(from.aliases || [])])].filter(a => norm(a) !== norm(into.name));
  await save('exercises', {
    ...into, aliases, machine: into.machine || from.machine,
    bodyParts: [...new Set([...(into.bodyParts || []), ...(from.bodyParts || [])])],
    equipment: [...new Set([...(into.equipment || []), ...(from.equipment || [])])],
  });
  await drop('exercises', fromId);
}

export async function rejectDuplicate(key) {
  await saveSettings({ notDuplicates: [...new Set([...(cache.settings.notDuplicates || []), key])] });
}
