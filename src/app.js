import { store, uid } from './store.js';
import { native } from './native.js';
import {
  $, $$, esc, unit, toUnit, toKg, num, fmtW, fmtBig, fmtVol, fmtDur, fmtDurWords, fmtClock, fmtDate,
  dayKey, parseDay, weekStart, icon
} from './util.js';
import {
  lib, loadLibrary, GROUPS, EQUIP, TYPES, exById, groupOf, allExercises, thumb, finished, history, previousSets,
  e1rm, working, records, setPRs, PR_NAMES, workoutSummary, workoutPRs, bestSet, streakWeeks, weekly, muscleSets, recentPRs
} from './stats.js';
import { lineChart, barChart, hbars } from './charts.js';

const ui = { tab: 'home', pages: [], histMonth: null, progMetric: 'n', bodyRange: 90 };
const drafts = {};              // live (workout in progress) and page (routine / past workout being edited)
const lsGet = (k, d) => { try { const v = localStorage.getItem('wk_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem('wk_' + k, JSON.stringify(v)); } catch {} };
const clone = o => JSON.parse(JSON.stringify(o));
const distUnit = () => unit() === 'kg' ? 'km' : 'mi';
const toDist = km => km == null ? '' : unit() === 'kg' ? km : km / 1.609344;
const fromDist = v => v === '' || v == null || isNaN(+v) ? null : unit() === 'kg' ? +v : +v * 1.609344;

// =====================================================================
// Theme
// =====================================================================
const mq = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = store.settings.theme;
  const dark = t === 'dark' || (t !== 'light' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = $('meta[name=theme-color]'); if (m) m.content = dark ? '#0B0B0F' : '#F4F4F7';
  native.statusBar(dark);
}
mq.addEventListener('change', applyTheme);

// =====================================================================
// Small UI helpers: toast, bottom sheet, pages
// =====================================================================
let toastT;
function toast(msg) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.add('in');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('in'), 2600);
}

let sheetFns = [], sheetClose = null;
function sheet(html, onClose) {
  $('#sheet').innerHTML = '<div class="grab"></div>' + html;
  $('#sheet').classList.add('in'); $('#scrim').classList.add('in');
  sheetClose = onClose || null;
}
function closeSheet() {
  $('#sheet').classList.remove('in'); $('#scrim').classList.remove('in');
  const f = sheetClose; sheetClose = null; if (f) f();
}
const sheetOpen = () => $('#sheet').classList.contains('in');
function menu(title, items) {
  sheetFns = items.map(x => x.fn);
  sheet(`${title ? `<div class="sheet-title">${esc(title)}</div>` : ''}<div class="menu">${items.map((x, k) =>
    `<button class="mi ${x.danger ? 'danger' : ''} ${x.on ? 'on' : ''}" data-act="mi" data-k="${k}">${x.icon ? icon(x.icon) : ''}<span>${esc(x.label)}</span>${x.on ? icon('check', 'r') : ''}</button>`).join('')}</div>`);
}
function confirmSheet(title, text, ok, fn, danger = true) {
  sheetFns = [fn];
  sheet(`<div class="sheet-title">${esc(title)}</div>${text ? `<p class="sheet-text">${text}</p>` : ''}
    <button class="btn ${danger ? 'danger' : 'primary'} block" data-act="mi" data-k="0">${esc(ok)}</button>
    <button class="btn ghost block" data-act="closeSheet">Cancel</button>`);
}
function promptSheet(title, { value = '', placeholder = '', inputmode = 'text', hint = '', multiline = false, ok = 'Save' }, fn) {
  sheetFns = [() => { const v = $('#prompt-in').value; fn(v); }];
  sheet(`<div class="sheet-title">${esc(title)}</div>${hint ? `<p class="sheet-text">${hint}</p>` : ''}
    ${multiline ? `<textarea id="prompt-in" class="field" rows="4" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input id="prompt-in" class="field" inputmode="${inputmode}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">`}
    <button class="btn primary block" data-act="mi" data-k="0">${esc(ok)}</button>`);
  setTimeout(() => { const i = $('#prompt-in'); if (i) { i.focus(); if (i.select) i.select(); } }, 280);
}

function push(p) {
  const el = document.createElement('div');
  el.className = 'page ' + (p.cls || '');
  el.innerHTML = `<header class="bar"><button class="iconbtn" data-act="back" aria-label="Back">${icon('back')}</button><div class="bar-title"></div><div class="bar-right"></div></header><div class="page-body"></div><div class="page-foot"></div>`;
  p.el = el; $('#pages').appendChild(el); ui.pages.push(p);
  renderPage(p, false);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  return p;
}
function renderPage(p, keep = true) {
  const body = $('.page-body', p.el), st = body.scrollTop;
  $('.bar-title', p.el).textContent = typeof p.title === 'function' ? p.title() : (p.title || '');
  $('.bar-right', p.el).innerHTML = p.right ? p.right() : '';
  body.innerHTML = p.render();
  const foot = $('.page-foot', p.el); const f = p.foot ? p.foot() : ''; foot.innerHTML = f; foot.style.display = f ? '' : 'none';
  if (keep) body.scrollTop = st;
  if (p.after) p.after(body);
}
function pop() {
  const p = ui.pages.pop(); if (!p) return;
  if (p.onClose) p.onClose();
  p.el.classList.remove('in');
  setTimeout(() => p.el.remove(), 260);
}
const topPage = () => ui.pages[ui.pages.length - 1];
const refreshTop = () => { const p = topPage(); if (p) renderPage(p); };

// =====================================================================
// Tabs
// =====================================================================
const TABS = [['home', 'Workout', 'dumbbell'], ['history', 'History', 'history'], ['exercises', 'Exercises', 'search'], ['progress', 'Progress', 'chart'], ['profile', 'Profile', 'user']];
function renderTabbar() {
  $('#tabbar').innerHTML = TABS.map(([k, l, i]) => `<button class="tab ${ui.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${icon(i)}<span>${l}</span></button>`).join('');
}
function showTab(k) {
  ui.tab = k;
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 't-' + k));
  renderTabbar(); renderTab(k);
}
function renderTab(k) {
  const el = $('#t-' + k); if (!el) return;
  if (k === 'exercises') return renderExercisesTab(el);
  const st = el.scrollTop;
  el.innerHTML = ({ home: homeHTML, history: historyHTML, progress: progressHTML, profile: profileHTML })[k]();
  el.scrollTop = st;
}
let refreshQueued = false;
function refreshSoon() {
  if (refreshQueued) return; refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    renderTab(ui.tab);
    ui.pages.forEach(p => { if (!p.editor) renderPage(p); });
    renderLivebar();
  });
}

// =====================================================================
// HOME
// =====================================================================
const TEMPLATES = [
  { name: 'Push Day', note: 'Chest, shoulders, triceps', items: [['Barbell_Bench_Press_-_Medium_Grip', 4, 8], ['Incline_Dumbbell_Press', 3, 10], ['Seated_Dumbbell_Press', 3, 10], ['Side_Lateral_Raise', 3, 15], ['Triceps_Pushdown_-_Rope_Attachment', 3, 12], ['Dips_-_Triceps_Version', 3, 10]] },
  { name: 'Pull Day', note: 'Back and biceps', items: [['Barbell_Deadlift', 3, 5], ['Pullups', 3, 8], ['Bent_Over_Barbell_Row', 3, 8], ['Seated_Cable_Rows', 3, 10], ['Face_Pull', 3, 15], ['Barbell_Curl', 3, 10], ['Hammer_Curls', 3, 12]] },
  { name: 'Leg Day', note: 'Quads, hamstrings, glutes, calves', items: [['Barbell_Squat', 4, 6], ['Romanian_Deadlift', 3, 8], ['Leg_Press', 3, 10], ['Lying_Leg_Curls', 3, 12], ['Leg_Extensions', 3, 12], ['Standing_Calf_Raises', 4, 15]] },
  { name: 'Upper Body', note: 'Balanced push and pull', items: [['Barbell_Bench_Press_-_Medium_Grip', 3, 8], ['Bent_Over_Barbell_Row', 3, 8], ['Dumbbell_Shoulder_Press', 3, 10], ['Wide-Grip_Lat_Pulldown', 3, 10], ['Dumbbell_Bicep_Curl', 3, 12], ['Triceps_Pushdown', 3, 12]] },
  { name: 'Lower Body', note: 'Strength and size for legs', items: [['Barbell_Squat', 4, 8], ['Romanian_Deadlift', 3, 10], ['Dumbbell_Lunges', 3, 10], ['Seated_Leg_Curl', 3, 12], ['Seated_Calf_Raise', 4, 15], ['Hanging_Leg_Raise', 3, 12]] },
  { name: 'Full Body', note: 'Three days a week', items: [['Barbell_Squat', 3, 8], ['Barbell_Bench_Press_-_Medium_Grip', 3, 8], ['Bent_Over_Barbell_Row', 3, 8], ['Standing_Military_Press', 3, 10], ['Romanian_Deadlift', 3, 10], ['Plank', 3, 0]] },
  { name: 'Dumbbells Only', note: 'Everything with a pair of dumbbells', items: [['Dumbbell_Bench_Press', 4, 10], ['One-Arm_Dumbbell_Row', 4, 10], ['Dumbbell_Shoulder_Press', 3, 10], ['Goblet_Squat', 4, 12], ['Dumbbell_Lunges', 3, 10], ['Hammer_Curls', 3, 12], ['Dumbbell_Flyes', 3, 12]] }
];
function templateRoutine(t) {
  return {
    name: t.name, note: t.note,
    items: t.items.filter(([id]) => lib.map.has(id)).map(([id, n, r]) => {
      const ex = exById(id);
      return { ex: id, sets: Array.from({ length: n }, () => ex.t === 'dur' ? { d: 45 } : { r: r || null }) };
    })
  };
}

