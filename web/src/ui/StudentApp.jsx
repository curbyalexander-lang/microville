import { useEffect, useState } from 'preact/hooks';
import { collection, doc, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { changePassword, saveReflection, sendRequest, takeBack, updateGroup } from '../lib/bank.js';
import { byTime } from '../lib/export.js';
import { cr, holdings, interestDue } from '../lib/engine.js';
import { ARCHIVIST, currentWeek, FINAL, niceDate, REPORTER, today, WEEKS } from '../lib/plan.js';
import { Album } from './Album.jsx';
import { News, useUnseen } from './News.jsx';
import { Field, Ledger, Logo, Note, Num, Saved, Street, Tabs, useAction, useLive } from './shared.jsx';

const NAMES = {
  deposit: 'Save', withdraw: 'Take from savings', store: 'Buy', donate: 'Donate', pay: 'Pay',
  product: 'Buy', buyShares: 'Buy shares', sellShares: 'Sell shares',
};

export function StudentApp({ classId, me, onSignOut, embedded = false }) {
  const base = ['classes', classId];
  const mine = (name) => () => query(collection(db, ...base, name), where('memberId', '==', me));
  const cls = useLive(() => doc(db, ...base), [classId]);
  const account = useLive(() => doc(db, ...base, 'accounts', me), [classId, me]);
  const members = useLive(() => collection(db, ...base, 'members'), [classId]);
  const groups = useLive(() => collection(db, ...base, 'groups'), [classId]);
  const ledger = useLive(mine('ledger'), [classId, me]);
  const requests = useLive(mine('requests'), [classId, me]);
  const notes = useLive(mine('reflections'), [classId, me]);
  const [tab, setTab] = useState('bank');
  const unseen = useUnseen(classId, me, tab === 'news');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);

  if ([cls, account, members, groups, ledger, requests, notes].includes(undefined)) return <p class="wait">Opening your account…</p>;
  if (!cls || !account) return <div class="wait"><p>This account is no longer in a class. Ask your instructor for help.</p><button onClick={onSignOut}>Sign out</button></div>;

  const self = members.find((m) => m.id === me) || { nickname: '', groupId: null, job: '' };
  const sorted = [...groups].sort((a, b) => a.order - b.order);
  const s = cls.settings;
  const open = cls.bankOpenUntil.toMillis() > Date.now();
  const ctx = {
    classId, me, cls, s, open, account, members, groups: sorted, self,
    send: (r) => sendRequest(classId, me, r),
  };
  const tabs = [['bank', 'My bank'], ['news', 'News', unseen], ...(s.storeOn ? [['store', 'Store']] : []),
    ...(s.businessOn || s.sharesOn ? [['town', 'Businesses']] : []), ['photos', 'Photos'], ['journal', 'Journal']];
  const shown = tabs.some(([id]) => id === tab) ? tab : 'bank';
  const group = sorted.find((g) => g.id === self.groupId);

  return <div class="app">
    <header class="top"><div class="who"><Logo /><p>{self.nickname}<small>{[group?.name, self.job].filter(Boolean).join(', ') || 'No group yet'}</small></p></div><Street /></header>
    <Tabs tabs={tabs} now={shown} onPick={setTab} />
    <p class={`sign ${open ? 'open' : ''}`}>{open ? 'The bank is open. Credits can move today.' : 'The bank is closed. Credits move only on Tuesdays in class.'}</p>
    <main>
      {shown === 'bank' && <Bank ctx={ctx} ledger={ledger} requests={requests} onSignOut={onSignOut} embedded={embedded} />}
      {shown === 'news' && <News classId={classId} me={me} members={members} canPost={self.job === REPORTER} />}
      {shown === 'photos' && <Album cls={cls} me={me} members={members} groups={sorted} canPost={self.job === ARCHIVIST} />}
      {shown === 'store' && <Store ctx={ctx} />}
      {shown === 'town' && <Town ctx={ctx} />}
      {shown === 'journal' && <Journal ctx={ctx} notes={notes} />}
    </main></div>;
}

