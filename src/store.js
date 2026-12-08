// Data layer: everything is saved on the phone first (works offline),
// and copied to Firebase (Firestore) when you are signed in, so it follows you to any phone.
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  signOut, updateProfile
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentSingleTabManager,
  doc, collection, setDoc, onSnapshot
} from 'firebase/firestore';
import { FIREBASE_CONFIG } from './firebase-config.js';

export const COLS = ['workouts', 'routines', 'exercises', 'body'];
const P = 'wk_';
const ls = {
  get(k, d) { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { console.error(e); } },
  del(k) { try { localStorage.removeItem(P + k); } catch {} }
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clean = o => JSON.parse(JSON.stringify(o));

const DEFAULT_SETTINGS = { unit: 'lb', theme: 'system', rest: 90, name: '', restSound: true, u: 0 };

const AUTH_ERRORS = {
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/missing-password': 'Type your password.',
  'auth/weak-password': 'Use at least 6 characters for the password.',
  'auth/email-already-in-use': 'There is already an account with this email. Sign in instead.',
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with this email. Create one first.',
  'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
  'auth/network-request-failed': 'No internet connection.',
  'auth/operation-not-allowed': 'Email sign-in is not turned on in Firebase yet (Authentication → Sign-in method → Email/Password).'
};
export const authMessage = e => AUTH_ERRORS[e && e.code] || (e && e.message) || String(e);

export const store = {
  data: { workouts: [], routines: [], exercises: [], body: [] },
  settings: { ...DEFAULT_SETTINGS },
  active: null,          // the workout in progress
  user: null,            // { uid, email, name }
  status: 'nocfg',       // nocfg | signedout | connecting | synced | offline | error
  error: '',
  _app: null, _auth: null, _db: null, _unsubs: [], _listeners: [],

  onChange(fn) { this._listeners.push(fn); },
  _emit(what) { this._listeners.forEach(f => { try { f(what); } catch (e) { console.error(e); } }); },

  // ---------- Firebase config ----------
  config() {
    const c = ls.get('fbconfig', null) || FIREBASE_CONFIG;
    return c && c.apiKey && c.projectId ? c : null;
  },
  setConfig(text) {
    let c;
    try {
      // Accepts raw JSON or the "const firebaseConfig = {...}" snippet from the Firebase console.
      const m = String(text).match(/\{[\s\S]*\}/);
      c = Function('"use strict";return (' + m[0] + ')')();
    } catch { throw new Error('That doesn’t look like a Firebase config.'); }
    if (!c || !c.apiKey || !c.projectId) throw new Error('The config needs apiKey and projectId.');
    ls.set('fbconfig', c);
  },

  // ---------- start ----------
  async init() {
    COLS.forEach(c => { this.data[c] = ls.get(c, []); });
    this.settings = { ...DEFAULT_SETTINGS, ...ls.get('settings', {}) };
    this.active = ls.get('active', null);
    const cfg = this.config();
    if (!cfg) { this.status = 'nocfg'; this._emit('status'); return; }
    try {
      this._app = initializeApp(cfg);
      this._auth = initializeAuth(this._app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
      this._db = initializeFirestore(this._app, {
        localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }),
        experimentalAutoDetectLongPolling: true
      });
      this.status = 'connecting'; this._emit('status');
      await new Promise(res => {
        let first = true;
        onAuthStateChanged(this._auth, u => {
          if (u) this._signedIn(u); else this._signedOut();
          if (first) { first = false; res(); }
        });
      });
    } catch (e) {
      console.error(e); this.status = 'error'; this.error = e.message || String(e); this._emit('status');
    }
  },

  get cloudReady() { return !!this._auth; },

  _signedIn(u) {
    this.user = { uid: u.uid, email: u.email, name: u.displayName || '' };
    const owner = ls.get('owner', null);
    if (owner && owner !== u.uid) {
      // Another account used this phone before: don't mix its data into this account.
      COLS.forEach(c => { this.data[c] = []; ls.set(c, []); });
      this.settings = { ...DEFAULT_SETTINGS }; ls.set('settings', this.settings);
    }
    ls.set('owner', u.uid);
    if (!this.settings.name && this.user.name) this.setSettings({ name: this.user.name.split(' ')[0] });
    this._startSync();
  },
  _signedOut() {
    this._stopSync();
    this.user = null; this.status = 'signedout'; this._emit('status');
  },

  async signIn(email, pw) {
    try { await signInWithEmailAndPassword(this._auth, email.trim(), pw); }
    catch (e) { throw new Error(authMessage(e)); }
  },
  async signUp(email, pw, name) {
    try {
      const cred = await createUserWithEmailAndPassword(this._auth, email.trim(), pw);
      if (name) {
        await updateProfile(cred.user, { displayName: name.trim() });
        this.user = { ...this.user, name: name.trim() };
        this.setSettings({ name: name.trim().split(' ')[0] });
      }
    } catch (e) { throw new Error(authMessage(e)); }
  },
  async resetPassword(email) {
    try { await sendPasswordResetEmail(this._auth, email.trim()); }
    catch (e) { throw new Error(authMessage(e)); }
  },
  async signOut() { if (this._auth) await signOut(this._auth); },

  // ---------- sync ----------
  _stopSync() { this._unsubs.forEach(u => { try { u(); } catch {} }); this._unsubs = []; },
  _startSync() {
    this._stopSync();
    const id = this.user.uid, db = this._db;
    this.status = 'connecting'; this._emit('status');
    let serverSeen = 0;
    const markServer = () => { serverSeen++; if (serverSeen >= COLS.length + 1) { this.status = 'synced'; this._emit('status'); } };

    COLS.forEach(col => {
      let reconciled = false;
      const ref = collection(db, 'users', id, col);
      this._unsubs.push(onSnapshot(ref, { includeMetadataChanges: true }, snap => {
        let changed = false;
        const remote = new Map();
        snap.docs.forEach(d => remote.set(d.id, d.data()));
        for (const [rid, r] of remote) {
          const i = this.data[col].findIndex(x => x.id === rid);
          const l = i >= 0 ? this.data[col][i] : null;
          if (!l) { this.data[col].push({ ...r, id: rid }); changed = true; }
          else if ((r.u || 0) > (l.u || 0)) { this.data[col][i] = { ...r, id: rid }; changed = true; }
        }
        if (!snap.metadata.fromCache && !reconciled) {
          reconciled = true;
          // Upload anything saved on this phone that the account doesn't have yet (or has an older copy of).
          this.data[col].forEach(l => {
            const r = remote.get(l.id);
            if (!r || (l.u || 0) > (r.u || 0)) this._push(col, l);
          });
          markServer();
        }
        if (changed) { ls.set(col, this.data[col]); this._emit(col); }
      }, e => { console.error(e); this.status = 'error'; this.error = e.message; this._emit('status'); }));
    });

    let settingsReconciled = false;
    this._unsubs.push(onSnapshot(doc(db, 'users', id), { includeMetadataChanges: true }, s => {
      const d = s.data() || {};
      if (d.settings && (d.settings.u || 0) > (this.settings.u || 0)) {
        this.settings = { ...DEFAULT_SETTINGS, ...d.settings }; ls.set('settings', this.settings); this._emit('settings');
      }
      if (!s.metadata.fromCache && !settingsReconciled) {
        settingsReconciled = true;
        if (!d.settings || (this.settings.u || 0) > (d.settings.u || 0)) this._pushSettings();
        markServer();
      }
    }, e => { console.error(e); }));

    const net = () => { if (this.status === 'synced' || this.status === 'offline') { this.status = navigator.onLine ? 'synced' : 'offline'; this._emit('status'); } };
    window.addEventListener('online', net); window.addEventListener('offline', net);
    this._unsubs.push(() => { window.removeEventListener('online', net); window.removeEventListener('offline', net); });
  },
  _push(col, item) {
    if (!this._db || !this.user) return;
    setDoc(doc(this._db, 'users', this.user.uid, col, item.id), clean(item)).catch(e => console.error('push', col, e));
  },
  _pushSettings() {
    if (!this._db || !this.user) return;
    setDoc(doc(this._db, 'users', this.user.uid), { settings: clean(this.settings), email: this.user.email || '', name: this.user.name || '' }, { merge: true })
      .catch(e => console.error('settings', e));
  },

  // ---------- reads ----------
  list(col) { return this.data[col].filter(x => !x.del); },
  get(col, id) { const x = this.data[col].find(x => x.id === id); return x && !x.del ? x : null; },

  // ---------- writes ----------
  put(col, item) {
    if (!item.id) item.id = uid();
    item.u = Date.now();
    delete item.del;
    const i = this.data[col].findIndex(x => x.id === item.id);
    if (i >= 0) this.data[col][i] = item; else this.data[col].push(item);
    ls.set(col, this.data[col]);
    this._push(col, item);
    this._emit(col);
    return item;
  },
  remove(col, id) {
    const t = { id, del: true, u: Date.now() };
    const i = this.data[col].findIndex(x => x.id === id);
    if (i >= 0) this.data[col][i] = t; else this.data[col].push(t);
    ls.set(col, this.data[col]);
    this._push(col, t);
    this._emit(col);
  },
  setSettings(patch) {
    this.settings = { ...this.settings, ...patch, u: Date.now() };
    ls.set('settings', this.settings);
    this._pushSettings();
    this._emit('settings');
  },
  saveActive() { ls.set('active', this.active); },
  clearActive() { this.active = null; ls.del('active'); },

  // ---------- backup ----------
  exportJSON() {
    return JSON.stringify({ app: 'workout', version: 1, exported: new Date().toISOString(), settings: this.settings,
      ...Object.fromEntries(COLS.map(c => [c, this.list(c)])) }, null, 1);
  },
  importJSON(text) {
    const d = JSON.parse(text);
    if (!d || d.app !== 'workout') throw new Error('That is not a Workout backup file.');
    let n = 0;
    COLS.forEach(c => (d[c] || []).forEach(item => {
      const cur = this.data[c].find(x => x.id === item.id);
      if (!cur || (item.u || 0) > (cur.u || 0)) { this.put(c, { ...item }); n++; }
    }));
    return n;
  }
};
