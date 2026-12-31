import { useEffect, useRef, useState } from 'preact/hooks';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { addPhoto, deletePhoto, editPhoto, fullPhoto } from '../lib/bank.js';
import { Refusal } from '../lib/engine.js';
import { currentWeek, niceDate, today, WEEKS } from '../lib/plan.js';
import { nameOf } from './News.jsx';
import { Confirm, Field, Note, useAction, useLive } from './shared.jsx';

const src = (bytes) => `data:image/jpeg;base64,${bytes.toBase64()}`;

// Redraws a picture smaller. This also drops hidden details that phones store
// inside photos, such as where they were taken.
async function shrink(bitmap, side, max) {
  for (let size = side, q = 0.82; ; size = Math.round(size * 0.85), q = Math.max(0.5, q - 0.08)) {
    const k = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bitmap, 0, 0, c.width, c.height);
    const blob = await new Promise((done) => { c.toBlob(done, 'image/jpeg', q); });
    if (!blob) throw new Refusal('This browser could not prepare that photo. Try another browser.');
    if (blob.size <= max) return new Uint8Array(await blob.arrayBuffer());
  }
}
async function prepare(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Refusal(`“${file.name}” can’t be opened as a photo. Save it as a JPEG or PNG and try again.`); }
  try {
    return { data: await shrink(bitmap, 1600, 600000), thumb: await shrink(bitmap, 360, 40000) };
  } finally { bitmap.close(); }
}

const Details = ({ d, setD, groups }) => <>
  <Field label="Caption" hint="Use nicknames, not full names."><input value={d.caption} maxLength={200} onInput={(e) => setD({ ...d, caption: e.currentTarget.value })} /></Field>
  <div class="pair tight"><Field label="Week"><select value={d.week} onChange={(e) => setD({ ...d, week: Number(e.currentTarget.value) })}>{WEEKS.map((w) => <option key={w.n} value={w.n}>Week {w.n}, {niceDate(w.date)}</option>)}</select></Field>
    <Field label="What it shows"><select value={d.groupId} onChange={(e) => setD({ ...d, groupId: e.currentTarget.value })}><option value="">Our class</option>{groups.map((g) => <option key={g.id} value={g.id}>Product from {g.business}</option>)}</select></Field></div></>;

export function Album({ cls, me, members, groups, canPost }) {
  const [many, setMany] = useState(60);
  const photos = useLive(() => query(collection(db, 'classes', cls.id, 'photos'), orderBy('createdAt', 'desc'), limit(many)), [cls.id, many]);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState('');
  if (photos === undefined) return <p class="wait">Opening the album…</p>;
  if (photos === null) return <p>{me === 'staff' ? 'To open the Photo Album, publish the newest security rules in Firebase, then reload this page.' : 'The Photo Album is not open yet.'}</p>;
  const weeks = [...new Set(photos.map((p) => p.week))].sort((a, b) => b - a);
  const shown = photos.find((p) => p.id === open);
  return <><section><div class="row between"><h2>Photo Album</h2>{canPost && !adding && <button onClick={() => setAdding(true)}>Add photos</button>}</div>
    <p class="fine">{canPost && me !== 'staff' ? 'You’re an Archivist, so you can add and edit photos. ' : ''}{me === 'staff' ? 'You and the current Archivists can add photos. Only instructors can change an instructor’s photo. ' : ''}Only this class can see them.</p>
    {canPost && adding && <Adder {...{ cls, me, groups }} onDone={() => setAdding(false)} />}
    {!photos.length && <p class="empty">No photos yet.</p>}</section>
    {weeks.map((n) => <section key={n}><h3>Week {n}: {WEEKS[n - 1].idea}</h3><div class="photos">{photos.filter((p) => p.week === n).map((p) => <figure key={p.id}>
      <button class="pic" aria-label={`Open photo: ${p.caption || 'no caption'}`} onClick={() => setOpen(p.id)}><img src={src(p.thumb)} alt="" /></button>
      <figcaption>{p.caption}{p.groupId && <small>Product from {groups.find((g) => g.id === p.groupId)?.business || 'a business'}</small>}</figcaption></figure>)}</div></section>)}
    {photos.length === many && <div><button class="quiet" onClick={() => setMany(many + 60)}>Show older photos</button></div>}
    {shown && <Viewer key={shown.id} p={shown} {...{ cls, members, groups }} canEdit={canPost && (me === 'staff' || shown.by !== 'staff')} onClose={() => setOpen('')} />}</>;
}

function Adder({ cls, me, groups, onDone }) {
  const [files, setFiles] = useState([]);
  const [d, setD] = useState({ caption: '', groupId: '', week: currentWeek(cls.demo && cls.bankDate ? cls.bankDate : today()).n });
  const [at, setAt] = useState(0);
  const act = useAction();
  const send = () => act.run(async () => {
    // Drop each photo as it lands, so trying again after a failure never repeats one.
    let left = files;
    for (let i = 1; left.length; i += 1) {
      setAt(i);
      await addPhoto(cls.id, me, await prepare(left[0]), d);
      left = left.slice(1);
      setFiles(left);
    }
    onDone();
  });
  return <form class="card" onSubmit={(e) => { e.preventDefault(); send(); }}>
    <Field label="Photos" hint={files.length ? `${files.length} ready to add.` : 'You can choose several at once.'}><input type="file" accept="image/*" multiple disabled={act.busy} onChange={(e) => setFiles([...e.currentTarget.files])} /></Field>
    <Details d={d} setD={setD} groups={groups} />
    <div class="row"><button disabled={act.busy || !files.length}>{act.busy ? `Adding photo ${at}…` : 'Add to album'}</button><button type="button" class="quiet" disabled={act.busy} onClick={onDone}>Cancel</button></div><Note action={act} /></form>;
}

function Viewer({ p, cls, members, groups, canEdit, onClose }) {
  const box = useRef();
  const [full, setFull] = useState(null);
  const [d, setD] = useState(null);
  const act = useAction();
  useEffect(() => { box.current.showModal(); act.run(async () => { setFull(await fullPhoto(cls.id, p.id)); }); }, []);
  return <dialog ref={box} onClose={onClose} aria-label={p.caption || 'Photo'}><div>
    <img src={src(full || p.thumb)} alt={p.caption || 'Class photo'} />
    {d ? <form onSubmit={(e) => { e.preventDefault(); act.run(async () => { await editPhoto(cls.id, p.id, d); setD(null); }); }}><Details d={d} setD={setD} groups={groups} />
      <div class="row"><button disabled={act.busy}>Save changes</button><button type="button" class="quiet" onClick={() => setD(null)}>Cancel</button></div></form>
      : <><p>{p.caption}<small>Week {p.week}. Added by {nameOf(members, p.by)}.</small></p><div class="row"><button class="quiet" autofocus onClick={() => box.current.close()}>Close</button>
        {canEdit && <button class="quiet" onClick={() => setD({ caption: p.caption, week: p.week, groupId: p.groupId })}>Edit</button>}
        {canEdit && <Confirm ask="Delete this photo for everyone?" yes="Delete photo" onYes={() => act.run(() => deletePhoto(cls.id, p.id))}>Delete</Confirm>}</div></>}
    <Note action={act} /></div></dialog>;
}
