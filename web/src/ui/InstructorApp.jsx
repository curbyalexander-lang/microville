import { useEffect, useRef, useState } from 'preact/hooks';
import { collection, doc, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import * as bank from '../lib/bank.js';
import { books, cr, holdings, interestDue } from '../lib/engine.js';
import { businessRows, byTime, download, gradingRows, ledgerRows, portfolioHtml, toCsv } from '../lib/export.js';
import { currentWeek, FINAL, isTuesday, JOBS, niceDate, NO_CLASS, SWITCHES, switchesFor, today, WEEKS } from '../lib/plan.js';
import { DemoBar, MakeDemo } from './Demo.jsx';
import { Album } from './Album.jsx';
import { News } from './News.jsx';
import { Outline } from './Outline.jsx';
import { StudentApp } from './StudentApp.jsx';
import { Confirm, Field, Ledger, Logo, Note, Num, Saved, Street, Tabs, useAction, useLive } from './shared.jsx';

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export function InstructorApp({ isOwner, onSignOut }) {
  const classes = useLive(() => collection(db, 'classes'), []);
  const [picked, setPicked] = useState(() => localStorage.getItem('microville-class') || '');
  if (classes === undefined) return <p class="wait">Opening your classes…</p>;
  const list = [...(classes || [])].sort((a, b) => a.createdAt - b.createdAt);
  const pick = (id) => { localStorage.setItem('microville-class', id); setPicked(id); };
  const real = list.filter((c) => !c.demo);
  const adding = picked === 'new' || picked === 'newdemo';
  const cls = list.find((c) => c.id === picked) || (adding ? null : real[real.length - 1] || list[0]);
  // While the demo is being rebuilt its class briefly disappears.
  const [resetting, setResetting] = useState(false);
  return <div class="app wide">
    <header class="top"><div class="who"><Logo />
      <div class="row">{list.length > 0 && <select aria-label="Class" value={cls ? cls.id : picked === 'newdemo' ? 'newdemo' : 'new'} onChange={(e) => pick(e.currentTarget.value)}>
        {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="new">New class…</option>{!list.some((c) => c.demo) && <option value="newdemo">Demo class…</option>}</select>}
        <button class="quiet light" onClick={onSignOut}>Sign out</button></div></div><Street /></header>
    {resetting && <p class="wait">Rebuilding the demo class…</p>}
    <div hidden={resetting}>{cls ? <ClassView key={cls.id} cls={cls} isOwner={isOwner} onGone={() => pick('')} onReset={setResetting} />
      : resetting ? null : <main>{picked !== 'newdemo' && <NewClass onMade={pick} />}{!list.some((c) => c.demo) && <MakeDemo onMade={pick} />}{picked !== 'newdemo' && !list.length && <Instructors isOwner={isOwner} />}</main>}</div>
  </div>;
}

function NewClass({ onMade }) {
  const [name, setName] = useState('');
  const act = useAction();
  return <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => onMade(await bank.createClass(name))); }}>
    <h2>Set up a class</h2><p>It starts with four groups, the privileges store from your plan, and its own class code. To try things first, use the demo class.</p>
    <Field label="Class name"><input value={name} maxLength={60} onInput={(e) => setName(e.currentTarget.value)} required /></Field>
    <button disabled={act.busy || !name.trim()}>Create class</button><Note action={act} /></form>;
}

