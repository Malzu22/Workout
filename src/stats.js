// Exercise library, workout history per exercise, personal records and totals.
import { store } from './store.js';
import { weekStart } from './util.js';

export const lib = { list: [], map: new Map() };
export async function loadLibrary() {
  const r = await fetch('exercises.json');
  lib.list = await r.json();
  lib.map = new Map(lib.list.map(e => [e.id, e]));
}

export const GROUPS = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Forearms', 'Abs', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Neck', 'Cardio'];
export const EQUIP = ['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight', 'Kettlebell', 'EZ bar', 'Band', 'Medicine ball', 'Exercise ball', 'Foam roll', 'Other', 'None'];
export const TYPES = { wr: 'Weight & reps', bw: 'Bodyweight reps', dur: 'Time', cardio: 'Time & distance' };

export function exById(id) {
  const c = store.data.exercises.find(x => x.id === id);
  if (c) return c.del ? { id, n: 'Deleted exercise', g: 'Other', e: 'Other', t: 'wr', custom: true, gone: true, p: [], s: [], i: [] } : { p: [], s: [], i: [], ...c, custom: true };
  return lib.map.get(id) || { id, n: 'Unknown exercise', g: 'Other', e: 'Other', t: 'wr', p: [], s: [], i: [], gone: true };
}
export const groupOf = ex => ex.t === 'cardio' ? 'Cardio' : ex.g;
export function allExercises() {
  const custom = store.list('exercises').map(c => ({ p: [], s: [], i: [], ...c, custom: true, pop: -1 }));
  return [...custom, ...lib.list];
}
export const thumb = (ex, frame = 0) => ex.custom || !ex.im ? null : `ex/${ex.id}__${Math.min(frame, ex.im - 1)}.webp`;

// ---------- history index ----------
let _idx = null, _done = null;
store.onChange(w => { if (w === 'workouts' || w === 'exercises') { _idx = null; _done = null; } });

export function finished() {
  if (!_done) _done = store.list('workouts').filter(w => w.end).sort((a, b) => b.start - a.start);
  return _done;
}
function index() {
  if (_idx) return _idx;
  _idx = new Map();
  for (const w of finished()) for (const it of w.items || []) {
    const sets = (it.sets || []).filter(s => s.done);
    if (!sets.length) continue;
    if (!_idx.has(it.ex)) _idx.set(it.ex, []);
    _idx.get(it.ex).push({ w, sets, note: it.note });
  }
  return _idx;
}
export const history = exId => index().get(exId) || [];
export function previousSets(exId, excludeWorkoutId) {
  const h = history(exId).find(x => x.w.id !== excludeWorkoutId);
  return h ? h.sets : [];
}

// ---------- maths ----------
export const e1rm = (w, r) => (!w || !r) ? 0 : r === 1 ? w : w * (1 + r / 30);
export const working = s => s.type !== 'w';
export const setVol = s => (s.w || 0) * (s.r || 0);

export function records(exId, before = Infinity, excludeId) {
  const r = { e1rm: 0, maxW: 0, maxReps: 0, maxVol: 0, maxDur: 0, maxDist: 0, best: {}, sessions: 0, totalVol: 0, totalReps: 0, dates: {} };
  for (const h of history(exId)) {
    if (h.w.start >= before || h.w.id === excludeId) continue;
    r.sessions++;
    for (const s of h.sets) {
      if (!working(s)) continue;
      const w = s.w || 0, n = s.r || 0;
      const e = e1rm(w, n);
      if (e > r.e1rm) { r.e1rm = e; r.dates.e1rm = h.w.start; }
      if (w > r.maxW) { r.maxW = w; r.dates.maxW = h.w.start; }
      if (n > r.maxReps) { r.maxReps = n; r.dates.maxReps = h.w.start; }
      if (w * n > r.maxVol) { r.maxVol = w * n; r.dates.maxVol = h.w.start; }
      if ((s.d || 0) > r.maxDur) { r.maxDur = s.d; r.dates.maxDur = h.w.start; }
      if ((s.km || 0) > r.maxDist) { r.maxDist = s.km; r.dates.maxDist = h.w.start; }
      if (n && n <= 15 && w > (r.best[n] || 0)) r.best[n] = w;
      r.totalVol += w * n; r.totalReps += n;
    }
  }
  return r;
}

