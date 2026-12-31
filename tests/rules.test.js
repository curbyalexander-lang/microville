// Runs the real app code and hostile direct writes against the real rules.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch, Timestamp } from 'firebase/firestore';
import { config, connectAuth } from '../web/src/lib/firebase.js';
import * as bank from '../web/src/lib/bank.js';
import { newAccount } from '../web/src/lib/engine.js';

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'run through the emulator');
const person = (name) => {
  const app = initializeApp(config, name);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const p = { db, auth: connectAuth(app) };
  p.do = (fn) => { bank.useBackend(p); return fn(); };
  return p;
};
const denied = (p) => assert.rejects(p, (e) => e.code === 'permission-denied', 'should have been denied');
const teacher = person('teacher'); const ann = person('ann'); const bo = person('bo'); const stranger = person('stranger');
let c; let code; let A; let B; let cls;
const at = (p, ...path) => doc(p.db, 'classes', c, ...path);
const members = async () => Object.fromEntries((await getDocs(collection(teacher.db, 'classes', c, 'members'))).docs.map((d) => [d.id, d.data()]));
const settleAll = async () => {
  const s = await getDocs(query(collection(teacher.db, 'classes', c, 'requests'), where('status', '==', 'pending')));
  const m = await members(); const out = [];
  for (const d of s.docs) out.push(await teacher.do(() => bank.settleRequest(c, d.id, m)));
  return out;
};
const acct = async (id) => (await getDoc(at(teacher, 'accounts', id))).data();

before(async () => {
  assert.equal(await teacher.do(() => bank.siteHasOwner()), false);
  await teacher.do(() => bank.claimSite('teacher@example.com', 'a-long-password'));
  c = await teacher.do(() => bank.createClass('Practice'));
  cls = { id: c, ...(await getDoc(doc(teacher.db, 'classes', c))).data() };
  code = cls.code;
  await ann.do(() => bank.join(code.toLowerCase(), 'Fern 7', 'password-a'));
  await bo.do(() => bank.join(code, 'Moss', 'password-b'));
  A = ann.auth.currentUser.uid; B = bo.auth.currentUser.uid;
  await createUserWithEmailAndPassword(stranger.auth, 'someone@example.com', 'password-s');
});

test('only the first instructor can own the site', async () => {
  await denied(setDoc(doc(stranger.db, 'config', 'owner'), { uid: stranger.auth.currentUser.uid, at: serverTimestamp() }));
  await denied(setDoc(doc(ann.db, 'config', 'owner'), { uid: A, at: serverTimestamp() }));
});

test('strangers see nothing', async () => {
  for (const path of [[], ['members', A], ['accounts', A], ['groups', 'g1']]) await denied(getDoc(at(stranger, ...path)));
  await denied(getDocs(collection(stranger.db, 'classes')));
  await denied(getDocs(collection(stranger.db, 'codes')));
  await denied(getDocs(collection(stranger.db, 'users')));
  await denied(getDocs(collectionGroup(stranger.db, 'reflections')));
});

test('joining: bad codes, taken nicknames, closed classes and forged accounts fail', async () => {
  await assert.rejects(stranger.do(() => bank.join('NOPE', 'Ivy', 'password-x')), /No class has that code/);
  await assert.rejects(stranger.do(() => bank.join(code, 'fern7', 'password-x')), /already uses that nickname/);
  const S = stranger.auth.currentUser.uid;
  const forged = (acc, member = {}) => {
    const b = writeBatch(stranger.db);
    b.set(at(stranger, 'members', S), { nickname: 'Ivy', slug: 'ivy', code, groupId: null, job: '', joinedAt: serverTimestamp(), ...member });
    b.set(at(stranger, 'accounts', S), acc);
    b.set(doc(stranger.db, 'users', S), { classId: c, memberId: S });
    return b.commit();
  };
  await denied(forged(newAccount())); // the sign-in was not made for this nickname
  await denied(setDoc(doc(stranger.db, 'users', S), { classId: c, memberId: S }));
  await denied(setDoc(doc(stranger.db, 'users', S), { classId: c, memberId: A }));
  const ivy = person('ivy');
  const u = (await createUserWithEmailAndPassword(ivy.auth, bank.emailFor('ivy', code, 0), 'password-i')).user.uid;
  const b = writeBatch(ivy.db);
  b.set(at(ivy, 'members', u), { nickname: 'Ivy', slug: 'ivy', code, groupId: null, job: '', joinedAt: serverTimestamp() });
  b.set(at(ivy, 'accounts', u), { ...newAccount(), cash: 500 });
  b.set(doc(ivy.db, 'users', u), { classId: c, memberId: u });
  await denied(b.commit());
  await teacher.do(() => bank.setJoining(cls, false));
  await assert.rejects(ivy.do(() => bank.join(code, 'Ivy', 'password-i')), /not taking new accounts/);
  await teacher.do(() => bank.setJoining(cls, true));
  await ivy.do(() => bank.join(code, 'Ivy', 'password-i')); // finishes a join that was cut off
  assert.equal((await getDoc(at(ivy, 'accounts', u))).data().cash, 0);
});

