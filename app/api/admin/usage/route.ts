import { requestIsAdmin } from '../../../../lib/admin';
import { parseRange, usageSummary } from '../../../../lib/usage';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

export async function GET(request: Request) {
  // Non-admins get the same answer as a route that does not exist.
  const admin = await requestIsAdmin(request).catch(() => false);
  if (!admin) return Response.json({ error: 'Route not found.' }, { status: 404, headers });
  try {
    const days = parseRange(new URL(request.url).searchParams.get('days'));
    return Response.json(await usageSummary(days), { headers });
  } catch {
    console.error('Forma admin usage failure');
    return Response.json({ error: 'Usage data could not be loaded. Check the database configuration.' }, { status: 500, headers });
  }
}
