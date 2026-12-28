import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import App from '../components/App';
import { GUEST_COOKIE, SESSION_COOKIE, workspaceAccess } from '../lib/auth';
import { logEvent, workspaceLabel } from '../lib/usage';

export default async function Page() {
  const jar = await cookies();
  const access = workspaceAccess(jar.get(SESSION_COOKIE)?.value, jar.get(GUEST_COOKIE)?.value);
  if (access.kind === 'new') redirect('/api/guest');
  if (!('expiresAt' in access)) redirect(`/login?reason=${access.kind}`);
  await logEvent('visit', { kind: access.kind }, access.kind === 'local' ? 'local' : workspaceLabel(access.scope?.namespace));
  return <App access={access.kind} remainingMs={access.expiresAt === null ? null : access.expiresAt - Date.now()}/>;
}
