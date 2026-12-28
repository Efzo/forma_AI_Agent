import { accessCookie, GUEST_COOKIE, requestAccess, startTrial } from '../../../lib/auth';
import { AppError } from '../../../lib/errors';
import { logEvent } from '../../../lib/usage';

export async function GET(request: Request) {
  const access = requestAccess(request);
  const headers = new Headers({ 'Cache-Control': 'no-store', Location: '/' });
  if (access.kind === 'new') {
    try {
      const token = startTrial();
      headers.set('Set-Cookie', accessCookie(GUEST_COOKIE, token));
      await logEvent('guest_started', {}, `guest-${token.split('.')[1]}`);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      headers.set('Location', '/login?reason=unavailable');
    }
  }
  return new Response(null, { status: 303, headers });
}
