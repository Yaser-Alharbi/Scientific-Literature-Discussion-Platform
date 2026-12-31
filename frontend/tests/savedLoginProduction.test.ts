import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import type { User } from '../src/types/user.ts';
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

beforeEach(async () => {
  storages.localStorage.setItem('auth-storage', savedLogin);
  await useAuthStore.persist.rehydrate();
  firebaseAuthFake.reset();
  setFetchHandler((url) => {
    throw new Error(`Unexpected fetch: ${url}`);
  });
});

test('outside development a person stays signed in when they come back', () => {
  // catches: the development rule reaching production, where everyone would be signed out with every new tab
  assert.equal(useAuthStore.getState().user?.email, 'old@example.com');
  assert.deepEqual(firebaseAuthFake.initializeAuthCalls, []);
});

test('login saves the user and signed-in state without any token, replacing an old saved token', async () => {
  // catches: persisting a Firebase token in localStorage under auth-storage or leaving an old saved token behind
  const profile: User = {
    email: 'new@example.com',
    institution: 'Example University',
    bio: 'Bio',
    research_interests: ['Physics'],
    auth_methods: 'EMAIL',
    first_name: 'New',
    last_name: 'User',
    password_set: true,
  };
  setFetchHandler((url) => {
    if (url.endsWith('/api/test-users/sign-in')) {
      return new Response(JSON.stringify({ token: 'custom-token-dev-full' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/api/user-profile')) {
      return new Response(JSON.stringify(profile), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  await useAuthStore.getState().loginAsTestUser('dev-full');

  const raw = storages.localStorage.getItem('auth-storage');
  assert.ok(raw, 'expected auth-storage to be written');
  const saved = JSON.parse(raw) as { state: Record<string, unknown> };
  assert.equal(saved.state.isAuthenticated, true);
  assert.deepEqual(saved.state.user, profile);
  assert.equal('token' in saved.state, false);
  assert.equal(raw.includes('old-token'), false);
  assert.equal(raw.includes('fresh-firebase-token'), false);
});
