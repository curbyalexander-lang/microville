import { useState } from 'preact/hooks';
import { DEMO, sendRequest, startDemo } from '../lib/bank.js';
import { turn } from '../lib/demo.js';
import { niceDate, WEEKS } from '../lib/plan.js';
import { Field, Note, useAction } from './shared.jsx';

const WeekPicker = ({ value, onValue }) => <select value={value} onChange={(e) => onValue(Number(e.currentTarget.value))}>
  {WEEKS.map((w) => <option key={w.n} value={w.n}>Week {w.n}, {niceDate(w.date)}{w.n === 1 ? ' (nothing has happened yet)' : ''}</option>)}</select>;

export function MakeDemo({ onMade }) {
  const [week, setWeek] = useState(8);
  const act = useAction();
  return <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => onMade(await startDemo(week))); }}>
    <h2>Make the demo class</h2><p>It has 19 invented students with groups, jobs, balances and journals. You can open the bank for any week and act as any student. It has no class code, so real students can’t join it or see it.</p>
    <Field label="Start just before" hint="Everything up to that Tuesday will already have happened."><WeekPicker value={week} onValue={setWeek} /></Field>
    <button disabled={act.busy}>{act.busy ? 'Making the class…' : 'Make the demo class'}</button><Note action={act} /></form>;
}

export function DemoBar({ ctx, viewing, onView, onReset }) {
  const { cls, members, groups, acct, open } = ctx;
  const [week, setWeek] = useState(8);
  const act = useAction();
  const others = members.filter((m) => m.id !== viewing);
  const play = () => act.run(async () => {
    const wants = others.map((m) => [m.id, acct[m.id] && turn(Math.random, { cls, me: m.id, account: acct[m.id], members, groups })]).filter(([, r]) => r);
    await Promise.all(wants.map(([id, r]) => sendRequest(DEMO, id, r)));
    return wants.length;
  }, (n) => `${n} students sent a request.`);
  return <section class="demo" aria-label="Demo controls"><p><b>Demo class.</b> Nobody here is real, and students can’t see it.</p>
    <div class="deal"><Field label="See it as"><select value={viewing} onChange={(e) => onView(e.currentTarget.value)}><option value="">Instructor</option>{members.map((m) => <option key={m.id} value={m.id}>{m.nickname}</option>)}</select></Field>
      <button disabled={!open || act.busy} onClick={play}>{viewing ? 'Have the others take a turn' : 'Have students take a turn'}</button>
      <details><summary>Start over</summary><Field label="Go to just before"><WeekPicker value={week} onValue={setWeek} /></Field>
        <button class="danger solid" disabled={act.busy} onClick={() => { onReset(true); act.run(() => startDemo(week, cls)).finally(() => onReset(false)); }}>Erase and restart the demo</button></details></div>
    {!open && <p class="fine">Open the bank on Bank day to let credits move.</p>}<Note action={act} /></section>;
}
