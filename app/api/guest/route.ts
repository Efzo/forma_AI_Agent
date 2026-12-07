import { accessCookie, GUEST_COOKIE, requestAccess, startTrial } from '../../../lib/auth';
import { AppError } from '../../../lib/errors';

export function GET(request: Request) {
  const access = requestAccess(request);
  const headers = new Headers({ 'Cache-Control': 'no-store', Location: '/' });
  if (access.kind === 'new') {
    try {
      headers.set('Set-Cookie', accessCookie(GUEST_COOKIE, startTrial()));
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      headers.set('Location', '/login?reason=unavailable');
    }
  }
  return new Response(null, { status: 303, headers });
}
