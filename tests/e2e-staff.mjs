// The owner, a TA, the private outline and the demo class, in real browsers.
// OUTLINE=path/to/file.json loads a real outline; it is never kept in this repo.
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
}).listen(5198, '127.0.0.1');
const URL_ = 'http://127.0.0.1:5198/microville/';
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
let t; let ta;
const day = (title) => ({ date: '2027-01-26', title, summary: 'Sort cards.', extra: 'A job', teks: 'K.5A', app: 'Open the **bank**.', body: 'Bring cards.\n\n1. **Sort (2 min).** Sort them.\n2. Talk.\n\n| A | B |\n| 1 | 2 |' });
const outline = process.env.OUTLINE ? await readFile(process.env.OUTLINE) : Buffer.from(JSON.stringify({
  microvilleOutline: 1, notes: [{ title: 'Jobs', body: '- One\n- Two' }], weeks: [1, 2].map((n) => ({ n, grade: 'K', tue: day('Needs'), thu: day('Rules') })),
}));
const signIn = async (p, email, pw, label) => {
  await btn(p, 'Instructor sign-in').click();
  await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill(pw); await btn(p, label).click();
};
try {
  t = await visit({ viewport: { width: 1200, height: 850 } });
  await signIn(t, 'prof@example.com', 'correct horse battery', 'Create instructor account');
  await btn(t, 'Make the demo class').click();
  await t.getByText('Nobody here is real').waitFor();
  step('demo class made');
  await btn(t, 'Settings and export').click();
  await t.getByLabel('Name', { exact: true }).fill('Sam'); await t.getByLabel('Email').fill('ta@example.com');
  await btn(t, 'Add instructor').click();
  const pw = await t.locator('.fresh .code').textContent();
  await shot(t, 'owner-settings');
  ta = await visit({ viewport: { width: 1200, height: 850 } });
  await signIn(ta, 'ta@example.com', pw, 'Sign in');
  await btn(ta, 'Outline').click();
  await ta.getByLabel('Outline file').setInputFiles({ name: 'microville-outline.json', mimeType: 'application/json', buffer: outline });
  await btn(ta, 'Open week 1').waitFor();
  await shot(ta, 'ta-outline');
  await ta.getByLabel('Show').selectOption(process.env.OUTLINE ? 'w09' : 'w01');
  await btn(ta, 'Edit Tuesday').click(); await ta.getByLabel('Title').fill('Changed title'); await btn(ta, 'Save').click();
  await ta.getByRole('heading', { name: 'Changed title' }).waitFor();
  await shot(ta, 'ta-week');
  await ta.getByLabel('Show').selectOption('notes'); await shot(ta, 'ta-notes');
  await btn(t, 'Outline').click(); await t.getByRole('heading', { name: 'Changed title' }).waitFor();
  step('TA signed in; outline loaded, edited and shared');
  await btn(ta, 'Settings and export').click();
  assert.equal(await btn(ta, 'Add instructor').count(), 0);

  await btn(t, 'Bank day').click();
  await btn(t, 'Open the bank').click(); await btn(t, 'Close the bank').waitFor();
  await btn(t, 'Pay 19 students').click(); await t.getByText(/^Paid 19 students 190 credits/).waitFor();
  await btn(t, 'Have students take a turn').click();
  await t.getByText(/students sent a request/).waitFor();
  await t.getByText('No requests waiting.').waitFor({ timeout: 30000 });
  await shot(t, 'demo-bankday');
  step('fake students took a turn and it all settled, with two instructor pages open');
  await t.getByLabel('See it as').selectOption({ label: 'Otter' });
  const cash = t.locator('.balances .main strong'); await cash.waitFor();
  const had = Number(await cash.textContent());
  const f = t.locator('form', { hasText: 'Each Tuesday adds' });
  await f.getByLabel('Credits').fill('1'); await btn(f, 'Save').click();
  await t.waitForFunction((n) => document.querySelector('.balances .main strong')?.textContent === String(n), had - 1);
  await btn(t, 'Journal').click(); await t.locator('.journal textarea').fill('Written as Otter.'); await btn(t, 'Save').click(); await t.getByText('Saved.', { exact: true }).waitFor();
  await btn(t, 'My bank').click(); await shot(t, 'demo-student');
  step('acting as a fake student works');
  await t.getByLabel('See it as').selectOption(''); await t.getByText('Start over').click();
  await t.locator('.demo details select').selectOption('4'); await btn(t, 'Erase and restart the demo').click();
  await t.getByText('Rebuilding').waitFor(); await btn(t, 'Open the bank').waitFor({ timeout: 30000 });
  assert.equal(await t.locator('.gate select').inputValue(), '4');
  step('demo restarted at week 4');
  await btn(t, 'Settings and export').click(); await btn(t, 'Remove access').click(); await t.locator('.confirm').getByRole('button', { name: 'Remove access' }).click();
  await ta.getByText('not connected to a class').waitFor();
  step('removing the TA locks them out at once');
  await btn(t, 'Restore access').click(); await ta.getByLabel('Class', { exact: true }).waitFor();
} catch (e) {
  failed = true; console.error(e); console.error(problems.slice(0, 5));
  await t?.screenshot({ path: 'shots/fail-owner.png', fullPage: true }).catch(() => {});
  await ta?.screenshot({ path: 'shots/fail-ta.png', fullPage: true }).catch(() => {});
}
await browser.close(); server.close();
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
