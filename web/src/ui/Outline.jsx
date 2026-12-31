import { useState } from 'preact/hooks';
import { collection } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { importOutline, saveGuide } from '../lib/bank.js';
import { niceDate } from '../lib/plan.js';
import { Field, Note, useAction, useLive } from './shared.jsx';

// Just enough formatting for lesson notes: **bold**, lists and tables.
const inline = (s) => s.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t));
export function Text({ text }) {
  return <div class="prose">{text.split(/\n\s*\n/).filter((b) => b.trim()).map((block, i) => {
    const lines = block.trim().split('\n');
    if (lines.every((l) => /^\d+\. /.test(l))) return <ol key={i}>{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\d+\. /, ''))}</li>)}</ol>;
    if (lines.every((l) => /^- /.test(l))) return <ul key={i}>{lines.map((l, k) => <li key={k}>{inline(l.slice(2))}</li>)}</ul>;
    if (lines.every((l) => /^\|.*\|$/.test(l))) {
      const [head, ...rows] = lines.map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
      return <div class="scroll" key={i}><table class="ledger"><thead><tr>{head.map((c, k) => <th key={k}>{inline(c)}</th>)}</tr></thead><tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>;
    }
    return <p key={i}>{lines.flatMap((l, k) => (k ? [<br key={k} />, ...inline(l)] : inline(l)))}</p>;
  })}</div>;
}

export function Outline() {
  const guide = useLive(() => collection(db, 'guide'), []);
  const [view, setView] = useState('all');
  if (guide === undefined) return <p class="wait">Opening the outline…</p>;
  if (guide === null) return <p>The database is not letting anyone read the outline yet. The site owner needs to publish the newest security rules in Firebase, then reload this page.</p>;
  const weeks = guide.filter((g) => g.n).sort((a, b) => a.n - b.n);
  const notes = guide.find((g) => g.id === 'notes');
  if (!weeks.length) return <Import />;
  const week = weeks.find((w) => w.id === view);
  const at = weeks.indexOf(week);
  const go = (id) => { setView(id); scrollTo({ top: 0 }); };
  return <>
    <div class="row between"><Field label="Show"><select value={view} onChange={(e) => go(e.currentTarget.value)}><option value="all">All 13 weeks</option>
      {weeks.map((w) => <option key={w.id} value={w.id}>Week {w.n}: {w.tue.title} / {w.thu.title}</option>)}<option value="notes">Notes for the whole project</option></select></Field>
      <p class="fine">Only instructors can see this page.</p></div>
    {view === 'all' && <Overview weeks={weeks} go={go} />}
    {week && <><div class="row between"><h2>Week {week.n}, {week.grade}</h2><div class="row">
      <button class="quiet" disabled={at === 0} onClick={() => go(weeks[at - 1].id)}>Previous week</button><button class="quiet" disabled={at === weeks.length - 1} onClick={() => go(weeks[at + 1].id)}>Next week</button></div></div>
      <div class="days"><Day key={week.id + 't'} id={week.id} field="tue" day={week.tue} name="Tuesday" unit="Economy" /><Day key={week.id + 'h'} id={week.id} field="thu" day={week.thu} name="Thursday" unit="Citizenship" /></div></>}
    {view === 'notes' && notes?.items.map((x, i) => <NoteItem key={i} items={notes.items} i={i} />)}
    {view === 'all' && <details class="foot"><summary>Replace the outline from a file</summary><p>This overwrites every week, including changes made here.</p><Import again /></details>}
  </>;
}

function Import({ again }) {
  const act = useAction();
  const load = (e) => { const [f] = e.currentTarget.files; if (f) act.run(async () => importOutline(await f.text()), (n) => `Loaded ${n} weeks.`); e.currentTarget.value = ''; };
  return <section class={again ? '' : 'card'}>{!again && <><h2>Load the outline</h2><p>The outline is kept in your private database, not in the website’s files, where students could find it. Choose <b>microville-outline.json</b> once and it stays here for you and your TA.</p></>}
    <Field label="Outline file"><input type="file" accept=".json,application/json" disabled={act.busy} onChange={load} /></Field><Note action={act} /></section>;
}

function Overview({ weeks, go }) {
  return <div class="weeks">{weeks.map((w) => <article key={w.id}><div class="wk"><h2>Week {w.n}</h2><p>{w.grade}</p><button class="quiet" aria-label={`Open week ${w.n}`} onClick={() => go(w.id)}>Open</button></div>
    {[w.tue, w.thu].map((d, i) => <div key={i}><h3><small>{i ? 'Thu' : 'Tue'}, {niceDate(d.date)}</small>{d.title}</h3><p>{i ? <><b>New factor:</b> {d.extra}</> : d.summary}</p><p>{i ? <><b>Groups decide:</b> {d.summary}</> : <><b>New:</b> {d.extra}</>}</p></div>)}</article>)}</div>;
}

function Day({ id, field, day, name, unit }) {
  const [draft, setDraft] = useState(null);
  const act = useAction();
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.currentTarget.value });
  if (draft) {
    return <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await saveGuide(id, { [field]: draft }); setDraft(null); }); }}>
      <h3>{name}, {niceDate(day.date)}</h3><Field label="Title"><input value={draft.title} onInput={set('title')} required /></Field><Field label="TEKS"><input value={draft.teks} onInput={set('teks')} /></Field>
      <Field label={field === 'tue' ? 'What students do' : 'Groups decide'}><textarea rows={3} value={draft.summary} onInput={set('summary')} /></Field>
      <Field label={field === 'tue' ? 'New in the economy' : 'New factor'}><textarea rows={2} value={draft.extra} onInput={set('extra')} /></Field>
      {field === 'tue' && <Field label="In Microville"><textarea rows={3} value={draft.app} onInput={set('app')} /></Field>}
      <Field label="Steps" hint="Leave a blank line between paragraphs. Start steps with 1. and put ** around bold words."><textarea rows={14} value={draft.body} onInput={set('body')} /></Field>
      <div class="row"><button disabled={act.busy}>Save</button><button type="button" class="quiet" onClick={() => setDraft(null)}>Cancel</button></div><Note action={act} /></form>;
  }
  return <article class="card day"><div class="row between"><h3><small>{unit}: {name}, {niceDate(day.date)}</small>{day.title}</h3><button class="quiet" aria-label={`Edit ${name}`} onClick={() => setDraft({ ...day })}>Edit</button></div>
    <p><b>{field === 'tue' ? 'New in the economy:' : 'New factor:'}</b> {day.extra}</p><p><b>{field === 'tue' ? 'What students do:' : 'Groups decide:'}</b> {day.summary}</p>
    <Text text={day.body} />{day.app && <div class="inapp"><h4>In Microville</h4><Text text={day.app} /></div>}<p class="fine">TEKS {day.teks}</p></article>;
}

function NoteItem({ items, i }) {
  const [draft, setDraft] = useState(null);
  const act = useAction();
  if (draft !== null) {
    return <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await saveGuide('notes', { items: items.map((x, k) => (k === i ? { ...x, body: draft } : x)) }); setDraft(null); }); }}>
      <Field label={items[i].title}><textarea rows={12} value={draft} onInput={(e) => setDraft(e.currentTarget.value)} /></Field><div class="row"><button disabled={act.busy}>Save</button><button type="button" class="quiet" onClick={() => setDraft(null)}>Cancel</button></div><Note action={act} /></form>;
  }
  return <section><div class="row between"><h2>{items[i].title}</h2><button class="quiet" onClick={() => setDraft(items[i].body)}>Edit</button></div><Text text={items[i].body} /></section>;
}