function Bank({ ctx, ledger, requests, onSignOut, embedded }) {
  const { s, open, account, groups, classId } = ctx;
  const next = interestDue(account, '', s.interestPer);
  const invested = holdings(account, groups);
  const waiting = requests.filter((r) => r.status === 'pending');
  const refused = requests.filter((r) => r.status === 'refused' && r.createdAt.toMillis() > Date.now() - 864e5)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 3);
  const rows = [...ledger].sort((a, b) => byTime(b, a)).map((l) => ({ ...l, when: niceDate(l.date) }));
  const act = useAction();
  return <>
    <section class="balances" aria-label="Balances">
      <div class="main"><span>To spend</span><strong>{account.cash}</strong></div>
      {(s.savingsOn || account.savings > 0) && <div><span>Savings</span><strong>{account.savings}</strong><small>{s.savingsOn && (next ? `Earns ${next} next Tuesday` : `Save ${s.interestPer} to earn interest`)}</small></div>}
      {(s.sharesOn || invested > 0) && <div><span>Shares</span><strong>{invested}</strong><small>at today’s price</small></div>}
    </section>
    {waiting.length > 0 && <section class="queue"><h2>Waiting for the bank</h2><ul>{waiting.map((r) => <li key={r.id}>{describe(r, ctx)}
      <button class="quiet" disabled={act.busy} onClick={() => act.run(() => takeBack(classId, r.id))}>Take back</button></li>)}</ul></section>}
    {refused.length > 0 && <section class="queue refused"><h2>Not completed</h2><ul>{refused.map((r) => <li key={r.id}><span>{describe(r, ctx)}. <b>{r.reason}</b></span></li>)}</ul></section>}
    <Note action={act} />
    <div class="pair">
      {s.savingsOn && <Saving ctx={ctx} open={open} />}
      {s.marketOn && <PayClassmate ctx={ctx} open={open} />}
    </div>
    <section><h2>Account history</h2><Ledger rows={rows} empty="Nothing yet. Your first credits arrive on a Tuesday." /></section>
    {!embedded && <Password onSignOut={onSignOut} />}
  </>;
}

function describe(r, { cls, members, groups }) {
  const g = groups.find((x) => x.id === r.target);
  switch (r.type) {
    case 'store': return `Buy “${cls.store.find((x) => x.id === r.target)?.name || 'a privilege'}”`;
    case 'pay': return `Pay ${members.find((m) => m.id === r.target)?.nickname || 'a classmate'} ${cr(r.amount)}`;
    case 'product': return `Buy ${r.amount} from ${g?.business || 'a business'}`;
    case 'buyShares': case 'sellShares': return `${NAMES[r.type]}: ${r.amount} in ${g?.business || 'a business'}`;
    default: return `${NAMES[r.type]} ${cr(r.amount)}`;
  }
}

const SENT = 'Sent to the bank.';

function Saving({ ctx, open }) {
  const [n, setN] = useState('');
  const act = useAction();
  const go = (type) => act.run(async () => { await ctx.send({ type, amount: n }); setN(''); }, SENT);
  return <form class="card" onSubmit={(e) => { e.preventDefault(); go('deposit'); }}>
    <h2>Save</h2><p>Each Tuesday adds 1 credit for every {ctx.s.interestPer} you have saved, starting the week after you save them.</p>
    <Field label="Credits"><Num value={n} onValue={setN} min={1} required /></Field>
    <div class="row"><button disabled={!open || act.busy || !(n > 0)}>Save</button>
      <button type="button" class="quiet" disabled={!open || act.busy || !(n > 0)} onClick={() => go('withdraw')}>Take out</button></div>
    <Note action={act} /></form>;
}

