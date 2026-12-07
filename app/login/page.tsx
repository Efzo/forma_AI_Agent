import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { GUEST_COOKIE, SESSION_COOKIE, workspaceAccess } from '../../lib/auth';
import LoginForm from './LoginForm';

export default async function Login({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const jar = await cookies();
  const access = workspaceAccess(jar.get(SESSION_COOKIE)?.value, jar.get(GUEST_COOKIE)?.value);
  if (access.kind === 'owner' || access.kind === 'account') redirect('/');
  const { reason } = await searchParams;
  const message = access.kind === 'trial-ended' ? 'Your five-minute guest trial ended. Sign in or create an account to continue.'
    : reason === 'session-ended' ? 'Your session ended. Sign in to continue.'
    : reason === 'unavailable' ? 'Guest access is currently unavailable.'
    : 'Use your email and password to open your workspace.';
  const guestLink = reason === 'unavailable' ? undefined
    : access.kind === 'new' ? 'Try Forma for five minutes'
    : access.kind === 'guest' ? 'Return to guest trial'
    : undefined;
  return <LoginForm message={message} guestLink={guestLink}/>;
}
