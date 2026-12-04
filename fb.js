// 衛教遊戲闖關｜Firebase 連線（課程網站與老師後台共用）
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, addDoc, collection, query, where, onSnapshot, serverTimestamp, getDocs, writeBatch } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export const ADMIN_EMAIL = 'chia.yi5376@gmail.com';
export const CATS = ['最佳照護應用', '最好玩', '最有創意'];
const KEYS = ['care', 'fun', 'idea'];
const catOf = k => CATS[KEYS.indexOf(k)];

const app = initializeApp({
  apiKey: 'AIzaSyC1YrUddL55P-mhipmwB7hBnf0i-xtb7FU',
  authDomain: 'classgo-c6dc1.firebaseapp.com',
  projectId: 'classgo-c6dc1',
  storageBucket: 'classgo-c6dc1.firebasestorage.app',
  messagingSenderId: '326644546072',
  appId: '1:326644546072:web:250633d8cf347e5d07216d'
});
const auth = getAuth(app);
const db = getFirestore(app);

const firstUser = new Promise(r => { const off = onAuthStateChanged(auth, u => { off(); r(u); }); });
const ms = t => (t && t.toMillis ? t.toMillis() : Date.now());
const hm = t => { const d = new Date(ms(t)); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const full = t => t && t.toDate ? t.toDate().toLocaleString('zh-TW', { hour12: false }) : '';
const hash = s => { let h = 5381; for (const c of String(s)) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };

/* ---------- 學生 ---------- */
let uidP = null;
export function ready() {
  if (!uidP) uidP = (async () => {
    const u = await firstUser;
    if (u) return u.uid;
    return (await signInAnonymously(auth)).user.uid;
  })();
  return uidP;
}

export function watchOpen(cb) {
  return onSnapshot(doc(db, 'config', 'site'), s => cb(!!(s.exists() && s.data().open)), () => cb(false));
}

const PMAP = { feats: 'l1', note: 'l1note', quiz: 'l2', plan: 'l3', script: 'l4', fix: 'l5' };
export function watchAwards(cb) {
  return onSnapshot(doc(db, 'config', 'awards'), s => cb(s.exists() ? s.data() : null), () => cb(null));
}

export async function progress(level, data, nick) {
  const uid = await ready();
  const o = { nick: String(nick).slice(0, 30), updatedAt: serverTimestamp() };
  if (level === 0) o.loginAt = serverTimestamp(); else o.level = level;
  Object.entries(data || {}).forEach(([k, v]) => { if (PMAP[k]) o[PMAP[k]] = String(v || '').slice(0, 20000); });
  await setDoc(doc(db, 'students', uid), o, { merge: true });
}

export async function rename(nick) {
  const uid = await ready();
  nick = String(nick).slice(0, 30);
  await setDoc(doc(db, 'students', uid), { nick, updatedAt: serverTimestamp() }, { merge: true });
  const mine = await getDocs(query(collection(db, 'works'), where('uid', '==', uid)));
  await Promise.all(mine.docs.map(d => updateDoc(d.ref, { nick })));
}

export async function submit(title, pub, html, nick) {
  const uid = await ready();
  if (html.length > 900000) throw new Error('檔案太大（超過 900 KB），請 AI 精簡後再送');
  const id = uid + '_' + hash(title);
  const ref = doc(db, 'works', id);
  const old = await getDoc(ref);
  await setDoc(doc(db, 'html', id), { uid, html });
  if (old.exists()) {
    await setDoc(ref, { nick: String(nick).slice(0, 30), title: String(title).slice(0, 60), pub: !!pub, version: (old.data().version || 1) + 1, at: serverTimestamp() }, { merge: true });
    return true;
  }
  await setDoc(ref, { uid, nick: String(nick).slice(0, 30), title: String(title).slice(0, 60), pub: !!pub, hidden: false, version: 1, at: serverTimestamp() });
  return false;
}

export function watchWall(cb, onErr) {
  let W = [], C = [];
  const emit = () => cb(W.map(w => ({ id: w.id, sid: w.uid, nick: w.nick, title: w.title, version: w.version, comments: C.filter(c => c.workId === w.id).map(c => ({ n: c.nick, t: c.text, d: hm(c.at) })) })));
  const a = onSnapshot(query(collection(db, 'works'), where('pub', '==', true), where('hidden', '==', false)), s => {
    W = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => ms(y.at) - ms(x.at)); emit();
  }, onErr);
  const b = onSnapshot(query(collection(db, 'comments'), where('hidden', '==', false)), s => {
    C = s.docs.map(d => d.data()).sort((x, y) => ms(x.at) - ms(y.at)); emit();
  }, onErr);
  return () => { a(); b(); };
}

