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
export function authorize(request: Request) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) throw new AppError(403, 'This request must come from your workspace.');
  }
  const session = request.headers.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith('forma-session='))?.slice(14);
  if (authRequired() && !validSession(session)) throw new AppError(401, 'Sign in to your personal workspace.');
}
