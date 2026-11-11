import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import App from '../components/App';
import { validSession, authRequired } from '../lib/auth';
export default async function Page() {
  if (authRequired() && !validSession((await cookies()).get('forma-session')?.value)) redirect('/login');
  return <App/>;
}
