'use client';
import { useState } from 'react';
import Brand from '../../components/Brand';

export default function LoginForm({ message, guestLink }: { message: string; guestLink?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return <main className="login-page"><form className="login-card" onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch(register ? '/api/register' : '/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      window.location.replace('/');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open your workspace.');
      setBusy(false);
    }
  }}>
    <Brand/>
    <div className="login-heading"><h1>{register ? 'Create your account' : 'Sign in to Forma'}</h1></div>
    <p>{register ? 'Create an account to save your work beyond the guest trial.' : message}</p>
    <label>Email address<input type="email" name="email" autoComplete="username" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)}/></label>
    <label>Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : undefined} maxLength={1000} value={password} onChange={event => setPassword(event.target.value)}/>
      {register && <span>Use at least 12 characters.</span>}
    </label>
    {error && <p role="alert">{error}</p>}
    <button className="primary-button" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
    <button className="login-toggle" type="button" disabled={busy} onClick={() => {
      setRegister(value => !value);
      setPassword('');
      setError('');
    }}>{register ? 'Already have an account? Sign in' : 'Create an account'}</button>
    {guestLink && <a className="login-toggle" href="/">{guestLink}</a>}
  </form></main>;
}