// Which records does this set beat? (only counted once the exercise has been done before)
export function setPRs(ex, s, rec) {
  if (!s.done || !working(s) || !rec.sessions) return [];
  const out = [];
  const w = s.w || 0, n = s.r || 0;
  if (ex.t === 'wr' || (ex.t === 'bw' && w)) {
    if (e1rm(w, n) > rec.e1rm + 1e-6) out.push('e1rm');
    if (w > rec.maxW + 1e-6) out.push('maxW');
    if (w * n > rec.maxVol + 1e-6) out.push('maxVol');
  } else if (ex.t === 'bw') {
    if (n > rec.maxReps) out.push('maxReps');
  } else if (ex.t === 'dur') {
    if ((s.d || 0) > rec.maxDur) out.push('maxDur');
  } else if (ex.t === 'cardio') {
    if ((s.km || 0) > rec.maxDist + 1e-6) out.push('maxDist');
    if ((s.d || 0) > rec.maxDur) out.push('maxDur');
  }
  return out;
}
export const PR_NAMES = { e1rm: 'Best est. 1RM', maxW: 'Heaviest weight', maxVol: 'Best set volume', maxReps: 'Most reps', maxDur: 'Longest time', maxDist: 'Longest distance' };

export function workoutSummary(w) {
  let vol = 0, sets = 0, reps = 0;
  for (const it of w.items || []) for (const s of it.sets || []) {
    if (!s.done) continue;
    sets++; reps += s.r || 0;
    if (working(s)) vol += setVol(s);
  }
  const dur = w.end ? (w.end - w.start) / 1000 : (Date.now() - w.start) / 1000;
  return { vol, sets, reps, dur, exercises: (w.items || []).filter(it => (it.sets || []).some(s => s.done)).length };
}

// PRs set in a workout compared with everything before it.
export function workoutPRs(w) {
  const out = [];
  for (const it of w.items || []) {
    const ex = exById(it.ex);
    const rec = records(it.ex, w.start, w.id);
    const kinds = new Set();
    let running = { ...rec, best: { ...rec.best } };
    for (const s of it.sets || []) {
      const k = setPRs(ex, s, running);
      k.forEach(x => kinds.add(x));
      if (s.done && working(s)) {
        const wt = s.w || 0, n = s.r || 0;
        running.e1rm = Math.max(running.e1rm, e1rm(wt, n)); running.maxW = Math.max(running.maxW, wt);
        running.maxVol = Math.max(running.maxVol, wt * n); running.maxReps = Math.max(running.maxReps, n);
        running.maxDur = Math.max(running.maxDur, s.d || 0); running.maxDist = Math.max(running.maxDist, s.km || 0);
      }
    }
    kinds.forEach(k => out.push({ ex: it.ex, kind: k }));
  }
  return out;
}

export function bestSet(ex, sets) {
  let best = null, score = -1;
  for (const s of sets) {
    if (!working(s)) continue;
    const sc = ex.t === 'wr' || (ex.t === 'bw' && s.w) ? e1rm(s.w || 0, s.r || 0) : ex.t === 'bw' ? (s.r || 0) : ex.t === 'cardio' ? (s.km || 0) * 1e4 + (s.d || 0) : (s.d || 0);
    if (sc > score) { score = sc; best = s; }
  }
  return best || sets[0];
}

// ---------- progress ----------
export function streakWeeks() {
  const ws = new Set(finished().map(w => weekStart(w.start)));
  let wk = weekStart(Date.now()), n = 0;
  if (!ws.has(wk)) wk -= 7 * 864e5; // this week not trained yet doesn't break the streak
  while (ws.has(wk)) { n++; wk -= 7 * 864e5; }
  return n;
}
export function weekly(weeks = 12) {
  const now = weekStart(Date.now());
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) out.push({ t: now - i * 7 * 864e5, n: 0, vol: 0, dur: 0 });
  for (const w of finished()) {
    const k = weekStart(w.start), b = out.find(x => x.t === k);
    if (!b) continue;
    const s = workoutSummary(w);
    b.n++; b.vol += s.vol; b.dur += s.dur;
  }
  return out;
}
export function muscleSets(days = 30) {
  const since = Date.now() - days * 864e5, m = {};
  for (const w of finished()) {
    if (w.start < since) break;
    for (const it of w.items || []) {
      const g = groupOf(exById(it.ex));
      const n = (it.sets || []).filter(s => s.done && working(s)).length;
      if (n) m[g] = (m[g] || 0) + n;
    }
  }
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}
export function recentPRs(limit = 12) {
  const out = [];
  for (const w of finished()) {
    for (const p of (w.prs || [])) out.push({ ...p, t: w.start, wid: w.id });
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}