export async function watchMyVotes(cb) {
  const uid = await ready();
  return onSnapshot(query(collection(db, 'votes'), where('voter', '==', uid)), s => {
    const m = {}; s.docs.forEach(d => { const v = d.data(); if (catOf(v.k)) m[catOf(v.k)] = v.workId; }); cb(m);
  }, () => {});
}

export async function watchMyWorks(cb) {
  const uid = await ready();
  return onSnapshot(query(collection(db, 'works'), where('uid', '==', uid)), s => {
    cb(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => ms(y.at) - ms(x.at)));
  }, () => {});
}
export async function setPub(id, pub) { await ready(); await updateDoc(doc(db, 'works', id), { pub: !!pub }); }

export async function getHtml(id, noAuth) {
  if (!noAuth) await ready();
  const s = await getDoc(doc(db, 'html', id));
  if (!s.exists()) throw new Error('找不到作品');
  return s.data().html;
}

export async function comment(workId, text, nick) {
  const uid = await ready();
  await addDoc(collection(db, 'comments'), { uid, nick: String(nick).slice(0, 30), workId, text: String(text).slice(0, 300), hidden: false, at: serverTimestamp() });
}

export async function vote(workId, cat) {
  const uid = await ready();
  const k = KEYS[CATS.indexOf(cat)];
  if (!k) throw new Error('沒有這個獎項');
  await setDoc(doc(db, 'votes', uid + '_' + k), { voter: uid, k, workId, at: serverTimestamp() });
}

/* ---------- 老師後台 ---------- */
export function onAdmin(cb) { return onAuthStateChanged(auth, u => cb(u && !u.isAnonymous ? u : null)); }
export const adminSignIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const adminSignOut = () => signOut(auth);

export function adminWatch(cb, onErr) {
  const D = { open: false, students: [], works: [], comments: [], votes: [] };
  const emit = () => cb(D);
  const list = (name, k, map) => onSnapshot(collection(db, name), s => { D[k] = s.docs.map(d => map(d.id, d.data())); emit(); }, onErr);
  const offs = [
    onSnapshot(doc(db, 'config', 'site'), s => { D.open = !!(s.exists() && s.data().open); emit(); }, onErr),
    list('students', 'students', (id, v) => ({ sid: id, nick: v.nick || '', level: v.level || 0, l1: v.l1 || '', l1note: v.l1note || '', l2: v.l2 || '', l3: v.l3 || '', l4: v.l4 || '', l5: v.l5 || '', login: full(v.loginAt), upd: full(v.updatedAt), updMs: ms(v.updatedAt) })),
    list('works', 'works', (id, v) => ({ id, sid: v.uid, nick: v.nick, title: v.title, pub: !!v.pub, hidden: !!v.hidden, version: v.version || 1, time: full(v.at), atMs: ms(v.at) })),
    list('comments', 'comments', (id, v) => ({ id, sid: v.uid, nick: v.nick, workId: v.workId, text: v.text, hidden: !!v.hidden, time: full(v.at), atMs: ms(v.at) })),
    list('votes', 'votes', (id, v) => ({ voter: v.voter, cat: catOf(v.k), workId: v.workId }))
  ];
  return () => offs.forEach(f => f());
}
export function adminWatchAwards(cb) { return onSnapshot(doc(db, 'config', 'awards'), s => cb(s.exists() ? s.data() : null), () => cb(null)); }
export const adminSetAwards = (shown, list) => setDoc(doc(db, 'config', 'awards'), { shown: !!shown, list: list || [], at: serverTimestamp() });
export const adminSetOpen = open => setDoc(doc(db, 'config', 'site'), { open: !!open });
export const adminHide = (type, id, hidden) => updateDoc(doc(db, type === 'work' ? 'works' : 'comments', id), { hidden: !!hidden });
export async function adminHtml(id) { const s = await getDoc(doc(db, 'html', id)); return s.exists() ? s.data().html : ''; }

export async function adminClearAll(onStep) {
  const counts = {};
  for (const name of ['votes', 'comments', 'html', 'works', 'students']) {
    const snap = await getDocs(collection(db, name));
    counts[name] = snap.size;
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach(d => b.delete(d.ref));
      await b.commit();
    }
    if (onStep) onStep(name, snap.size);
  }
  await setDoc(doc(db, 'config', 'awards'), { shown: false, list: [], at: serverTimestamp() });
  return counts;
}