function greeting() {
  const h = new Date().getHours();
  const g = h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const n = store.settings.name;
  return g + (n ? ', ' + esc(n) : '');
}
function routineCard(r) {
  const names = r.items.map(it => exById(it.ex).n);
  const sets = r.items.reduce((a, it) => a + it.sets.length, 0);
  return `<div class="card routine">
    <div class="row-between" data-act="editRoutine" data-id="${r.id}">
      <div><div class="h3">${esc(r.name || 'Routine')}</div><div class="muted small">${r.items.length} exercises · ${sets} sets</div></div>
      <button class="iconbtn" data-act="routineMenu" data-id="${r.id}">${icon('more')}</button>
    </div>
    <div class="ex-names" data-act="editRoutine" data-id="${r.id}">${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` +${names.length - 4} more` : ''}</div>
    <button class="btn primary sm" data-act="startRoutine" data-id="${r.id}">${icon('play')} Start</button>
  </div>`;
}
function homeHTML() {
  const wk = weekly(1)[0];
  const routines = store.list('routines').sort((a, b) => (a.order ?? a.u) - (b.order ?? b.u));
  const streak = streakWeeks();
  const last = finished()[0];
  return `
    <div class="hello muted">${greeting()}</div>
    <h1 class="big">Workout</h1>
    <div class="stats3">
      <div class="stat"><b>${wk.n}</b><span>this week</span></div>
      <div class="stat"><b>${streak}${streak ? ' 🔥' : ''}</b><span>week streak</span></div>
      <div class="stat"><b>${fmtBig(toUnit(wk.vol) || 0)}</b><span>${unit()} lifted</span></div>
    </div>
    ${store.active ? `<button class="btn primary block lg" data-act="openLive">${icon('play')} Resume workout</button>`
      : `<button class="btn primary block lg" data-act="startEmpty">${icon('plus')} Start empty workout</button>`}
    ${last ? `<div class="lastline muted small" data-act="openWorkout" data-id="${last.id}">Last: <b>${esc(last.name)}</b> · ${fmtDate(last.start)}</div>` : ''}
    <div class="section-head"><h2>My routines</h2><button class="link" data-act="newRoutine">${icon('plus')} New</button></div>
    ${routines.length ? routines.map(routineCard).join('') : `<div class="card empty-card"><div class="h3">No routines yet</div><p class="muted">Save the workouts you repeat so you can start them in one tap.</p><button class="btn sm" data-act="newRoutine">${icon('plus')} Create routine</button></div>`}
    <div class="section-head"><h2>Ready-made routines</h2></div>
    <div class="hscroll">${TEMPLATES.map((t, k) => `<div class="card tpl" data-act="previewTemplate" data-k="${k}"><div class="h3">${esc(t.name)}</div><div class="muted small">${esc(t.note)}</div><div class="muted small">${t.items.length} exercises</div><span class="pill">${icon('plus')} Add</span></div>`).join('')}</div>
  `;
}

// =====================================================================
// EDITOR (live workout, routine, or a past workout)
// =====================================================================
function newSetsFor(exId) {
  const ex = exById(exId), prev = previousSets(exId);
  const n = Math.max(prev.length, ex.t === 'cardio' ? 1 : 3);
  return Array.from({ length: n }, (_, j) => ({ type: prev[j] && prev[j].type === 'w' ? 'w' : undefined, done: false }));
}
const newItem = id => ({ ex: id, sets: newSetsFor(id) });

function colsFor(ex) {
  if (ex.t === 'bw') return [['w', '+' + unit()], ['r', 'Reps']];
  if (ex.t === 'dur') return [['d', 'Time']];
  if (ex.t === 'cardio') return [['km', distUnit()], ['d', 'Time']];
  return [['w', unit()], ['r', 'Reps']];
}
function prevText(ex, p) {
  if (!p) return '—';
  if (ex.t === 'dur') return fmtDur(p.d || 0);
  if (ex.t === 'cardio') return `${num(toDist(p.km), 2) || 0} ${distUnit()} · ${fmtDur(p.d || 0)}`;
  if (ex.t === 'bw') return p.w ? `+${fmtW(p.w)} × ${p.r || 0}` : `${p.r || 0} reps`;
  return `${fmtW(p.w || 0)} × ${p.r || 0}`;
}
const fieldVal = (f, v) => v == null || v === '' ? '' : f === 'w' ? fmtW(v) : f === 'km' ? num(toDist(v), 2) : f === 'd' ? fmtDur(v) : String(v);
function parseDurInput(v, ex) {
  v = String(v).trim(); if (!v) return null;
  if (v.includes(':')) { const p = v.split(':').map(x => +x || 0); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; }
  return ex.t === 'cardio' ? Math.round(+v * 60) : Math.round(+v); // cardio: minutes, holds: seconds
}
function setLabel(sets, j) {
  const t = sets[j].type;
  if (t === 'w') return 'W'; if (t === 'd') return 'D'; if (t === 'f') return 'F';
  let n = 0; for (let k = 0; k <= j; k++) if (sets[k].type !== 'w') n++; return String(n);
}

function itemCard(d, it, i) {
  const ex = exById(it.ex), live = d.mode !== 'routine';
  const prev = previousSets(it.ex, d.w.id);
  const rec = live ? records(it.ex, d.mode === 'edit' ? d.w.start : Infinity, d.w.id) : null;
  const cols = colsFor(ex);
  const img = thumb(ex);
  const rest = it.rest || store.settings.rest;
  const rows = it.sets.map((s, j) => {
    const p = prev[j];
    const prs = live ? setPRs(ex, s, rec) : [];
    return `<div class="srow ${s.done ? 'done' : ''} c${cols.length}">
      <button class="sbadge t-${s.type || 'n'}" data-act="setMenu" data-d="${d.key}" data-i="${i}" data-s="${j}">${setLabel(it.sets, j)}</button>
      <button class="prev" data-act="usePrev" data-d="${d.key}" data-i="${i}" data-s="${j}">${p ? esc(prevText(ex, p)) : '—'}</button>
      ${cols.map(([f]) => `<input class="sin" data-d="${d.key}" data-i="${i}" data-s="${j}" data-f="${f}" inputmode="${f === 'r' ? 'numeric' : f === 'd' ? 'text' : 'decimal'}" value="${esc(fieldVal(f, s[f]))}" placeholder="${p ? esc(fieldVal(f, p[f])) : f === 'd' ? (ex.t === 'cardio' ? 'min' : 'sec') : '0'}" autocomplete="off">`).join('')}
      ${live ? `<button class="chk ${s.done ? 'on' : ''}" data-act="toggleSet" data-d="${d.key}" data-i="${i}" data-s="${j}" aria-label="Done">${prs.length ? icon('trophy') : icon('check')}</button>` : ''}
    </div>`;
  }).join('');
  return `<div class="card item" id="item-${d.key}-${i}">
    <div class="item-head">
      ${img ? `<img class="thumb" src="${img}" alt="" data-act="openEx" data-id="${esc(it.ex)}">` : `<div class="thumb ph" data-act="openEx" data-id="${esc(it.ex)}">${esc(ex.n.slice(0, 2))}</div>`}
      <div class="item-title" data-act="openEx" data-id="${esc(it.ex)}"><div class="h3 acc">${esc(ex.n)}</div><div class="muted small">${esc(groupOf(ex))} · ${esc(ex.e)}</div></div>
      <button class="iconbtn" data-act="itemMenu" data-d="${d.key}" data-i="${i}">${icon('more')}</button>
    </div>
    ${it.note ? `<div class="item-note" data-act="itemNote" data-d="${d.key}" data-i="${i}">${icon('note')} ${esc(it.note)}</div>` : ''}
    ${d.mode === 'live' ? `<button class="rest-chip" data-act="itemRest" data-d="${d.key}" data-i="${i}">${icon('timer')} Rest ${fmtDur(rest)}</button>` : ''}
    <div class="shead c${cols.length} ${live ? '' : 'nochk'}"><span>Set</span><span>Previous</span>${cols.map(([, l]) => `<span>${esc(l)}</span>`).join('')}${live ? `<span>${icon('check')}</span>` : ''}</div>
    <div class="${live ? '' : 'nochk'}">${rows}</div>
    <button class="addset" data-act="addSet" data-d="${d.key}" data-i="${i}">${icon('plus')} Add set</button>
  </div>`;
}

