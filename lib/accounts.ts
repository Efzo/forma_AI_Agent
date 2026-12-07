import { randomBytes, randomUUID, scrypt as deriveKey, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { createSession, equal, ownerEmail } from './auth';
import { AppError, check } from './errors';
import { get, mutate } from './store';

const scrypt = promisify(deriveKey);
const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(1000),
});
type Account = { id: string; salt: string; passwordHash: string };

async function hashPassword(password: string, salt: string) {
  return (await scrypt(password, salt, 64) as Buffer).toString('hex');
}

export async function authenticate(body: unknown, register: boolean) {
  const { email, password } = credentials.parse(body);
  const now = Date.now();
  const bucket = Math.floor(now / 60000);
  await mutate<{ bucket: number; count: number }, void>('control', register ? 'register-rate' : 'login-rate', current => {
    const count = current?.bucket === bucket ? current.count + 1 : 1;
    check(count <= 15, 429, 'Too many attempts. Try again in a minute.');
    return { value: { bucket, count }, result: undefined };
  });

  const key = createHash('sha256').update(email).digest('hex');
  if (register) {
    check(password.length >= 12, 400, 'Use at least 12 characters for your password.');
    check(email !== ownerEmail(), 409, 'This email is already registered. Sign in instead.');
    const salt = randomBytes(16).toString('hex');
    const account = { id: randomUUID(), salt, passwordHash: await hashPassword(password, salt) };
    const token = createSession(account.id);
    await mutate<Account, void>('accounts', key, current => {
      check(!current, 409, 'This email is already registered. Sign in instead.');
      return { value: account, result: undefined };
    });
    return token;
  }

  if (email === ownerEmail() && process.env.APP_PASSWORD && equal(password, process.env.APP_PASSWORD)) return createSession();
  const account = await get<Account>('accounts', key);
  const passwordHash = await hashPassword(password, account?.salt || 'unknown-account');
  if (!account || email === ownerEmail() || !equal(passwordHash, account.passwordHash)) throw new AppError(401, 'Incorrect email or password.');
  return createSession(account.id);
}
