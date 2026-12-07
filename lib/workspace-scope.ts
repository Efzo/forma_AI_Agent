import { AsyncLocalStorage } from 'node:async_hooks';
import type { WorkspaceScope } from './auth';

const workspace = new AsyncLocalStorage<WorkspaceScope | undefined>();
export const currentWorkspace = () => workspace.getStore();

export function inWorkspace<T>(scope: WorkspaceScope | undefined, operation: () => T): T {
  return workspace.run(scope, operation);
}
