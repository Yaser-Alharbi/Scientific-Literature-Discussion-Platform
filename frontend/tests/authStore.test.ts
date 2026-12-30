import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import type { User } from '../src/types/user.ts';
import { firebaseAuthFake, loadStores, setFetchHandler } from './support/loadStore.ts';

let useAuthStore: Awaited<ReturnType<typeof loadStores>>['useAuthStore'];
let api: Awaited<ReturnType<typeof loadStores>>['api'];

before(async () => {
  ({ useAuthStore, api } = await loadStores());
});

const fullProfile: User = {
  email: 'full@test.example.com',
  institution: 'Example University',
  bio: 'Researcher bio',
  research_interests: ['Machine Learning', 'NLP'],
  auth_methods: 'EMAIL',
  first_name: 'Full',
  last_name: 'User',
  password_set: false,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  firebaseAuthFake.reset();
  setFetchHandler((url) => {
    throw new Error(`Unexpected fetch: ${url}`);
  });
});

test('getTestUsers requests GET /api/test-users without an Authorization header', async () => {
  // catches: wrong URL/method or sending an Authorization header on the public test-user list
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const expected = [{ uid: 'dev-full', label: 'Full', description: 'Complete profile and extracts' }];
  setFetchHandler((url, init) => {
    calls.push({ url, init });
    return json(expected);
  });

  const result = await api.getTestUsers();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://api.test/api/test-users');
  assert.equal(calls[0].init?.method, 'GET');
  assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), null);
  assert.deepEqual(result, expected);
});

test('getTestUserToken posts uid to /api/test-users/sign-in without an Authorization header', async () => {
  // catches: wrong URL/method/body or sending an Authorization header when minting a test-user token
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  setFetchHandler((url, init) => {
    calls.push({ url, init });
    return json({ token: 'custom-token-dev-full' });
  });

  const result = await api.getTestUserToken('dev-full');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://api.test/api/test-users/sign-in');
  assert.equal(calls[0].init?.method, 'POST');
  assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), null);
  assert.equal(new Headers(calls[0].init?.headers).get('Content-Type'), 'application/json');
  assert.equal(calls[0].init?.body, '{"uid":"dev-full"}');
  assert.deepEqual(result, { token: 'custom-token-dev-full' });
});

test('loginAsTestUser signs in with the custom token and loads the user profile', async () => {
  // catches: loginAsTestUser skipping or not awaiting signInWithCustomToken, not setting isLoading first, or not loading profile/token
  let signedIn = false;
  let signedInBeforeProfile = false;
  const requests: Array<{ url: string; body: unknown; authHeader: string | null; loadingDuringCall: boolean }> = [];
  setFetchHandler((url, init) => {
    requests.push({
      url,
      body: init?.body,
      authHeader: new Headers(init?.headers).get('Authorization'),
      loadingDuringCall: useAuthStore.getState().isLoading,
    });
    if (url.endsWith('/api/test-users/sign-in')) {
      return json({ token: 'custom-token-dev-full' });
    }
    if (url.endsWith('/api/user-profile')) {
      signedInBeforeProfile = signedIn;
      return json(fullProfile);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  // Firebase tells the store's listener about the new user here, and the listener only stays out of the way while loading
  let loadingDuringSignIn = false;
  firebaseAuthFake.setSignInWithCustomToken(async () => {
    loadingDuringSignIn = useAuthStore.getState().isLoading;
    await new Promise((resolve) => setTimeout(resolve, 0));
    signedIn = true;
    return { user: { getIdToken: async () => 'fresh-firebase-token' } };
  });

  await useAuthStore.getState().loginAsTestUser('dev-full');

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'http://api.test/api/test-users/sign-in');
  assert.equal(requests[0].body, '{"uid":"dev-full"}');
  assert.equal(requests[0].authHeader, null);
  assert.equal(requests[0].loadingDuringCall, true);
  assert.equal(loadingDuringSignIn, true);
  assert.equal(signedInBeforeProfile, true);
  assert.equal(requests[1].url, 'http://api.test/api/user-profile');
  assert.equal(requests[1].authHeader, 'Bearer fresh-firebase-token');

  assert.equal(firebaseAuthFake.signInWithCustomTokenCalls.length, 1);
  assert.equal(firebaseAuthFake.signInWithCustomTokenCalls[0].token, 'custom-token-dev-full');
  assert.equal(firebaseAuthFake.signOutCalls.length, 0);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, true);
  assert.equal(state.isLoading, false);
  assert.equal(state.error, null);
  assert.equal(state.token, 'fresh-firebase-token');
  assert.deepEqual(state.user, fullProfile);
});

test('loginAsTestUser signs out of Firebase and reports the error when profile load fails', async () => {
  // catches: leaving a Firebase session open or hiding the error when fetchProfile fails with a 500
  setFetchHandler((url) => {
    if (url.endsWith('/api/test-users/sign-in')) {
      return json({ token: 'custom-token-dev-full' });
    }
    if (url.endsWith('/api/user-profile')) {
      return json({ error: 'Profile unavailable' }, 500);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  await assert.rejects(useAuthStore.getState().loginAsTestUser('dev-full'), { message: 'Profile unavailable' });

  assert.equal(firebaseAuthFake.signInWithCustomTokenCalls.length, 1);
  assert.equal(firebaseAuthFake.signOutCalls.length, 1);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, false);
  assert.equal(state.isLoading, false);
  assert.equal(state.user, null);
  assert.equal(state.token, null);
  assert.equal(state.error, 'Profile unavailable');
});

test('loginAsTestUser reports the error and skips Firebase when the backend refuses sign-in', async () => {
  // catches: calling signInWithCustomToken or leaving stale auth state when /api/test-users/sign-in returns 404
  useAuthStore.setState({ user: fullProfile, token: 'old-token', isAuthenticated: true });
  setFetchHandler((url) => {
    if (url.endsWith('/api/test-users/sign-in')) {
      return json({ error: 'Not found.' }, 404);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  await assert.rejects(useAuthStore.getState().loginAsTestUser('dev-full'), { message: 'Not found.' });

  assert.equal(firebaseAuthFake.signInWithCustomTokenCalls.length, 0);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, false);
  assert.equal(state.isLoading, false);
  assert.equal(state.user, null);
  assert.equal(state.token, null);
  assert.equal(state.error, 'Not found.');
});
