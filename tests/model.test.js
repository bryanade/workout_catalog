import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/model.js';

test('guesses exercise kinds', () => {
  assert.equal(m.guessKind('Barbell Bench Press'), 'weight');
  assert.equal(m.guessKind('Pull-ups'), 'bodyweight');
  assert.equal(m.guessKind('Treadmill run'), 'cardio');
  assert.equal(m.guessKind('Side plank'), 'timed');
  assert.equal(m.guessKind('Seated cable row'), 'weight');
  assert.equal(m.guessMachine('Seated cable row'), true);
  assert.equal(m.guessMachine('Dumbbell row'), false);
});

test('groups slots into singles, supersets and circuits', () => {
  const blocks = m.blocksOf([{ group: 'A1' }, { group: 'a2' }, { group: '' }, { group: 'C1' }, { group: 'C2' }, { group: 'C3' }, { group: '' }]);
  assert.deepEqual(blocks.map(b => b.type), ['superset', 'single', 'circuit', 'single']);
});

test('prescription text', () => {
  assert.equal(m.prescription({ sets: '4', reps: '8-12', load: '135 lb', rest: '90s', tempo: '3-1-1-0', rpe: '8' }), '4 × 8-12 · 135 lb · rest 90s · tempo 3-1-1-0 · RPE 8');
  assert.equal(m.prescription({ sets: '', reps: 'AMRAP' }), 'AMRAP');
  assert.equal(m.plannedSetCount({ sets: '3-4' }), 3);
  assert.equal(m.plannedSetCount({ sets: '' }), 3);
});

test('formats sets including drops, assistance and added weight', () => {
  assert.equal(m.formatSet({ weight: 135, reps: 8, drops: [{ weight: 115, reps: 6 }, { weight: 95, reps: 5 }] }, 'weight'), '135 × 8 → 115 × 6 → 95 × 5');
  assert.equal(m.formatSet({ mode: 'assist', amount: 40, reps: 6 }, 'bodyweight'), '-40 lb assist × 6');
  assert.equal(m.formatSet({ mode: 'added', amount: 25, reps: 5 }, 'bodyweight'), '+25 lb × 5');
  assert.equal(m.formatSet({ mode: 'bw', amount: '', reps: 12 }, 'bodyweight'), 'BW × 12');
  assert.equal(m.formatSet({ duration: '20:00', distance: '2.5 mi' }, 'cardio'), '20:00 · 2.5 mi');
});

const set = (w, r) => ({ weight: w, reps: r, drops: [] });
const sess = (id, date, over = {}) => ({ id, date, status: 'done', programId: 'p1', workoutId: 'w1', gymId: 'g1', entries: [], ...over });

test('last time is per slot, not per exercise', () => {
  const sessions = [
    sess('s1', '2026-11-01', { entries: [{ slotId: 'heavy', exerciseId: 'bench', sets: [set(185, 5)] }] }),
    sess('s2', '2026-11-08', { workoutId: 'w2', entries: [{ slotId: 'light', exerciseId: 'bench', sets: [set(135, 12)] }] }),
    sess('s3', '2026-11-09', { programId: 'p2', entries: [{ slotId: 'other', exerciseId: 'bench', sets: [set(155, 8)] }] }),
  ];
  const q = { programId: 'p1', workoutId: 'w1', slotId: 'heavy', exerciseId: 'bench', kind: 'weight' };
  assert.equal(m.lastForSlot(sessions, q).session.id, 's1');
  assert.equal(m.lastForSlot(sessions, { ...q, workoutId: 'w2', slotId: 'light' }).session.id, 's2');
  assert.equal(m.lastForExercise(sessions, q).session.id, 's3');
});