function PayClassmate({ ctx, open }) {
  const [n, setN] = useState('');
  const [to, setTo] = useState('');
  const [memo, setMemo] = useState('');
  const act = useAction();
  const others = ctx.members.filter((m) => m.id !== ctx.me).sort((a, b) => a.nickname.localeCompare(b.nickname, 'en', { numeric: true }));
  return <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await ctx.send({ type: 'pay', amount: n, target: to, memo }); setN(''); setMemo(''); }, SENT); }}>
    <h2>Pay a classmate</h2>
    <Field label="Who"><select value={to} onChange={(e) => setTo(e.currentTarget.value)} required><option value="">Choose…</option>{others.map((m) => <option key={m.id} value={m.id}>{m.nickname}</option>)}</select></Field>
    <Field label="Credits"><Num value={n} onValue={setN} min={1} required /></Field>
    <Field label="For what"><input value={memo} maxLength={80} onInput={(e) => setMemo(e.currentTarget.value)} /></Field>
    <button disabled={!open || act.busy || !to || !(n > 0)}>Pay</button><Note action={act} /></form>;
}

function Store({ ctx }) {
  const { cls, s, open, account, send } = ctx;
  const act = useAction();
  const [gift, setGift] = useState('');
  const fund = cls.fund || 0;
  return <>
    <section><h2>Privileges store</h2>
      <ul class="shelf">{cls.store.map((i) => {
        const out = i.left !== null && i.left < 1;
        return <li key={i.id}><span class="price">{i.price}</span><span class="what">{i.name}{i.left !== null && <small>{out ? 'Sold out' : `${i.left} left`}</small>}{!out && i.price > account.cash && <small>{cr(i.price - account.cash)} short</small>}</span>
          <button disabled={!open || act.busy || out || i.price > account.cash} onClick={() => act.run(() => send({ type: 'store', target: i.id, price: i.price }), SENT)}>Buy</button></li>;
      })}</ul><Note action={act} /></section>
    <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await send({ type: 'donate', amount: gift }); setGift(''); }, SENT); }}>
      <h2>Class fund: {s.fundName}</h2>
      <progress max={s.fundGoal} value={Math.min(fund, s.fundGoal)} /><p>{fund} of {cr(s.fundGoal)} raised together.</p>
      <Field label="Credits to donate"><Num value={gift} onValue={setGift} min={1} required /></Field>
      <button disabled={!open || act.busy || !(gift > 0)}>Donate</button></form></>;
}

function Town({ ctx }) {
  const { groups, self, s, open, classId } = ctx;
  const own = groups.find((g) => g.id === self.groupId);
  const act = useAction();
  const save = (changes) => act.save(() => updateGroup(classId, own.id, changes), 'Saved for your whole group.');
  return <>
    {own && s.businessOn && <section class="card"><h2>Your group’s business</h2>
      <div class="pair tight"><Field label="Name"><Saved value={own.business} required maxLength={40} disabled={!open} onSave={(business) => save({ business })} /></Field>
        <Field label="What you sell"><Saved value={own.product} maxLength={60} disabled={!open} onSave={(product) => save({ product })} /></Field>
        <Field label="Price in credits" hint={`Each one costs ${cr(s.unitCost)} to make.`}><Saved number value={own.price} min={1} max={100} disabled={!open} onSave={(price) => save({ price })} /></Field></div>
      <p>{own.business} holds {cr(own.cash)}. It has sold {own.soldUnits} for {cr(own.soldFor)} since the last settling.</p><Note action={act} /></section>}
    <section class="shops">{groups.map((g, i) => <Shop key={g.id} g={g} i={i} ctx={ctx} />)}</section></>;
}

