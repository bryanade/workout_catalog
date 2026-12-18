// Pure logic, no DOM or storage, so it can be tested in Node.

export const KINDS = {
  weight: 'Weights',
  bodyweight: 'Bodyweight',
  cardio: 'Cardio',
  timed: 'Timed hold',
};

export const BODY_PARTS = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Forearms', 'Core', 'Glutes', 'Quads', 'Hamstrings', 'Calves', 'Full body', 'Cardio'];
export const EQUIPMENT = ['Barbell', 'Dumbbell', 'Kettlebell', 'Cable', 'Machine', 'Bodyweight', 'Band', 'Smith machine', 'TRX', 'Cardio machine', 'Other'];

export function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Guess an exercise's kind and whether its weights are gym-specific (machine / cable stacks).
export function guessKind(name) {
  const n = norm(name);
  if (/\b(run|jog|treadmill|bike|cycle|cycling|row(er|ing)? machine|erg|elliptical|stair|walk|swim|sprint|airdyne|assault|ski erg)\b/.test(n)) return 'cardio';
  if (/\b(plank|hold|wall sit|hang|dead hang|hollow)\b/.test(n)) return 'timed';
  if (/\b(pull ?ups?|chin ?ups?|dips?|push ?ups?|press ?ups?|inverted row|muscle ?ups?|pistol|burpees?|sit ?ups?|crunch(es)?|leg raises?|lunges? bw|air squats?)\b/.test(n)) return 'bodyweight';
  return 'weight';
}

export function guessMachine(name) {
  return /\b(machine|cable|lat pull|pulldown|pec deck|leg press|leg extension|leg curl|hack squat|smith|seated row|pec fly machine|stack)\b/.test(norm(name));
}

// "A1" -> "A", "B2" -> "B", "" -> unique per slot
export function groupKey(slot, i) {
  const g = String(slot.group || '').trim().toUpperCase();
  const m = g.match(/^([A-Z]+)/);
  return m ? m[1] : `_${i}`;
}

// Turn a flat slot list into blocks: single exercises, supersets (2) or circuits (3+).
export function blocksOf(slots) {
  const blocks = [];
  const byKey = new Map();
  (slots || []).forEach((s, i) => {
    const k = groupKey(s, i);
    let b = byKey.get(k);
    if (!b) { b = { key: k, slots: [] }; byKey.set(k, b); blocks.push(b); }
    b.slots.push(s);
  });
  for (const b of blocks) b.type = b.slots.length === 1 ? 'single' : b.slots.length === 2 ? 'superset' : 'circuit';
  return blocks;
}

// Short human prescription, e.g. "4 × 8-12 · 135 lb · rest 90s · tempo 3-1-1-0 · RPE 8"
export function prescription(slot) {
  const parts = [];
  const sets = slot.sets ? String(slot.sets).trim() : '';
  const reps = slot.reps ? String(slot.reps).trim() : '';
  if (sets && reps) parts.push(`${sets} × ${reps}`);
  else if (sets) parts.push(`${sets} sets`);
  else if (reps) parts.push(reps);
  if (slot.load) parts.push(String(slot.load));
  if (slot.dropSet) parts.push('drop set');
  if (slot.rest) parts.push(`rest ${slot.rest}`);
  if (slot.tempo) parts.push(`tempo ${slot.tempo}`);
  if (slot.rpe) parts.push(`RPE ${slot.rpe}`);
  return parts.join(' · ');
}

