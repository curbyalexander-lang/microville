// A class of 19 invented students, played forward through the real rules of
// the economy, so the demo behaves exactly like a live class.
import { books, interestDue, move, newAccount, Refusal, settle } from './engine.js';
import { JOBS, REPORTER, SETTINGS, STORE, switchesFor, WEEKS } from './plan.js';

const NAMES = ['Acorn', 'Biscuit', 'Comet', 'Domino', 'Echo', 'Falcon', 'Ginger', 'Harbor', 'Indigo', 'Juniper',
  'Kestrel', 'Lantern', 'Maple', 'Nimbus', 'Otter', 'Pebble', 'Quill', 'Raven', 'Saffron'];
const SHOPS = [['Page Turners', 'Bookmark', 6], ['Quick Sketch Co', 'Pencil sketch', 5], ['Rhyme Time', 'Short poem', 4], ['Study Buddies', 'Study card set', 7]];
const FAVORS = ['a doodle', 'proofreading', 'a paper crane', 'a study tip', 'a haiku'];
const WRITING = [
  ['Someone has to do the work that everybody needs.', 'A job lets you get what you can’t make yourself.'],
  ['With credits I didn’t have to find someone who wanted my drawing.', 'Barter took forever. Credits were faster.'],
  ['I chose to wait, so I gave up picking my seat today.', 'I bought something small, so now I have less for next week.'],
  ['I saved half. I want to see what interest does.', 'I saved most of it because nothing in the store was worth it yet.'],
  ['I produced a bookmark and consumed a poem.', 'I made a sketch today and used up some paper.'],
  ['There were more of them the second time, so nobody bid as high.', 'When it was rare we all wanted it.'],
  ['We charge more than it costs to make, and what is left is profit.', 'Our first price was too low to make anything.'],
  ['Buyers did, because the shops had to compete.', 'We did, because we changed our price after round one.'],
  ['The region with ports could trade with everybody.', 'We had plenty of one thing and none of what we needed.'],
  ['We made more, but it got boring.', 'Faster on the line, but nobody made a whole one.'],
  ['The shortage raised our costs, so our investors got less.', 'I paid more for the same thing.'],
  ['We ran out of capital first.', 'We needed the other group’s labor to finish.'],
  ['When nobody could bid, I stopped trying.', 'Sharing equally felt fair but I had fewer choices.'],
];

const NEWS = [
  ['Instructions', 'Before you leave today', 'Check that your balance is right and that you know your class job. Your journal entry is due before next Tuesday.'],
  ['Announcement', 'Payday is every Tuesday', 'You are paid for a class job done well. If you miss class, you keep everything you have saved.'],
  ['Instructions', 'This week’s journal', 'One or two sentences is enough. Say what you chose and why.'],
];

export function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickOne = (rng, list) => list[Math.floor(rng() * list.length)];
const upTo = (rng, n) => 1 + Math.floor(rng() * n);

// One believable thing for a fake student to do, or null if they sit it out.
export function turn(rng, { cls, me, account, members, groups }, { selling = true } = {}) {
  const s = cls.settings;
  const cash = account.cash;
  const shops = groups.filter((g) => g.product && g.price <= cash);
  const invest = groups.filter((g) => s.shareCount > g.sharesSold && g.sharePrice <= cash);
  const goods = cls.store.filter((i) => i.price <= cash && i.left !== 0);
  const choices = [];
  if (s.marketOn && cash >= 3) choices.push(() => ({ type: 'pay', amount: upTo(rng, 3), target: pickOne(rng, members.filter((m) => m.id !== me)).id, memo: pickOne(rng, FAVORS) }));
  if (s.savingsOn && cash >= 4) choices.push(() => ({ type: 'deposit', amount: upTo(rng, Math.ceil(cash / 2)) }), () => ({ type: 'deposit', amount: upTo(rng, cash) }));
  if (s.storeOn && goods.length) choices.push(() => { const i = pickOne(rng, goods); return { type: 'store', target: i.id, price: i.price }; });
  if (s.storeOn && cash >= 5) choices.push(() => ({ type: 'donate', amount: upTo(rng, 3) }));
  if (selling && s.businessOn && shops.length) for (let i = 0; i < 4; i += 1) choices.push(() => { const g = pickOne(rng, shops); return { type: 'product', target: g.id, price: g.price, amount: upTo(rng, Math.min(2, Math.floor(cash / g.price))) }; });
  if (s.sharesOn && invest.length) choices.push(() => { const g = pickOne(rng, invest); return { type: 'buyShares', target: g.id, price: g.sharePrice, amount: 1 }; });
  if (!choices.length || rng() < 0.1) return null;
  return { amount: 1, target: '', price: 0, memo: '', ...pickOne(rng, choices)() };
}

