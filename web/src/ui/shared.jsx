import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { onSnapshot } from 'firebase/firestore';
import { explain } from '../lib/bank.js';
import logo from '../logo.svg';

const read = (d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) });

// Live data. undefined = loading, null = missing or not allowed.
// settled: wait for the server, so nothing loads before the rules allow it.
export function useLive(make, deps, { settled = false } = {}) {
  const [value, setValue] = useState(undefined);
  useEffect(() => {
    setValue(undefined);
    const ref = make();
    if (!ref) { setValue(null); return undefined; }
    return onSnapshot(ref, { includeMetadataChanges: settled }, (s) => {
      if (settled && s.metadata.hasPendingWrites) return;
      setValue(s.docs ? s.docs.map(read) : s.exists() ? read(s) : null);
    }, (e) => { console.error(e); setValue(null); });
  }, deps);
  return value;
}

// Runs an action with a busy state and a readable result.
export function useAction() {
  const [state, setState] = useState({ busy: false, error: '', ok: '' });
  const running = useRef(false);
  const run = useCallback(async (work, ok = '') => {
    if (running.current) return undefined;
    running.current = true;
    setState({ busy: true, error: '', ok: '' });
    try {
      const out = await work();
      setState({ busy: false, error: '', ok: typeof ok === 'function' ? ok(out) : ok });
      return out ?? true;
    } catch (e) {
      setState({ busy: false, error: explain(e), ok: '' });
      return undefined;
    } finally { running.current = false; }
  }, []);
  // For boxes and switches: quick changes wait their turn instead of being
  // dropped the way a double-clicked button should be.
  const line = useRef(Promise.resolve());
  const save = useCallback((work, ok = '') => {
    line.current = line.current.then(() => run(work, ok));
    return line.current;
  }, []);
  return { ...state, run, save };
}

export const Note = ({ action }) => (
  <p class={`note ${action.error ? 'bad' : ''}`} role="status">{action.error || action.ok}</p>
);

export function Field({ label, hint, children }) {
  return <label class="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Num({ value, onValue, min = 0, max = 1000, ...rest }) {
  return <input type="number" inputMode="numeric" step="1" min={min} max={max} value={value}
    onInput={(e) => onValue(e.currentTarget.value === '' ? '' : Math.trunc(Number(e.currentTarget.value)))} {...rest} />;
}

// Saves when you leave the box, so there is no save button to forget.
export function Saved({ value, onSave, number, ...rest }) {
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setDraft(value); }, [value]);
  const commit = () => {
    typing.current = false;
    const v = number ? Math.trunc(Number(draft)) : String(draft).trim();
    const lo = Number(rest.min ?? 0); const hi = Number(rest.max ?? 1000);
    if (number ? draft === '' || Number.isNaN(v) || v < lo || v > hi : rest.required && !v) { setDraft(value); return; }
    setDraft(v);
    if (v !== value) onSave(v);
  };
  return <input {...rest} type={number ? 'number' : 'text'} inputMode={number ? 'numeric' : undefined} value={draft}
    onInput={(e) => { typing.current = true; setDraft(e.currentTarget.value); }}
    onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />;
}

// A two-step button for anything that can't be undone.
export function Confirm({ children, ask, yes, onYes, disabled }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" class="quiet danger" disabled={disabled} onClick={() => setOpen(true)}>{children}</button>;
  return <span class="confirm">{ask}
    <button type="button" class="danger solid" onClick={() => { setOpen(false); onYes(); }}>{yes}</button>
    <button type="button" class="quiet" onClick={() => setOpen(false)}>Keep it</button></span>;
}

export function Tabs({ tabs, now, onPick }) {
  return <nav class="tabs" aria-label="Sections">{tabs.map(([id, label, count]) => (
    <button type="button" key={id} aria-current={now === id ? 'page' : undefined} onClick={() => onPick(id)}>
      {label}{count ? <b class="count">{count}</b> : null}</button>))}</nav>;
}

export const Amount = ({ n }) => (n ? <span class={n > 0 ? 'up' : 'down'}>{n > 0 ? '+' : '−'}{Math.abs(n)}</span> : <span class="nil">0</span>);

// Green-bar paper: the bank's ledger.
export function Ledger({ rows, empty, first = 'Date' }) {
  if (!rows.length) return <p class="empty">{empty}</p>;
  return <div class="scroll"><table class="ledger"><thead><tr><th>{first}</th><th>What happened</th><th class="n">Spending</th><th class="n">Savings</th></tr></thead>
    <tbody>{rows.map((l) => <tr key={l.id}><td class="date">{l.when}</td><td>{l.kind}{l.memo && <small>{l.memo}</small>}</td>
      <td class="n"><Amount n={l.cash} /><small>{l.cashAfter}</small></td><td class="n"><Amount n={l.savings} /><small>{l.savingsAfter}</small></td></tr>)}</tbody></table></div>;
}

export const Street = () => <div class="street" aria-hidden="true" />;

export const Logo = () => <h1 class="logo"><img src={logo} alt="Microville" /></h1>;
