import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError } from './errors';

export const SESSION_COOKIE = 'forma-session';
export const GUEST_COOKIE = 'forma-guest';
export const SESSION_SECONDS = 7 * 86400;
const GUEST_SECONDS = 5 * 60;
// Keep the signed cookie after access expires so returning browsers are asked to sign in.
const COOKIE_RETENTION = 365 * 86400;

export type WorkspaceScope = { namespace: string; guestExpiresAt?: number };
type Access =
  | { kind: 'owner' | 'account' | 'guest' | 'local'; expiresAt: number | null; scope?: WorkspaceScope }
  | { kind: 'new' | 'trial-ended' | 'session-ended' };

export const authRequired = () => !!process.env.APP_PASSWORD || !!process.env.SESSION_SECRET || !!process.env.VERCEL || process.env.NODE_ENV === 'production';
const secret = () => process.env.SESSION_SECRET || '';

export function equal(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function sign(data: string) {
  return createHmac('sha256', secret()).update(data).digest('hex');
}

function requireSecret() {
  if (secret().length < 32) throw new AppError(503, 'Configure SESSION_SECRET with at least 32 characters.');
}

export function ownerEmail() {
  return process.env.APP_EMAIL?.trim().toLowerCase() || '';
}

function ownerBinding() {
  return ownerEmail() + ':' + (process.env.APP_PASSWORD || '');
}

export function accessCookie(name: string, token: string) {
  return `${name}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_RETENTION}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
}

export function createSession(accountId?: string) {
  requireSecret();
  const payload = `${accountId ? 'account' : 'owner'}.${accountId || 'workspace'}.${Date.now() + SESSION_SECONDS * 1000}`;
  return payload + '.' + sign(accountId ? payload : payload + ':' + ownerBinding());
}

export function startTrial() {
  requireSecret();
  const payload = `guest.${randomUUID()}.${Date.now() + GUEST_SECONDS * 1000}`;
  return payload + '.' + sign(payload);
}

function verifiedToken(token: string, expected: 'guest' | 'session'): Access | undefined {
  if (!secret()) return;
  const [kind, id, expires, signature, ...extra] = token.split('.');
  if (expected === 'session' && id && expires === undefined && process.env.APP_PASSWORD) {
    // Existing password-only sessions keep their original expiration.
    const expiresAt = Number(kind);
    if (Number.isSafeInteger(expiresAt) && expiresAt > Date.now() && equal(id, sign(kind + ':' + process.env.APP_PASSWORD))) {
      return { kind: 'owner', expiresAt };
    }
    return;
  }
  if (!signature || extra.length) return;
  const expiresAt = Number(expires);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return;
  const payload = `${kind}.${id}.${expires}`;
  if (expected === 'session' && kind === 'owner' && id === 'workspace' && process.env.APP_PASSWORD && equal(signature, sign(payload + ':' + ownerBinding()))) {
    return { kind, expiresAt };
  }
  if (!/^[a-f0-9-]{36}$/.test(id) || !equal(signature, sign(payload))) return;
  if (expected === 'session' && kind === 'account') return { kind, expiresAt, scope: { namespace: `account-${id}` } };
  if (expected === 'guest' && kind === 'guest') return { kind, expiresAt, scope: { namespace: `guest-${id}`, guestExpiresAt: expiresAt } };
}

export function workspaceAccess(session?: string, guest?: string): Access {
  if (!authRequired()) return { kind: 'local', expiresAt: null };
  if (session) return verifiedToken(session, 'session') || { kind: 'session-ended' };
  if (guest) return verifiedToken(guest, 'guest') || { kind: 'trial-ended' };
  return { kind: 'new' };
}

export function sameWorkspaceOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const target = new URL(request.url);
  if (origin === target.origin) return true;
  // Next's local server normalizes Request.url to localhost even when opened at 127.0.0.1.
  if (process.env.NODE_ENV !== 'development' || process.env.VERCEL) return false;
  try {
    const source = new URL(origin), loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
    return source.origin === origin && loopback.has(source.hostname) && loopback.has(target.hostname) && source.protocol === target.protocol && source.port === target.port;
  } catch { return false; }
}

export function requestAccess(request: Request) {
  const cookies = request.headers.get('cookie')?.split(';').map(value => value.trim()) || [];
  const read = (name: string) => cookies.find(value => value.startsWith(name + '='))?.slice(name.length + 1);
  return workspaceAccess(read(SESSION_COOKIE), read(GUEST_COOKIE));
}

export function authorize(request: Request): WorkspaceScope | undefined {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !sameWorkspaceOrigin(request)) {
    throw new AppError(403, 'This request must come from your workspace.');
  }
  const access = requestAccess(request);
  if (access.kind === 'trial-ended') throw new AppError(401, 'Your five-minute trial ended. Sign in to continue.');
  if (!('scope' in access)) {
    if (access.kind === 'new' || access.kind === 'session-ended') throw new AppError(401, 'Sign in to your workspace.');
    return;
  }
  return access.scope;
}
