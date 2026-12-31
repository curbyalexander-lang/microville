// Everything that writes to the database.
import {
  Bytes, collection, deleteDoc, doc, getDoc, getDocs, increment, query, runTransaction,
  serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword, deleteUser, sendPasswordResetEmail,
  signInWithEmailAndPassword, updatePassword,
} from 'firebase/auth';
import { auth as mainAuth, db as mainDb, withSecondAuth } from './firebase.js';
import { books, interestDue, move, newAccount, Refusal, settle } from './engine.js';
import { buildDemo } from './demo.js';
import { SETTINGS, STORE } from './plan.js';

let db = mainDb;
let auth = mainAuth;
export const useBackend = (b) => { db = b.db; auth = b.auth; }; // for tests

const at = (...path) => doc(db, ...path);
const col = (...path) => collection(db, ...path);

// ---- Nicknames and codes --------------------------------------------------
export const slugOf = (nickname) => nickname.toLowerCase().replace(/[^a-z0-9]/g, '');
export const cleanCode = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
// Students have no email address here. Firebase wants one, so each nickname
// gets a made-up address that nothing is ever sent to.
export const emailFor = (slug, code, v) =>
  `${slug}.${code.toLowerCase()}.${v}@students.microville-5f51d.firebaseapp.com`;

