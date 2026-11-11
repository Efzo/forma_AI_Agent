import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from './errors';
export const authRequired = () => !!process.env.APP_PASSWORD || !!process.env.VERCEL || process.env.NODE_ENV === 'production';
const secret = () => process.env.SESSION_SECRET || '';
function equal(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
export function validSession(value?: string) {
  if (!value || !secret() || !process.env.APP_PASSWORD) return false;
  const [expires, signature] = value.split('.');
  const expected = createHmac('sha256', secret()).update(expires + ':' + process.env.APP_PASSWORD).digest('hex');
  return Number(expires) > Date.now() && equal(signature || '', expected);
}
export function signIn(password: string) {
  if (!secret() || secret().length < 32 || !process.env.APP_PASSWORD) throw new AppError(503, 'Configure APP_PASSWORD and SESSION_SECRET (at least 32 characters).');
  if (!equal(password, process.env.APP_PASSWORD)) throw new AppError(401, 'Incorrect password.');
  const expires = String(Date.now() + 7 * 86400000);
  return expires + '.' + createHmac('sha256', secret()).update(expires + ':' + process.env.APP_PASSWORD).digest('hex');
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
export function authorize(request: Request) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    if (!sameWorkspaceOrigin(request)) throw new AppError(403, 'This request must come from your workspace.');
  }
  const session = request.headers.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith('forma-session='))?.slice(14);
  if (authRequired() && !validSession(session)) throw new AppError(401, 'Sign in to your personal workspace.');
}