function editorHTML(d) {
  const w = d.w, s = workoutSummary(w);
  return `
    <input class="title-input" data-d="${d.key}" data-f="name" value="${esc(w.name || '')}" placeholder="${d.mode === 'routine' ? 'Routine name' : 'Workout name'}">
    ${d.mode === 'live' ? `<div class="ed-meta"><span>${icon('timer')} <b class="elapsed">${fmtDur((Date.now() - w.start) / 1000)}</b></span><span><b class="ed-vol">${fmtVol(s.vol)}</b></span><span><b class="ed-sets">${s.sets}</b> set${s.sets === 1 ? '' : 's'}</span></div>` : ''}
    ${d.mode === 'edit' ? `<div class="ed-meta"><span>${icon('calendar')} ${fmtDate(w.start, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span><span>${fmtDurWords((w.end - w.start) / 1000)}</span></div>` : ''}
    ${d.mode === 'routine' ? `<textarea class="note-input" data-d="${d.key}" data-f="note" rows="1" placeholder="Notes (optional)">${esc(w.note || '')}</textarea>` : ''}
    ${w.items.map((it, i) => itemCard(d, it, i)).join('')}
    ${!w.items.length ? `<div class="empty"><div class="empty-ic">${icon('dumbbell')}</div><div class="h3">No exercises yet</div><p class="muted">Add the exercises you're going to do.</p></div>` : ''}
    <button class="btn primary block" data-act="addEx" data-d="${d.key}">${icon('plus')} Add exercises</button>
    ${d.mode === 'live' ? `<button class="btn ghost danger block" data-act="discardLive">Discard workout</button>` : ''}
    ${d.mode === 'routine' && store.get('routines', w.id) ? `<button class="btn ghost danger block" data-act="deleteRoutine" data-id="${w.id}">Delete routine</button>` : ''}
    <div class="spacer"></div>`;
}

function renderDraft(key) {
  const d = drafts[key]; if (!d) return;
  if (key === 'live') {
    const body = $('#live-body'), st = body.scrollTop;
    body.innerHTML = editorHTML(d); body.scrollTop = st;
    renderRestbar();
  } else refreshTop();
}
function saveDraft(d) { if (d.key === 'live') { store.active = d.w; store.saveActive(); } }
let saveT;
function saveDraftSoon(d) { clearTimeout(saveT); saveT = setTimeout(() => saveDraft(d), 400); }
function updateLiveMeta() {
  const d = drafts.live; if (!d) return;
  const s = workoutSummary(d.w);
  const v = $('#live .ed-vol'), n = $('#live .ed-sets');
  if (v) v.textContent = fmtVol(s.vol); if (n) n.textContent = s.sets;
}

// ---------- live workout ----------
function startWorkout(w) {
  if (store.active) { toast('Finish or discard the workout in progress first.'); openLive(); return; }
  store.active = { id: uid(), start: Date.now(), name: w.name || defaultName(), items: w.items || [], routineId: w.routineId || null };
  store.saveActive();
  openLive();
}
function defaultName() {
  const h = new Date().getHours();
  return h < 11 ? 'Morning workout' : h < 16 ? 'Afternoon workout' : h < 21 ? 'Evening workout' : 'Night workout';
}
function openLive() {
  if (!store.active) return;
  drafts.live = { key: 'live', mode: 'live', w: store.active };
  $('#live').classList.add('in');
  renderDraft('live');
  renderLivebar();
}
function minimizeLive() { $('#live').classList.remove('in'); renderLivebar(); renderTab(ui.tab); }
const liveOpen = () => $('#live').classList.contains('in');

function renderLivebar() {
  const b = $('#livebar');
  if (!store.active || liveOpen()) { b.classList.remove('in'); return; }
  const r = store.active.rest, left = r ? Math.ceil((r.end - Date.now()) / 1000) : 0;
  b.innerHTML = `<div><div class="small muted">Workout in progress</div><b>${esc(store.active.name)}</b></div>
    <div class="lb-time">${left > 0 ? `${icon('timer')} ${fmtDur(left)}` : fmtDur((Date.now() - store.active.start) / 1000)}</div>`;
  b.classList.add('in');
}

// rest timer
function startRest(sec, label) {
  const w = drafts.live.w;
  w.rest = { end: Date.now() + sec * 1000, total: sec, label };
  store.saveActive();
  native.scheduleRest(w.rest.end, label ? `Next set: ${label}` : '');
  renderRestbar();
}
function stopRest() {
  if (!store.active || !store.active.rest) return;
  store.active.rest = null; store.saveActive(); native.cancelRest(); renderRestbar(); renderLivebar();
}
function renderRestbar() {
  const bar = $('#restbar'), r = store.active && store.active.rest;
  if (!r) { bar.classList.remove('in'); return; }
  const left = Math.max(0, (r.end - Date.now()) / 1000);
  bar.innerHTML = `<div class="rb-prog"><span style="width:${(left / r.total * 100).toFixed(1)}%"></span></div>
    <div class="rb-row"><button class="btn sm" data-act="restAdj" data-v="-15">−15</button>
    <div class="rb-time"><div class="small muted">Rest</div><b>${fmtDur(left)}</b></div>
    <button class="btn sm" data-act="restAdj" data-v="15">+15</button><button class="btn sm primary" data-act="restSkip">Skip</button></div>`;
  bar.classList.add('in');
}

// one clock for everything
setInterval(() => {
  const a = store.active;
  if (a) {
    const e = $('#live .elapsed'); if (e) e.textContent = fmtDur((Date.now() - a.start) / 1000);
    if (a.rest) {
      const left = (a.rest.end - Date.now()) / 1000;
      if (left <= 0) {
        a.rest = null; store.saveActive(); native.restEnded(); native.cancelRest();
        if (liveOpen()) toast(`${icon('timer')} Rest is over — next set!`);
        renderRestbar();
      } else {
        const t = $('#restbar .rb-time b'), pr = $('#restbar .rb-prog span');
        if (t) t.textContent = fmtDur(left); if (pr) pr.style.width = (left / a.rest.total * 100).toFixed(1) + '%';
      }
    }
    if (!liveOpen()) renderLivebar();
  }
}, 1000);

function finishLive() {
  const d = drafts.live, w = d.w, s = workoutSummary(w);
  if (!s.sets) {
    confirmSheet('No sets completed', 'Tick the ✓ next to each set you finish. Do you want to discard this workout?', 'Discard workout', () => { closeSheet(); discardLive(true); });
    return;
  }
  const open = w.items.reduce((a, it) => a + it.sets.filter(x => !x.done).length, 0);
  confirmSheet('Finish workout?', open ? `${open} unchecked set${open > 1 ? 's' : ''} will be removed.` : 'Nice work. Save it to your history.', 'Finish', () => {
    closeSheet();
    const done = clone(w);
    done.end = Date.now();
    delete done.rest;
    done.items = done.items.map(it => ({ ...it, sets: it.sets.filter(x => x.done) })).filter(it => it.sets.length);
    done.prs = workoutPRs(done);
    store.put('workouts', done);
    store.clearActive(); delete drafts.live; native.cancelRest();
    $('#live').classList.remove('in'); renderLivebar(); renderTab(ui.tab);
    native.done();
    openSummary(done.id);
  }, false);
}
function discardLive(force) {
  const go = () => { store.clearActive(); delete drafts.live; native.cancelRest(); $('#live').classList.remove('in'); renderLivebar(); renderTab(ui.tab); toast('Workout discarded'); };
  if (force) return go();
  confirmSheet('Discard workout?', 'Everything you logged in this workout will be deleted.', 'Discard', () => { closeSheet(); go(); });
}

// ---------- routine / past workout editors (pages) ----------
function openRoutineEditor(r) {
  drafts.page = { key: 'page', mode: 'routine', w: r ? clone(r) : { name: '', items: [] } };
  push({
    editor: true, title: () => drafts.page && store.get('routines', drafts.page.w.id) ? 'Edit routine' : 'New routine',
    right: () => `<button class="btn primary sm" data-act="saveRoutine">Save</button>`,
    render: () => editorHTML(drafts.page),
    onClose: () => { delete drafts.page; }
  });
}
function openWorkoutEditor(w) {
  drafts.page = { key: 'page', mode: 'edit', w: clone(w) };
  push({
    editor: true, title: 'Edit workout',
    right: () => `<button class="btn primary sm" data-act="saveEdit">Save</button>`,
    render: () => editorHTML(drafts.page),
    onClose: () => { delete drafts.page; }
  });
}

// =====================================================================
// SUMMARY + WORKOUT DETAIL + HISTORY
// =====================================================================
function openSummary(id) {
  push({
    title: '', cls: 'summary',
    render: () => {
      const w = store.get('workouts', id); if (!w) return '';
      const s = workoutSummary(w), n = finished().length;
      const r = w.routineId && store.get('routines', w.routineId);
      return `<div class="celebrate"><div class="cup">${icon('trophy')}</div><h1>Workout complete!</h1><p class="muted">That's workout #${n}. ${n === 1 ? 'Great start!' : 'Keep it going.'}</p></div>
        <div class="stats3"><div class="stat"><b>${fmtDurWords(s.dur)}</b><span>duration</span></div><div class="stat"><b>${fmtBig(toUnit(s.vol))}</b><span>${unit()} volume</span></div><div class="stat"><b>${s.sets}</b><span>sets</span></div></div>
        ${(w.prs || []).length ? `<div class="card"><div class="h3">${icon('trophy', 'gold')} ${w.prs.length} personal record${w.prs.length > 1 ? 's' : ''}</div>${prList(w.prs)}</div>` : ''}
        ${workoutDetailBody(w)}
        ${r ? `<button class="btn block" data-act="updateRoutine" data-id="${w.id}">${icon('repeat')} Update “${esc(r.name)}” with these sets</button>` : `<button class="btn block" data-act="saveAsRoutine" data-id="${w.id}">${icon('copy')} Save as routine</button>`}
        <button class="btn primary block" data-act="back">Done</button>`;
    }
  });
}
function prList(prs) {
  return `<div class="prs">${prs.map(p => `<div class="pr"><span>${esc(exById(p.ex).n)}</span><span class="muted small">${esc(PR_NAMES[p.kind] || p.kind)}</span></div>`).join('')}</div>`;
}
function setLine(ex, s) {
  if (ex.t === 'dur') return fmtDur(s.d || 0);
  if (ex.t === 'cardio') return `${num(toDist(s.km), 2) || 0} ${distUnit()} · ${fmtDur(s.d || 0)}`;
  if (ex.t === 'bw') return s.w ? `+${fmtW(s.w)} ${unit()} × ${s.r || 0}` : `${s.r || 0} reps`;
  return `${fmtW(s.w || 0)} ${unit()} × ${s.r || 0}`;
}
function workoutDetailBody(w) {
  const prset = new Set((w.prs || []).map(p => p.ex));
  return (w.items || []).map(it => {
    const ex = exById(it.ex), img = thumb(ex);
    return `<div class="card">
      <div class="item-head" data-act="openEx" data-id="${esc(it.ex)}">${img ? `<img class="thumb" src="${img}" alt="">` : `<div class="thumb ph">${esc(ex.n.slice(0, 2))}</div>`}
        <div class="item-title"><div class="h3">${esc(ex.n)} ${prset.has(it.ex) ? icon('trophy', 'gold') : ''}</div><div class="muted small">${esc(groupOf(ex))}</div></div></div>
      ${it.note ? `<div class="item-note">${icon('note')} ${esc(it.note)}</div>` : ''}
      <div class="setlist">${it.sets.map((s, j) => `<div class="sl"><span class="sbadge sm t-${s.type || 'n'}">${setLabel(it.sets, j)}</span><span>${esc(setLine(ex, s))}</span>${ex.t === 'wr' && s.r ? `<span class="muted small">1RM ${fmtW(e1rm(s.w || 0, s.r))}</span>` : '<span></span>'}</div>`).join('')}</div>
    </div>`;
  }).join('');
}
function openWorkout(id) {
  push({
    title: () => { const w = store.get('workouts', id); return w ? w.name : ''; },
    right: () => `<button class="iconbtn" data-act="workoutMenu" data-id="${id}">${icon('more')}</button>`,
    render: () => {
      const w = store.get('workouts', id); if (!w) return '<div class="empty"><p class="muted">This workout was deleted.</p></div>';
      const s = workoutSummary(w);
      return `<div class="muted">${fmtDate(w.start, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${fmtClock(w.start)}</div>
        <div class="stats3"><div class="stat"><b>${fmtDurWords(s.dur)}</b><span>duration</span></div><div class="stat"><b>${fmtBig(toUnit(s.vol))}</b><span>${unit()} volume</span></div><div class="stat"><b>${(w.prs || []).length}</b><span>records</span></div></div>
        ${w.notes ? `<div class="card"><div class="muted small">Notes</div>${esc(w.notes)}</div>` : ''}
        ${workoutDetailBody(w)}
        <button class="btn primary block" data-act="repeatWorkout" data-id="${id}">${icon('repeat')} Do this workout again</button>`;
    }
  });
}

function calendarHTML() {
  const m = ui.histMonth || (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); })();
  ui.histMonth = m;
  const d0 = new Date(m), y = d0.getFullYear(), mo = d0.getMonth();
  const days = new Date(y, mo + 1, 0).getDate(), lead = (d0.getDay() + 6) % 7;
  const trained = new Set(finished().map(w => dayKey(w.start)));
  const today = dayKey(Date.now());
  let cells = '';
  for (let k = 0; k < lead; k++) cells += '<span></span>';
  for (let dd = 1; dd <= days; dd++) {
    const key = dayKey(new Date(y, mo, dd).getTime());
    cells += `<span class="${trained.has(key) ? 'on' : ''} ${key === today ? 'today' : ''}">${dd}</span>`;
  }
  const count = finished().filter(w => { const x = new Date(w.start); return x.getFullYear() === y && x.getMonth() === mo; }).length;
  return `<div class="card cal">
    <div class="row-between"><button class="iconbtn" data-act="calMove" data-v="-1">${icon('back')}</button>
    <div class="center"><div class="h3">${d0.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</div><div class="muted small">${count} workout${count === 1 ? '' : 's'}</div></div>
    <button class="iconbtn flip" data-act="calMove" data-v="1">${icon('back')}</button></div>
    <div class="cal-grid wd">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div></div>`;
}
function workoutCard(w) {
  const s = workoutSummary(w);
  return `<div class="card wcard" data-act="openWorkout" data-id="${w.id}">
    <div class="row-between"><div><div class="h3">${esc(w.name)}</div><div class="muted small">${fmtDate(w.start)} · ${fmtClock(w.start)}</div></div>${(w.prs || []).length ? `<span class="pill gold">${icon('trophy')} ${w.prs.length}</span>` : ''}</div>
    <div class="wstats"><span>${icon('timer')} ${fmtDurWords(s.dur)}</span><span>${icon('dumbbell')} ${fmtVol(s.vol)}</span><span>${s.sets} set${s.sets === 1 ? '' : 's'}</span></div>
    <div class="wex">${(w.items || []).slice(0, 5).map(it => { const ex = exById(it.ex), b = bestSet(ex, it.sets); return `<div><span>${it.sets.length} × ${esc(ex.n)}</span><span class="muted">${b ? esc(setLine(ex, b)) : ''}</span></div>`; }).join('')}
    ${(w.items || []).length > 5 ? `<div class="muted small">+${w.items.length - 5} more</div>` : ''}</div>
  </div>`;
}
function historyHTML() {
  const ws = finished();
  let out = `<h1 class="big">History</h1>${calendarHTML()}`;
  if (!ws.length) return out + `<div class="empty"><div class="empty-ic">${icon('history')}</div><div class="h3">No workouts yet</div><p class="muted">Finished workouts show up here.</p></div>`;
  let month = '';
  for (const w of ws.slice(0, 200)) {
    const m = new Date(w.start).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    if (m !== month) { month = m; out += `<div class="month-label">${m}</div>`; }
    out += workoutCard(w);
  }
  return out;
}

// =====================================================================
// EXERCISE LIBRARY
// =====================================================================
function matchEx(ctx) {
  const q = (ctx.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return allExercises().filter(e => {
    if (ctx.g && groupOf(e) !== ctx.g) return false;
    if (ctx.e && e.e !== ctx.e) return false;
    if (q.length) { const hay = (e.n + ' ' + e.g + ' ' + e.e + ' ' + (e.p || []).join(' ')).toLowerCase(); if (!q.every(w => hay.includes(w))) return false; }
    return true;
  });
}
function exRow(e, ctx) {
  const img = thumb(e), h = history(e.id)[0];
  const picked = ctx.pick && ctx.pick.includes(e.id);
  return `<div class="exrow ${picked ? 'picked' : ''}" data-act="${ctx.pick ? 'pickEx' : 'openEx'}" data-id="${esc(e.id)}">
    ${img ? `<img class="thumb" loading="lazy" src="${img}" alt="">` : `<div class="thumb ph">${esc(e.n.slice(0, 2))}</div>`}
    <div class="exrow-t"><div class="name">${esc(e.n)}</div><div class="muted small">${esc(groupOf(e))} · ${esc(e.e)}${h ? ` · last ${fmtDate(h.w.start)}` : ''}</div></div>
    ${ctx.pick ? `<span class="pickmark">${picked ? ctx.pick.indexOf(e.id) + 1 : ''}</span>` : ''}
  </div>`;
}
function exListHTML(ctx) {
  const all = matchEx(ctx);
  // in the picker, show exercises you've done recently first
  let list = all;
  if (ctx.pick && !ctx.q && !ctx.g && !ctx.e) {
    const recent = []; const seen = new Set();
    for (const w of finished().slice(0, 30)) for (const it of w.items) if (!seen.has(it.ex)) { seen.add(it.ex); recent.push(it.ex); }
    const rs = recent.map(id => all.find(e => e.id === id)).filter(Boolean);
    list = [...rs, ...all.filter(e => !seen.has(e.id))];
    if (rs.length) ctx._recentCount = rs.length; else ctx._recentCount = 0;
  } else ctx._recentCount = 0;
  const shown = list.slice(0, ctx.limit);
  let html = '';
  shown.forEach((e, k) => {
    if (ctx._recentCount && k === 0) html += '<div class="month-label">Recent</div>';
    if (ctx._recentCount && k === ctx._recentCount) html += '<div class="month-label">All exercises</div>';
    html += exRow(e, ctx);
  });
  if (!shown.length) html = `<div class="empty"><p class="muted">No exercises match.</p><button class="btn sm" data-act="newCustomEx">${icon('plus')} Create “${esc(ctx.q || 'custom')}”</button></div>`;
  if (list.length > shown.length) html += `<button class="btn ghost block" data-act="moreEx" data-ctx="${ctx.id}">Show more (${list.length - shown.length})</button>`;
  return `<div class="muted small count">${all.length} exercise${all.length === 1 ? '' : 's'}</div>` + html;
}
function chipsHTML(ctx) {
  return `<div class="chips">${['', ...GROUPS].map(g => `<button class="chip ${ctx.g === g ? 'on' : ''}" data-act="exGroup" data-ctx="${ctx.id}" data-v="${g}">${g || 'All'}</button>`).join('')}</div>
    <div class="chips">${['', ...EQUIP].map(g => `<button class="chip sm ${ctx.e === g ? 'on' : ''}" data-act="exEquip" data-ctx="${ctx.id}" data-v="${g}">${g || 'Any equipment'}</button>`).join('')}</div>`;
}
const ctxs = {
  tab: { id: 'tab', q: '', g: '', e: '', limit: 60, pick: null }
};
function renderExList(ctx) {
  const el = ctx.id === 'tab' ? $('#ex-list-tab') : $('#ex-list-pick');
  if (el) el.innerHTML = exListHTML(ctx);
  const ch = ctx.id === 'tab' ? $('#ex-chips-tab') : $('#ex-chips-pick');
  if (ch) { const sl = $$('.chips', ch).map(c => c.scrollLeft); ch.innerHTML = chipsHTML(ctx); $$('.chips', ch).forEach((c, k) => c.scrollLeft = sl[k] || 0); }
}
function renderExercisesTab(el) {
  const ctx = ctxs.tab;
  if (!el.dataset.built) {
    el.dataset.built = '1';
    el.innerHTML = `<div class="row-between"><h1 class="big">Exercises</h1><button class="iconbtn acc" data-act="newCustomEx">${icon('plus')}</button></div>
      <div class="search">${icon('search')}<input type="search" data-search="tab" placeholder="Search ${lib.list.length}+ exercises" value="${esc(ctx.q)}"></div>
      <div id="ex-chips-tab"></div><div id="ex-list-tab"></div>`;
  }
  renderExList(ctx);
}
function openPicker(onPick, multi = true) {
  const ctx = ctxs.pick = { id: 'pick', q: '', g: '', e: '', limit: 60, pick: [], multi, onPick };
  push({
    editor: true, title: 'Add exercises', cls: 'picker',
    right: () => `<button class="iconbtn acc" data-act="newCustomEx">${icon('plus')}</button>`,
    render: () => `<div class="search">${icon('search')}<input type="search" data-search="pick" placeholder="Search exercises" autocomplete="off"></div><div id="ex-chips-pick"></div><div id="ex-list-pick"></div>`,
    foot: () => '<button class="btn primary block lg" data-act="pickDone" disabled>Select exercises</button>',
    after: () => renderExList(ctx),
    onClose: () => { delete ctxs.pick; }
  });
}
function updatePickFoot() {
  const ctx = ctxs.pick, b = $('[data-act=pickDone]'); if (!ctx || !b) return;
  b.disabled = !ctx.pick.length;
  b.textContent = ctx.pick.length ? `Add ${ctx.pick.length} exercise${ctx.pick.length > 1 ? 's' : ''}` : 'Select exercises';
}

// ---------- exercise detail ----------
let frameTimer;
function openEx(id) {
  const st = { tab: 'about', metric: 'e1rm' };
  push({
    title: () => exById(id).n,
    right: () => exById(id).custom && !exById(id).gone ? `<button class="iconbtn" data-act="customMenu" data-id="${esc(id)}">${icon('more')}</button>` : '',
    render: () => exDetailHTML(id, st),
    after: body => {
      clearInterval(frameTimer);
      const imgs = $$('.hero img', body);
      if (imgs.length > 1) { let f = 0; frameTimer = setInterval(() => { f = 1 - f; imgs.forEach((im, k) => im.classList.toggle('on', k === f)); }, 900); }
    },
    onClose: () => clearInterval(frameTimer),
    st
  });
}
function exDetailHTML(id, st) {
  const ex = exById(id), h = history(id), rec = records(id);
  const imgs = ex.custom ? [] : Array.from({ length: ex.im || 0 }, (_, k) => thumb(ex, k));
  const tabs = [['about', 'About'], ['history', 'History'], ['charts', 'Charts'], ['records', 'Records']];
  let body = '';
  if (st.tab === 'about') {
    body = `<div class="kv"><span>Main muscles</span><b>${esc((ex.p || []).join(', ') || ex.g)}</b></div>
      ${(ex.s || []).length ? `<div class="kv"><span>Also works</span><b>${esc(ex.s.join(', '))}</b></div>` : ''}
      <div class="kv"><span>Equipment</span><b>${esc(ex.e)}</b></div>
      ${ex.l ? `<div class="kv"><span>Level</span><b>${esc(ex.l)}</b></div>` : ''}
      <div class="kv"><span>Logged as</span><b>${esc(TYPES[ex.t] || '')}</b></div>
      ${(ex.i || []).length ? `<h3 class="mt">How to do it</h3><ol class="steps">${ex.i.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}`;
  } else if (st.tab === 'history') {
    body = h.length ? h.map(x => `<div class="card hist" data-act="openWorkout" data-id="${x.w.id}"><div class="row-between"><b>${esc(x.w.name)}</b><span class="muted small">${fmtDate(x.w.start)}</span></div>
      <div class="setlist">${x.sets.map((s, j) => `<div class="sl"><span class="sbadge sm t-${s.type || 'n'}">${setLabel(x.sets, j)}</span><span>${esc(setLine(ex, s))}</span>${ex.t === 'wr' && s.r ? `<span class="muted small">1RM ${fmtW(e1rm(s.w || 0, s.r))}</span>` : '<span></span>'}</div>`).join('')}</div></div>`).join('')
      : `<div class="empty"><p class="muted">You haven't done this exercise yet.</p></div>`;
  } else if (st.tab === 'charts') {
    const metrics = ex.t === 'wr' || ex.t === 'bw' && rec.maxW ? [['e1rm', 'Est. 1RM'], ['maxW', 'Heaviest'], ['vol', 'Volume'], ['reps', 'Reps']]
      : ex.t === 'bw' ? [['reps', 'Most reps'], ['totreps', 'Total reps']] : ex.t === 'cardio' ? [['dist', 'Distance'], ['dur', 'Time']] : [['dur', 'Longest hold']];
    if (!metrics.find(m => m[0] === st.metric)) st.metric = metrics[0][0];
    const pts = h.slice().reverse().map(x => {
      const ws = x.sets.filter(working);
      const v = { e1rm: Math.max(0, ...ws.map(s => e1rm(s.w || 0, s.r || 0))), maxW: Math.max(0, ...ws.map(s => s.w || 0)), vol: ws.reduce((a, s) => a + (s.w || 0) * (s.r || 0), 0),
        reps: Math.max(0, ...ws.map(s => s.r || 0)), totreps: ws.reduce((a, s) => a + (s.r || 0), 0), dist: ws.reduce((a, s) => a + (s.km || 0), 0), dur: Math.max(0, ...ws.map(s => s.d || 0)) }[st.metric];
      return { x: x.w.start, y: ['e1rm', 'maxW', 'vol'].includes(st.metric) ? toUnit(v) : st.metric === 'dist' ? toDist(v) : v };
    });
    const fmt = st.metric === 'dur' ? v => fmtDur(v) : st.metric === 'dist' ? v => num(v, 1) : v => fmtBig(v);
    body = `<div class="seg">${metrics.map(([k, l]) => `<button class="${st.metric === k ? 'on' : ''}" data-act="exMetric" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="card chartcard">${lineChart(pts, { fmt })}</div>
      ${pts.length ? '' : '<p class="muted center">Log this exercise to see your progress.</p>'}`;
  } else {
    const cards = [];
    if (ex.t === 'wr' || rec.maxW) {
      cards.push(['Est. 1 rep max', rec.e1rm ? `${fmtW(rec.e1rm)} ${unit()}` : '—', rec.dates.e1rm]);
      cards.push(['Heaviest weight', rec.maxW ? `${fmtW(rec.maxW)} ${unit()}` : '—', rec.dates.maxW]);
      cards.push(['Best set volume', rec.maxVol ? `${fmtBig(toUnit(rec.maxVol))} ${unit()}` : '—', rec.dates.maxVol]);
    }
    if (ex.t === 'wr' || ex.t === 'bw') cards.push(['Most reps', rec.maxReps || '—', rec.dates.maxReps]);
    if (ex.t === 'dur' || ex.t === 'cardio') cards.push(['Longest time', rec.maxDur ? fmtDur(rec.maxDur) : '—', rec.dates.maxDur]);
    if (ex.t === 'cardio') cards.push(['Longest distance', rec.maxDist ? `${num(toDist(rec.maxDist), 2)} ${distUnit()}` : '—', rec.dates.maxDist]);
    cards.push(['Times done', rec.sessions, null]);
    if (rec.totalVol) cards.push(['Total lifted', fmtVol(rec.totalVol), null]);
    const reps = Object.keys(rec.best).map(Number).sort((a, b) => a - b);
    body = `<div class="reccards">${cards.map(([l, v, t]) => `<div class="card rec"><span class="muted small">${l}</span><b>${esc(v)}</b>${t ? `<span class="muted small">${fmtDate(t, { month: 'short', day: 'numeric', year: 'numeric' })}</span>` : ''}</div>`).join('')}</div>
      ${reps.length ? `<h3 class="mt">Best weight for each rep count</h3><div class="card"><div class="reptable">${reps.map(r => `<div><span>${r} rep${r > 1 ? 's' : ''}</span><b>${fmtW(rec.best[r])} ${unit()}</b><span class="muted small">1RM ${fmtW(e1rm(rec.best[r], r))}</span></div>`).join('')}</div></div>` : ''}`;
  }
  return `${imgs.length ? `<div class="hero">${imgs.map((src, k) => `<img src="${src}" class="${k === 0 ? 'on' : ''}" alt="">`).join('')}</div>` : `<div class="hero ph">${icon('dumbbell')}</div>`}
    <div class="tags"><span class="pill">${esc(groupOf(ex))}</span><span class="pill">${esc(ex.e)}</span>${ex.custom ? '<span class="pill">Custom</span>' : ''}</div>
    <div class="seg tabs4">${tabs.map(([k, l]) => `<button class="${st.tab === k ? 'on' : ''}" data-act="exTab" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="exbody">${body}</div>
    ${store.active ? `<button class="btn primary block" data-act="addToLive" data-id="${esc(id)}">${icon('plus')} Add to current workout</button>` : ''}`;
}

// ---------- custom exercise ----------
function openCustomEx(existing, presetName) {
  const c = existing ? clone(existing) : { name: '', g: 'Chest', e: 'Barbell', t: 'wr' };
  const f = { n: existing ? existing.n : (presetName || ''), g: c.g, e: c.e, t: c.t };
  const p = push({
    editor: true, title: existing ? 'Edit exercise' : 'New exercise',
    right: () => `<button class="btn primary sm" data-act="saveCustomEx">Save</button>`,
    render: () => `<label class="lbl">Name</label><input class="field" id="cx-name" value="${esc(f.n)}" placeholder="e.g. Hammer Strength Row">
      <label class="lbl">Muscle group</label><div class="chips wrap">${GROUPS.filter(g => g !== 'Cardio').map(g => `<button class="chip ${f.g === g ? 'on' : ''}" data-act="cxSet" data-k="g" data-v="${g}">${g}</button>`).join('')}</div>
      <label class="lbl">Equipment</label><div class="chips wrap">${EQUIP.map(g => `<button class="chip ${f.e === g ? 'on' : ''}" data-act="cxSet" data-k="e" data-v="${g}">${g}</button>`).join('')}</div>
      <label class="lbl">How you log it</label><div class="chips wrap">${Object.entries(TYPES).map(([k, l]) => `<button class="chip ${f.t === k ? 'on' : ''}" data-act="cxSet" data-k="t" data-v="${k}">${l}</button>`).join('')}</div>`,
    form: f, existing
  });
  return p;
}

// =====================================================================
// PROGRESS
// =====================================================================
function progressHTML() {
  const ws = finished();
  const totVol = ws.reduce((a, w) => a + workoutSummary(w).vol, 0), totDur = ws.reduce((a, w) => a + workoutSummary(w).dur, 0);
  const wk = weekly(12);
  const m = ui.progMetric;
  const items = wk.map(b => ({ label: new Date(b.t).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }), v: m === 'n' ? b.n : m === 'vol' ? toUnit(b.vol) : Math.round(b.dur / 60) }));
  const body = store.list('body').sort((a, b) => a.date < b.date ? -1 : 1);
  const since = dayKey(Date.now() - ui.bodyRange * 864e5);
  const bpts = body.filter(b => ui.bodyRange > 3000 || b.date >= since).map(b => ({ x: parseDay(b.date), y: toUnit(b.kg) }));
  const lastB = body[body.length - 1], firstB = body.filter(b => b.date >= since)[0];
  const change = lastB && firstB ? toUnit(lastB.kg) - toUnit(firstB.kg) : 0;
  const prs = recentPRs(10);
  return `<h1 class="big">Progress</h1>
    <div class="stats2">
      <div class="card stat"><b>${ws.length}</b><span>workouts</span></div>
      <div class="card stat"><b>${fmtBig(toUnit(totVol))}</b><span>${unit()} lifted</span></div>
      <div class="card stat"><b>${fmtDurWords(totDur)}</b><span>training time</span></div>
      <div class="card stat"><b>${streakWeeks()}</b><span>week streak</span></div>
    </div>
    <div class="section-head"><h2>Last 12 weeks</h2></div>
    <div class="seg">${[['n', 'Workouts'], ['vol', 'Volume'], ['dur', 'Minutes']].map(([k, l]) => `<button class="${m === k ? 'on' : ''}" data-act="progMetric" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="card chartcard">${barChart(items, { fmt: v => fmtBig(v) })}</div>

    <div class="section-head"><h2>Body weight</h2><button class="link" data-act="logBody">${icon('plus')} Log</button></div>
    <div class="card">
      ${lastB ? `<div class="row-between"><div><b class="xl">${fmtW(lastB.kg)} ${unit()}</b><div class="muted small">${fmtDate(parseDay(lastB.date))}${lastB.fat ? ` · ${num(lastB.fat)}% body fat` : ''}</div></div>
        ${firstB && firstB !== lastB ? `<span class="pill ${change <= 0 ? 'good' : ''}">${change > 0 ? '+' : ''}${num(change)} ${unit()}</span>` : ''}</div>` : `<p class="muted">Log your weight to see the trend.</p>`}
      <div class="seg mini">${[[30, '1M'], [90, '3M'], [365, '1Y'], [9999, 'All']].map(([k, l]) => `<button class="${ui.bodyRange === k ? 'on' : ''}" data-act="bodyRange" data-v="${k}">${l}</button>`).join('')}</div>
      ${lineChart(bpts, { fmt: v => num(v) })}
      ${body.length ? `<button class="link" data-act="bodyList">See all entries (${body.length})</button>` : ''}
    </div>

    <div class="section-head"><h2>Muscles trained</h2><span class="muted small">sets, last 30 days</span></div>
    <div class="card">${hbars(muscleSets(30))}</div>

    <div class="section-head"><h2>Recent records</h2></div>
    ${prs.length ? `<div class="card">${prs.map(p => `<div class="prline" data-act="openEx" data-id="${esc(p.ex)}">${icon('trophy', 'gold')}<div><div>${esc(exById(p.ex).n)}</div><div class="muted small">${esc(PR_NAMES[p.kind] || p.kind)} · ${fmtDate(p.t)}</div></div></div>`).join('')}</div>`
      : `<div class="card"><p class="muted">Beat your previous best on any exercise and it shows up here.</p></div>`}
    <div class="spacer"></div>`;
}
function logBody(existing) {
  const today = dayKey(Date.now());
  const e = existing || store.get('body', 'd' + today);
  const p = push({
    editor: true, title: existing ? 'Edit entry' : 'Log body weight',
    right: () => `<button class="btn primary sm" data-act="saveBody">Save</button>`,
    render: () => `<label class="lbl">Date</label><input class="field" type="date" id="bw-date" value="${e ? e.date : today}" max="${today}">
      <label class="lbl">Weight (${unit()})</label><input class="field big-in" id="bw-kg" inputmode="decimal" value="${e ? fmtW(e.kg) : ''}" placeholder="0">
      <label class="lbl">Body fat % (optional)</label><input class="field" id="bw-fat" inputmode="decimal" value="${e && e.fat ? num(e.fat) : ''}" placeholder="—">
      ${e ? `<button class="btn ghost danger block" data-act="deleteBody" data-id="${e.id}">Delete entry</button>` : ''}`,
    after: () => { if (!e) setTimeout(() => { const i = $('#bw-kg'); if (i) i.focus(); }, 300); }
  });
  return p;
}

// =====================================================================
// PROFILE
// =====================================================================
const STATUS_TEXT = { nocfg: 'Cloud backup is not set up', signedout: 'Not signed in', connecting: 'Connecting…', synced: 'Synced', offline: 'Offline — will sync later', error: 'Sync problem' };
function profileHTML() {
  const s = store.settings, u = store.user;
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(s[k]) === String(v) ? 'on' : ''}" data-act="setting" data-k="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  let account;
  if (store.status === 'nocfg') account = `<div class="card"><div class="row"><span class="dot off"></span><div><b>Cloud backup is off</b><div class="muted small">Your workouts are saved on this phone.</div></div></div>
      <details class="mt"><summary class="link">Connect Firebase</summary><p class="muted small">Paste the web app config from the Firebase console (Project settings → Your apps).</p>
      <textarea id="fb-config" class="field" rows="5" placeholder="{ apiKey: '…', authDomain: '…', projectId: '…', appId: '…' }"></textarea>
      <button class="btn primary block" data-act="saveFb">Connect</button></details></div>`;
  else if (!u) account = `<div class="card"><div class="row"><span class="dot ${store.status === 'error' ? 'bad' : 'off'}"></span><div><b>${STATUS_TEXT[store.status] || ''}</b><div class="muted small">${store.status === 'error' ? esc(store.error) : 'Sign in to back up your workouts and use them on any phone.'}</div></div></div>
      <button class="btn primary block" data-act="showAuth">Sign in or create account</button></div>`;
  else account = `<div class="card"><div class="row"><div class="avatar">${esc((u.name || u.email || '?').slice(0, 1).toUpperCase())}</div><div class="grow"><b>${esc(u.name || s.name || 'Signed in')}</b><div class="muted small">${esc(u.email || '')}</div></div></div>
      <div class="row mt"><span class="dot ${store.status === 'synced' ? 'ok' : store.status === 'error' ? 'bad' : 'off'}"></span><span class="small">${STATUS_TEXT[store.status] || ''}${store.status === 'error' ? ' — ' + esc(store.error) : ''}</span></div>
      <button class="btn ghost block" data-act="signOut">Sign out</button></div>`;
  return `<h1 class="big">Profile</h1>
    ${account}
    <div class="section-head"><h2>You</h2></div>
    <div class="card"><label class="lbl">First name</label><input class="field" data-setting="name" value="${esc(s.name)}" placeholder="Your name"></div>
    <div class="section-head"><h2>Settings</h2></div>
    <div class="card">
      <label class="lbl">Appearance</label>${seg('theme', [['system', 'Phone setting'], ['light', 'Light'], ['dark', 'Dark']])}
      <label class="lbl">Weight unit</label>${seg('unit', [['lb', 'Pounds (lb)'], ['kg', 'Kilograms (kg)']])}
      <label class="lbl">Default rest timer</label>${seg('rest', [[60, '1:00'], [90, '1:30'], [120, '2:00'], [180, '3:00'], [0, 'Off']])}
    </div>
    <div class="section-head"><h2>Your data</h2></div>
    <div class="card menu flat">
      <button class="mi" data-act="exportData">${icon('download')}<span>Copy a backup</span></button>
      <button class="mi" data-act="importData">${icon('upload')}<span>Restore from a backup</span></button>
    </div>
    <p class="muted small center about">Workout ${'1.0'} · Exercise library and images from Free Exercise DB (public domain).</p>
    <div class="spacer"></div>`;
}

// ---------- sign in ----------
const authState = { mode: 'in', busy: false, err: '', info: '' };
function showAuth() { authState.err = ''; authState.info = ''; renderAuth(); $('#auth').classList.add('in'); }
function hideAuth() { $('#auth').classList.remove('in'); }
function renderAuth() {
  const m = authState.mode;
  const vals = { email: ($('#au-email') || {}).value || '', name: ($('#au-name') || {}).value || '' };
  $('#auth').innerHTML = `<div class="auth-inner">
    <div class="logo">${icon('dumbbell')}</div>
    <h1>${m === 'up' ? 'Create your account' : m === 'reset' ? 'Reset password' : 'Welcome back'}</h1>
    <p class="muted">${m === 'reset' ? 'We’ll email you a link to choose a new password.' : 'Your workouts are backed up and follow you to any phone.'}</p>
    ${m === 'up' ? `<input class="field" id="au-name" placeholder="First name" autocomplete="given-name" value="${esc(vals.name)}">` : ''}
    <input class="field" id="au-email" type="email" inputmode="email" placeholder="Email" autocomplete="email" value="${esc(vals.email)}">
    ${m !== 'reset' ? `<input class="field" id="au-pw" type="password" placeholder="Password${m === 'up' ? ' (6+ characters)' : ''}" autocomplete="${m === 'up' ? 'new-password' : 'current-password'}">` : ''}
    ${authState.err ? `<div class="err">${esc(authState.err)}</div>` : ''}${authState.info ? `<div class="ok">${esc(authState.info)}</div>` : ''}
    <button class="btn primary block lg" data-act="authGo" ${authState.busy ? 'disabled' : ''}>${authState.busy ? 'Please wait…' : m === 'up' ? 'Create account' : m === 'reset' ? 'Send reset link' : 'Sign in'}</button>
    ${m === 'in' ? `<button class="link" data-act="authMode" data-v="reset">Forgot password?</button><div class="auth-switch">New here? <button class="link" data-act="authMode" data-v="up">Create an account</button></div>` : ''}
    ${m === 'up' ? `<div class="auth-switch">Have an account? <button class="link" data-act="authMode" data-v="in">Sign in</button></div>` : ''}
    ${m === 'reset' ? `<button class="link" data-act="authMode" data-v="in">Back to sign in</button>` : ''}
    <button class="btn ghost block skip" data-act="authSkip">Use without an account</button>
  </div>`;
}
async function authGo() {
  const email = ($('#au-email') || {}).value || '', pw = ($('#au-pw') || {}).value || '', name = ($('#au-name') || {}).value || '';
  if (!email.trim()) { authState.err = 'Type your email.'; return renderAuth(); }
  authState.busy = true; authState.err = ''; authState.info = ''; renderAuth();
  try {
    if (authState.mode === 'reset') { await store.resetPassword(email); authState.info = 'Check your email for the reset link.'; authState.mode = 'in'; }
    else if (authState.mode === 'up') { await store.signUp(email, pw, name); hideAuth(); toast('Account created — your workouts are now backed up'); }
    else { await store.signIn(email, pw); hideAuth(); toast('Signed in'); }
  } catch (e) { authState.err = e.message; }
  authState.busy = false;
  if ($('#auth').classList.contains('in')) renderAuth();
}

// =====================================================================
// Actions
// =====================================================================
function draftFrom(el) { return drafts[el.dataset.d]; }
function itemOf(el) { const d = draftFrom(el); return d && d.w.items[+el.dataset.i]; }

const A = {
  tab: el => { if (ui.tab === el.dataset.v) { const s = $('#t-' + ui.tab); s.scrollTo({ top: 0, behavior: 'smooth' }); } showTab(el.dataset.v); },
  back: () => pop(),
  closeSheet: () => closeSheet(),
  mi: el => { const f = sheetFns[+el.dataset.k]; if (f) f(); },

  // home / routines
  startEmpty: () => startWorkout({}),
  openLive: () => openLive(),
  minimizeLive: () => minimizeLive(),
  newRoutine: () => openRoutineEditor(null),
  editRoutine: el => { const r = store.get('routines', el.dataset.id); if (r) openRoutineEditor(r); },
  startRoutine: el => {
    const r = store.get('routines', el.dataset.id); if (!r) return;
    startWorkout({ name: r.name, routineId: r.id, items: r.items.map(it => ({ ex: it.ex, rest: it.rest, note: it.note, sets: it.sets.map(s => ({ w: s.w ?? null, r: s.r ?? null, d: s.d ?? null, km: s.km ?? null, type: s.type, done: false })) })) });
  },
  routineMenu: el => {
    const r = store.get('routines', el.dataset.id); if (!r) return;
    menu(r.name, [
      { label: 'Start workout', icon: 'play', fn: () => { closeSheet(); A.startRoutine(el); } },
      { label: 'Edit routine', icon: 'edit', fn: () => { closeSheet(); openRoutineEditor(r); } },
      { label: 'Duplicate', icon: 'copy', fn: () => { closeSheet(); const c = clone(r); delete c.id; c.name = r.name + ' (copy)'; store.put('routines', c); toast('Routine duplicated'); } },
      { label: 'Delete routine', icon: 'trash', danger: true, fn: () => confirmSheet('Delete routine?', esc(r.name) + ' will be removed. Your workout history stays.', 'Delete', () => { closeSheet(); store.remove('routines', r.id); }) }
    ]);
  },
  previewTemplate: el => {
    const t = TEMPLATES[+el.dataset.k], r = templateRoutine(t);
    menu(t.name, [
      ...r.items.map(it => ({ label: `${it.sets.length} × ${exById(it.ex).n}`, fn: () => {} })),
      { label: 'Add to my routines', icon: 'plus', on: false, fn: () => { closeSheet(); store.put('routines', r); toast(`${esc(t.name)} added to your routines`); } },
      { label: 'Start it now', icon: 'play', fn: () => { closeSheet(); startWorkout({ name: r.name, items: r.items.map(it => ({ ...it, sets: it.sets.map(s => ({ ...s, done: false })) })) }); } }
    ]);
  },
  saveRoutine: () => {
    const d = drafts.page; if (!d) return;
    if (!d.w.items.length) return toast('Add at least one exercise');
    if (!(d.w.name || '').trim()) d.w.name = 'My routine';
    d.w.items.forEach(it => it.sets.forEach(s => { delete s.done; }));
    store.put('routines', clone(d.w)); pop(); toast('Routine saved');
  },
  deleteRoutine: el => confirmSheet('Delete routine?', 'Your workout history stays.', 'Delete', () => { closeSheet(); store.remove('routines', el.dataset.id); pop(); }),
  saveEdit: () => {
    const d = drafts.page; if (!d) return;
    const w = clone(d.w);
    w.items = w.items.map(it => ({ ...it, sets: it.sets.filter(s => s.done) })).filter(it => it.sets.length);
    w.prs = workoutPRs(w);
    store.put('workouts', w); pop(); toast('Workout updated');
  },

  // editor
  addEx: el => {
    const d = draftFrom(el);
    openPicker(ids => {
      ids.forEach(id => d.w.items.push(newItem(id)));
      saveDraft(d); renderDraft(d.key);
      setTimeout(() => { const c = $(`#item-${d.key}-${d.w.items.length - ids.length}`); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 300);
    });
  },
  addSet: el => {
    const d = draftFrom(el), it = itemOf(el);
    const last = it.sets[it.sets.length - 1];
    it.sets.push({ w: last ? last.w ?? null : null, r: last ? last.r ?? null : null, d: last ? last.d ?? null : null, km: last ? last.km ?? null : null, done: false });
    saveDraft(d); renderDraft(d.key); native.tap();
  },
  usePrev: el => {
    const d = draftFrom(el), it = itemOf(el), s = it.sets[+el.dataset.s];
    const p = previousSets(it.ex, d.w.id)[+el.dataset.s]; if (!p) return;
    ['w', 'r', 'd', 'km'].forEach(f => { if (p[f] != null) s[f] = p[f]; });
    saveDraft(d); renderDraft(d.key); native.tap();
  },
  toggleSet: el => {
    const d = draftFrom(el), it = itemOf(el), j = +el.dataset.s, s = it.sets[j], ex = exById(it.ex);
    if (!s.done) {
      const p = previousSets(it.ex, d.w.id)[j];
      // empty boxes take the grey "previous" values, like other gym apps
      ['w', 'r', 'd', 'km'].forEach(f => { if ((s[f] == null || s[f] === '') && p && p[f] != null) s[f] = p[f]; });
      const need = ex.t === 'dur' ? s.d : ex.t === 'cardio' ? (s.d || s.km) : s.r;
      if (!need) { toast(ex.t === 'dur' ? 'Enter the time first' : ex.t === 'cardio' ? 'Enter time or distance first' : 'Enter your reps first'); renderDraft(d.key); return; }
      const rec = records(it.ex, d.mode === 'edit' ? d.w.start : Infinity, d.w.id);
      s.done = true;
      const prs = setPRs(ex, s, rec);
      if (prs.length && d.mode === 'live') { toast(`${icon('trophy', 'gold')} New record — ${esc(ex.n)}`); native.done(); } else native.tap();
      if (d.mode === 'live') {
        const rest = it.rest ?? store.settings.rest;
        if (rest > 0) startRest(rest, ex.n);
      }
    } else s.done = false;
    saveDraft(d); renderDraft(d.key);
    if (d.key === 'live') updateLiveMeta();
  },
  setMenu: el => {
    const d = draftFrom(el), it = itemOf(el), j = +el.dataset.s, s = it.sets[j];
    const set = t => () => { closeSheet(); s.type = t; saveDraft(d); renderDraft(d.key); };
    menu(`Set ${setLabel(it.sets, j)}`, [
      { label: 'Normal set', on: !s.type, fn: set(undefined) },
      { label: 'Warm-up (W)', on: s.type === 'w', fn: set('w') },
      { label: 'Drop set (D)', on: s.type === 'd', fn: set('d') },
      { label: 'To failure (F)', on: s.type === 'f', fn: set('f') },
      { label: 'Delete set', icon: 'trash', danger: true, fn: () => { closeSheet(); it.sets.splice(j, 1); if (!it.sets.length) d.w.items.splice(+el.dataset.i, 1); saveDraft(d); renderDraft(d.key); } }
    ]);
  },
  itemMenu: el => {
    const d = draftFrom(el), i = +el.dataset.i, it = d.w.items[i], ex = exById(it.ex);
    const rr = () => { closeSheet(); saveDraft(d); renderDraft(d.key); };
    menu(ex.n, [
      { label: 'Exercise details', icon: 'search', fn: () => { closeSheet(); openEx(it.ex); } },
      { label: it.note ? 'Edit note' : 'Add note', icon: 'note', fn: () => { closeSheet(); setTimeout(() => A.itemNote(el), 250); } },
      ...(d.mode === 'live' || d.mode === 'routine' ? [{ label: 'Rest timer for this exercise', icon: 'timer', fn: () => { closeSheet(); setTimeout(() => A.itemRest(el), 250); } }] : []),
      { label: 'Replace exercise', icon: 'swap', fn: () => { closeSheet(); openPicker(ids => { if (!ids[0]) return; it.ex = ids[0]; it.sets.forEach(s => { s.done = false; }); saveDraft(d); renderDraft(d.key); }, false); } },
      ...(i > 0 ? [{ label: 'Move up', icon: 'up', fn: () => { d.w.items.splice(i - 1, 0, d.w.items.splice(i, 1)[0]); rr(); } }] : []),
      ...(i < d.w.items.length - 1 ? [{ label: 'Move down', icon: 'down', fn: () => { d.w.items.splice(i + 1, 0, d.w.items.splice(i, 1)[0]); rr(); } }] : []),
      { label: 'Remove exercise', icon: 'trash', danger: true, fn: () => { d.w.items.splice(i, 1); rr(); } }
    ]);
  },
  itemNote: el => {
    const d = draftFrom(el), it = itemOf(el);
    promptSheet('Note', { value: it.note || '', placeholder: 'e.g. seat height 4, grip wide', multiline: true }, v => { closeSheet(); it.note = v.trim() || undefined; saveDraft(d); renderDraft(d.key); });
  },
  itemRest: el => {
    const d = draftFrom(el), it = itemOf(el), cur = it.rest ?? store.settings.rest;
    const opts = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
    menu('Rest after each set', opts.map(v => ({ label: v ? fmtDur(v) : 'Off', on: v === cur, fn: () => { closeSheet(); it.rest = v; saveDraft(d); renderDraft(d.key); } })));
  },
  finishLive: () => finishLive(),
  discardLive: () => discardLive(),
  restAdj: el => { const r = store.active && store.active.rest; if (!r) return; r.end += +el.dataset.v * 1000; r.total = Math.max(r.total, (r.end - Date.now()) / 1000); if (r.end <= Date.now()) return stopRest(); store.saveActive(); native.scheduleRest(r.end); renderRestbar(); },
  restSkip: () => stopRest(),

  // picker / library
  pickEx: el => {
    const ctx = ctxs.pick; if (!ctx) return;
    const id = el.dataset.id;
    if (!ctx.multi) { const f = ctx.onPick; pop(); f([id]); return; }
    const k = ctx.pick.indexOf(id); if (k >= 0) ctx.pick.splice(k, 1); else ctx.pick.push(id);
    renderExList(ctx); updatePickFoot(); native.tap();
  },
  pickDone: () => { const ctx = ctxs.pick; if (!ctx || !ctx.pick.length) return; const ids = ctx.pick.slice(), f = ctx.onPick; pop(); f(ids); },
  exGroup: el => { const ctx = ctxs[el.dataset.ctx]; ctx.g = el.dataset.v; ctx.limit = 60; renderExList(ctx); },
  exEquip: el => { const ctx = ctxs[el.dataset.ctx]; ctx.e = el.dataset.v; ctx.limit = 60; renderExList(ctx); },
  moreEx: el => { const ctx = ctxs[el.dataset.ctx]; ctx.limit += 120; renderExList(ctx); },
  openEx: el => openEx(el.dataset.id),
  exTab: el => { const p = topPage(); p.st.tab = el.dataset.v; renderPage(p); },
  exMetric: el => { const p = topPage(); p.st.metric = el.dataset.v; renderPage(p); },
  addToLive: el => { if (!store.active) return; store.active.items.push(newItem(el.dataset.id)); store.saveActive(); toast('Added to your workout'); if (drafts.live) renderDraft('live'); },
  newCustomEx: () => openCustomEx(null, (ctxs.pick || ctxs.tab).q),
  cxSet: el => { const p = topPage(); p.form[el.dataset.k] = el.dataset.v; p.form.n = $('#cx-name').value; renderPage(p); },
  saveCustomEx: () => {
    const p = topPage(), f = p.form; f.n = $('#cx-name').value.trim();
    if (!f.n) return toast('Give the exercise a name');
    const item = p.existing ? { ...clone(store.get('exercises', p.existing.id)), n: f.n, g: f.g, e: f.e, t: f.t } : { id: 'c_' + uid(), n: f.n, g: f.g, e: f.e, t: f.t, p: [f.g.toLowerCase()] };
    store.put('exercises', item); pop(); toast('Exercise saved');
    if (ctxs.pick && !p.existing) { ctxs.pick.pick.push(item.id); renderExList(ctxs.pick); updatePickFoot(); }
    else if (ctxs.tab) renderExList(ctxs.tab);
  },
  customMenu: el => {
    const ex = exById(el.dataset.id);
    menu(ex.n, [
      { label: 'Edit exercise', icon: 'edit', fn: () => { closeSheet(); openCustomEx(store.get('exercises', ex.id)); } },
      { label: 'Delete exercise', icon: 'trash', danger: true, fn: () => confirmSheet('Delete exercise?', 'It stays in past workouts but can’t be added again.', 'Delete', () => { closeSheet(); store.remove('exercises', ex.id); pop(); renderExList(ctxs.tab); }) }
    ]);
  },

  // history
  openWorkout: el => openWorkout(el.dataset.id),
  calMove: el => { const d = new Date(ui.histMonth); d.setMonth(d.getMonth() + +el.dataset.v); ui.histMonth = d.getTime(); renderTab('history'); },
  workoutMenu: el => {
    const w = store.get('workouts', el.dataset.id); if (!w) return;
    menu(w.name, [
      { label: 'Edit workout', icon: 'edit', fn: () => { closeSheet(); openWorkoutEditor({ ...w, items: w.items.map(it => ({ ...it, sets: it.sets.map(s => ({ ...s, done: true })) })) }); } },
      { label: 'Save as routine', icon: 'copy', fn: () => { closeSheet(); A.saveAsRoutine(el); } },
      { label: 'Do it again', icon: 'repeat', fn: () => { closeSheet(); A.repeatWorkout(el); } },
      { label: 'Delete workout', icon: 'trash', danger: true, fn: () => confirmSheet('Delete workout?', 'This can’t be undone.', 'Delete', () => { closeSheet(); store.remove('workouts', w.id); pop(); toast('Workout deleted'); }) }
    ]);
  },
  repeatWorkout: el => {
    const w = store.get('workouts', el.dataset.id); if (!w) return;
    if (topPage()) pop();
    startWorkout({ name: w.name, routineId: w.routineId, items: w.items.map(it => ({ ex: it.ex, rest: it.rest, note: it.note, sets: it.sets.map(s => ({ type: s.type, done: false })) })) });
  },
  saveAsRoutine: el => {
    const w = store.get('workouts', el.dataset.id); if (!w) return;
    const r = { name: w.name, items: w.items.map(it => ({ ex: it.ex, rest: it.rest, note: it.note, sets: it.sets.map(s => ({ w: s.w ?? null, r: s.r ?? null, d: s.d ?? null, km: s.km ?? null, type: s.type })) })) };
    store.put('routines', r); toast('Saved to your routines');
  },
  updateRoutine: el => {
    const w = store.get('workouts', el.dataset.id), r = w && store.get('routines', w.routineId); if (!r) return;
    r.items = w.items.map(it => ({ ex: it.ex, rest: it.rest, note: it.note, sets: it.sets.map(s => ({ w: s.w ?? null, r: s.r ?? null, d: s.d ?? null, km: s.km ?? null, type: s.type })) }));
    store.put('routines', clone(r)); toast(`“${esc(r.name)}” updated`);
  },

  // progress
  progMetric: el => { ui.progMetric = el.dataset.v; renderTab('progress'); },
  bodyRange: el => { ui.bodyRange = +el.dataset.v; renderTab('progress'); },
  logBody: () => logBody(null),
  saveBody: () => {
    const date = $('#bw-date').value || dayKey(Date.now()), kg = toKg($('#bw-kg').value), fat = parseFloat($('#bw-fat').value);
    if (!kg) return toast('Enter your weight');
    const p = topPage();
    if (p && p.editing && p.editing !== 'd' + date) store.remove('body', p.editing);
    store.put('body', { id: 'd' + date, date, kg, fat: isNaN(fat) ? null : fat }); pop(); toast('Weight saved');
  },
  deleteBody: el => { store.remove('body', el.dataset.id); pop(); },
  bodyList: () => push({
    title: 'Body weight',
    right: () => `<button class="iconbtn acc" data-act="logBody">${icon('plus')}</button>`,
    render: () => { const b = store.list('body').sort((a, b) => a.date < b.date ? 1 : -1); return `<div class="card menu flat">${b.map(e => `<button class="mi" data-act="editBody" data-id="${e.id}"><span>${fmtDate(parseDay(e.date), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span><b class="r">${fmtW(e.kg)} ${unit()}${e.fat ? ` · ${num(e.fat)}%` : ''}</b></button>`).join('')}</div>`; }
  }),
  editBody: el => { const e = store.get('body', el.dataset.id); if (!e) return; const p = logBody(e); p.editing = e.id; },

  // profile
  setting: el => {
    const k = el.dataset.k; let v = el.dataset.v; if (k === 'rest') v = +v;
    store.setSettings({ [k]: v });
    if (k === 'theme') applyTheme();
    renderTab('profile');
  },
  showAuth: () => { authState.mode = 'in'; showAuth(); },
  authMode: el => { authState.mode = el.dataset.v; authState.err = ''; authState.info = ''; renderAuth(); },
  authGo: () => authGo(),
  authSkip: () => { lsSet('skipAuth', true); hideAuth(); },
  signOut: () => confirmSheet('Sign out?', 'Your workouts stay on this phone and in your account.', 'Sign out', async () => { closeSheet(); await store.signOut(); toast('Signed out'); }),
  saveFb: () => {
    try { store.setConfig($('#fb-config').value); toast('Saved — restarting…'); setTimeout(() => location.reload(), 700); }
    catch (e) { toast(esc(e.message)); }
  },
  exportData: () => {
    const text = store.exportJSON();
    sheetFns = [async () => { try { await navigator.clipboard.writeText(text); toast('Backup copied — paste it in a note or email to yourself'); } catch { $('#bk').select(); document.execCommand('copy'); toast('Backup copied'); } closeSheet(); }];
    sheet(`<div class="sheet-title">Backup</div><p class="sheet-text">${finished().length} workouts, ${store.list('routines').length} routines. Copy it and keep it somewhere safe.</p>
      <textarea id="bk" class="field mono" rows="6" readonly>${esc(text)}</textarea><button class="btn primary block" data-act="mi" data-k="0">Copy backup</button>`);
  },
  importData: () => promptSheet('Restore from a backup', { multiline: true, placeholder: 'Paste the backup text here', ok: 'Restore' }, v => {
    try { const n = store.importJSON(v); closeSheet(); toast(`Restored ${n} item${n === 1 ? '' : 's'}`); } catch (e) { toast(esc(e.message || 'That backup could not be read.')); }
  })
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const f = A[el.dataset.act]; if (!f) return;
  e.preventDefault();
  try { f(el, e); } catch (err) { console.error(err); toast('Something went wrong: ' + esc(err.message)); }
});
$('#scrim').addEventListener('click', closeSheet);
$('#livebar').addEventListener('click', openLive);

// typing in the editor and search boxes
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.search) { const ctx = ctxs[t.dataset.search]; if (ctx) { ctx.q = t.value; ctx.limit = 60; renderExList(ctx); } return; }
  if (t.dataset.d && drafts[t.dataset.d]) {
    const d = drafts[t.dataset.d];
    if (t.dataset.f === 'name') { d.w.name = t.value; saveDraftSoon(d); return; }
    if (t.dataset.f === 'note') { d.w.note = t.value; return; }
    const it = d.w.items[+t.dataset.i], s = it && it.sets[+t.dataset.s]; if (!s) return;
    const f = t.dataset.f, v = t.value.replace(',', '.');
    if (f === 'w') s.w = toKg(v);
    else if (f === 'r') s.r = v === '' ? null : Math.max(0, parseInt(v, 10) || 0);
    else if (f === 'km') s.km = fromDist(v);
    else if (f === 'd') s.d = parseDurInput(v, exById(it.ex));
    saveDraftSoon(d);
    if (d.key === 'live' && s.done) updateLiveMeta();
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.setting) { store.setSettings({ [t.dataset.setting]: t.value.trim() }); return; }
  if (t.dataset.f === 'd' && t.dataset.d && drafts[t.dataset.d]) { const d = drafts[t.dataset.d], s = d.w.items[+t.dataset.i].sets[+t.dataset.s]; t.value = fieldVal('d', s.d); }
});
// jump to the next box when pressing Enter/Next on the keyboard
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const t = e.target;
  if (t.classList.contains('sin')) { e.preventDefault(); const all = $$('.sin', t.closest('.page-body, #live-body')); const n = all[all.indexOf(t) + 1]; if (n) n.focus(); else t.blur(); }
  else if (t.id === 'au-pw' || (t.id === 'au-email' && authState.mode === 'reset')) authGo();
  else if (t.id === 'prompt-in' && t.tagName === 'INPUT') { const f = sheetFns[0]; if (f) f(); }
});
// select all on focus so typing replaces the number
document.addEventListener('focusin', e => { if (e.target.classList && e.target.classList.contains('sin')) setTimeout(() => { try { e.target.select(); } catch {} }, 0); });