test('students cannot touch credits, history, groups, jobs or settings', async () => {
  await denied(updateDoc(at(ann, 'accounts', A), { cash: 999 }));
  await denied(deleteDoc(at(ann, 'accounts', A)));
  await denied(setDoc(at(ann, 'ledger', 'x'), { memberId: A, cash: 5 }));
  await denied(updateDoc(at(ann, 'members', A), { groupId: 'g1' }));
  await denied(updateDoc(doc(ann.db, 'classes', c), { fund: 5 }));
  await denied(updateDoc(doc(ann.db, 'users', A), { memberId: B }));
  await denied(setDoc(doc(ann.db, 'logins', `${code}_moss`), { v: 9 }));
});

test('students cannot read each other’s money, history or writing', async () => {
  await denied(getDoc(at(ann, 'accounts', B)));
  await denied(getDocs(collection(ann.db, 'classes', c, 'accounts')));
  await denied(getDocs(collection(ann.db, 'classes', c, 'ledger')));
  await denied(getDocs(query(collection(ann.db, 'classes', c, 'reflections'), where('memberId', '==', B))));
  assert.equal((await getDocs(query(collection(ann.db, 'classes', c, 'ledger'), where('memberId', '==', A)))).size, 0);
});

test('requests need an open bank, and only for yourself', async () => {
  await denied(ann.do(() => bank.sendRequest(c, A, { type: 'donate', amount: 1 })));
  await teacher.do(() => bank.openBank(c, '2027-02-16'));
  await denied(ann.do(() => bank.sendRequest(c, B, { type: 'donate', amount: 1 })));
  await denied(ann.do(() => bank.sendRequest(c, A, { type: 'donate', amount: -5 })));
  await denied(ann.do(() => bank.sendRequest(c, A, { type: 'mint', amount: 5 })));
  await denied(setDoc(at(ann, 'requests', 'x'), { memberId: A, type: 'donate', amount: 1, target: '', price: 0, memo: '', status: 'done', createdAt: serverTimestamp() }));
  await denied(setDoc(at(ann, 'requests', 'x'), { memberId: A, type: 'donate', amount: 1, target: '', price: 0, memo: '', status: 'pending', createdAt: Timestamp.fromMillis(1) }));
});

test('a bank day: start, pay once, save, interest next week, transfers, races', async () => {
  assert.equal(await teacher.do(() => bank.giveStart(c, '2027-02-16', 10, [A, B])), 2);
  assert.equal(await teacher.do(() => bank.giveStart(c, '2027-02-16', 10, [A, B])), 0);
  for (const k of ['savingsOn', 'marketOn', 'businessOn', 'sharesOn', 'storeOn']) await teacher.do(() => bank.updateClass(c, { [`settings.${k}`]: true }));
  const settings = { savingsOn: true, interestPer: 10 };
  const rows = [{ memberId: A, pay: 10 }, { memberId: B, pay: 0 }];
  // Two tabs pressing payday together still pay once.
  await teacher.do(() => Promise.all([bank.payday(c, '2027-02-16', settings, rows), bank.payday(c, '2027-02-16', settings, rows)]));
  assert.equal((await acct(A)).cash, 20);
  assert.equal((await acct(B)).cash, 10);
  await ann.do(() => bank.sendRequest(c, A, { type: 'deposit', amount: 12 }));
  const id = (await getDocs(query(collection(teacher.db, 'classes', c, 'requests'), where('status', '==', 'pending')))).docs[0].id;
  const m = await members();
  const both = await teacher.do(() => Promise.all([bank.settleRequest(c, id, m), bank.settleRequest(c, id, m)]));
  assert.deepEqual(both.sort(), ['done', 'gone']);
  assert.equal((await teacher.do(() => bank.payday(c, '2027-02-16', settings, rows))).interest, 0);
  await teacher.do(() => bank.openBank(c, '2027-02-23'));
  assert.equal((await teacher.do(() => bank.payday(c, '2027-02-23', settings, rows))).interest, 1);
  assert.equal((await teacher.do(() => bank.payday(c, '2027-02-23', settings, rows))).interest, 0);
  await ann.do(() => bank.sendRequest(c, A, { type: 'pay', amount: 3, target: B, memo: 'sketch' }));
  await bo.do(() => bank.sendRequest(c, B, { type: 'deposit', amount: 900 }));
  assert.deepEqual((await settleAll()).sort(), ['done', 'refused']);
  assert.deepEqual([(await acct(A)).cash, (await acct(A)).savings, (await acct(B)).cash], [15, 13, 13]);
});