function ClassView({ cls, isOwner, onGone, onReset }) {
  const base = ['classes', cls.id];
  const live = (name) => useLive(() => collection(db, ...base, name), [cls.id]);
  const members = live('members');
  const accounts = live('accounts');
  const groups = live('groups');
  const pending = useLive(() => query(collection(db, ...base, 'requests'), where('status', '==', 'pending')), [cls.id]);
  const day = useLive(() => (cls.bankDate ? query(collection(db, ...base, 'ledger'), where('date', '==', cls.bankDate)) : null), [cls.id, cls.bankDate]);
  const owed = useLive(() => query(collection(db, ...base, 'ledger'), where('delivered', '==', false)), [cls.id]);
  const [tab, setTab] = useState('today');
  const [viewing, setViewing] = useState('');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);
  const trouble = useTeller(cls, pending, members);

  if ([members, accounts, groups, pending].includes(undefined)) return <p class="wait">Opening {cls.name}…</p>;
  const ctx = {
    cls, s: cls.settings, open: cls.bankOpenUntil.toMillis() > Date.now(),
    members: [...members].sort((a, b) => a.nickname.localeCompare(b.nickname, 'en', { numeric: true })),
    groups: [...groups].sort((a, b) => a.order - b.order),
    acct: Object.fromEntries(accounts.map((a) => [a.id, a])),
    pending: [...pending].sort((a, b) => a.createdAt - b.createdAt), day: day || [], owed: owed || [],
  };
  const demo = cls.demo && <DemoBar ctx={ctx} viewing={viewing} onView={setViewing} onReset={(on) => { setViewing(''); onReset(on); }} />;
  if (cls.demo && viewing) return <>{demo}{trouble && <p class="sign bad" role="alert">{trouble}</p>}<StudentApp key={viewing} classId={cls.id} me={viewing} embedded /></>;
  return <>
    {demo}
    <Tabs now={tab} onPick={setTab} tabs={[['today', 'Bank day', ctx.pending.length], ['outline', 'Outline'], ['news', 'News'], ['photos', 'Photos'], ['students', 'Students'], ['groups', 'Businesses'],
      ['store', 'Store', ctx.owed.length], ['journal', 'Journal'], ['settings', 'Settings and export']]} />
    {trouble && <p class="sign bad" role="alert">{trouble}</p>}
    <main>
      {tab === 'today' && <Today ctx={ctx} />}
      {tab === 'outline' && <Outline />}
      {tab === 'news' && <News classId={cls.id} me="staff" members={ctx.members} canPost />}
      {tab === 'photos' && <Album cls={cls} me="staff" members={ctx.members} groups={ctx.groups} canPost />}
      {tab === 'students' && <Students ctx={ctx} />}
      {tab === 'groups' && <Groups ctx={ctx} />}
      {tab === 'store' && <StoreDesk ctx={ctx} />}
      {tab === 'journal' && <Journals ctx={ctx} />}
      {tab === 'settings' && <Settings ctx={ctx} isOwner={isOwner} onGone={onGone} />}
    </main></>;
}

// The bank teller: while this page is open, it settles requests in the order
// they arrive. Students can't change credits themselves, so this page has to.
function useTeller(cls, pending, members) {
  const busy = useRef(false);
  const settled = useRef(new Set()); // settled here, but still in the last snapshot
  const [trouble, setTrouble] = useState('');
  const [round, again] = useState(0);
  useEffect(() => {
    if (!cls.autoApprove || !pending || !members || busy.current) return;
    const next = pending.filter((r) => !settled.current.has(r.id)).sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!next) return;
    busy.current = true;
    bank.settleRequest(cls.id, next.id, Object.fromEntries(members.map((m) => [m.id, m])))
      .then(() => { settled.current.add(next.id); setTrouble(''); busy.current = false; again((n) => n + 1); })
      .catch((e) => {
        setTrouble(`Requests are stuck. ${bank.explain(e)}`);
        setTimeout(() => { busy.current = false; again((n) => n + 1); }, 5000);
      });
  }, [cls.autoApprove, pending, members, round]);
  return trouble;
}