// Android back button
native.onBack(() => {
  if (sheetOpen()) return closeSheet();
  if ($('#auth').classList.contains('in')) { if (store.user || lsGet('skipAuth', false)) hideAuth(); else native.exit(); return; }
  if (ui.pages.length) return pop();
  if (liveOpen()) return minimizeLive();
  if (ui.tab !== 'home') return showTab('home');
  native.exit();
});
native.onResume(() => { renderRestbar(); renderLivebar(); if (ui.tab === 'home') renderTab('home'); });

// =====================================================================
// Start
// =====================================================================
store.onChange(what => {
  if (what === 'settings') applyTheme();
  if (what === 'status' && store.user && $('#auth').classList.contains('in')) hideAuth();
  refreshSoon();
});

async function boot() {
  applyTheme();
  $('#live').innerHTML = `<header class="bar live-bar"><button class="iconbtn" data-act="minimizeLive" aria-label="Minimize">${icon('minimize')}</button><div class="bar-title">Workout</div><div class="bar-right"><button class="btn primary sm" data-act="finishLive">Finish</button></div></header><div id="live-body" class="page-body"></div><div id="restbar"></div>`;
  try { await loadLibrary(); } catch (e) { console.error(e); toast('Could not load the exercise list'); }
  const ready = store.init(); // reads the phone's saved data right away, then connects to Firebase
  renderTabbar(); showTab('home');
  await ready;
  applyTheme();
  if (store.status === 'signedout' && !lsGet('skipAuth', false)) showAuth();
  if (store.active) renderLivebar();
  document.body.classList.add('ready');
}
boot();
