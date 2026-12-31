import test from 'node:test';
import assert from 'node:assert/strict';
import { books, interestDue, newAccount, settle } from '../web/src/lib/engine.js';
import { toCsv, gradingRows, portfolioHtml } from '../web/src/lib/export.js';
import { SETTINGS, STORE, WEEKS } from '../web/src/lib/plan.js';

const allOn = { ...SETTINGS, marketOn: true, storeOn: true, savingsOn: true, businessOn: true, sharesOn: true };
const cls = (s = {}) => ({ settings: { ...allOn, ...s }, store: STORE, fund: 0 });
const acct = (o) => ({ ...newAccount(), ...o });
const biz = (o) => ({ id: 'g1', business: 'Bookmark Co', product: 'bookmark', price: 6, cash: 0, sharePrice: 5, sharesSold: 0, soldUnits: 0, soldFor: 0, ...o });
const go = (req, extra = {}) => settle({ cls: cls(extra.s), date: '2027-03-09', nickname: 'Fern', req: { memberId: 'a', target: '', price: 0, amount: 1, ...req }, ...extra });

test('all 13 class days in the plan are Tuesdays', () => {
  assert.equal(WEEKS.length, 13);
  for (const w of WEEKS) assert.equal(new Date(w.date + 'T12:00:00').getDay(), 2, w.date);
});

test('interest: 1 per full 10, starting the week after the deposit', () => {
  const a = go({ type: 'deposit', amount: 25 }, { account: acct({ cash: 30 }) }).account;
  assert.deepEqual([a.cash, a.savings], [5, 25]);
  assert.equal(interestDue(a, '2027-03-09', 10), 0);
  assert.equal(interestDue(a, '2027-03-23', 10), 2);
  const b = go({ type: 'withdraw', amount: 10 }, { account: a }).account;
  assert.equal(interestDue(b, '2027-03-09', 10), 0);
  assert.equal(interestDue(b, '2027-03-23', 10), 1);
});

test('nobody can overspend or use fractions, negatives or closed features', () => {
  const account = acct({ cash: 4, savings: 3 });
  assert.throws(() => go({ type: 'deposit', amount: 5 }, { account }), /you have 4 credits/);
  assert.throws(() => go({ type: 'withdraw', amount: 4 }, { account }), /3 credits in savings/);
  assert.throws(() => go({ type: 'deposit', amount: -1 }, { account }), /whole number/);
  assert.throws(() => go({ type: 'deposit', amount: 1.5 }, { account }), /whole number/);
  assert.throws(() => go({ type: 'deposit', amount: 1 }, { account, s: { savingsOn: false } }), /not open yet/);
});

test('store: price rises are refused and limited privileges sell out', () => {
  const store = [{ id: 's1', name: 'Seat', price: 5, left: 1 }];
  const c = { ...cls(), store };
  const r = settle({ cls: c, date: 'd', account: acct({ cash: 9 }), req: { memberId: 'a', type: 'store', target: 's1', amount: 1, price: 5 } });
  assert.equal(r.account.cash, 4);
  assert.equal(r.cls.store[0].left, 0);
  assert.throws(() => settle({ cls: { ...c, ...r.cls }, date: 'd', account: r.account, req: { memberId: 'a', type: 'store', target: 's1', amount: 1, price: 5 } }), /sold out/);
  assert.throws(() => settle({ cls: c, date: 'd', account: acct({ cash: 9 }), req: { memberId: 'a', type: 'store', target: 's1', amount: 1, price: 4 } }), /price went up/);
});

test('credits are never created or lost when they change hands', () => {
  const pay = go({ type: 'pay', amount: 3, target: 'b' }, { account: acct({ cash: 5 }), payee: { nickname: 'Moss', account: acct({ cash: 1 }) } });
  assert.equal(pay.account.cash + pay.payee.account.cash, 6);
  const buy = go({ type: 'buyShares', amount: 4, target: 'g1', price: 5 }, { account: acct({ cash: 20 }), group: biz() });
  assert.deepEqual([buy.account.cash, buy.group.cash, buy.account.shares.g1, buy.group.sharesSold], [0, 20, 4, 4]);
  const sell = go({ type: 'sellShares', amount: 4, target: 'g1', price: 5 }, { account: buy.account, group: biz(buy.group) });
  assert.deepEqual([sell.account.cash, sell.group.cash, sell.group.sharesSold], [20, 0, 0]);
});

test('shares: limited to the number for sale, and buybacks need cash', () => {
  assert.throws(() => go({ type: 'buyShares', amount: 3, target: 'g1', price: 5 }, { account: acct({ cash: 99 }), group: biz({ sharesSold: 8 }) }), /Only 2 shares are left/);
  assert.throws(() => go({ type: 'sellShares', amount: 1, target: 'g1', price: 5 }, { account: acct({ shares: { g1: 1 } }), group: biz({ cash: 4 }) }), /does not have enough/);
  assert.throws(() => go({ type: 'sellShares', amount: 2, target: 'g1', price: 5 }, { account: acct({ shares: { g1: 1 } }), group: biz({ cash: 40 }) }), /You own 1 share /);
});

test('payout matches the worked example in the plan', () => {
  const b = books(biz({ cash: 110, soldUnits: 10, soldFor: 60, sharesSold: 10 }), allOn);
  assert.deepEqual([b.costs, b.profit, b.perShare, b.paidOut, b.cashAfter], [20, 40, 2, 20, 70]);
  const taxed = books(biz({ cash: 60, soldUnits: 10, soldFor: 60, sharesSold: 10 }), { ...allOn, taxPercent: 10 });
  assert.deepEqual([taxed.tax, taxed.profit, taxed.perShare], [6, 34, 1]);
  const loss = books(biz({ cash: 5, soldUnits: 10, soldFor: 10, sharesSold: 3 }), allOn);
  assert.deepEqual([loss.profit, loss.paidOut, loss.cashAfter], [-10, 0, 0]);
});

test('exports defuse spreadsheet formulas and HTML', () => {
  assert.match(toCsv([['=HYPERLINK("x")', -5, 'a,b']]), /"'=HYPERLINK\(""x""\)",-5,"a,b"/);
  const data = { members: [{ id: 'a', nickname: 'Fern', groupId: null, job: '' }], accounts: [], groups: [], ledger: [], reflections: [{ id: 'a_1', memberId: 'a', week: 1, text: '<script>x</script>' }] };
  assert.equal(gradingRows(data)[1][3], 1);
  assert.ok(!portfolioHtml({ name: 'C' }, data).includes('<script>'));
});

test('the demo class is consistent at every starting week', async () => {
  const { buildDemo } = await import('../web/src/lib/demo.js');
  for (const { n } of WEEKS) {
    const d = buildDemo(n);
    for (const m of d.members) assert.ok(d.accounts[m.id].cash >= 0 && d.accounts[m.id].savings >= 0);
    for (const g of d.groups) {
      assert.ok(g.cash >= 0 && g.sharesSold <= 10);
      assert.equal(d.members.reduce((t, m) => t + (d.accounts[m.id].shares[g.id] || 0), 0), g.sharesSold);
    }
  }
});
