import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import { firebaseAuthFake, installBrowserStorage, loadStores, setFetchHandler } from './support/loadStore.ts';

// The modules read NODE_ENV once, when they load, so development and production each have their own test file.
const storages = installBrowserStorage();
const savedLogin = JSON.stringify({
  state: { token: 'old-token', isAuthenticated: true, user: { email: 'old@example.com' } },
  version: 0,
});
let useAuthStore: Awaited<ReturnType<typeof loadStores>>['useAuthStore'];

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'production' });
  Object.assign(globalThis, { window: globalThis });
  storages.localStorage.setItem('auth-storage', savedLogin);
  ({ useAuthStore } = await loadStores());
});

test('outside development a person stays signed in when they come back', () => {
  // catches: the development rule reaching production, where everyone would be signed out with every new tab
  assert.equal(useAuthStore.getState().user?.email, 'old@example.com');
  assert.deepEqual(firebaseAuthFake.initializeAuthCalls, []);
});