export function plannedSetCount(slot) {
  const n = parseInt(String(slot.sets || '').match(/\d+/)?.[0] || '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 12) : 3;
}

// The number at the start of a load like "135 lb" or "25s", used to prefill.
export function loadNumber(load) {
  const m = String(load || '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

export function blankSet(kind) {
  if (kind === 'cardio') return { duration: '', distance: '', pace: '', incline: '', done: false };
  if (kind === 'timed') return { duration: '', weight: '', done: false };
  if (kind === 'bodyweight') return { mode: 'bw', amount: '', reps: '', done: false };
  return { weight: '', reps: '', drops: [], done: false };
}

// Is a logged set actually filled in?
export function setHasData(set, kind) {
  if (!set || set.skipped) return false;
  if (kind === 'cardio') return !!(set.duration || set.distance);
  if (kind === 'timed') return !!set.duration;
  return set.reps !== '' && set.reps !== undefined && set.reps !== null;
}

export function entryHasData(entry, kind) {
  return !entry.skipped && (entry.sets || []).some(s => setHasData(s, kind));
}

export function fmtNum(n) {
  if (n === '' || n === null || n === undefined) return '';
  const x = Number(n);
  return Number.isFinite(x) ? String(Math.round(x * 100) / 100) : String(n);
}

export function formatSet(set, kind) {
  if (!set) return '';
  if (set.skipped) return 'skipped';
  if (kind === 'cardio') {
    return [set.duration && `${set.duration}`, set.distance && `${set.distance}`, set.pace && `pace ${set.pace}`, set.incline && `incline ${set.incline}`].filter(Boolean).join(' · ');
  }
  if (kind === 'timed') return [set.duration, set.weight ? `+${fmtNum(set.weight)} lb` : ''].filter(Boolean).join(' ');
  if (kind === 'bodyweight') {
    const amt = fmtNum(set.amount);
    const prefix = set.mode === 'assist' && amt ? `-${amt} lb assist × ` : set.mode === 'added' && amt ? `+${amt} lb × ` : 'BW × ';
    return `${prefix}${set.reps}`;
  }
  let s = `${fmtNum(set.weight) || '0'} × ${set.reps}`;
  for (const d of set.drops || []) if (d.reps !== '' && d.reps !== undefined) s += ` → ${fmtNum(d.weight) || '0'} × ${d.reps}`;
  return s;
}

export function formatEntry(entry, kind) {
  if (entry.skipped) return `skipped${entry.skipReason ? ` (${entry.skipReason})` : ''}`;
  return (entry.sets || []).filter(s => setHasData(s, kind) || s.skipped).map(s => formatSet(s, kind)).join(', ');
}

function lastMatching(sessions, { exerciseId, gymId, machine, kind, excludeSessionId }, sessionOk, entryOk) {
  const sorted = [...sessions]
    .filter(s => !s.deleted && s.status !== 'active' && s.id !== excludeSessionId && sessionOk(s))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  let fallback = null;
  for (const s of sorted) {
    const e = (s.entries || []).find(x => x.exerciseId === exerciseId && entryOk(x));
    if (!e || !entryHasData(e, kind)) continue;
    if (!machine || !gymId || s.gymId === gymId) return { session: s, entry: e };
    if (!fallback) fallback = { session: s, entry: e, otherGym: true };
  }
  return fallback;
}

/**
 * Most recent logged entry for one slot of one program workout: the same program,
 * workout and slot, done with the same actual exercise. For gym-specific (machine)
 * exercises it prefers a session at the same gym and flags a fallback from another gym.
 */
export function lastForSlot(sessions, q) {
  return lastMatching(sessions, q,
    s => s.programId === q.programId && s.workoutId === q.workoutId,
    e => e.slotId === q.slotId);
}

// Most recent logged entry for an exercise anywhere (used for one-off workouts and extras).
export function lastForExercise(sessions, q) {
  return lastMatching(sessions, q, () => true, () => true);
}

// A finished session is partial if any exercise or planned set was skipped or left empty.
export function sessionStatus(session, kindOf) {
  const entries = session.entries || [];
  if (!entries.length) return 'done';
  let any = false, gap = false;
  for (const e of entries) {
    const kind = kindOf(e.exerciseId);
    if (entryHasData(e, kind)) any = true;
    if (e.skipped || (e.sets || []).some(s => s.skipped || !setHasData(s, kind))) gap = true;
  }
  if (!any) return 'skipped';
  return gap ? 'partial' : 'done';
}

// Local YYYY-MM-DD (never toISOString, which is UTC).
export function today(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fmtDate(ymd, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

// Search text for a program, used by catalog search.
export function programSearchText(p, exName) {
  const bits = [p.name, p.source, p.notes, ...(p.tags || [])];
  for (const w of p.workouts || []) {
    bits.push(w.name, w.notes);
    for (const s of w.slots || []) bits.push(exName(s.exerciseId), s.notes);
  }
  return norm(bits.filter(Boolean).join(' '));
}

/* ---------- progress ---------- */

// "20:00" -> 1200, "1:05:30" -> 3930, "45s" -> 45, "20 min" -> 1200, "1.5 h" -> 5400, bare "20" -> 20 * bareUnit
export function parseSeconds(str, bareUnit = 60) {
  const s = String(str ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((t, p) => t * 60 + Number(p), 0);
  const m = s.match(/(\d+(?:\.\d+)?)\s*([a-z]*)/);
  if (!m) return null;
  const n = Number(m[1]), u = m[2];
  if (u.startsWith('h')) return n * 3600;
  if (u.startsWith('m')) return n * 60;
  if (u.startsWith('s')) return n;
  return n * bareUnit;
}

export function parseNumber(str) {
  const m = String(str ?? '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// Load of a bodyweight set relative to bodyweight: assistance is negative, added weight positive.
export function bwLoad(set) {
  const amt = Number(set.amount) || 0;
  return set.mode === 'assist' ? -amt : set.mode === 'added' ? amt : 0;
}

/**
 * The best set of one logged entry, as numbers for charts:
 * weight/bodyweight -> { load, reps }, timed -> { seconds }, cardio -> { distance, minutes }.
 * Drops count as their own (lighter) sets, so the top set is still the heaviest one.
 */
export function entryTop(entry, kind) {
  if (!entry || entry.skipped) return null;
  const sets = (entry.sets || []).filter(s => setHasData(s, kind));
  if (!sets.length) return null;
  if (kind === 'cardio') {
    const distance = sets.reduce((t, s) => t + (parseNumber(s.distance) || 0), 0);
    const secs = sets.reduce((t, s) => t + (parseSeconds(s.duration) || 0), 0);
    return { distance: distance || null, minutes: secs ? Math.round(secs / 6) / 10 : null };
  }
  if (kind === 'timed') return { seconds: Math.max(...sets.map(s => parseSeconds(s.duration, 1) || 0)) };
  let best = null;
  for (const s of sets) {
    const c = { load: kind === 'bodyweight' ? bwLoad(s) : Number(s.weight) || 0, reps: Number(s.reps) || 0 };
    if (!best || c.load > best.load || (c.load === best.load && c.reps > best.reps)) best = c;
  }
  return best;
}

// Which number to chart for an exercise, given all its tops.
export function chartMetric(kind, tops) {
  if (kind === 'cardio') return tops.some(t => t.distance) ? { key: 'distance', label: 'Distance' } : { key: 'minutes', label: 'Minutes' };
  if (kind === 'timed') return { key: 'seconds', label: 'Longest hold (seconds)' };
  if (kind === 'bodyweight') return tops.some(t => t.load) ? { key: 'load', label: 'Top set, lb vs bodyweight' } : { key: 'reps', label: 'Most reps in a set' };
  return { key: 'load', label: 'Top set (lb)' };
}

// One point per finished session, oldest first. gymId (optional) limits to one gym.
export function exerciseSeries(sessions, exerciseId, kind, gymId = null) {
  const pts = [];
  for (const s of sessions) {
    if (s.deleted || s.status === 'active' || (gymId && s.gymId !== gymId)) continue;
    for (const e of s.entries || []) {
      if (e.exerciseId !== exerciseId) continue;
      const top = entryTop(e, kind);
      if (top) pts.push({ date: s.date, sessionId: s.id, gymId: s.gymId || null, createdAt: s.createdAt || 0, top,
        workout: [s.programName, s.workoutName].filter(Boolean).join(' · ') || 'One-off workouts' });
    }
  }
  return pts.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

export function formatTop(top, kind) {
  if (!top) return '';
  if (kind === 'cardio') return [top.distance && `${fmtNum(top.distance)}`, top.minutes && `${fmtNum(top.minutes)} min`].filter(Boolean).join(' in ');
  if (kind === 'timed') return `${fmtNum(top.seconds)}s`;
  if (kind === 'bodyweight') return `${top.load > 0 ? `+${fmtNum(top.load)} lb` : top.load < 0 ? `${fmtNum(top.load)} lb assist` : 'BW'} × ${top.reps}`;
  return `${fmtNum(top.load)} × ${top.reps}`;
}

// Monday of the week containing a local YYYY-MM-DD date.
export function weekStart(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return today(dt);
}

// Sessions per week for the last `weeks` weeks, oldest first.
export function weeklyCounts(sessions, weeks = 12, now = new Date()) {
  const out = [];
  const start = weekStart(today(now));
  const [y, m, d] = start.split('-').map(Number);
  for (let i = weeks - 1; i >= 0; i--) out.push({ week: today(new Date(y, m - 1, d - 7 * i)), done: 0, skipped: 0 });
  const byWeek = new Map(out.map(w => [w.week, w]));
  for (const s of sessions) {
    if (s.deleted || s.status === 'active' || !s.date) continue;
    const w = byWeek.get(weekStart(s.date));
    if (w) s.status === 'skipped' ? w.skipped++ : w.done++;
  }
  return out;
}

/**
 * What happened when a program was run: dates, session counts, and how each slot's
 * top set changed from its first logged session to its last.
 */
export function programSummary(sessions, program, kindOf) {
  const mine = sessions.filter(s => !s.deleted && s.status !== 'active' && s.programId === program.id)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
  const count = st => mine.filter(s => s.status === st).length;
  const logged = mine.filter(s => s.status !== 'skipped');
  const lifts = [];
  for (const w of program.workouts || []) for (const slot of w.slots || []) {
    const kind = kindOf(slot.exerciseId);
    const tops = [];
    for (const s of logged) {
      if (s.workoutId !== w.id) continue;
      const e = (s.entries || []).find(x => x.slotId === slot.id && x.exerciseId === slot.exerciseId);
      const top = entryTop(e, kind);
      if (top) tops.push(top);
    }
    if (tops.length < 2) continue;
    const metric = chartMetric(kind, tops);
    const from = tops[0], to = tops[tops.length - 1];
    lifts.push({ slotId: slot.id, exerciseId: slot.exerciseId, workoutName: w.name, kind, metric: metric.key, from, to, delta: (to[metric.key] || 0) - (from[metric.key] || 0), sessions: tops.length });
  }
  return { first: logged[0]?.date || null, last: logged[logged.length - 1]?.date || null, done: count('done'), partial: count('partial'), skipped: count('skipped'), lifts };
}

/* ---------- duplicate exercise names ---------- */
const ABBREV = {
  db: 'dumbbell', dbs: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', kb: 'kettlebell', kettlebells: 'kettlebell',
  ohp: 'overhead press', rdl: 'romanian deadlift', rdls: 'romanian deadlift', sl: 'single leg', bw: 'bodyweight',
  ez: 'ez', alt: 'alternating', inc: 'incline', dec: 'decline', ext: 'extension', lat: 'lat', pulldown: 'pull down',
  pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up', pushup: 'push up', pushups: 'push up',
  situp: 'sit up', situps: 'sit up', stepup: 'step up', stepups: 'step up', deadlifts: 'deadlift', 'w': 'with',
};
const DROP = new Set(['the', 'a', 'with', 'and', 'on', 'of']);

// A canonical key for an exercise name: abbreviations expanded, plurals and filler words removed, words sorted.
export function exerciseKey(name) {
  const words = norm(name).split(' ').flatMap(w => (ABBREV[w] || w).split(' '))
    .map(w => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter(w => w && !DROP.has(w));
  return [...new Set(words)].sort().join(' ');
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Pairs of exercises that look like the same movement written two ways. `rejected` holds "idA|idB" keys to skip.
export function duplicatePairs(exercises, rejected = []) {
  const no = new Set(rejected);
  const list = exercises.filter(e => !e.deleted).map(e => ({ e, key: exerciseKey(e.name) }));
  const pairs = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (no.has(pairKey(a.e.id, b.e.id))) continue;
    const same = a.key === b.key;
    const typo = !same && a.key.length >= 8 && editDistance(a.key, b.key) <= 1;
    if (same || typo) pairs.push({ a: a.e, b: b.e, reason: same ? 'same words' : 'one letter apart' });
  }
  return pairs;
}

export const pairKey = (x, y) => [x, y].sort().join('|');