test('skipped and empty entries never count as last time', () => {
  const sessions = [
    sess('s1', '2026-11-01', { entries: [{ slotId: 'a', exerciseId: 'bench', sets: [set(185, 5)] }] }),
    sess('s2', '2026-11-08', { status: 'partial', entries: [{ slotId: 'a', exerciseId: 'bench', skipped: true, sets: [set('', '')] }] }),
    sess('s3', '2026-11-15', { status: 'partial', entries: [{ slotId: 'a', exerciseId: 'bench', sets: [{ ...set('', ''), skipped: true }] }] }),
    sess('s4', '2026-11-20', { status: 'active', entries: [{ slotId: 'a', exerciseId: 'bench', sets: [set(999, 1)] }] }),
  ];
  const hit = m.lastForSlot(sessions, { programId: 'p1', workoutId: 'w1', slotId: 'a', exerciseId: 'bench', kind: 'weight' });
  assert.equal(hit.session.id, 's1');
});

test('a substitute keeps its own history in the slot', () => {
  const sessions = [
    sess('s1', '2026-11-01', { entries: [{ slotId: 'a', exerciseId: 'bench', sets: [set(185, 5)] }] }),
    sess('s2', '2026-11-08', { entries: [{ slotId: 'a', exerciseId: 'db-bench', plannedExerciseId: 'bench', swapped: true, sets: [set(70, 8)] }] }),
  ];
  const q = { programId: 'p1', workoutId: 'w1', slotId: 'a', kind: 'weight' };
  assert.equal(m.lastForSlot(sessions, { ...q, exerciseId: 'bench' }).session.id, 's1');
  assert.equal(m.lastForSlot(sessions, { ...q, exerciseId: 'db-bench' }).session.id, 's2');
});

test('machine exercises prefer the same gym', () => {
  const sessions = [
    sess('s1', '2026-11-01', { gymId: 'home', entries: [{ slotId: 'a', exerciseId: 'press', sets: [set(200, 10)] }] }),
    sess('s2', '2026-11-08', { gymId: 'hotel', entries: [{ slotId: 'a', exerciseId: 'press', sets: [set(90, 10)] }] }),
  ];
  const q = { programId: 'p1', workoutId: 'w1', slotId: 'a', exerciseId: 'press', kind: 'weight', machine: true };
  assert.equal(m.lastForSlot(sessions, { ...q, gymId: 'home' }).session.id, 's1');
  const other = m.lastForSlot(sessions, { ...q, gymId: 'new-gym' });
  assert.equal(other.session.id, 's2');
  assert.equal(other.otherGym, true);
  assert.equal(m.lastForSlot(sessions, { ...q, machine: false, gymId: 'home' }).session.id, 's2');
});

test('session status', () => {
  const kindOf = () => 'weight';
  assert.equal(m.sessionStatus({ entries: [{ sets: [set(100, 5), set(100, 5)] }] }, kindOf), 'done');
  assert.equal(m.sessionStatus({ entries: [{ sets: [set(100, 5), { ...set('', ''), skipped: true }] }] }, kindOf), 'partial');
  assert.equal(m.sessionStatus({ entries: [{ sets: [set(100, 5)] }, { skipped: true, sets: [] }] }, kindOf), 'partial');
  assert.equal(m.sessionStatus({ entries: [{ skipped: true, sets: [] }] }, kindOf), 'skipped');
});

