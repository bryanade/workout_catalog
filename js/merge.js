// Pure sync helpers (no network, no storage) so they can be unit tested.
import { formatSet, setHasData } from './model.js';

/**
 * Two-way merge of one table by id. The newer `updatedAt` wins; deletions are rows with deleted: true.
 * Returns the merged rows, the rows the device must write locally, and whether the sheet needs rewriting.
 */
export function mergeRows(local, remote) {
  const byId = new Map(remote.map(r => [r.id, r]));
  const toLocal = [];
  let remoteChanged = false;
  for (const l of local) {
    const r = byId.get(l.id);
    if (!r || (l.updatedAt || 0) > (r.updatedAt || 0)) { byId.set(l.id, l); remoteChanged = true; }
  }
  const mine = new Map(local.map(l => [l.id, l]));
  for (const r of remote) {
    const l = mine.get(r.id);
    if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) toLocal.push(r);
  }
  return { merged: [...byId.values()], toLocal, remoteChanged };
}

// A sheet cell holds at most 50,000 characters, so long JSON is spread over several cells.
const CELL = 40000;
export function rowToCells(row) {
  const json = JSON.stringify(row);
  const cells = [row.id, row.updatedAt || 0, row.deleted ? 1 : 0];
  for (let i = 0; i < json.length; i += CELL) cells.push(json.slice(i, i + CELL));
  return cells;
}

export function cellsToRow(cells) {
  if (!cells || cells.length < 4 || !cells[0]) return null;
  try {
    const row = JSON.parse(cells.slice(3).join(''));
    return row && row.id ? row : null;
  } catch { return null; }
}

/* Readable tabs: a plain view of the data for opening in Google Sheets. Rewritten on every sync. */

export function programTable(programs, exName) {
  const rows = [['Program', 'Trainer / source', 'Received', 'Workout', 'Group', 'Exercise', 'Sets', 'Reps', 'Load', 'Rest', 'Tempo', 'RPE', 'Drop set', 'Substitutes', 'Notes']];
  for (const p of [...programs].filter(p => !p.deleted).sort((a, b) => a.name.localeCompare(b.name))) {
    for (const w of p.workouts || []) for (const s of w.slots || []) {
      rows.push([p.name, p.source || '', p.receivedOn || '', w.name || '', s.group || '', exName(s.exerciseId), s.sets || '', s.reps || '', s.load || '',
        s.rest || '', s.tempo || '', s.rpe || '', s.dropSet ? 'yes' : '', (s.substitutes || []).map(exName).join(', '), s.notes || '']);
    }
  }
  return rows;
}

export function logTable(sessions, exName, exKind, gymName) {
  const rows = [['Date', 'Program', 'Workout', 'Gym', 'Session status', 'Exercise', 'Planned exercise', 'Set', 'Result', 'Weight (lb)', 'Reps', 'Exercise note', 'Session note']];
  const list = [...sessions].filter(s => !s.deleted && s.status !== 'active').sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  for (const s of list) {
    const head = [s.date || '', s.programName || '', s.workoutName || '', gymName(s.gymId), s.status || ''];
    if (!(s.entries || []).length) { rows.push([...head, '', '', '', s.status === 'skipped' ? 'skipped' : '', '', '', '', s.notes || '']); continue; }
    for (const e of s.entries) {
      const kind = exKind(e.exerciseId);
      const planned = e.swapped ? exName(e.plannedExerciseId) : '';
      if (e.skipped) { rows.push([...head, exName(e.exerciseId), planned, '', `skipped${e.skipReason ? `: ${e.skipReason}` : ''}`, '', '', e.notes || '', s.notes || '']); continue; }
      (e.sets || []).forEach((set, i) => {
        if (!set.skipped && !setHasData(set, kind)) return;
        const numeric = kind === 'weight' && !set.skipped;
        rows.push([...head, exName(e.exerciseId), planned, i + 1, formatSet(set, kind), numeric ? Number(set.weight) || 0 : '', kind !== 'cardio' && kind !== 'timed' && !set.skipped ? set.reps : '', e.notes || '', s.notes || '']);
      });
    }
  }
  return rows;
}