// The class as it would stand just before the Tuesday of the given week.
export function buildDemo(week, seed = 2027) {
  const rng = random(seed);
  const jobs = JOBS.flatMap((j) => Array(j.people).fill(j.name));
  const members = NAMES.map((nickname, i) => ({ id: `demo${String(i + 1).padStart(2, '0')}`, nickname, slug: nickname.toLowerCase(), code: '', groupId: `g${(i % 4) + 1}`, job: jobs[i] }));
  let groups = SHOPS.map(([business, product, price], i) => ({
    id: `g${i + 1}`, name: `Group ${i + 1}`, order: i + 1, business: week > 5 ? business : `Business ${i + 1}`, product: week > 5 ? product : '', price: week > 5 ? price : 5,
    cash: 0, sharePrice: SETTINGS.sharePrice, sharesSold: 0, soldUnits: 0, soldFor: 0,
  }));
  let cls = { name: 'Demo class', demo: true, code: '', joinOpen: false, settings: { ...SETTINGS }, store: STORE, fund: 0, autoApprove: true, bankDate: '' };
  const accounts = Object.fromEntries(members.map((m) => [m.id, newAccount()]));
  const ledger = []; const bizLedger = []; const reflections = []; const feed = [];
  const reporters = members.filter((m) => m.job === REPORTER);
  const post = (id, date, entry, key) => ledger.push({ key, row: { memberId: id, date, ...entry, cashAfter: accounts[id].cash, savingsAfter: accounts[id].savings } });

  for (const w of WEEKS.filter((x) => x.n < week)) {
    const { date } = w;
    cls = { ...cls, bankDate: date, settings: { ...cls.settings, ...switchesFor(w.n), taxPercent: w.n >= 8 ? 10 : 0 } };
    const s = cls.settings;
    const here = members.filter(() => rng() > 0.07);
    for (const m of members) {
      if (w.n === 1) {
        accounts[m.id] = move(accounts[m.id], { cash: s.start });
        post(m.id, date, { kind: 'Starting credits', memo: '', cash: s.start, savings: 0 }, `start_${m.id}`);
        continue;
      }
      const interest = s.savingsOn ? interestDue(accounts[m.id], date, s.interestPer) : 0;
      if (interest) {
        accounts[m.id] = { ...move(accounts[m.id], { savings: interest }), fresh: { date, amount: interest } };
        post(m.id, date, { kind: 'Interest', memo: '', cash: 0, savings: interest }, `int_${date}_${m.id}`);
      }
      if (here.includes(m)) {
        accounts[m.id] = move(accounts[m.id], { cash: s.pay });
        post(m.id, date, { kind: 'Pay', memo: '', cash: s.pay, savings: 0 }, `pay_${date}_${m.id}`);
      }
    }
    const selling = w.n === 8 || w.n === 11;
    for (const m of [...here, ...(w.n > 3 ? here : [])]) {
      const req = turn(rng, { cls, me: m.id, account: accounts[m.id], members, groups }, { selling });
      if (!req) continue;
      try {
        const group = groups.find((g) => g.id === req.target);
        const other = members.find((x) => x.id === req.target);
        const r = settle({ cls, req: { ...req, memberId: m.id }, date, account: accounts[m.id], group, nickname: m.nickname, payee: other && { account: accounts[other.id], nickname: other.nickname } });
        accounts[m.id] = r.account;
        post(m.id, date, { ...r.entry, ...('delivered' in r.entry ? { delivered: true } : {}) });
        if (r.cls) cls = { ...cls, ...r.cls };
        if (r.payee) { accounts[other.id] = r.payee.account; post(other.id, date, r.payee.entry); }
        if (r.group) {
          groups = groups.map((g) => (g.id === group.id ? { ...g, ...r.group } : g));
          bizLedger.push({ groupId: group.id, date, ...r.biz, cashAfter: r.group.cash });
        }
      } catch (e) { if (!(e instanceof Refusal)) throw e; }
    }
    if (selling) {
      groups = groups.map((g) => {
        if (!g.soldUnits) return g;
        const b = books(g, s);
        for (const m of members) {
          const held = accounts[m.id].shares[g.id] || 0;
          if (!held || !b.perShare) continue;
          accounts[m.id] = move(accounts[m.id], { cash: held * b.perShare });
          post(m.id, date, { kind: 'Share payout', memo: `${held} × ${b.perShare} from ${g.business}`, cash: held * b.perShare, savings: 0 });
        }
        cls = { ...cls, fund: cls.fund + b.tax };
        bizLedger.push({ groupId: g.id, date, kind: 'Sales day settled', memo: `Sales ${b.sales}, costs ${b.costs}, tax ${b.tax}, profit ${b.profit}, paid to investors ${b.paidOut}`, cash: b.cashAfter - g.cash, cashAfter: b.cashAfter });
        return { ...g, cash: b.cashAfter, soldUnits: 0, soldFor: 0 };
      });
    }
    const [kind, title, body] = NEWS[(w.n - 1) % NEWS.length];
    feed.push({ date, kind, title, body, by: reporters[w.n % reporters.length].id, editedBy: '', pinned: false });
    for (const m of members) if (rng() > 0.15) reflections.push({ memberId: m.id, week: w.n, text: pickOne(rng, WRITING[w.n - 1]) });
  }
  return { cls, groups, members, accounts, ledger, bizLedger, reflections, feed };
}