test('today is a local date', () => {
  assert.equal(m.today(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('parses durations and numbers', () => {
  assert.equal(m.parseSeconds('20:00'), 1200);
  assert.equal(m.parseSeconds('1:05:30'), 3930);
  assert.equal(m.parseSeconds('45s', 1), 45);
  assert.equal(m.parseSeconds('20 min'), 1200);
  assert.equal(m.parseSeconds('20'), 1200);
  assert.equal(m.parseSeconds('60', 1), 60);
  assert.equal(m.parseSeconds(''), null);
  assert.equal(m.parseNumber('2.5 mi'), 2.5);
});

test('top set per entry', () => {
  assert.deepEqual(m.entryTop({ sets: [set(135, 12), set(185, 5), set(185, 4), { ...set('', ''), skipped: true }] }, 'weight'), { load: 185, reps: 5 });
  assert.deepEqual(m.entryTop({ sets: [{ mode: 'assist', amount: 40, reps: 6 }, { mode: 'bw', amount: '', reps: 3 }] }, 'bodyweight'), { load: 0, reps: 3 });
  assert.deepEqual(m.entryTop({ sets: [{ duration: '20:00', distance: '2.1 mi' }] }, 'cardio'), { distance: 2.1, minutes: 20 });
  assert.deepEqual(m.entryTop({ sets: [{ duration: '45s' }, { duration: '1:00' }] }, 'timed'), { seconds: 60 });
  assert.equal(m.entryTop({ skipped: true, sets: [set(100, 5)] }, 'weight'), null);
  assert.equal(m.formatTop({ load: -40, reps: 6 }, 'bodyweight'), '-40 lb assist × 6');
});

test('bodyweight charts reps until load is used', () => {
  assert.equal(m.chartMetric('bodyweight', [{ load: 0, reps: 8 }]).key, 'reps');
  assert.equal(m.chartMetric('bodyweight', [{ load: 0, reps: 8 }, { load: -20, reps: 8 }]).key, 'load');
});

test('exercise series is oldest first and can filter by gym', () => {
  const sessions = [
    sess('s2', '2026-11-08', { gymId: 'b', entries: [{ exerciseId: 'x', sets: [set(90, 10)] }] }),
    sess('s1', '2026-11-01', { gymId: 'a', entries: [{ exerciseId: 'x', sets: [set(200, 10)] }] }),
    sess('s3', '2026-11-09', { gymId: 'a', entries: [{ exerciseId: 'x', skipped: true, sets: [] }] }),
  ];
  assert.deepEqual(m.exerciseSeries(sessions, 'x', 'weight').map(p => p.sessionId), ['s1', 's2']);
  assert.deepEqual(m.exerciseSeries(sessions, 'x', 'weight', 'a').map(p => p.top.load), [200]);
});

test('weekly counts use Monday weeks', () => {
  assert.equal(m.weekStart('2026-12-18'), '2026-12-14');
  assert.equal(m.weekStart('2026-12-20'), '2026-12-14');
  assert.equal(m.weekStart('2026-12-21'), '2026-12-21');
  const weeks = m.weeklyCounts([sess('a', '2026-12-14'), sess('b', '2026-12-18'), sess('c', '2026-12-08', { status: 'skipped' }), sess('d', '2026-01-01')], 4, new Date(2026, 11, 18));
  assert.deepEqual(weeks.map(w => w.week), ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']);
  assert.deepEqual(weeks.map(w => [w.done, w.skipped]), [[0, 0], [0, 0], [0, 1], [2, 0]]);
});

test('program summary compares first and last session per slot', () => {
  const program = { id: 'p1', workouts: [{ id: 'w1', name: 'Day 1', slots: [{ id: 'a', exerciseId: 'bench' }, { id: 'b', exerciseId: 'row' }] }] };
  const sessions = [
    sess('s1', '2026-11-01', { entries: [{ slotId: 'a', exerciseId: 'bench', sets: [set(185, 5)] }, { slotId: 'b', exerciseId: 'row', sets: [set(100, 8)] }] }),
    sess('s2', '2026-11-08', { status: 'skipped' }),
    sess('s3', '2026-11-15', { status: 'partial', entries: [{ slotId: 'a', exerciseId: 'bench', sets: [set(195, 5)] }, { slotId: 'b', exerciseId: 'cable-row', swapped: true, sets: [set(60, 8)] }] }),
    sess('s4', '2026-11-20', { programId: 'other', entries: [{ slotId: 'a', exerciseId: 'bench', sets: [set(300, 1)] }] }),
  ];
  const sum = m.programSummary(sessions, program, () => 'weight');
  assert.deepEqual([sum.first, sum.last, sum.done, sum.partial, sum.skipped], ['2026-11-01', '2026-11-15', 1, 1, 1]);
  assert.equal(sum.lifts.length, 1);
  assert.equal(sum.lifts[0].delta, 10);
});

import * as mg from '../js/merge.js';

test('merge keeps the newer row on each side', () => {
  const local = [{ id: 'a', updatedAt: 5, v: 'local' }, { id: 'b', updatedAt: 1, v: 'local' }, { id: 'c', updatedAt: 3, v: 'local-only' }, { id: 'e', updatedAt: 2, v: 'same' }];
  const remote = [{ id: 'a', updatedAt: 2, v: 'remote' }, { id: 'b', updatedAt: 9, v: 'remote', deleted: true }, { id: 'd', updatedAt: 4, v: 'remote-only' }, { id: 'e', updatedAt: 2, v: 'same' }];
  const m = mg.mergeRows(local, remote);
  const byId = Object.fromEntries(m.merged.map(r => [r.id, r.v]));
  assert.deepEqual(byId, { a: 'local', b: 'remote', c: 'local-only', d: 'remote-only', e: 'same' });
  assert.deepEqual(m.toLocal.map(r => r.id).sort(), ['b', 'd']);
  assert.equal(m.remoteChanged, true);
  assert.equal(mg.mergeRows(remote, remote).remoteChanged, false);
  assert.equal(mg.mergeRows(remote, remote).toLocal.length, 0);
});

test('rows survive the trip through sheet cells, even long ones', () => {
  const row = { id: 'x', updatedAt: 7, deleted: false, notes: 'é="quote" '.repeat(12000) };
  const cells = mg.rowToCells(row);
  assert.ok(cells.length > 4 && cells.every(c => String(c).length <= 40000));
  assert.deepEqual(mg.cellsToRow(cells.map(String)), row);
  assert.equal(mg.cellsToRow(['x', '1', '0', '{broken']), null);
  assert.equal(mg.cellsToRow([]), null);
});

test('readable log lists sets and marks skips without zeros', () => {
  const rows = mg.logTable([{ id: 's', date: '2026-12-01', status: 'partial', programName: 'P', workoutName: 'W', gymId: 'g', notes: '', entries: [
    { exerciseId: 'bench', sets: [{ weight: 185, reps: 5, drops: [] }, { weight: '', reps: '', skipped: true }], notes: '' },
    { exerciseId: 'run', skipped: true, skipReason: 'Time', sets: [] }] }],
    x => x, x => (x === 'run' ? 'cardio' : 'weight'), () => 'Home');
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[1].slice(5, 11), ['bench', '', 1, '185 × 5', 185, 5]);
  assert.equal(rows[2][8], 'skipped');
  assert.equal(rows[2][9], '');
  assert.equal(rows[3][8], 'skipped: Time');
});

test('spots the same exercise written two ways, and leaves different ones alone', () => {
  const ex = ['DB Bench Press', 'Dumbbell bench press', 'Incline dumbbell bench press', 'Pull-ups', 'Pullup', 'Barbell Row', 'Barbell Rows', 'Romanian Deadlift', 'RDL', 'Leg curl', 'Leg curls', 'Lat pulldown', 'Lat pull down', 'Hammer curl', 'Hamer curl', 'Squat', 'Split squat', 'Leg press', 'Leg raise']
    .map((name, i) => ({ id: `e${i}`, name }));
  const pairs = m.duplicatePairs(ex).map(p => `${p.a.name} = ${p.b.name}`);
  assert.deepEqual(pairs, [
    'DB Bench Press = Dumbbell bench press', 'Pull-ups = Pullup', 'Barbell Row = Barbell Rows', 'Romanian Deadlift = RDL',
    'Leg curl = Leg curls', 'Lat pulldown = Lat pull down', 'Hammer curl = Hamer curl']);
  assert.equal(m.duplicatePairs(ex, [m.pairKey('e1', 'e0')]).length, 6);
});
