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
  Object.assign(process.env, { NODE_ENV: 'development' });
  Object.assign(globalThis, { window: globalThis });
  storages.localStorage.setItem('auth-storage', savedLogin);
  ({ useAuthStore } = await loadStores());
});

test('in development a login saved in the browser earlier is not used', () => {
  // catches: the store reading the login from localStorage, which signs a person in without asking them
  assert.equal(useAuthStore.getState().isAuthenticated, false);
  assert.equal(useAuthStore.getState().user, null);
});

test('in development Firebase keeps the login in the current tab only', () => {
  // catches: getAuth(), which finds an earlier login in the browser database, or a lost popup setting (Google login)
  assert.deepEqual(firebaseAuthFake.initializeAuthCalls, [
    { persistence: 'this tab only', popupRedirectResolver: 'popups' },
  ]);
});

test('in development a login survives a reload of the tab and is not saved for other tabs', async () => {
  // catches: saving the login nowhere, which signs people out on every reload, or in localStorage
  setFetchHandler((url) => {
    const body = url.endsWith('/api/test-users/sign-in') ? { token: 'custom' } : { email: 'full@test.example.com' };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });

  await useAuthStore.getState().loginAsTestUser('dev-full');

  assert.equal(JSON.parse(storages.sessionStorage.getItem('auth-storage') ?? '{}').state?.user?.email, 'full@test.example.com');
  assert.equal(storages.localStorage.getItem('auth-storage'), savedLogin);
});
