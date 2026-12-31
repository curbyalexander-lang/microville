import { useEffect, useState } from 'preact/hooks';
import { collection } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { deletePost, savePost } from '../lib/bank.js';
import { niceDate, today } from '../lib/plan.js';
import { Confirm, Field, Note, useAction, useLive } from './shared.jsx';

const useFeed = (classId) => useLive(() => collection(db, 'classes', classId, 'feed'), [classId]);
const day = (t) => niceDate(today(t.toDate()));
export const nameOf = (members, id) => (id === 'staff' ? 'Instructor' : members.find((m) => m.id === id)?.nickname || 'A former classmate');

// How many posts are newer than the last time this student looked.
export function useUnseen(classId, me, looking) {
  const feed = useFeed(classId);
  const key = `microville-news-${classId}-${me}`;
  const [seen, setSeen] = useState(() => Number(localStorage.getItem(key)) || 0);
  const newest = Math.max(0, ...(feed || []).map((p) => p.createdAt.toMillis()));
  useEffect(() => { if (looking && newest > seen) { localStorage.setItem(key, String(newest)); setSeen(newest); } }, [looking, newest]);
  return looking ? 0 : (feed || []).filter((p) => p.by !== me && p.createdAt.toMillis() > seen).length;
}

// Web addresses become links. Nothing else in a post is treated as code.
function Linked({ text }) {
  return <p class="body">{text.split(/(https?:\/\/[^\s<>"]+)/g).map((t, i) => {
    if (i % 2 === 0) return t;
    const end = t.match(/[.,;:!?)\]]+$/)?.[0] || '';
    const url = t.slice(0, t.length - end.length);
    return <span key={i}><a href={url} target="_blank" rel="noopener noreferrer">{url}</a>{end}</span>;
  })}</p>;
}

export function News({ classId, me, members, canPost }) {
  const feed = useFeed(classId);
  const [editing, setEditing] = useState('');
  const act = useAction();
  if (feed === undefined) return <p class="wait">Opening the news…</p>;
  if (feed === null) return <p>{me === 'staff' ? 'To open the Newsfeed, publish the newest security rules in Firebase, then reload this page.' : 'The Newsfeed is not open yet.'}</p>;
  const staff = me === 'staff';
  const posts = [...feed].sort((a, b) => b.pinned - a.pinned || b.createdAt - a.createdAt);
  return <section><div class="row between"><h2>Newsfeed</h2>{canPost && !editing && <button onClick={() => setEditing('new')}>New post</button>}</div>
    {canPost && <p class="fine">{staff ? 'You and the current News Reporters can post here. Only instructors can change an instructor’s post.' : 'You’re a News Reporter, so you can post and edit here.'}</p>}
    {canPost && editing === 'new' && <Editor {...{ classId, me }} onDone={() => setEditing('')} />}
    <Note action={act} />
    {!posts.length && <p class="empty">No news yet.</p>}
    {posts.map((p) => (canPost && editing === p.id ? <Editor key={p.id} {...{ classId, me }} old={p} onDone={() => setEditing('')} />
      : <article key={p.id} class={`post ${p.pinned ? 'pinned' : ''}`}><p class="kind">{p.pinned && 'Pinned. '}{p.kind}</p><h3>{p.title}</h3>{p.body && <Linked text={p.body} />}
        <p class="fine">{nameOf(members, p.by)}, {day(p.createdAt)}{p.editedBy && `. Edited by ${nameOf(members, p.editedBy)}, ${day(p.updatedAt)}`}</p>
        {canPost && (staff || p.by !== 'staff') && <div class="row"><button class="quiet" onClick={() => setEditing(p.id)}>Edit</button>
          {staff && <button class="quiet" disabled={act.busy} onClick={() => act.run(() => savePost(classId, me, { ...p, pinned: !p.pinned }, p))}>{p.pinned ? 'Unpin' : 'Pin to top'}</button>}
          <Confirm ask="Delete this post for everyone?" yes="Delete post" onYes={() => act.run(() => deletePost(classId, p.id))}>Delete</Confirm></div>}</article>))}</section>;
}

function Editor({ classId, me, old, onDone }) {
  const [d, setD] = useState({ kind: old?.kind || 'Announcement', title: old?.title || '', body: old?.body || '', pinned: old?.pinned || false });
  const act = useAction();
  const set = (k) => (e) => setD({ ...d, [k]: e.currentTarget.value });
  return <form class="card" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await savePost(classId, me, d, old); onDone(); }); }}>
    <Field label="Type"><select value={d.kind} onChange={set('kind')}><option>Instructions</option><option>Announcement</option></select></Field>
    <Field label="Headline"><input value={d.title} maxLength={120} onInput={set('title')} required /></Field>
    <Field label="Details" hint="Paste a full web address, starting with https://, to make a link."><textarea rows={6} maxLength={5000} value={d.body} onInput={set('body')} /></Field>
    <div class="row"><button disabled={act.busy || !d.title.trim()}>{old ? 'Save changes' : 'Post'}</button><button type="button" class="quiet" onClick={onDone}>Cancel</button></div><Note action={act} /></form>;
}
