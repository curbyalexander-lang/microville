import { useEffect, useState } from 'preact/hooks';
import { claimSite, forgotInstructor, join, signInInstructor, signInStudent, siteHasOwner } from '../lib/bank.js';
import { Field, Note, Street, useAction } from './shared.jsx';

export function SignIn() {
  const [mode, setMode] = useState('in');
  return <div class="door">
    <header><h1>Microville</h1><Street /></header>
    <main>
      {mode === 'teach' ? <Instructor /> : <Student key={mode} joining={mode === 'join'} setMode={setMode} />}
      <p class="alt"><button type="button" class="link" onClick={() => setMode(mode === 'teach' ? 'in' : 'teach')}>
        {mode === 'teach' ? 'Student sign-in' : 'Instructor sign-in'}</button></p>
    </main></div>;
}

function Student({ joining, setMode }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const act = useAction();
  return <form onSubmit={(e) => { e.preventDefault(); act.run(() => (joining ? join(code, name, pw) : signInStudent(code, name, pw))); }}>
    <h2>{joining ? 'Open your account' : 'Sign in to your account'}</h2>
    <Field label="Class code"><input value={code} onInput={(e) => setCode(e.currentTarget.value)} autoCapitalize="characters" autoComplete="off" spellcheck={false} required /></Field>
    <Field label="Nickname" hint={joining ? 'Your classmates will see this. Don’t use your full name.' : ''}>
      <input value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={20} autoComplete="username" spellcheck={false} required /></Field>
    <Field label="Password" hint={joining ? 'At least 8 characters. Don’t reuse your university password.' : ''}>
      <input type="password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} autoComplete={joining ? 'new-password' : 'current-password'} required /></Field>
    <button disabled={act.busy}>{joining ? 'Open account' : 'Sign in'}</button>
    <Note action={act} />
    <p>{joining ? 'Already have an account? ' : 'First time here? '}
      <button type="button" class="link" onClick={() => setMode(joining ? 'in' : 'join')}>{joining ? 'Sign in' : 'Open an account'}</button></p>
    {!joining && <p class="fine">Forgot your password? Your instructor can give you a new one.</p>}
  </form>;
}

function Instructor() {
  const [owned, setOwned] = useState(undefined);
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const check = useAction();
  const act = useAction();
  useEffect(() => { check.run(async () => { const has = await siteHasOwner(); setOwned(has); return true; }); }, []);
  if (owned === undefined) {
    return <div><h2>Instructor sign-in</h2><p>{check.error ? 'The database is not answering. If you are setting up Microville, check that the Firestore database exists and the security rules are published, then reload.' : 'One moment…'}</p></div>;
  }
  return <form onSubmit={(e) => { e.preventDefault(); act.run(() => (owned ? signInInstructor(email, pw) : claimSite(email, pw))); }}>
    <h2>{owned ? 'Instructor sign-in' : 'Set up the instructor account'}</h2>
    {!owned && <p>Microville has no instructor yet. The first account made here runs the whole site.</p>}
    <Field label="Email"><input type="email" value={email} onInput={(e) => setEmail(e.currentTarget.value)} autoComplete="username" required /></Field>
    <Field label="Password" hint={owned ? '' : 'At least 10 characters, used nowhere else.'}>
      <input type="password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} autoComplete={owned ? 'current-password' : 'new-password'} required /></Field>
    <button disabled={act.busy}>{owned ? 'Sign in' : 'Create instructor account'}</button>
    <Note action={act} />
    {owned && <p><button type="button" class="link" onClick={() => act.run(() => forgotInstructor(email), 'If that is the instructor’s email, a reset link is on its way.')}>Email me a password reset link</button></p>}
  </form>;
}