function Today({ ctx }) {
  const { cls, s, open, members, day, pending } = ctx;
  const act = useAction();
  const [ask, setAsk] = useState(false);
  const next = WEEKS.find((w) => w.date > cls.bankDate) || WEEKS[12];
  const [demoWeek, setDemoWeek] = useState(next.n);
  const date = cls.demo ? WEEKS[demoWeek - 1].date : today();
  const reason = cls.demo ? '' : NO_CLASS.includes(date) ? 'Today is spring break, when nothing moves.' : !isTuesday() ? 'Today is not a Tuesday.' : '';
  const start = () => { setAsk(false); act.run(() => bank.openBank(cls.id, date, cls.demo ? switchesFor(demoWeek) : {})); };
  const week = currentWeek(date);
  return <>
    <section class={`gate ${open ? 'open' : ''}`}>
      <div><h2>{open ? `The bank is open for ${niceDate(cls.bankDate)}` : 'The bank is closed'}</h2>
        <p>{open ? 'Keep this page open during class. It settles student requests as they arrive. The bank closes by itself at midnight.' : cls.demo ? 'Pick a week. Everything the plan has opened by then turns on.' : `Open it when class starts. Week ${week.n}: ${week.idea}.`}</p></div>
      {!open && cls.demo && <Field label="Week"><select value={demoWeek} onChange={(e) => setDemoWeek(Number(e.currentTarget.value))}>{WEEKS.map((w) => <option key={w.n} value={w.n}>Week {w.n}, {niceDate(w.date)}</option>)}</select></Field>}
      {open ? <button class="quiet" disabled={act.busy} onClick={() => act.run(() => bank.closeBank(cls.id))}>Close the bank</button>
        : ask ? <span class="confirm">{reason} Open anyway? <button class="solid" onClick={start}>Open for today</button><button class="quiet" onClick={() => setAsk(false)}>Not now</button></span>
          : <button disabled={act.busy} onClick={() => (reason ? setAsk(true) : start())}>Open the bank</button>}
      <Note action={act} />
    </section>
    {!members.length && <p class="empty">No students yet. Share the class code <b class="code">{cls.code}</b> so they can open accounts.</p>}
    {members.length > 0 && <Payday ctx={ctx} key={cls.bankDate} />}
    <Requests ctx={ctx} />
    {open && <section><h2>Today’s activity</h2><Ledger rows={[...day].sort((a, b) => byTime(b, a)).map((l) => ({
      ...l, when: members.find((m) => m.id === l.memberId)?.nickname || '',
    }))} first="Student" empty="Nothing has moved yet." /></section>}
  </>;
}

function Payday({ ctx }) {
  const { cls, s, open, members, day, acct } = ctx;
  const [away, setAway] = useState({});
  const [amounts, setAmounts] = useState({});
  const act = useAction();
  const date = cls.bankDate;
  const paid = Object.fromEntries(day.filter((l) => l.kind === 'Pay').map((l) => [l.memberId, l.cash]));
  const gotInterest = new Set(day.filter((l) => l.kind === 'Interest').map((l) => l.memberId));
  const amount = (m) => (away[m.id] ? 0 : amounts[m.id] ?? s.pay);
  const due = members.filter((m) => !(m.id in paid) && amount(m) > 0);
  const interest = s.savingsOn ? members.reduce((n, m) => n + (gotInterest.has(m.id) || !acct[m.id] ? 0 : interestDue(acct[m.id], date, s.interestPer)), 0) : 0;
  const run = () => act.run(
    () => bank.payday(cls.id, date, s, members.map((m) => ({ memberId: m.id, pay: Number(amount(m)) || 0 }))),
    (r) => `Paid ${plural(r.people, 'student')} ${cr(r.paid)}${r.interest ? `, plus ${r.interest} in interest` : ''}.`,
  );
  return <section><h2>Payday</h2>
    <p>Untick anyone absent, or change the pay for a job half done. {s.savingsOn ? 'Interest goes to everyone with savings, here or not. ' : ''}Nobody can be paid twice for the same day.</p>
    <div class="roll">{members.map((m) => {
      const done = m.id in paid;
      return <div key={m.id} class={done ? 'paid' : away[m.id] ? 'away' : ''}>
        <label><input type="checkbox" checked={!away[m.id]} disabled={!open || done} onChange={(e) => setAway({ ...away, [m.id]: !e.currentTarget.checked })} /><span>{m.nickname}<small>{m.job || 'No job yet'}</small></span></label>
        {done ? <b>+{paid[m.id]}</b> : <Num aria-label={`Pay for ${m.nickname}`} value={amount(m)} disabled={!open || away[m.id]} onValue={(v) => setAmounts({ ...amounts, [m.id]: v })} />}</div>;
    })}</div>
    <div class="row"><button disabled={!open || act.busy || (!due.length && !interest)} onClick={run}>{due.length || interest ? `Pay ${plural(due.length, 'student')}` : 'Everyone is paid'}</button>
      <button class="quiet" disabled={!open || act.busy} onClick={() => act.run(() => bank.giveStart(cls.id, date, s.start, members.map((m) => m.id)), (n) => (n > 0 ? `Gave ${plural(n, 'student')} ${cr(s.start)} to start.` : 'Everyone already has starting credits.'))}>Give starting credits ({s.start} each, once)</button></div>
    {!open && <p class="fine">Open the bank to run payday.</p>}<Note action={act} /></section>;
}

