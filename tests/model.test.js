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