const pick = (chars, n) => {
  const out = new Uint32Array(n);
  crypto.getRandomValues(out);
  return [...out].map((x) => chars[x % chars.length]).join('');
};
const newCode = () => pick('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 7);
const newPassword = () => `${pick('abcdefghjkmnpqrstuvwxyz', 5)}-${pick('23456789', 4)}`;

export function nicknameProblem(nickname) {
  const n = nickname.trim();
  if (n.length < 2 || n.length > 20) return 'Use 2 to 20 characters for your nickname.';
  if (!/^[A-Za-z0-9 ]+$/.test(n)) return 'Use only letters, numbers and spaces in your nickname.';
  if (slugOf(n).length < 2) return 'Use at least two letters or numbers in your nickname.';
  return '';
}

// ---- Student sign-in ------------------------------------------------------
export async function join(rawCode, rawName, password) {
  const code = cleanCode(rawCode);
  const nickname = rawName.trim().replace(/ +/g, ' ');
  const problem = nicknameProblem(nickname);
  if (problem) throw new Refusal(problem);
  if (password.length < 8) throw new Refusal('Use a password of at least 8 characters.');
  const found = code ? await getDoc(at('codes', code)) : null;
  if (!found?.exists()) throw new Refusal('No class has that code. Check it with your instructor.');
  if (!found.data().open) throw new Refusal('This class is not taking new accounts. Ask your instructor to open joining.');
  const { classId } = found.data();
  const slug = slugOf(nickname);
  const taken = () => new Refusal('Someone in this class already uses that nickname. Pick another, or sign in if it is yours.');

  if ((await getDoc(at('logins', `${code}_${slug}`))).exists()) throw taken();
  let user; let isNew = true;
  try {
    ({ user } = await createUserWithEmailAndPassword(auth, emailFor(slug, code, 0), password));
  } catch (e) {
    if (e.code !== 'auth/email-already-in-use') throw e;
    // A join that was cut off halfway can be finished with the same password.
    try {
      ({ user } = await signInWithEmailAndPassword(auth, emailFor(slug, code, 0), password));
    } catch { throw taken(); }
    isNew = false;
    if ((await getDoc(at('users', user.uid))).exists()) return;
  }
  const batch = writeBatch(db);
  batch.set(at('classes', classId, 'members', user.uid), {
    nickname, slug, code, groupId: null, job: '', joinedAt: serverTimestamp(),
  });
  batch.set(at('classes', classId, 'accounts', user.uid), newAccount());
  batch.set(at('users', user.uid), { classId, memberId: user.uid });
  try {
    await batch.commit();
  } catch (e) {
    if (isNew) await deleteUser(user).catch(() => {});
    throw e;
  }
}

export async function signInStudent(rawCode, nickname, password) {
  const code = cleanCode(rawCode);
  const slug = slugOf(nickname);
  if (!code || !slug) throw new Refusal('Enter your class code and nickname.');
  const login = await getDoc(at('logins', `${code}_${slug}`));
  const v = login.exists() ? login.data().v : 0;
  await signInWithEmailAndPassword(auth, emailFor(slug, code, v), password);
}

export async function changePassword(password) {
  if (password.length < 8) throw new Refusal('Use a password of at least 8 characters.');
  await updatePassword(auth.currentUser, password);
}

// ---- Instructor sign-in ---------------------------------------------------
export const siteHasOwner = async () => (await getDoc(at('config', 'owner'))).exists();

export async function claimSite(email, password) {
  if (password.length < 10) throw new Refusal('Use a password of at least 10 characters. This account controls the whole class.');
  if (await siteHasOwner()) throw new Refusal('This site already has an instructor. Sign in instead.');
  let user;
  try {
    ({ user } = await createUserWithEmailAndPassword(auth, email.trim(), password));
  } catch (e) {
    if (e.code !== 'auth/email-already-in-use') throw e;
    ({ user } = await signInWithEmailAndPassword(auth, email.trim(), password));
  }
  await setDoc(at('config', 'owner'), { uid: user.uid, at: serverTimestamp() });
}
export const signInInstructor = (email, password) => signInWithEmailAndPassword(auth, email.trim(), password);
export const forgotInstructor = (email) => sendPasswordResetEmail(auth, email.trim());

// Gives someone else, such as a TA, their own instructor account.
export async function addInstructor(rawEmail, name) {
  const email = rawEmail.trim().toLowerCase();
  const password = `${newPassword()}-${pick('23456789', 4)}`;
  await withSecondAuth(async (a) => {
    let user;
    try {
      ({ user } = await createUserWithEmailAndPassword(a, email, password));
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') throw new Refusal('That email already has a Microville sign-in. If you removed this person before, use Restore access. Otherwise use a different email.');
      throw e;
    }
    try {
      await setDoc(at('staff', user.uid), { email, name: name.trim(), active: true });
    } catch (e) {
      await deleteUser(user).catch(() => {});
      throw e;
    }
  });
  return password;
}
export const setInstructorActive = (uid, active) => updateDoc(at('staff', uid), { active });

// ---- The teaching outline -------------------------------------------------
// It lives only in the database, because everything in the site's own files
// can be read by anyone.
export const weekId = (n) => `w${String(n).padStart(2, '0')}`;
const DAY = ['date', 'title', 'summary', 'extra', 'teks', 'app', 'body'];
export async function importOutline(text) {
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  const day = (d) => d && DAY.every((k) => typeof d[k] === 'string');
  if (data?.microvilleOutline !== 1 || !Array.isArray(data.weeks) || !Array.isArray(data.notes)
    || !data.weeks.length || !data.weeks.every((w) => Number.isInteger(w.n) && day(w.tue) && day(w.thu))) {
    throw new Refusal('That is not a Microville outline file. Choose microville-outline.json.');
  }
  const batch = writeBatch(db);
  for (const w of data.weeks) batch.set(at('guide', weekId(w.n)), { n: w.n, grade: String(w.grade), tue: w.tue, thu: w.thu });
  batch.set(at('guide', 'notes'), { items: data.notes.map((x) => ({ title: String(x.title), body: String(x.body) })) });
  await batch.commit();
  return data.weeks.length;
}
export const saveGuide = (id, changes) => updateDoc(at('guide', id), changes);

// ---- Student requests -----------------------------------------------------
export function sendRequest(classId, memberId, { type, amount = 1, target = '', price = 0, memo = '' }) {
  return setDoc(doc(col('classes', classId, 'requests')), {
    memberId, type, amount, target, price, memo: memo.trim().slice(0, 80), status: 'pending', createdAt: serverTimestamp(),
  });
}
export const takeBack = (classId, id) => deleteDoc(at('classes', classId, 'requests', id));

export const saveReflection = (classId, memberId, week, text) =>
  setDoc(at('classes', classId, 'reflections', `${memberId}_${week}`), {
    memberId, week, text, updatedAt: serverTimestamp(),
  });

// ---- Newsfeed and Photo Album ---------------------------------------------
// me is a student's id, or 'staff' for an instructor.
export const savePost = (classId, me, { kind, title, body, pinned = false }, old) => {
  const post = { kind, title: title.trim(), body: body.trim(), pinned, editedBy: old ? me : '', updatedAt: serverTimestamp() };
  return old ? updateDoc(at('classes', classId, 'feed', old.id), post)
    : setDoc(doc(col('classes', classId, 'feed')), { ...post, by: me, createdAt: serverTimestamp() });
};
export const deletePost = (classId, id) => deleteDoc(at('classes', classId, 'feed', id));

export function addPhoto(classId, me, { thumb, data }, { caption, week, groupId }) {
  const ref = doc(col('classes', classId, 'photos'));
  const batch = writeBatch(db);
  batch.set(ref, { caption: caption.trim(), week, groupId, by: me, thumb: Bytes.fromUint8Array(thumb), createdAt: serverTimestamp() });
  batch.set(at('classes', classId, 'photoData', ref.id), { data: Bytes.fromUint8Array(data) });
  return batch.commit();
}
export const editPhoto = (classId, id, { caption, week, groupId }) =>
  updateDoc(at('classes', classId, 'photos', id), { caption: caption.trim(), week, groupId });
export function deletePhoto(classId, id) {
  const batch = writeBatch(db);
  batch.delete(at('classes', classId, 'photos', id));
  batch.delete(at('classes', classId, 'photoData', id));
  return batch.commit();
}
export async function fullPhoto(classId, id) {
  const snap = await getDoc(at('classes', classId, 'photoData', id));
  if (!snap.exists()) throw new Refusal('That photo was deleted.');
  return snap.data().data;
}

// ---- Settling -------------------------------------------------------------
const line = (memberId, date, acct, entry) => ({
  memberId, date, at: serverTimestamp(), ...entry, cashAfter: acct.cash, savingsAfter: acct.savings,
});

// Settles one request exactly once, even if two instructor tabs race for it.
export async function settleRequest(classId, id, members) {
  const reqRef = at('classes', classId, 'requests', id);
  return runTransaction(db, async (t) => {
    const reqSnap = await t.get(reqRef);
    if (!reqSnap.exists() || reqSnap.data().status !== 'pending') return 'gone';
    const req = reqSnap.data();
    const clsRef = at('classes', classId);
    const acctRef = at('classes', classId, 'accounts', req.memberId);
    const cls = (await t.get(clsRef)).data();
    const acct = await t.get(acctRef);
    const date = cls.bankDate;
    let group = null; let groupRef; let payee = null; let payeeRef;
    try {
      if (!acct.exists()) throw new Refusal('That account is closed.');
      if (['product', 'buyShares', 'sellShares'].includes(req.type) && req.target) {
        groupRef = at('classes', classId, 'groups', req.target);
        const g = await t.get(groupRef);
        if (g.exists()) group = { id: g.id, ...g.data() };
      }
      if (req.type === 'pay' && members[req.target]) {
        payeeRef = at('classes', classId, 'accounts', req.target);
        const p = await t.get(payeeRef);
        if (p.exists()) payee = { account: p.data(), nickname: members[req.target].nickname };
      }
      const r = settle({
        cls, req, date, account: acct.data(), group, payee, nickname: members[req.memberId]?.nickname || 'A classmate',
      });
      t.set(acctRef, r.account);
      t.set(at('classes', classId, 'ledger', `req_${id}`), line(req.memberId, date, r.account, r.entry));
      if (r.cls) t.update(clsRef, r.cls);
      if (r.group) t.update(groupRef, r.group);
      if (r.biz) t.set(at('classes', classId, 'bizLedger', `req_${id}`), { groupId: group.id, date, at: serverTimestamp(), ...r.biz, cashAfter: r.group.cash });
      if (r.payee) {
        t.set(payeeRef, r.payee.account);
        t.set(at('classes', classId, 'ledger', `rcv_${id}`), line(req.target, date, r.payee.account, r.payee.entry));
      }
      t.update(reqRef, { status: 'done' });
      return 'done';
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      t.update(reqRef, { status: 'refused', reason: e.message });
      return 'refused';
    }
  });
}
export const refuseRequest = (classId, id) =>
  updateDoc(at('classes', classId, 'requests', id), { status: 'refused', reason: 'Your instructor declined this.' });

// Pays each student at most once per date, so running payday again after a
// late arrival only pays the people it missed.
export async function payday(classId, date, settings, rows) {
  const results = await Promise.all(rows.map(({ memberId, pay }) => runTransaction(db, async (t) => {
    const acctRef = at('classes', classId, 'accounts', memberId);
    const payRef = at('classes', classId, 'ledger', `pay_${date}_${memberId}`);
    const intRef = at('classes', classId, 'ledger', `int_${date}_${memberId}`);
    const [a, p, i] = [await t.get(acctRef), await t.get(payRef), await t.get(intRef)];
    if (!a.exists()) return { paid: 0, interest: 0 };
    let acct = a.data();
    const interest = settings.savingsOn && !i.exists() ? interestDue(acct, date, settings.interestPer) : 0;
    const paid = pay > 0 && !p.exists() ? pay : 0;
    if (interest) {
      // Interest lands in savings, and starts earning next time like a deposit.
      acct = move(acct, { savings: interest });
      const had = acct.fresh?.date === date ? acct.fresh.amount : 0;
      acct.fresh = { date, amount: had + interest };
      t.set(intRef, line(memberId, date, acct, { kind: 'Interest', memo: '', cash: 0, savings: interest }));
    }
    if (paid) {
      acct = move(acct, { cash: paid });
      t.set(payRef, line(memberId, date, acct, { kind: 'Pay', memo: '', cash: paid, savings: 0 }));
    }
    if (interest || paid) t.set(acctRef, acct);
    return { paid, interest };
  })));
  return {
    people: results.filter((r) => r.paid).length,
    paid: results.reduce((s, r) => s + r.paid, 0),
    interest: results.reduce((s, r) => s + r.interest, 0),
  };
}

export async function giveStart(classId, date, amount, memberIds) {
  const done = await Promise.all(memberIds.map((m) => runTransaction(db, async (t) => {
    const acctRef = at('classes', classId, 'accounts', m);
    const ref = at('classes', classId, 'ledger', `start_${m}`);
    const [a, l] = [await t.get(acctRef), await t.get(ref)];
    if (!a.exists() || l.exists()) return 0;
    const acct = move(a.data(), { cash: amount });
    t.set(acctRef, acct);
    t.set(ref, line(m, date, acct, { kind: 'Starting credits', memo: '', cash: amount, savings: 0 }));
    return 1;
  })));
  return done.reduce((a, b) => a + b, 0);
}

export function adjust(classId, date, memberId, cash, memo) {
  return runTransaction(db, async (t) => {
    const ref = at('classes', classId, 'accounts', memberId);
    const cur = (await t.get(ref)).data();
    if (cur.cash + cash < 0) throw new Refusal(`They have only ${cur.cash} to spend.`);
    const acct = move(cur, { cash });
    t.set(ref, acct);
    t.set(doc(col('classes', classId, 'ledger')), line(memberId, date, acct, { kind: 'Instructor change', memo, cash, savings: 0 }));
  });
}

// Settles a business's sales day: costs, tax, and payouts to its investors.
export function closeBooks(classId, date, groupId, memberIds) {
  return runTransaction(db, async (t) => {
    const clsRef = at('classes', classId);
    const gRef = at('classes', classId, 'groups', groupId);
    const cls = (await t.get(clsRef)).data();
    const group = (await t.get(gRef)).data();
    if (!group.soldUnits) throw new Refusal('This business has no sales to settle.');
    const accts = await Promise.all(memberIds.map((m) => t.get(at('classes', classId, 'accounts', m))));
    const b = books(group, cls.settings);
    for (const a of accts) {
      const held = a.exists() ? a.data().shares?.[groupId] || 0 : 0;
      if (held && b.perShare) {
        const acct = move(a.data(), { cash: held * b.perShare });
        t.set(a.ref, acct);
        t.set(doc(col('classes', classId, 'ledger')), line(a.id, date, acct, {
          kind: 'Share payout', memo: `${held} × ${b.perShare} from ${group.business}`, cash: held * b.perShare, savings: 0,
        }));
      }
    }
    t.update(gRef, { cash: b.cashAfter, soldUnits: 0, soldFor: 0 });
    if (b.tax) t.update(clsRef, { fund: (cls.fund || 0) + b.tax });
    t.set(doc(col('classes', classId, 'bizLedger')), {
      groupId, date, at: serverTimestamp(), kind: 'Sales day settled',
      memo: `Sales ${b.sales}, costs ${b.costs}, tax ${b.tax}, profit ${b.profit}, paid to investors ${b.paidOut}`,
      cash: b.cashAfter - group.cash, cashAfter: b.cashAfter,
    });
    return b;
  });
}

export const setDelivered = (classId, id, delivered) => updateDoc(at('classes', classId, 'ledger', id), { delivered });

// ---- Running the class ----------------------------------------------------
export async function createClass(name) {
  const code = newCode();
  const ref = doc(col('classes'));
  const batch = writeBatch(db);
  batch.set(ref, {
    name: name.trim(), code, joinOpen: true, settings: SETTINGS, store: STORE, fund: 0, autoApprove: true,
    bankDate: '', bankOpenUntil: Timestamp.fromMillis(0), createdAt: serverTimestamp(),
  });
  batch.set(at('codes', code), { classId: ref.id, open: true, name: name.trim() });
  [1, 2, 3, 4].forEach((n) => batch.set(at('classes', ref.id, 'groups', `g${n}`), {
    name: `Group ${n}`, order: n, business: `Business ${n}`, product: '', price: 5,
    cash: 0, sharePrice: SETTINGS.sharePrice, sharesSold: 0, soldUnits: 0, soldFor: 0,
  }));
  await batch.commit();
  return ref.id;
}
export const updateClass = (classId, changes) => updateDoc(at('classes', classId), changes);
export async function setJoining(cls, open) {
  const batch = writeBatch(db);
  batch.update(at('classes', cls.id), { joinOpen: open });
  batch.update(at('codes', cls.code), { open });
  await batch.commit();
}
export function openBank(classId, date, switches = {}) {
  const end = new Date();
  end.setHours(23, 59, 59, 0);
  return updateClass(classId, { bankDate: date, bankOpenUntil: Timestamp.fromDate(end), ...Object.fromEntries(Object.entries(switches).map(([k, v]) => [`settings.${k}`, v])) });
}
export const closeBank = (classId) => updateClass(classId, { bankOpenUntil: Timestamp.fromMillis(0) });
export const updateMember = (classId, m, changes) => updateDoc(at('classes', classId, 'members', m), changes);
export const updateGroup = (classId, g, changes) => updateDoc(at('classes', classId, 'groups', g), changes);

// Deals everyone without a group into the smallest groups, in random order.
export async function sortIntoGroups(classId, members, groups) {
  const size = Object.fromEntries(groups.map((g) => [g.id, members.filter((m) => m.groupId === g.id).length]));
  const loose = members.filter((m) => !size.hasOwnProperty(m.groupId));
  for (let i = loose.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [loose[i], loose[j]] = [loose[j], loose[i]];
  }
  const batch = writeBatch(db);
  for (const m of loose) {
    const g = groups.reduce((a, b) => (size[b.id] < size[a.id] ? b : a));
    size[g.id] += 1;
    batch.update(at('classes', classId, 'members', m.id), { groupId: g.id });
  }
  await batch.commit();
  return loose.length;
}

// Student passwords can't be looked up or emailed, so a reset makes a fresh
// sign-in for the same bank account and retires the old one.
export async function resetPassword(cls, member) {
  const key = `${member.code}_${member.slug}`;
  const login = await getDoc(at('logins', key));
  let v = login.exists() ? login.data().v : 0;
  const password = newPassword();
  const uid = await withSecondAuth(async (a) => {
    for (let tries = 0; ; tries++) {
      v += 1;
      try {
        return (await createUserWithEmailAndPassword(a, emailFor(member.slug, member.code, v), password)).user.uid;
      } catch (e) {
        if (e.code !== 'auth/email-already-in-use' || tries > 5) throw e;
      }
    }
  });
  const old = await getDocs(query(col('users'), where('memberId', '==', member.id)));
  const batch = writeBatch(db);
  old.forEach((d) => batch.delete(d.ref));
  batch.set(at('users', uid), { classId: cls.id, memberId: member.id });
  batch.set(at('logins', key), { v });
  await batch.commit();
  return password;
}

async function wipe(snapshots) {
  const refs = snapshots.flatMap((s) => s.docs.map((d) => d.ref));
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

export async function removeMember(cls, member) {
  const mine = (name) => getDocs(query(col('classes', cls.id, name), where('memberId', '==', member.id)));
  const links = await getDocs(query(col('users'), where('memberId', '==', member.id)));
  const acct = await getDoc(at('classes', cls.id, 'accounts', member.id));
  const batch = writeBatch(db);
  for (const [g, n] of Object.entries(acct.data()?.shares || {})) {
    if (n) batch.update(at('classes', cls.id, 'groups', g), { sharesSold: increment(-n) });
  }
  links.forEach((d) => batch.delete(d.ref));
  batch.delete(at('classes', cls.id, 'members', member.id));
  batch.delete(at('classes', cls.id, 'accounts', member.id));
  if (!cls.demo) batch.delete(at('logins', `${member.code}_${member.slug}`));
  await batch.commit();
  await wipe(await Promise.all([mine('ledger'), mine('requests'), mine('reflections')]));
}

export async function deleteClass(cls) {
  const members = await getDocs(col('classes', cls.id, 'members'));
  // Delete the pictures by id, rather than downloading them all to do it.
  const photos = await getDocs(col('classes', cls.id, 'photos'));
  for (const p of photos.docs) await deletePhoto(cls.id, p.id);
  if (!cls.demo) await setJoining(cls, false);
  await wipe([
    await getDocs(query(col('users'), where('classId', '==', cls.id))),
    ...await Promise.all(['ledger', 'bizLedger', 'requests', 'reflections', 'accounts', 'groups', 'feed'].map((n) => getDocs(col('classes', cls.id, n)))),
    members,
  ]);
  const batch = writeBatch(db);
  if (!cls.demo) {
    members.forEach((m) => batch.delete(at('logins', `${m.data().code}_${m.data().slug}`)));
    batch.delete(at('codes', cls.code));
  }
  batch.delete(at('classes', cls.id));
  await batch.commit();
}

// ---- Demo class -----------------------------------------------------------
// One shared practice class with a fixed id and no class code, so no student
// can ever join it or see it.
export const DEMO = 'demo';
export async function startDemo(week, old) {
  if (old) await deleteClass(old);
  else if ((await getDoc(at('classes', DEMO))).exists()) return DEMO;
  const d = buildDemo(week);
  const noon = (date, i) => Timestamp.fromMillis(new Date(`${date}T12:00:00`).getTime() + i * 1000);
  // The class comes first: the rules look it up before accepting demo journals.
  await setDoc(at('classes', DEMO), { ...d.cls, bankOpenUntil: Timestamp.fromMillis(0), createdAt: serverTimestamp() });
  const writes = [
    ...d.groups.map(({ id, ...g }) => [at('classes', DEMO, 'groups', id), g]),
    ...d.members.map(({ id, ...m }) => [at('classes', DEMO, 'members', id), { ...m, joinedAt: serverTimestamp() }]),
    ...Object.entries(d.accounts).map(([id, a]) => [at('classes', DEMO, 'accounts', id), a]),
    ...d.ledger.map((l, i) => [doc(col('classes', DEMO, 'ledger'), l.key || `h${i}`), { ...l.row, at: noon(l.row.date, i) }]),
    ...d.bizLedger.map((l, i) => [at('classes', DEMO, 'bizLedger', `h${i}`), { ...l, at: noon(l.date, i) }]),
    ...d.feed.map(({ date, ...f }, i) => [at('classes', DEMO, 'feed', `n${i}`), { ...f, createdAt: noon(date, i), updatedAt: serverTimestamp() }]),
    ...d.reflections.map((r) => [at('classes', DEMO, 'reflections', `${r.memberId}_${r.week}`), { ...r, updatedAt: serverTimestamp() }]),
  ];
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    writes.slice(i, i + 400).forEach(([ref, data]) => batch.set(ref, data));
    await batch.commit();
  }
  return DEMO;
}

export async function fetchAll(classId, names) {
  const snaps = await Promise.all(names.map((n) => getDocs(col('classes', classId, n))));
  return Object.fromEntries(names.map((n, i) => [n, snaps[i].docs.map((d) => ({ id: d.id, ...d.data() }))]));
}

// Turns any failure into a sentence a student or instructor can act on.
export function explain(e) {
  if (e instanceof Refusal) return e.message;
  const known = {
    'auth/invalid-credential': 'That sign-in did not match. Check each part and try again.',
    'auth/wrong-password': 'That sign-in did not match. Check each part and try again.',
    'auth/user-not-found': 'That sign-in did not match. Check each part and try again.',
    'auth/invalid-email': 'That does not look like an email address.',
    'auth/weak-password': 'Choose a longer password.',
    'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.',
    'auth/requires-recent-login': 'For safety, sign out, sign back in, then change your password.',
    'auth/operation-not-allowed': 'Email/Password sign-in is not turned on in Firebase yet.',
    'auth/configuration-not-found': 'Email/Password sign-in is not turned on in Firebase yet.',
    'permission-denied': 'The bank did not allow that. It may have just closed, or the page may be out of date. Reload and try again.',
    unavailable: 'No connection to the bank. Check your internet and try again.',
  };
  console.error(e);
  return known[e?.code] || 'Something went wrong. Try again, and reload the page if it keeps happening.';
}