const VERBS = {
  deposit: 'save', withdraw: 'take from savings', store: 'buy from the store', donate: 'donate', pay: 'pay a classmate',
  product: 'buy from a business', buyShares: 'buy shares', sellShares: 'sell shares',
};
function Requests({ ctx }) {
  const { cls, pending, members } = ctx;
  const act = useAction();
  const byId = Object.fromEntries(members.map((m) => [m.id, m]));
  return <section><h2>Student requests</h2>
    <label class="check"><input type="checkbox" checked={cls.autoApprove} onChange={(e) => act.save(() => bank.updateClass(cls.id, { autoApprove: e.currentTarget.checked }))} />Settle requests automatically</label>
    {pending.length ? <ul class="queue">{pending.map((r) => <li key={r.id}><span>{byId[r.memberId]?.nickname || 'A student'} wants to {VERBS[r.type]} ({r.type === 'store' ? cls.store.find((i) => i.id === r.target)?.name : r.amount})</span>
      {!cls.autoApprove && <span class="row"><button disabled={act.busy} onClick={() => act.run(() => bank.settleRequest(cls.id, r.id, byId))}>Approve</button>
        <button class="quiet" disabled={act.busy} onClick={() => act.run(() => bank.refuseRequest(cls.id, r.id))}>Decline</button></span>}</li>)}</ul>
      : <p class="empty">No requests waiting.</p>}<Note action={act} /></section>;
}

function Students({ ctx }) {
  const { cls, members, groups, acct, open } = ctx;
  const [chosen, setChosen] = useState(null);
  const act = useAction();
  const loose = members.filter((m) => !groups.some((g) => g.id === m.groupId)).length;
  const set = (m, c) => act.save(() => bank.updateMember(cls.id, m.id, c));
  const person = members.find((m) => m.id === chosen);
  return <>
    {!cls.demo && <section class="gate open"><div><h2>Class code: <b class="code">{cls.code}</b></h2>
      <p>{cls.joinOpen ? 'Students open an account with this code, a nickname and a password. Turn joining off once everyone is in.' : 'Joining is off. Nobody new can open an account.'}</p></div>
      <button class="quiet" disabled={act.busy} onClick={() => act.run(() => bank.setJoining(cls, !cls.joinOpen))}>{cls.joinOpen ? 'Turn joining off' : 'Turn joining on'}</button></section>}
    <section><div class="row between"><h2>{plural(members.length, 'student')}</h2>
      {loose > 0 && <button disabled={act.busy} onClick={() => act.run(() => bank.sortIntoGroups(cls.id, members, groups), (n) => `Sorted ${plural(n, 'student')} into groups.`)}>Sort {loose} into groups at random</button>}</div>
      <p class="fine">{groups.map((g) => `${g.name}: ${members.filter((m) => m.groupId === g.id).length}`).join(', ')}</p><Note action={act} />
      {members.length ? <div class="scroll"><table class="ledger people"><thead><tr><th>Nickname</th><th>Group</th><th>Job</th><th class="n">To spend</th><th class="n">Savings</th><th class="n">Shares</th><th /></tr></thead>
        <tbody>{members.map((m) => { const a = acct[m.id]; return <tr key={m.id}><td><b>{m.nickname}</b></td>
          <td><select aria-label={`Group for ${m.nickname}`} value={m.groupId || ''} onChange={(e) => set(m, { groupId: e.currentTarget.value || null })}><option value="">None</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></td>
          <td><select aria-label={`Job for ${m.nickname}`} value={m.job} onChange={(e) => set(m, { job: e.currentTarget.value })}><option value="">None</option>{JOBS.map((j) => <option key={j.name} value={j.name}>{j.name} ({members.filter((x) => x.job === j.name).length}/{j.people})</option>)}</select></td>
          <td class="n">{a?.cash ?? 0}</td><td class="n">{a?.savings ?? 0}</td><td class="n">{a ? holdings(a, groups) : 0}</td>
          <td><button class="quiet" onClick={() => setChosen(m.id)}>Open</button></td></tr>; })}</tbody></table></div> : <p class="empty">No accounts yet.</p>}</section>
    {person && <Person key={person.id} m={person} ctx={ctx} open={open} onClose={() => setChosen(null)} />}</>;
}

