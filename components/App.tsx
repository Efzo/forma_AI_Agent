'use client';
import { useEffect, useState } from 'react';
import AgentWorkspace from './AgentWorkspace';
import ChatApp from './ChatApp';
import StudyWorkspace from './StudyWorkspace';
import { LegacyBrowserHistory } from './WorkspaceAccess';
import './theme.css';

type Props = {
  access: 'owner' | 'account' | 'guest' | 'local';
  remainingMs: number | null;
};

export default function App({ access, remainingMs }: Props) {
  const [mode, setMode] = useState<'study' | 'agent' | 'chat'>('study');
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((remainingMs ?? 0) / 1000)));
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');
  const guest = access === 'guest';

  useEffect(() => {
    if (remainingMs === null) return;
    const deadline = Date.now() + remainingMs;
    const check = () => {
      const remaining = deadline - Date.now();
      if (guest) setSeconds(Math.max(0, Math.ceil(remaining / 1000)));
      if (remaining <= 0) window.location.replace('/');
    };
    const expiry = window.setTimeout(check, Math.max(0, remainingMs));
    const clock = guest ? window.setInterval(check, 1000) : undefined;
    window.addEventListener('focus', check);
    return () => {
      window.clearTimeout(expiry);
      window.clearInterval(clock);
      window.removeEventListener('focus', check);
    };
  }, [guest, remainingMs]);

  async function signOut() {
    setSigningOut(true);
    setError('');
    try {
      const response = await fetch('/api/logout', { method: 'POST' });
      if (!response.ok) throw Error();
      window.location.assign('/login');
    } catch {
      setError('Could not sign out. Try again.');
      setSigningOut(false);
    }
  }

  return <LegacyBrowserHistory.Provider value={access === 'owner' || access === 'local'}>
    <div className="access-workspace">
      {access !== 'local' && <div className="workspace-access-bar">
        {guest ? <>
          <span>Guest trial <time aria-label="Time remaining">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</time></span>
          <a href="/login">Sign in or create an account</a>
        </> : <>
          {error && <span role="alert">{error}</span>}
          <button type="button" disabled={signingOut} onClick={() => void signOut()}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
        </>}
      </div>}
      {mode === 'study' ? <StudyWorkspace onAgent={() => setMode('agent')} onChat={() => setMode('chat')}/>
        : mode === 'agent' ? <AgentWorkspace onStudy={() => setMode('study')} onChat={() => setMode('chat')}/>
        : <ChatApp onStudy={() => setMode('study')} onAgent={() => setMode('agent')}/>}
    </div>
  </LegacyBrowserHistory.Provider>;
}