test('groups run only their own business; shares pay out', async () => {
  const people = Object.entries(await members()).map(([id, m]) => ({ id, ...m }));
  const groups = (await getDocs(collection(teacher.db, 'classes', c, 'groups'))).docs.map((d) => ({ id: d.id, ...d.data() }));
  assert.equal(await teacher.do(() => bank.sortIntoGroups(c, people, groups)), 3);
  await teacher.do(() => bank.updateMember(c, A, { groupId: 'g1' }));
  await ann.do(() => bank.updateGroup(c, 'g1', { product: 'Bookmarks', price: 6 }));
  await denied(ann.do(() => bank.updateGroup(c, 'g2', { price: 1 })));
  await denied(ann.do(() => bank.updateGroup(c, 'g1', { cash: 100 })));
  await denied(ann.do(() => bank.updateGroup(c, 'g1', { sharePrice: 100 })));
  await bo.do(() => bank.sendRequest(c, B, { type: 'buyShares', amount: 1, target: 'g1', price: 5 }));
  await settleAll();
  await ann.do(() => bank.sendRequest(c, A, { type: 'product', amount: 2, target: 'g1', price: 6 }));
  await settleAll();
  const b = await teacher.do(() => bank.closeBooks(c, '2027-02-23', 'g1', [A, B]));
  assert.deepEqual([b.profit, b.paidOut, b.cashAfter], [8, 4, 9]);
  assert.equal((await acct(B)).cash, 12);
  await assert.rejects(teacher.do(() => bank.closeBooks(c, '2027-02-23', 'g1', [A, B])), /no sales/);
});

test('journals work any day and belong to their writer', async () => {
  await teacher.do(() => bank.closeBank(c));
  await ann.do(() => bank.saveReflection(c, A, 1, 'People have jobs because…'));
  await denied(ann.do(() => bank.saveReflection(c, B, 1, 'forged')));
  await denied(ann.do(() => bank.saveReflection(c, A, 99, 'no such week')));
  await denied(getDoc(at(bo, 'reflections', `${A}_1`)));
  await denied(ann.do(() => bank.sendRequest(c, A, { type: 'donate', amount: 1 })));
});

test('password reset keeps the account and retires the old sign-in', async () => {
  const m = { id: A, ...(await members())[A] };
  const before = await acct(A);
  const pw = await teacher.do(() => bank.resetPassword(cls, m));
  assert.ok(teacher.auth.currentUser.email.startsWith('teacher'));
  await denied(getDoc(at(ann, 'accounts', A)));
  await assert.rejects(ann.do(() => bank.signInStudent(code, 'Fern 7', 'password-a')));
  await ann.do(() => bank.signInStudent(code, 'fern7', pw));
  assert.deepEqual((await getDoc(at(ann, 'accounts', A))).data(), before);
});