function Person({ m, ctx, open, onClose }) {
  const { cls, acct } = ctx;
  const rows = useLive(() => query(collection(db, 'classes', cls.id, 'ledger'), where('memberId', '==', m.id)), [m.id]);
  const [n, setN] = useState('');
  const [memo, setMemo] = useState('');
  const [fresh, setFresh] = useState('');
  const act = useAction();
  const box = useRef();
  useEffect(() => box.current?.scrollIntoView({ block: 'start' }), []);
  const change = (sign) => act.run(async () => { await bank.adjust(cls.id, cls.bankDate, m.id, sign * n, memo.trim()); setN(''); setMemo(''); }, 'Done.');
  return <section class="card" ref={box}><div class="row between"><h2>{m.nickname}</h2><button class="quiet" onClick={onClose}>Close</button></div>
    <p>{acct[m.id]?.cash ?? 0} to spend, {acct[m.id]?.savings ?? 0} in savings.</p>
    <form onSubmit={(e) => { e.preventDefault(); change(1); }}><h3>Add or take credits</h3><p>For auctions, corrections and one-off events.</p>
      <div class="deal"><Field label="Credits"><Num value={n} onValue={setN} min={1} disabled={!open} /></Field>
        <Field label="Reason (the student sees this)"><input value={memo} maxLength={80} disabled={!open} onInput={(e) => setMemo(e.currentTarget.value)} /></Field>
        <button disabled={!open || act.busy || !(n > 0) || !memo.trim()}>Add</button><button type="button" class="quiet" disabled={!open || act.busy || !(n > 0) || !memo.trim()} onClick={() => change(-1)}>Take</button></div>
      {!open && <p class="fine">Open the bank to change credits.</p>}</form>
    <div class="row">{!cls.demo && <Confirm ask="Their old password will stop working." yes="Make a new password" onYes={() => act.run(async () => setFresh(await bank.resetPassword(cls, m)))}>Reset password</Confirm>}
      <Confirm ask={`Delete ${m.nickname}, their credits and their writing? This can’t be undone.`} yes="Delete student" onYes={() => act.run(async () => { await bank.removeMember(cls, m); onClose(); })}>Delete student</Confirm></div>
    {fresh && <p class="fresh">New password for {m.nickname}: <b class="code">{fresh}</b><small>Write it down now. It won’t be shown again, and they can change it after signing in.</small></p>}
    <Note action={act} />
    <h3>Account history</h3><Ledger rows={[...(rows || [])].sort((a, b) => byTime(b, a)).map((l) => ({ ...l, when: niceDate(l.date) }))} empty="No entries yet." /></section>;
}

function Groups({ ctx }) {
  const { cls, s, groups, members, open } = ctx;
  return <><p>Groups can name their business, choose a product and set its price while the bank is open. You can change anything here at any time.</p>
    <section class="shops">{groups.map((g, i) => <Business key={g.id} {...{ g, i, cls, s, members, open }} />)}</section></>;
}

