import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc } from 'firebase/firestore';
import '@fontsource-variable/bricolage-grotesque/index.css';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import './style.css';
import { auth, db } from './lib/firebase.js';
import { useLive } from './ui/shared.jsx';
import { SignIn } from './ui/SignIn.jsx';
import { StudentApp } from './ui/StudentApp.jsx';
import { InstructorApp } from './ui/InstructorApp.jsx';

const leave = () => signOut(auth);

function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  if (user === undefined) return <p class="wait">Opening Microville…</p>;
  return user ? <Inside key={user.uid} uid={user.uid} /> : <SignIn />;
}

function Inside({ uid }) {
  const owner = useLive(() => doc(db, 'config', 'owner'), [], { settled: true });
  const link = useLive(() => doc(db, 'users', uid), [uid], { settled: true });
  if (owner === undefined || link === undefined) return <p class="wait">Opening Microville…</p>;
  if (owner?.uid === uid) return <InstructorApp onSignOut={leave} />;
  if (link) return <StudentApp classId={link.classId} me={link.memberId} onSignOut={leave} />;
  return <div class="wait"><p>This sign-in is not connected to a class. If your instructor just gave you a new password, sign out and use that one.</p><button onClick={leave}>Sign out</button></div>;
}

render(<App />, document.getElementById('app'));