function Shop({ g, i, ctx }) {
  const { s, open, account, send } = ctx;
  const [qty, setQty] = useState(1);
  const [shares, setShares] = useState(1);
  const act = useAction();
  const held = account.shares?.[g.id] || 0;
  const left = s.shareCount - g.sharesSold;
  return <article class={`shop a${(i % 4) + 1}`}><h3>{g.business}</h3>
    <p>{g.product ? `${g.product}, ${cr(g.price)} each` : `No product yet. ${g.name} is deciding.`}</p>
    {s.businessOn && <div class="deal"><Field label="How many"><Num value={qty} onValue={setQty} min={1} max={100} /></Field>
      <button disabled={!open || act.busy || !g.product || !(qty > 0) || qty * g.price > account.cash}
        onClick={() => act.run(() => send({ type: 'product', target: g.id, amount: qty, price: g.price }), SENT)}>Buy for {(qty || 0) * g.price}</button></div>}
    {s.sharesOn && <><p class="holding">Shares: {cr(g.sharePrice)} each, {left} left. You own {held}.</p>
      <div class="deal"><Field label="Shares"><Num value={shares} onValue={setShares} min={1} max={s.shareCount} /></Field>
        <button disabled={!open || act.busy || !(shares > 0) || shares > left || shares * g.sharePrice > account.cash}
          onClick={() => act.run(() => send({ type: 'buyShares', target: g.id, amount: shares, price: g.sharePrice }), SENT)}>Invest {(shares || 0) * g.sharePrice}</button>
        {held > 0 && <button class="quiet" disabled={!open || act.busy || !(shares > 0) || shares > held}
          onClick={() => act.run(() => send({ type: 'sellShares', target: g.id, amount: shares, price: g.sharePrice }), SENT)}>Sell</button>}</div></>}
    <Note action={act} /></article>;
}

function Journal({ ctx, notes }) {
  // Later weeks stay hidden, so nobody reads ahead. The demo shows them all.
  const { demo, bankDate } = ctx.cls;
  const all = [...WEEKS, FINAL].filter((w) => demo || w.n === 1 || w.date <= today());
  const [n, setN] = useState(currentWeek(demo && bankDate ? bankDate : today()).n);
  const week = all.find((w) => w.n === n);
  const note = notes.find((x) => x.week === n);
  return <section class="journal"><h2>Journal</h2>
    <p>Write a sentence or two after each Tuesday. If you missed class, read what happened and write one anyway. Only you and your instructor can read it.</p>
    <Field label="Week"><select value={n} onChange={(e) => setN(Number(e.currentTarget.value))}>{all.map((w) => <option key={w.n} value={w.n}>
      {w.n === 14 ? w.idea : `Week ${w.n}, ${niceDate(w.date)}: ${w.idea}`}{notes.some((x) => x.week === w.n && x.text.trim()) ? ' ✓' : ''}</option>)}</select></Field>
    <Entry key={n} ctx={ctx} week={week} note={note} /></section>;
}

function Entry({ ctx, week, note }) {
  const [text, setText] = useState(note?.text ?? '');
  const act = useAction();
  const dirty = text !== (note?.text ?? '');
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);
  return <form onSubmit={(e) => { e.preventDefault(); act.run(() => saveReflection(ctx.classId, ctx.me, week.n, text), 'Saved.'); }}>
    <Field label={week.prompt}><textarea rows={week.n === 14 ? 10 : 4} maxLength={3000} value={text} onInput={(e) => setText(e.currentTarget.value)} /></Field>
    <button disabled={act.busy || !dirty}>Save</button>{dirty && !act.busy && <span class="fine"> Not saved yet</span>}<Note action={act} /></form>;
}

function Password({ onSignOut }) {
  const [pw, setPw] = useState('');
  const act = useAction();
  return <section class="foot"><details><summary>Change password</summary>
    <form onSubmit={(e) => { e.preventDefault(); act.run(async () => { await changePassword(pw); setPw(''); }, 'Password changed.'); }}>
      <Field label="New password"><input type="password" value={pw} autoComplete="new-password" onInput={(e) => setPw(e.currentTarget.value)} required /></Field>
      <button disabled={act.busy}>Change password</button><Note action={act} /></form></details>
    <button class="quiet" onClick={onSignOut}>Sign out</button></section>;
}