test('only News Reporters post news, and only Archivists add photos', async () => {
  const post = { kind: 'Instructions', title: 'Hello', body: 'https://example.com' };
  const pic = { thumb: new Uint8Array(500), data: new Uint8Array(5000) };
  const about = { caption: 'Bookmarks', week: 1, groupId: 'g1' };
  const list = async (p, n) => (await getDocs(collection(p.db, 'classes', c, n))).docs.map((d) => ({ id: d.id, ...d.data() }));
  await denied(ann.do(() => bank.savePost(c, A, post)));
  await denied(ann.do(() => bank.addPhoto(c, A, pic, about)));
  await denied(updateDoc(at(ann, 'members', A), { job: 'Archivist' }));
  await teacher.do(() => bank.updateMember(c, A, { job: 'News reporter' }));
  await teacher.do(() => bank.updateMember(c, B, { job: 'Archivist' }));
  await ann.do(() => bank.savePost(c, A, post));
  await denied(ann.do(() => bank.savePost(c, B, post)));
  await denied(ann.do(() => bank.savePost(c, 'staff', post)));
  await denied(ann.do(() => bank.savePost(c, A, { ...post, pinned: true })));
  await denied(ann.do(() => bank.addPhoto(c, A, pic, about)));
  await denied(bo.do(() => bank.savePost(c, B, post)));
  await bo.do(() => bank.addPhoto(c, B, pic, about));
  await denied(bo.do(() => bank.addPhoto(c, A, pic, about)));
  await denied(bo.do(() => bank.addPhoto(c, B, { ...pic, data: new Uint8Array(950000) }, about)));
  await denied(setDoc(at(bo, 'photoData', 'loose'), { data: 'x' }));
  // Classmates can look; strangers can't.
  const [mine] = await list(bo, 'feed'); const [photo] = await list(ann, 'photos');
  assert.equal(mine.title, 'Hello');
  assert.equal((await ann.do(() => bank.fullPhoto(c, photo.id))).toUint8Array().length, 5000);
  for (const n of ['feed', 'photos', 'photoData']) await denied(getDocs(collection(stranger.db, 'classes', c, n)));
  await denied(getDoc(at(stranger, 'photoData', photo.id)));
  // Instructors' own posts are theirs alone.
  await teacher.do(() => bank.savePost(c, 'staff', { ...post, title: 'From the instructor', pinned: true }));
  const official = (await list(ann, 'feed')).find((p) => p.by === 'staff');
  await denied(ann.do(() => bank.savePost(c, A, { ...post, pinned: true }, official)));
  await denied(ann.do(() => bank.deletePost(c, official.id)));
  await ann.do(() => bank.savePost(c, A, { ...post, title: 'Edited' }, mine));
  await bo.do(() => bank.editPhoto(c, photo.id, { ...about, caption: 'New caption' }));
  // When the jobs change hands, so do the rights, at once.
  await teacher.do(() => bank.updateMember(c, A, { job: 'Archivist' }));
  await teacher.do(() => bank.updateMember(c, B, { job: 'News reporter' }));
  await denied(ann.do(() => bank.savePost(c, A, post, mine)));
  await denied(bo.do(() => bank.deletePhoto(c, photo.id)));
  await bo.do(() => bank.savePost(c, B, { ...post, title: 'By the next reporter' }, mine));
  await ann.do(() => bank.deletePhoto(c, photo.id));
  assert.equal((await getDocs(collection(teacher.db, 'classes', c, 'photoData'))).size, 0);
  await ann.do(() => bank.addPhoto(c, A, pic, about));
  await teacher.do(() => bank.updateMember(c, A, { job: '' }));
  await teacher.do(() => bank.updateMember(c, B, { job: '' }));
});

test('a TA can run the class, but cannot add instructors or take over', async () => {
  const ta = person('ta');
  await denied(ann.do(() => bank.addInstructor('sneaky@example.com', 'Sneaky')));
  await denied(setDoc(doc(ann.db, 'staff', ann.auth.currentUser.uid), { name: 'x', email: 'x', active: true }));
  const pw = await teacher.do(() => bank.addInstructor('TA@example.com', 'Sam'));
  await assert.rejects(teacher.do(() => bank.addInstructor('ta@example.com', 'Sam')), /already has/);
  await ta.do(() => bank.signInInstructor('ta@example.com', pw));
  const T = ta.auth.currentUser.uid;
  await ta.do(() => bank.openBank(c, '2027-03-02'));
  assert.equal((await ta.do(() => bank.payday(c, '2027-03-02', { savingsOn: false }, [{ memberId: A, pay: 10 }]))).people, 1);
  await ta.do(() => bank.resetPassword(cls, { id: B, code, slug: 'moss' }));
  await denied(ta.do(() => bank.addInstructor('friend@example.com', 'Friend')));
  await denied(setDoc(doc(ta.db, 'config', 'owner'), { uid: T, at: serverTimestamp() }));
  await denied(deleteDoc(doc(ta.db, 'config', 'owner')));
  // An instructor may not act as a student in a real class.
  await denied(ta.do(() => bank.sendRequest(c, A, { type: 'donate', amount: 1 })));
  await denied(teacher.do(() => bank.saveReflection(c, A, 2, 'forged')));
  // The TA's page can settle requests.
  await ann.do(() => bank.sendRequest(c, A, { type: 'deposit', amount: 2 }));
  const id = (await getDocs(query(collection(teacher.db, 'classes', c, 'requests'), where('status', '==', 'pending')))).docs[0].id;
  const m = await members(); const before = await acct(A);
  assert.equal(await ta.do(() => bank.settleRequest(c, id, m)), 'done');
  assert.equal(await teacher.do(() => bank.settleRequest(c, id, m)), 'gone');
  assert.equal((await acct(A)).savings, before.savings + 2);
  await teacher.do(() => bank.setInstructorActive(T, false));
  await denied(getDoc(at(ta)));
  await denied(getDocs(collection(ta.db, 'guide')));
});

