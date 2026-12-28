import { createHash } from 'node:crypto';
import { authRequired, ownerEmail, workspaceAccess, requestAccess } from './auth';
import { get } from './store';
import { inWorkspace } from './workspace-scope';

// Admins are listed by email in the ADMIN_EMAILS environment variable (comma-separated).
// Nothing is hard-coded: with ADMIN_EMAILS unset, nobody can open the admin page in production.
export function adminEmails() {
  return (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
}

type Access = ReturnType<typeof workspaceAccess>;

export async function isAdmin(access: Access): Promise<boolean> {
  // Local development without authentication settings has a single trusted user on loopback.
  if (access.kind === 'local') return !authRequired() && !process.env.VERCEL;
  const allowed = adminEmails();
  if (!allowed.length) return false;
  // The owner workspace signs in with APP_EMAIL and APP_PASSWORD from the server environment.
  if (access.kind === 'owner') return !!ownerEmail() && allowed.includes(ownerEmail());
  if (access.kind === 'account' && access.scope) {
    const accountId = access.scope.namespace.replace(/^account-/, '');
    for (const email of allowed) {
      if (email === ownerEmail()) continue;
      const key = createHash('sha256').update(email).digest('hex');
      // Accounts are stored outside any workspace namespace.
      const account = await inWorkspace(undefined, () => get<{ id: string }>('accounts', key));
      if (account?.id === accountId) return true;
    }
  }
  return false;
}

export const requestIsAdmin = (request: Request) => isAdmin(requestAccess(request));