function Business({ g, i, cls, s, members, open }) {
  const act = useAction();
  const save = (c) => act.save(() => bank.updateGroup(cls.id, g.id, c), 'Saved.');
  const b = books(g, s);
  return <article class={`shop a${(i % 4) + 1}`}>
    <Field label="Group"><Saved value={g.name} required maxLength={30} onSave={(name) => save({ name })} /></Field>
    <p class="fine">{members.filter((m) => m.groupId === g.id).map((m) => m.nickname).join(', ') || 'Nobody yet'}</p>
    <Field label="Business"><Saved value={g.business} required maxLength={40} onSave={(business) => save({ business })} /></Field>
    <Field label="Product"><Saved value={g.product} maxLength={60} onSave={(product) => save({ product })} /></Field>
    <div class="pair tight"><Field label="Price"><Saved number value={g.price} min={1} max={100} onSave={(price) => save({ price })} /></Field>
      <Field label="Share price"><Saved number value={g.sharePrice} min={1} max={100} onSave={(sharePrice) => save({ sharePrice })} /></Field></div>
    <p>Holds {cr(g.cash)}. {g.sharesSold} of {s.shareCount} shares sold.</p>
    <dl class="books"><dt>Sales ({b.units} items)</dt><dd>{b.sales}</dd><dt>Costs at {s.unitCost} each</dt><dd>{b.costs}</dd><dt>Class tax ({s.taxPercent}%)</dt><dd>{b.tax}</dd><dt><b>Profit</b></dt><dd><b>{b.profit}</b></dd><dt>Payout per share</dt><dd>{b.perShare}</dd></dl>
    <button disabled={!open || act.busy || !b.units} onClick={() => act.run(() => bank.closeBooks(cls.id, cls.bankDate, g.id, members.map((m) => m.id)), (r) => `Settled. Profit ${r.profit}, and ${cr(r.paidOut)} paid to investors.`)}>Settle and pay investors</button>
    <Note action={act} /></article>;
}

