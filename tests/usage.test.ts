import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root = await mkdtemp(path.join(tmpdir(), 'forma-usage-test-'));
process.env.LOCAL_DATA_DIRECTORY = root;
for (const key of ['DATABASE_URL', 'VERCEL', 'APP_PASSWORD', 'APP_EMAIL', 'SESSION_SECRET', 'ADMIN_EMAILS']) delete process.env[key];
const { logEvent, usageSummary, parseRange } = await import('../lib/usage');
const { isAdmin } = await import('../lib/admin');
const { workspaceAccess, startTrial, createSession } = await import('../lib/auth');
const { authenticate } = await import('../lib/accounts');
const { inWorkspace } = await import('../lib/workspace-scope');

test('usage events are aggregated without message content', async () => {
  await logEvent('visit', { kind: 'owner' });
  await inWorkspace({ namespace: 'guest-11111111-1111-1111-1111-111111111111' }, async () => {
    await logEvent('visit', { kind: 'guest' });
    await logEvent('chat', { model: 'test-model', searched: true, pagesRead: 1 });
    await logEvent('quiz_answered', { correct: true });
    await logEvent('quiz_answered', { correct: false });
  });
  await logEvent('task_finished', { status: 'completed', turns: 4, toolCalls: 6, webCalls: 2, inputTokens: 100, outputTokens: 50, researcher: 1, analyst: 0, reviewer: 2 });
  await logEvent('error', { route: 'chat', status: 500 }, null);
  const summary = await usageSummary(parseRange('7'));
  assert.equal(summary.days, 7);
  assert.equal(summary.daily.length, 7);
  assert.equal(summary.totals.visits, 2);
  assert.equal(summary.totals.activeWorkspaces, 2);
  assert.equal(summary.totals.activeGuests, 1);
  assert.equal(summary.totals.ownerActive, true);
  assert.equal(summary.totals.errors, 1);
  assert.equal(summary.chatWebSearches, 1);
  assert.equal(summary.quizAccuracy, 50);
  assert.equal(summary.tasks.specialists.find(s => s.label === 'reviewer')?.count, 2);
  assert.equal(summary.tasks.averageTurns, 4);
  assert.deepEqual(summary.models, [{ label: 'test-model', count: 1 }]);
  assert.equal(parseRange('365'), 30);
});

test('only listed admins can open the usage page', async () => {
  assert.equal(await isAdmin({ kind: 'local', expiresAt: null }), true);
  process.env.SESSION_SECRET = 'a'.repeat(64);
  process.env.APP_EMAIL = 'owner@example.com';
  process.env.APP_PASSWORD = 'owner-password-for-tests';
  assert.equal(await isAdmin({ kind: 'local', expiresAt: null }), false);
  const owner = workspaceAccess(createSession());
  assert.equal(owner.kind, 'owner');
  assert.equal(await isAdmin(owner), false, 'no admin page until ADMIN_EMAILS is set');
  const member = workspaceAccess(await authenticate({ email: 'member@example.com', password: 'member-password-123' }, true));
  const other = workspaceAccess(await authenticate({ email: 'other@example.com', password: 'other-password-123' }, true));
  const guest = workspaceAccess(undefined, startTrial());
  process.env.ADMIN_EMAILS = 'Owner@Example.com, member@example.com';
  assert.equal(await isAdmin(owner), true);
  assert.equal(await isAdmin(member), true);
  assert.equal(await isAdmin(other), false);
  assert.equal(await isAdmin(guest), false);
  assert.equal(await isAdmin(workspaceAccess('forged.token.value.sig')), false);
});
