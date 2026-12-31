import { FINAL, WEEKS } from './plan.js';
import { holdings } from './engine.js';

// Student text that starts like a formula is defused, so a spreadsheet shows it
// rather than running it.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows) => '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n');

const byName = (a, b) => a.nickname.localeCompare(b.nickname, 'en', { numeric: true });
const millis = (t) => t?.toMillis?.() ?? 0;
export const byTime = (a, b) => millis(a.at) - millis(b.at);
const when = (t) => (t?.toDate ? t.toDate().toLocaleString('en-US') : '');
const groupName = (groups, id) => groups.find((g) => g.id === id)?.name || '';
const allWeeks = [...WEEKS, FINAL];
const label = (w) => (w.n === 14 ? 'Final' : `Week ${w.n}`);

// One row per student: who wrote what, and what their account did.
export function gradingRows({ members, accounts, groups, ledger, reflections, feed = [], photos = [] }) {
  const texts = new Map(reflections.map((r) => [r.id, r]));
  const head = ['Nickname', 'Group', 'Job', 'Sentences written', ...allWeeks.map((w) => `${label(w)}: ${w.idea}`),
    'Paydays', 'Account entries', 'To spend', 'Savings', 'Share value', 'News posts', 'Photos added'];
  return [head, ...[...members].sort(byName).map((m) => {
    const a = accounts.find((x) => x.id === m.id) || { cash: 0, savings: 0, shares: {} };
    const mine = ledger.filter((l) => l.memberId === m.id);
    const written = allWeeks.map((w) => texts.get(`${m.id}_${w.n}`)?.text?.trim() || '');
    return [m.nickname, groupName(groups, m.groupId), m.job, written.slice(0, 13).filter(Boolean).length, ...written,
      mine.filter((l) => l.kind === 'Pay').length, mine.length, a.cash, a.savings, holdings(a, groups),
      feed.filter((f) => f.by === m.id).length, photos.filter((p) => p.by === m.id).length];
  })];
}

export function ledgerRows({ members, ledger }) {
  const name = Object.fromEntries(members.map((m) => [m.id, m.nickname]));
  return [['Date', 'Nickname', 'What happened', 'Details', 'Spending change', 'Savings change', 'To spend after', 'Savings after'],
    ...[...ledger].sort(byTime).map((l) => [l.date, name[l.memberId] || '(removed)', l.kind, l.memo, l.cash, l.savings, l.cashAfter, l.savingsAfter])];
}

export function businessRows({ groups, bizLedger }) {
  return [['Date', 'Group', 'Business', 'What happened', 'Details', 'Change', 'Credits after'],
    ...[...bizLedger].sort(byTime).map((l) => {
      const g = groups.find((x) => x.id === l.groupId);
      return [l.date, g?.name || '', g?.business || '', l.kind, l.memo, l.cash, l.cashAfter];
    })];
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A printable page per student: their writing, then their account history.
export function portfolioHtml(cls, { members, accounts, groups, ledger, reflections, feed = [], photos = [] }) {
  const pages = [...members].sort(byName).map((m) => {
    const a = accounts.find((x) => x.id === m.id) || { cash: 0, savings: 0, shares: {} };
    const notes = allWeeks.map((w) => {
      const r = reflections.find((x) => x.id === `${m.id}_${w.n}`);
      return r?.text?.trim() ? `<dt>${label(w)}: ${esc(w.idea)}</dt><dd>${esc(r.text)}<small>Last saved ${esc(when(r.updatedAt))}</small></dd>` : '';
    }).join('');
    const posts = feed.filter((f) => f.by === m.id).map((f) => `<dt>${esc(f.title)}</dt><dd>${esc(f.body)}</dd>`).join('');
    const pics = photos.filter((p) => p.by === m.id).map((p) => `<li>Week ${p.week}: ${esc(p.caption || 'No caption')}</li>`).join('');
    const rows = ledger.filter((l) => l.memberId === m.id).sort(byTime).map((l) =>
      `<tr><td>${esc(l.date)}</td><td>${esc(l.kind)}${l.memo ? ` (${esc(l.memo)})` : ''}</td><td>${l.cash}</td><td>${l.savings}</td><td>${l.cashAfter}</td><td>${l.savingsAfter}</td></tr>`).join('');
    return `<section><h2>${esc(m.nickname)}</h2><p>${esc(groupName(groups, m.groupId) || 'No group')}${m.job ? `, ${esc(m.job)}` : ''}. ${a.cash} to spend, ${a.savings} saved, ${holdings(a, groups)} in shares.</p>
<h3>Writing</h3>${notes ? `<dl>${notes}</dl>` : '<p>Nothing written yet.</p>'}
${posts ? `<h3>Newsfeed posts</h3><dl>${posts}</dl>` : ''}${pics ? `<h3>Photos added</h3><ul>${pics}</ul>` : ''}
<h3>Account history</h3>${rows ? `<table><tr><th>Date</th><th>What happened</th><th>Spending</th><th>Savings</th><th>To spend after</th><th>Savings after</th></tr>${rows}</table>` : '<p>No entries yet.</p>'}</section>`;
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(cls.name)} portfolios</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#182420}section{break-after:page;margin-bottom:4rem}h2{border-bottom:2px solid}dt{font-weight:700;margin-top:.8rem}dd{margin:0;white-space:pre-wrap}small{display:block;color:#5b6a64}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccd6d1;padding:.3rem .4rem;text-align:left}</style>
<h1>${esc(cls.name)}</h1>${pages}</html>`;
}

export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