test('students and strangers cannot reach the outline, the staff list or the demo class', async () => {
  const day = { date: '2027-01-26', title: 'T', summary: '', extra: '', teks: '', app: '', body: '' };
  await assert.rejects(teacher.do(() => bank.importOutline('{}')), /not a Microville outline/);
  await teacher.do(() => bank.importOutline(JSON.stringify({ microvilleOutline: 1, weeks: [{ n: 1, grade: 'K', tue: day, thu: day }], notes: [] })));
  assert.equal(await teacher.do(() => bank.startDemo(8)), 'demo');
  for (const p of [ann, stranger]) {
    await denied(getDocs(collection(p.db, 'guide')));
    await denied(getDoc(doc(p.db, 'guide', 'w01')));
    await denied(getDocs(collection(p.db, 'staff')));
    await denied(getDoc(doc(p.db, 'classes', 'demo')));
    await denied(getDocs(collection(p.db, 'classes', 'demo', 'members')));
    await denied(getDocs(collection(p.db, 'classes')));
    await denied(setDoc(doc(p.db, 'classes', 'demo', 'requests', 'x'), { memberId: 'demo01', type: 'donate', amount: 1, target: '', price: 0, memo: '', status: 'pending', createdAt: serverTimestamp() }));
  }
  await assert.rejects(stranger.do(() => bank.join('', 'Ivy', 'password-x')), /No class has that code/);
  // Demo balances must equal the last line of each fake student's history.
  const demo = await teacher.do(() => bank.fetchAll('demo', ['accounts', 'ledger']));
  assert.equal(demo.accounts.length, 19);
  for (const a of demo.accounts) {
    const mine = demo.ledger.filter((l) => l.memberId === a.id);
    assert.equal(mine.reduce((n, l) => n + l.cash, 0), a.cash);
    assert.equal(mine.reduce((n, l) => n + l.savings, 0), a.savings);
  }
  await teacher.do(() => bank.openBank('demo', '2027-03-23', { sharesOn: true }));
  await teacher.do(() => bank.sendRequest('demo', 'demo01', { type: 'donate', amount: 1 }));
  await teacher.do(() => bank.startDemo(3, { id: 'demo', demo: true }));
  await teacher.do(() => bank.startDemo(1, { id: 'demo', demo: true }));
  assert.equal((await teacher.do(() => bank.fetchAll('demo', ['ledger', 'requests']))).ledger.length, 0);
  await teacher.do(() => bank.deleteClass({ id: 'demo', demo: true }));
});

test('removing a student and deleting a class leave nothing behind', async () => {
  await teacher.do(() => bank.removeMember(cls, { id: B, ...(cls && { code, slug: 'moss' }), nickname: 'Moss' }));
  await denied(getDoc(doc(bo.db, 'classes', c)));
  assert.equal((await getDoc(at(teacher, 'groups', 'g1'))).data().sharesSold, 0);
  await teacher.do(() => bank.deleteClass(cls));
  for (const n of ['members', 'accounts', 'ledger', 'requests', 'reflections', 'groups', 'bizLedger', 'feed', 'photos', 'photoData']) assert.equal((await getDocs(collection(teacher.db, 'classes', c, n))).size, 0, n);
  assert.equal((await getDocs(collection(teacher.db, 'users'))).size, 0);
  assert.equal((await getDoc(doc(teacher.db, 'codes', code))).exists(), false);
});

test.after(() => setTimeout(() => process.exit(), 200));
