// The rules of the economy, with no database in sight, so they can be tested alone.
// Every function takes plain data and returns new plain data, or throws a
// Refusal whose message is shown to the student as written.
export class Refusal extends Error {}
const refuse = (msg) => { throw new Refusal(msg); };
export const cr = (n) => `${n} credit${Math.abs(n) === 1 ? '' : 's'}`;

export const newAccount = () => ({ cash: 0, savings: 0, shares: {}, fresh: { date: '', amount: 0 } });

// Savings deposited today do not earn until next time.
const freshToday = (acct, date) => (acct.fresh?.date === date ? acct.fresh.amount : 0);
export function interestDue(acct, date, per) {
  if (!(per > 0)) return 0;
  return Math.floor(Math.max(0, acct.savings - freshToday(acct, date)) / per);
}

export function move(acct, { cash = 0, savings = 0 }) {
  const next = { ...acct, cash: acct.cash + cash, savings: acct.savings + savings };
  if (next.cash < 0) refuse(`That takes ${cr(-cash)}, and you have ${cr(acct.cash)} to spend.`);
  if (next.savings < 0) refuse(`You have ${cr(acct.savings)} in savings.`);
  return next;
}

// ctx: { cls, req, date, account, group?, payee?: {account, nickname}, nickname }
// returns { account, entry, cls?, group?, biz?, payee?: {account, entry} }
export function settle(ctx) {
  const { cls, req, date, account, group, payee } = ctx;
  const s = cls.settings;
  const n = req.amount;
  if (!Number.isInteger(n) || n < 1) refuse('Use a whole number of 1 or more.');
  const on = (flag, what) => { if (!s[flag]) refuse(`${what} is not open yet.`); };

  switch (req.type) {
    case 'deposit': {
      on('savingsOn', 'Saving');
      const next = move(account, { cash: -n, savings: n });
      next.fresh = { date, amount: freshToday(account, date) + n };
      return { account: next, entry: { kind: 'Saved', memo: '', cash: -n, savings: n } };
    }
    case 'withdraw': {
      // Always allowed, so nobody's savings are stuck if saving is switched off.
      const next = move(account, { cash: n, savings: -n });
      next.fresh = { date, amount: Math.max(0, freshToday(account, date) - n) };
      return { account: next, entry: { kind: 'Took from savings', memo: '', cash: n, savings: -n } };
    }
    case 'store': {
      on('storeOn', 'The store');
      const i = cls.store.findIndex((x) => x.id === req.target);
      const item = cls.store[i];
      if (!item) refuse('The store no longer offers that.');
      if (item.price > req.price) refuse(`The price went up to ${cr(item.price)}.`);
      if (item.left !== null && item.left < 1) refuse(`“${item.name}” is sold out.`);
      const store = cls.store.map((x, k) => (k === i && x.left !== null ? { ...x, left: x.left - 1 } : x));
      return {
        account: move(account, { cash: -item.price }), cls: { store },
        entry: { kind: 'Bought a privilege', memo: item.name, cash: -item.price, savings: 0, delivered: false },
      };
    }
    case 'donate':
      on('storeOn', 'The class fund');
      return {
        account: move(account, { cash: -n }), cls: { fund: (cls.fund || 0) + n },
        entry: { kind: 'Donated', memo: s.fundName, cash: -n, savings: 0 },
      };
    case 'pay': {
      on('marketOn', 'Paying classmates');
      if (!payee) refuse('That classmate is no longer in the class.');
      if (req.target === req.memberId) refuse('You can’t pay yourself.');
      const memo = req.memo ? `: ${req.memo}` : '';
      return {
        account: move(account, { cash: -n }),
        entry: { kind: 'Paid a classmate', memo: payee.nickname + memo, cash: -n, savings: 0 },
        payee: {
          account: move(payee.account, { cash: n }),
          entry: { kind: 'Paid by a classmate', memo: ctx.nickname + memo, cash: n, savings: 0 },
        },
      };
    }
    case 'product': {
      on('businessOn', 'The market');
      if (!group) refuse('That business has closed.');
      if (group.price > req.price) refuse(`${group.business} raised its price to ${cr(group.price)}.`);
      const cost = n * group.price;
      return {
        account: move(account, { cash: -cost }),
        entry: { kind: 'Bought from a business', memo: `${n} × ${group.product || 'item'}, ${group.business}`, cash: -cost, savings: 0 },
        group: { cash: group.cash + cost, soldUnits: group.soldUnits + n, soldFor: group.soldFor + cost },
        biz: { kind: 'Sale', memo: `${n} × ${group.product || 'item'}`, cash: cost },
      };
    }
    case 'buyShares': {
      on('sharesOn', 'Investing');
      if (!group) refuse('That business has closed.');
      if (group.sharePrice > req.price) refuse(`Shares in ${group.business} went up to ${cr(group.sharePrice)}.`);
      const left = s.shareCount - group.sharesSold;
      if (n > left) refuse(left > 0 ? `Only ${left} share${left === 1 ? ' is' : 's are'} left in ${group.business}.` : `${group.business} has no shares left.`);
      const cost = n * group.sharePrice;
      const next = move(account, { cash: -cost });
      next.shares = { ...account.shares, [group.id]: (account.shares[group.id] || 0) + n };
      return {
        account: next,
        entry: { kind: 'Bought shares', memo: `${n} in ${group.business}`, cash: -cost, savings: 0 },
        group: { cash: group.cash + cost, sharesSold: group.sharesSold + n },
        biz: { kind: 'Shares sold', memo: `${n} at ${cr(group.sharePrice)}`, cash: cost },
      };
    }
    case 'sellShares': {
      on('sharesOn', 'Investing');
      if (!group) refuse('That business has closed.');
      const held = account.shares[group.id] || 0;
      if (n > held) refuse(`You own ${held} share${held === 1 ? '' : 's'} in ${group.business}.`);
      if (group.sharePrice < req.price) refuse(`Shares in ${group.business} fell to ${cr(group.sharePrice)}.`);
      const value = n * group.sharePrice;
      if (value > group.cash) refuse(`${group.business} does not have enough credits to buy those shares back.`);
      const next = move(account, { cash: value });
      next.shares = { ...account.shares, [group.id]: held - n };
      return {
        account: next,
        entry: { kind: 'Sold shares', memo: `${n} in ${group.business}`, cash: value, savings: 0 },
        group: { cash: group.cash - value, sharesSold: group.sharesSold - n },
        biz: { kind: 'Shares bought back', memo: `${n} at ${cr(group.sharePrice)}`, cash: -value },
      };
    }
    default: return refuse('The bank does not recognize that request.');
  }
}

// Closing a sales day: costs and tax come out of sales, then half of any
// profit is divided equally among the shares people own, in whole credits.
export function books(group, settings) {
  const sales = group.soldFor;
  const costs = group.soldUnits * settings.unitCost;
  const tax = Math.floor((sales * settings.taxPercent) / 100);
  const profit = sales - costs - tax;
  const shares = group.sharesSold;
  // A business that already spent its credits can only pay out what it holds.
  const inHand = Math.max(0, group.cash - costs - tax);
  const pool = Math.min(Math.floor(Math.max(0, profit) / 2), inHand);
  const perShare = shares > 0 ? Math.floor(pool / shares) : 0;
  const paidOut = perShare * shares;
  return { units: group.soldUnits, sales, costs, tax, profit, shares, perShare, paidOut, cashAfter: inHand - paidOut };
}

export const holdings = (acct, groups) =>
  groups.reduce((sum, g) => sum + (acct.shares?.[g.id] || 0) * g.sharePrice, 0);
