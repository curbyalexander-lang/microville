// A whole class Tuesday in real browsers: one instructor and 19 students.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = createServer(async (q, r) => {
  const path = q.url.split('?')[0].replace(/^\/microville\//, '/');
  try {
    const f = path === '/' ? '/index.html' : path;
    const body = await readFile(new URL('../dist-e2e' + f, import.meta.url));
    r.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }).end(body);
  } catch { r.writeHead(404).end(); }
}).listen(5199, '127.0.0.1');
const URL_ = 'http://127.0.0.1:5199/microville/';
await mkdir('shots', { recursive: true });
const browser = await chromium.launch();
const problems = [];
const visit = async (opts) => {
  const ctx = await browser.newContext({ timezoneId: 'America/Chicago', ...opts });
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => problems.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/400|net::ERR/.test(m.text()) && problems.push(m.text()));
  await p.goto(URL_);
  return p;
};
const shot = async (p, n) => { await p.screenshot({ path: `shots/${n}.png`, fullPage: true }); const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${n} scrolls sideways by ${over}`); };
const btn = (p, name, exact = true) => p.getByRole('button', { name, exact });
const step = (s) => console.log('•', s);
let failed = false;
let t; let first;
try {
  t = await visit({ viewport: { width: 1200, height: 850 } });
  await shot(t, 'signin-wide');
  await btn(t, 'Instructor sign-in').click();
  await t.getByLabel('Email').fill('prof@example.com');
  await t.getByLabel('Password').fill('correct horse battery');
  await btn(t, 'Create instructor account').click();
  await t.getByLabel('Class name').fill('Practice class');
  await btn(t, 'Create class').click();
  const code = (await t.locator('.empty .code').textContent()).trim();
  step(`class made, code ${code}`);

  const kids = [];
  for (let i = 0; i < 19; i += 1) {
    const p = await visit(i % 2 ? { viewport: { width: 390, height: 844 } } : { viewport: { width: 900, height: 800 } });
    if (i === 1) await shot(p, 'signin-phone');
    await btn(p, 'Open an account').click();
    await p.getByLabel('Class code').fill(code.toLowerCase());
    await p.getByLabel('Nickname').fill(`Student ${i + 1}`);
    await p.getByLabel('Password').fill('password-' + i);
    await btn(p, 'Open account').click();
    await p.getByText('Account history').waitFor();
    kids.push(p);
  }
  first = kids[1];
  step('19 students joined');
  const cash = (p) => p.locator('.balances .main strong');
  const seen = (p, n) => p.waitForFunction((v) => document.querySelector('.balances .main strong')?.textContent === String(v), n);
  await shot(first, 'student-new');

  await t.getByRole('button', { name: 'Students', exact: true }).click();
  await btn(t, 'Sort 19 into groups at random').click();
  await t.getByText('Sorted 19 students into groups.').waitFor();
  const sizes = await t.locator('p.fine').first().textContent();
  assert.deepEqual(sizes.match(/: \d+/g).map((x) => +x.slice(2)).sort(), [4, 5, 5, 5]);
  step(sizes);
  await t.getByLabel('Job for Student 2', { exact: true }).selectOption('Banker');
  await shot(t, 'teacher-students');
  await btn(t, 'Settings and export').click();
  for (const x of ['Pay a classmate', 'Privileges store', 'Savings accounts', 'Group businesses', 'Shares']) {
    const box = t.locator('.switches label', { hasText: x }).locator('input');
    await box.click();
  }
  await first.getByRole('button', { name: 'Businesses' }).waitFor();
  await shot(t, 'teacher-settings');

  await t.getByRole('button', { name: /^Bank day/ }).click();
  await btn(t, 'Open the bank').click();
  if (await btn(t, 'Open for today').count()) await btn(t, 'Open for today').click();
  await btn(t, 'Close the bank').waitFor();
  await btn(t, 'Give starting credits (10 each, once)').click();
  await t.getByText('Gave 19 students 10 credits to start.').waitFor();
  await t.getByRole('checkbox', { name: /^Student 19/ }).uncheck();
  await btn(t, 'Pay 18 students').click();
  await t.getByText('Paid 18 students 180 credits.').waitFor();
  await Promise.all(kids.map((k, i) => seen(k, i === 18 ? 10 : 20)));
  step('starting credits and payday reached all 19 screens');
  await shot(t, 'teacher-bankday');

  // Everyone saves 4 at the same moment.
  const began = Date.now();
  await Promise.all(kids.map(async (k) => {
    const f = k.locator('form', { hasText: 'Each Tuesday adds' });
    await f.getByLabel('Credits').fill('4');
    await f.getByRole('button', { name: 'Save', exact: true }).click();
  }));
  await Promise.all(kids.map((k, i) => seen(k, i === 18 ? 6 : 16)));
  step(`19 deposits at once settled in ${((Date.now() - began) / 1000).toFixed(1)}s`);

  const payForm = first.locator('form', { hasText: 'For what' });
  await payForm.getByLabel('Who').selectOption({ label: 'Student 1' });
  await payForm.getByLabel('Credits').fill('3');
  await payForm.getByLabel('For what').fill('a sketch');
  await btn(payForm, 'Pay').click();
  await seen(first, 13); await seen(kids[0], 19);
  await btn(first, 'Store').click();
  await shot(first, 'student-store');
  await first.locator('.shelf li', { hasText: 'Choose your seat' }).getByRole('button').click();
  await t.getByRole('button', { name: /^Store/ }).click();
  await t.getByText('bought “Choose your seat for the day”').waitFor();
  await shot(t, 'teacher-store');
  await btn(t, 'Delivered').click();
  await t.getByText('Nothing owed.').waitFor();

  await btn(first, 'Businesses').click();
  const own = first.locator('section.card');
  await own.getByLabel('What you sell').fill('Bookmarks');
  await own.getByLabel('What you sell').blur();
  await own.getByText('Saved for your whole group.').waitFor();
  const biz = await own.getByLabel('Name').inputValue();
  const shopOf = (p) => p.locator('article.shop', { hasText: biz });
  await btn(kids[0], 'Businesses').click();
  await shopOf(kids[0]).getByLabel('Shares').fill('2');
  await btn(shopOf(kids[0]), 'Invest 10').click();
  await shopOf(kids[0]).getByText('You own 2.').waitFor();
  await btn(kids[2], 'Businesses').click();
  await shopOf(kids[2]).getByLabel('How many').fill('3');
  await btn(shopOf(kids[2]), 'Buy for 15').click();
  await btn(kids[2], 'My bank').click(); await seen(kids[2], 1);
  await shot(first, 'student-town');
  await btn(t, 'Businesses').click();
  const desk = t.locator('article.shop').filter({ hasText: 'Sales (3 items)' });
  await desk.waitFor();
  await shot(t, 'teacher-business');
  await btn(desk, 'Settle and pay investors').click();
  await t.getByText('Settled. Profit 9, and 4 credits paid to investors.').waitFor();
  await btn(kids[0], 'My bank').click(); await seen(kids[0], 13);
  step('market, store, shares and payout work');

  await btn(first, 'Journal').click();
  assert.equal(await first.getByLabel('Week').locator('option').count(), 1, 'later weeks must stay hidden');
  await first.getByLabel('People have jobs').fill('I saved 4 credits so I can earn interest.');
  await btn(first, 'Save').click(); await first.getByText('Saved.', { exact: true }).waitFor();
  await shot(first, 'student-journal');
  await btn(first, 'My bank').click(); await shot(first, 'student-bank');
  await btn(t, 'Journal').click(); await t.getByLabel('Week').selectOption('1');
  await t.getByText('I saved 4 credits').waitFor();
  await btn(t, 'Settings and export').click();
  const [dl] = await Promise.all([t.waitForEvent('download'), btn(t, 'Download spreadsheet').click()]);
  const csv = await readFile(await dl.path(), 'utf8');
  assert.equal(csv.split('\r\n').length, 20); assert.match(csv, /I saved 4 credits/);
  step(`export ${dl.suggestedFilename()} has 19 rows`);

  await t.getByRole('button', { name: 'Students', exact: true }).click();
  await t.locator('tr', { has: t.getByText('Student 2', { exact: true }) }).getByRole('button', { name: 'Open' }).click();
  await btn(t, 'Reset password').click(); await btn(t, 'Make a new password').click();
  const pw = await t.locator('.fresh .code').textContent();
  await shot(t, 'teacher-person');
  await btn(first, 'Sign out').click();
  await first.getByLabel('Class code').fill(code); await first.getByLabel('Nickname').fill('student 2'); await first.getByLabel('Password').fill('password-1');
  await btn(first, 'Sign in').click(); await first.getByText('did not match').waitFor();
  await first.getByLabel('Password').fill(pw); await btn(first, 'Sign in').click(); await seen(first, 8);
  step('password reset keeps the account');

  await t.getByRole('button', { name: /^Bank day/ }).click(); await btn(t, 'Close the bank').click();
  await first.getByText('The bank is closed.').waitFor();
  assert.deepEqual(problems.filter((x) => !/auth\/wrong-password/.test(x)), []);
  await btn(t, 'Settings and export').click();
  await t.getByText('Delete this class').click(); await t.getByLabel('Type Practice class to confirm').fill('Practice class');
  await btn(t, 'Delete Practice class').click();
  await t.getByRole('heading', { name: 'Set up a class' }).waitFor();
  step('class deleted cleanly');
} catch (e) {
  failed = true; console.error(e); console.error(problems.slice(0, 5));
  await t?.screenshot({ path: 'shots/fail-teacher.png', fullPage: true }).catch(() => {});
  await first?.screenshot({ path: 'shots/fail-student.png', fullPage: true }).catch(() => {});
}
await browser.close(); server.close();
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
