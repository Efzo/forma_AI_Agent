'use client';
import { useState } from 'react';
import Brand from '../../components/Brand';
export default function Login() {
  const [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <main className="login-page"><form className="login-card" onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await fetch('/api/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ password }) }); const data = await r.json(); if (!r.ok) throw Error(data.error); location.assign('/'); }
    catch(e) { setError(e instanceof Error ? e.message : 'Could not sign in.'); } finally { setBusy(false); }
  }}><Brand/><div className="login-heading"><span className="login-eyebrow">YOUR PERSONAL WORKSPACE</span><h1>A clearer space<br/>to think.</h1></div><p>Return to your textbooks, chapter conversations, and learning progress.</p><label>Workspace password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label>{error && <p role="alert">{error}</p>}<button className="primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form></main>;
}