function StoreDesk({ ctx }) {
  const { cls, s, owed, members } = ctx;
  const act = useAction();
  const [name, setName] = useState('');
  const [price, setPrice] = useState(5);
  const put = (store, ok = 'Saved.') => act.save(() => bank.updateClass(cls.id, { store }), ok);
  const edit = (id, c) => put(cls.store.map((i) => (i.id === id ? { ...i, ...c } : i)));
  return <>
    <section><h2>Privileges to deliver</h2>{owed.length ? <ul class="queue">{[...owed].sort(byTime).map((l) => <li key={l.id}><span><b>{members.find((m) => m.id === l.memberId)?.nickname || 'A student'}</b> bought “{l.memo}” on {niceDate(l.date)}</span>
      <button disabled={act.busy} onClick={() => act.run(() => bank.setDelivered(cls.id, l.id, true))}>Delivered</button></li>)}</ul> : <p class="empty">Nothing owed.</p>}</section>
    <section><h2>What’s for sale</h2>{!s.storeOn && <p>The store is closed to students until you turn it on in Settings.</p>}
      <div class="scroll"><table class="ledger people"><thead><tr><th>Privilege</th><th>Price</th><th>How many left</th><th /></tr></thead><tbody>{cls.store.map((i) => <tr key={i.id}>
        <td class="wide"><Saved aria-label="Privilege" value={i.name} required maxLength={80} onSave={(v) => edit(i.id, { name: v })} /></td>
        <td><Saved aria-label={`Price of ${i.name}`} number min={1} max={1000} value={i.price} onSave={(v) => edit(i.id, { price: v })} /></td>
        <td><select aria-label={`Number left of ${i.name}`} value={i.left ?? ''} onChange={(e) => edit(i.id, { left: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}><option value="">No limit</option>{Array.from({ length: 31 }, (_, k) => <option key={k} value={k}>{k}</option>)}</select></td>
        <td><Confirm ask="Stop selling this?" yes="Remove" onYes={() => put(cls.store.filter((x) => x.id !== i.id), 'Removed.')}>Remove</Confirm></td></tr>)}</tbody></table></div>
      <form class="deal" onSubmit={(e) => { e.preventDefault(); put([...cls.store, { id: `s${Date.now()}`, name: name.trim(), price, left: null }], 'Added.'); setName(''); }}>
        <Field label="New privilege"><input value={name} maxLength={80} onInput={(e) => setName(e.currentTarget.value)} required /></Field><Field label="Price"><Num value={price} onValue={setPrice} min={1} required /></Field>
        <button disabled={act.busy || !name.trim() || !(price > 0)}>Add</button></form><Note action={act} /></section></>;
}

function Journals({ ctx }) {
  const { cls, members } = ctx;
  const [n, setN] = useState(currentWeek().n);
  const notes = useLive(() => query(collection(db, 'classes', cls.id, 'reflections'), where('week', '==', n)), [cls.id, n]);
  const week = [...WEEKS, FINAL].find((w) => w.n === n);
  const text = (m) => notes?.find((x) => x.memberId === m.id)?.text?.trim();
  return <section class="journal"><h2>Student writing</h2>
    <Field label="Week"><select value={n} onChange={(e) => setN(Number(e.currentTarget.value))}>{[...WEEKS, FINAL].map((w) => <option key={w.n} value={w.n}>{w.n === 14 ? w.idea : `Week ${w.n}, ${niceDate(w.date)}: ${w.idea}`}</option>)}</select></Field>
    <p><b>{week.prompt}</b> {notes && `${members.filter(text).length} of ${members.length} written.`}</p>
    <dl class="writing">{members.map((m) => <div key={m.id}><dt>{m.nickname}</dt><dd>{text(m) || <span class="nil">Nothing yet</span>}</dd></div>)}</dl></section>;
}

function Settings({ ctx, isOwner, onGone }) {
  const { cls, s } = ctx;
  const act = useAction();
  const set = (k, v) => act.save(() => bank.updateClass(cls.id, { [`settings.${k}`]: v }), 'Saved.');
  const num = (k, label, hint, min = 0, max = 1000) => <Field label={label} hint={hint}><Saved number value={s[k]} min={min} max={max} onSave={(v) => set(k, v)} /></Field>;
  const save = (kind) => act.run(async () => {
    const data = await bank.fetchAll(cls.id, ['members', 'accounts', 'groups', 'ledger', 'bizLedger', 'reflections', 'feed', 'photos']);
    const file = `${cls.name.replace(/[^A-Za-z0-9]+/g, '-')}-${kind}-${today()}`;
    if (kind === 'portfolios') download(`${file}.html`, portfolioHtml(cls, data), 'text/html');
    else download(`${file}.csv`, toCsv({ students: gradingRows, history: ledgerRows, businesses: businessRows }[kind](data)), 'text/csv');
  }, 'Downloaded.');
  return <>
    <section><h2>Export for grading</h2><p>Files use nicknames only. Match them to names with your own private list before you enter grades in D2L.</p>
      <div class="exports"><div><h3>One row per student</h3><p>Every journal entry, plus paydays and balances.</p><button disabled={act.busy} onClick={() => save('students')}>Download spreadsheet</button></div>
        <div><h3>Student portfolios</h3><p>A printable page each, with writing and account history.</p><button disabled={act.busy} onClick={() => save('portfolios')}>Download portfolios</button></div>
        <div><h3>Every transaction</h3><p>The full history of each student account.</p><button disabled={act.busy} onClick={() => save('history')}>Download history</button></div>
        <div><h3>Business records</h3><p>Sales, shares and payouts for each group.</p><button disabled={act.busy} onClick={() => save('businesses')}>Download records</button></div></div></section>
    <Note action={act} />
    <section><h2>What’s open</h2><p>Turn each part on when the plan reaches it.</p><div class="switches">{SWITCHES.map(([k, label, when]) => <label class="check" key={k}><input type="checkbox" checked={s[k]} onChange={(e) => set(k, e.currentTarget.checked)} /><span>{label}<small>{when}</small></span></label>)}</div></section>
    <section><h2>Amounts</h2><div class="grid">
      {num('pay', 'Weekly pay')}{num('start', 'Starting credits')}{num('interestPer', 'Savings that earn 1 credit a week', 'A smaller number means more interest.', 1)}
      {num('unitCost', 'Cost to make one item', 'Raise it to 4 for the paper shortage.', 0, 100)}{num('shareCount', 'Shares per business', '', 1, 100)}{num('taxPercent', 'Class tax on sales (%)', 'Goes into the class fund.', 0, 100)}
      <Field label="What the class fund is for"><Saved value={s.fundName} required maxLength={60} onSave={(v) => set('fundName', v)} /></Field>{num('fundGoal', 'Class fund goal', '', 1, 10000)}
      <Field label="In the class fund now" hint="Lower this when the class spends it."><Saved number value={cls.fund || 0} min={0} max={100000} onSave={(fund) => act.save(() => bank.updateClass(cls.id, { fund }), 'Saved.')} /></Field>
      <Field label="Class name"><Saved value={cls.name} required maxLength={60} onSave={(name) => act.save(() => bank.updateClass(cls.id, { name }), 'Saved.')} /></Field></div></section>
    <Instructors isOwner={isOwner} />
    <DeleteClass cls={cls} onGone={onGone} /></>;
}

function DeleteClass({ cls, onGone }) {
  const [typed, setTyped] = useState('');
  const act = useAction();
  return <section class="foot"><details><summary>Delete this class</summary><p>This deletes every account, transaction and journal entry in {cls.name}. Export first if you need any of it. It can’t be undone.</p>
    <Field label={`Type ${cls.name} to confirm`}><input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} /></Field>
    <button class="danger solid" disabled={act.busy || typed.trim() !== cls.name} onClick={() => act.run(async () => { await bank.deleteClass(cls); onGone(); })}>Delete {cls.name}</button><Note action={act} /></details></section>;
}

function Instructors({ isOwner }) {
  const staff = useLive(() => collection(db, 'staff'), []);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [made, setMade] = useState(null);
  const [pw, setPw] = useState('');
  const act = useAction();
  const own = useAction();
  return <section><h2>Instructor accounts</h2>
    <p>Each instructor can run every class, read all student writing, and see the outline and the demo class. {isOwner ? 'Only you can add or remove instructors.' : 'Only the site owner can add or remove instructors.'}</p>
    {staff === null && isOwner && <p class="note bad">To add a TA, first publish the newest security rules in Firebase, then reload this page.</p>}
    {staff?.length > 0 && <ul class="queue">{staff.map((p) => <li key={p.id}><span><b>{p.name}</b> {p.email}{!p.active && ' (access removed)'}</span>
      {isOwner && (p.active ? <Confirm ask={`${p.name} will be locked out right away.`} yes="Remove access" onYes={() => act.run(() => bank.setInstructorActive(p.id, false))}>Remove access</Confirm>
        : <button class="quiet" disabled={act.busy} onClick={() => act.run(() => bank.setInstructorActive(p.id, true))}>Restore access</button>)}</li>)}</ul>}
    {isOwner && staff && <form class="deal" onSubmit={(e) => { e.preventDefault(); act.run(async () => { const password = await bank.addInstructor(email, name); setMade({ name, email, password }); setEmail(''); setName(''); }); }}>
      <Field label="Name"><input value={name} maxLength={60} onInput={(e) => setName(e.currentTarget.value)} required /></Field><Field label="Email"><input type="email" value={email} onInput={(e) => setEmail(e.currentTarget.value)} required /></Field>
      <button disabled={act.busy || !name.trim() || !email.trim()}>Add instructor</button></form>}
    {made && <p class="fresh">{made.name} can use <b>Instructor sign-in</b> with {made.email} and this temporary password: <b class="code">{made.password}</b><small>Send it privately. It won’t be shown again. They can change it on this page after signing in.</small></p>}
    <Note action={act} />
    <details><summary>Change my password</summary><form onSubmit={(e) => { e.preventDefault(); own.run(async () => { await bank.changePassword(pw); setPw(''); }, 'Password changed.'); }}>
      <Field label="New password"><input type="password" value={pw} autoComplete="new-password" onInput={(e) => setPw(e.currentTarget.value)} required /></Field><div><button disabled={own.busy}>Change password</button></div><Note action={own} /></form></details></section>;
}
