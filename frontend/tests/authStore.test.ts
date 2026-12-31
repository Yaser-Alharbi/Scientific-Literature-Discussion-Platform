import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import type { User } from '../src/types/user.ts';
import { FakeFirebaseError, firebaseAuthFake, loadStores, setFetchHandler } from './support/loadStore.ts';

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
  // catches: loginAsTestUser skipping or not awaiting signInWithCustomToken, not setting isLoading first, or not loading the profile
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
  assert.equal(state.error, 'Profile unavailable');
});

test('loginAsTestUser reports the error and skips Firebase when the backend refuses sign-in', async () => {
  // catches: calling signInWithCustomToken or leaving stale auth state when /api/test-users/sign-in returns 404
  useAuthStore.setState({ user: fullProfile, isAuthenticated: true });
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
  assert.equal(state.error, 'Not found.');
});

test('setPassword reauthenticates, updates Firebase, refreshes the token, then tells the backend', async () => {
  // catches: setPassword requiring a token copy in authStore instead of using Firebase currentUser, or running steps out of order
  useAuthStore.setState({ user: fullProfile, isAuthenticated: true });
  firebaseAuthFake.setCurrentUser(
    firebaseAuthFake.createUser({
      email: 'full@test.example.com',
      providerData: [{ providerId: 'password' }],
    }),
  );
  setFetchHandler((url) => {
    if (url.endsWith('/api/set-password')) {
      return json({ message: 'Password updated' });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  await useAuthStore.getState().setPassword('NewPass123!', 'OldPass123!');

  const state = useAuthStore.getState();
  assert.equal(state.isLoading, false);
  assert.equal(state.error, null);

  assert.deepEqual(firebaseAuthFake.callLog, [
    { kind: 'reauthenticateWithCredential', email: 'full@test.example.com', password: 'OldPass123!' },
    { kind: 'updatePassword', newPassword: 'NewPass123!' },
    { kind: 'getIdToken', forceRefresh: true },
    { kind: 'getIdToken', forceRefresh: false },
    {
      kind: 'fetch',
      method: 'POST',
      url: 'http://api.test/api/set-password',
      body: '{"password":"NewPass123!"}',
      authHeader: 'Bearer fresh-firebase-token',
    },
  ]);
});

test('setPassword changes nothing when the current password is wrong', async () => {
  // catches: the password changed without waiting for, or listening to, the check of the current one
  firebaseAuthFake.setReauthenticateWithCredential(async () => {
    throw new FakeFirebaseError('auth/invalid-credential', 'Firebase: Error (auth/invalid-credential).');
  });

  await assert.rejects(useAuthStore.getState().setPassword('NewPass123!', 'WrongPass123!'), {
    message: 'Current password is incorrect',
  });

  assert.deepEqual(firebaseAuthFake.callLog.map((c) => c.kind), ['reauthenticateWithCredential']);
  assert.equal(useAuthStore.getState().error, 'Current password is incorrect');
});

test('setPassword does not tell the backend when Firebase refuses the new password', async () => {
  // catches: the backend saving a password that Firebase did not accept
  firebaseAuthFake.setUpdatePassword(async () => {
    throw new FakeFirebaseError('auth/requires-recent-login', 'Firebase: Error (auth/requires-recent-login).');
  });

  await assert.rejects(useAuthStore.getState().setPassword('NewPass123!', 'OldPass123!'), {
    message: 'For security reasons, please log out and log back in, then try changing your password again',
  });

  assert.equal(firebaseAuthFake.callLog.some((c) => c.kind === 'fetch'), false);
  assert.equal(useAuthStore.getState().isLoading, false);
});

test('setPassword rejects and sends nothing when nobody is signed in to Firebase', async () => {
  // catches: setPassword returning quietly when nobody is signed in, which makes the form report success
  firebaseAuthFake.setCurrentUser(null);

  await assert.rejects(useAuthStore.getState().setPassword('NewPass123!', 'OldPass123!'), {
    message: 'No authenticated user found',
  });

  const state = useAuthStore.getState();
  assert.equal(state.isLoading, false);
  assert.equal(state.error, 'No authenticated user found');
  assert.deepEqual(firebaseAuthFake.callLog, []);
});

test('register surfaces the sign-up error, stays signed out, and causes no unhandled rejection when sign-out also fails', async () => {
  // catches: register not awaiting signOut(auth) on failure, causing an unhandled rejection or masking the sign-up error
  setFetchHandler((url) => {
    if (url.endsWith('/api/register')) {
      return json({ error: 'Email already registered' }, 400);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  firebaseAuthFake.setSignOut(async () => {
    throw new Error('Firebase sign-out failed');
  });

  await assert.rejects(useAuthStore.getState().register('full@test.example.com', 'Secret123!'), {
    message: 'Email already registered',
  });

  // Give the event loop a turn so an unawaited signOut rejection surfaces as an unhandled rejection.
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(firebaseAuthFake.signOutCalls.length, 1);
  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, false);
  assert.equal(state.isLoading, false);
  assert.equal(state.user, null);
  assert.equal(state.error, 'Email already registered');
});

test('login signs in with email and password, loads the profile, and ends signed in', async () => {
  // catches: email login breaking when the store no longer keeps a copy of the Firebase token
  setFetchHandler((url) => {
    if (url.endsWith('/api/user-profile')) {
      return json(fullProfile);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  firebaseAuthFake.setCurrentUser(null);
  await useAuthStore.getState().login('full@test.example.com', 'Secret123!');

  const signInIdx = firebaseAuthFake.callLog.findIndex((c) => c.kind === 'signInWithEmailAndPassword');
  const profileIdx = firebaseAuthFake.callLog.findIndex(
    (c) => c.kind === 'fetch' && c.url === 'http://api.test/api/user-profile',
  );
  assert.ok(signInIdx >= 0, 'expected signInWithEmailAndPassword to be called');
  assert.ok(profileIdx > signInIdx, 'expected profile fetch after signInWithEmailAndPassword');
  assert.deepEqual(firebaseAuthFake.callLog[signInIdx], {
    kind: 'signInWithEmailAndPassword',
    email: 'full@test.example.com',
    password: 'Secret123!',
  });
  assert.deepEqual(firebaseAuthFake.callLog[profileIdx], {
    kind: 'fetch',
    method: 'GET',
    url: 'http://api.test/api/user-profile',
    body: undefined,
    authHeader: 'Bearer fresh-firebase-token',
  });
  assert.equal(firebaseAuthFake.signOutCalls.length, 0);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, true);
  assert.equal(state.isLoading, false);
  assert.equal(state.error, null);
  assert.deepEqual(state.user, fullProfile);
});

test('login shows "Incorrect account information" when Firebase rejects a wrong password', async () => {
  // catches: losing the friendly error message or leaking auth state on a wrong-password login
  firebaseAuthFake.setSignInWithEmailAndPassword(async () => {
    throw new FakeFirebaseError('auth/wrong-password', 'Firebase: Error (auth/wrong-password).');
  });

  await assert.rejects(useAuthStore.getState().login('full@test.example.com', 'wrong-password'));

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, false);
  assert.equal(state.isLoading, false);
  assert.equal(state.user, null);
  assert.equal(state.error, 'Incorrect account information');
  assert.equal(
    firebaseAuthFake.callLog.filter((c) => c.kind === 'fetch').length,
    0,
  );
});

test('register creates the Firebase user, posts names to /api/register, refreshes the token, and loads the profile', async () => {
  // catches: email sign-up skipping token refresh, dropping names, or running steps out of order
  setFetchHandler((url) => {
    if (url.endsWith('/api/register')) {
      return json({ message: 'User registered' }, 201);
    }
    if (url.endsWith('/api/user-profile')) {
      return json(fullProfile);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  firebaseAuthFake.setCurrentUser(null);
  await useAuthStore.getState().register('full@test.example.com', 'Secret123!', {
    first_name: 'Full',
    last_name: 'User',
  });

  const summary = firebaseAuthFake.callLog
    .filter((c) => !(c.kind === 'getIdToken' && !c.forceRefresh))
    .map((c) => (c.kind === 'fetch' ? `${c.method} ${c.url}` : c.kind));
  assert.deepEqual(summary, [
    'createUserWithEmailAndPassword',
    'getIdToken',
    'POST http://api.test/api/register',
    'getIdToken',
    'GET http://api.test/api/user-profile',
  ]);

  const registerCall = firebaseAuthFake.callLog.find(
    (c) => c.kind === 'fetch' && c.url === 'http://api.test/api/register',
  );
  assert.deepEqual(registerCall, {
    kind: 'fetch',
    method: 'POST',
    url: 'http://api.test/api/register',
    body: '{"auth_methods":"email","password":"Secret123!","first_name":"Full","last_name":"User"}',
    authHeader: 'Bearer fresh-firebase-token',
  });
  assert.equal(firebaseAuthFake.signOutCalls.length, 0);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, true);
  assert.equal(state.isLoading, false);
  assert.equal(state.error, null);
  assert.deepEqual(state.user, fullProfile);
});

test('register deletes the new Firebase account when the backend refuses registration', async () => {
  // catches: leaving an orphaned Firebase account when /api/register fails
  setFetchHandler((url) => {
    if (url.endsWith('/api/register')) {
      return json({ error: 'Registration refused' }, 400);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  await assert.rejects(useAuthStore.getState().register('full@test.example.com', 'Secret123!'), {
    message: 'Registration refused',
  });

  const deleteIdx = firebaseAuthFake.callLog.findIndex((c) => c.kind === 'deleteUser');
  const registerIdx = firebaseAuthFake.callLog.findIndex(
    (c) => c.kind === 'fetch' && c.url === 'http://api.test/api/register',
  );
  assert.ok(registerIdx >= 0, 'expected POST /api/register');
  assert.ok(deleteIdx > registerIdx, 'expected new Firebase user to be deleted after backend refusal');
  assert.equal(firebaseAuthFake.signOutCalls.length, 1);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, false);
  assert.equal(state.isLoading, false);
  assert.equal(state.user, null);
  assert.equal(state.error, 'Registration refused');
});

test('googleLogin refreshes the token before loading the profile and ends signed in', async () => {
  // catches: googleLogin skipping force-refresh before the first request or failing to end signed in
  setFetchHandler((url) => {
    if (url.endsWith('/api/user-profile')) {
      return json(fullProfile);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  firebaseAuthFake.setCurrentUser(null);
  await useAuthStore.getState().googleLogin();

  const summary = firebaseAuthFake.callLog
    .filter((c) => !(c.kind === 'getIdToken' && !c.forceRefresh))
    .map((c) => (c.kind === 'fetch' ? `${c.method} ${c.url}` : c.kind));
  assert.deepEqual(summary, ['signInWithPopup', 'getIdToken', 'GET http://api.test/api/user-profile']);
  assert.equal(firebaseAuthFake.signOutCalls.length, 0);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, true);
  assert.equal(state.isLoading, false);
  assert.equal(state.error, null);
  assert.deepEqual(state.user, fullProfile);
});

test('googleLogin signs out of Firebase when the Google account is not registered', async () => {
  // catches: leaving an unregistered Google account signed in to Firebase after profile load fails
  setFetchHandler((url) => {
    if (url.endsWith('/api/user-profile')) {
      return json({ error: 'User is authenticated with Firebase but not registered' }, 401);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  await assert.rejects(useAuthStore.getState().googleLogin(), {
    message: 'User is authenticated with Firebase but not registered',
  });

  assert.ok(firebaseAuthFake.signOutCalls.length > 0, 'expected a sign-out');
  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, false);
  assert.equal(state.isLoading, false);
  assert.equal(state.user, null);
  assert.equal(state.error, 'User is authenticated with Firebase but not registered');
});

test('registerGoogleUser refreshes the token before registering, loads the profile, and ends signed in', async () => {
  // catches: Google sign-up skipping force-refresh before the first request or failing to end signed in
  setFetchHandler((url) => {
    if (url.endsWith('/api/register')) {
      return json({ message: 'User registered' }, 201);
    }
    if (url.endsWith('/api/user-profile')) {
      return json(fullProfile);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  firebaseAuthFake.setCurrentUser(null);
  await useAuthStore.getState().registerGoogleUser();

  const summary = firebaseAuthFake.callLog
    .filter((c) => !(c.kind === 'getIdToken' && !c.forceRefresh))
    .map((c) => (c.kind === 'fetch' ? `${c.method} ${c.url}` : c.kind));
  assert.deepEqual(summary, [
    'signInWithPopup',
    'getIdToken',
    'POST http://api.test/api/register',
    'getIdToken',
    'GET http://api.test/api/user-profile',
  ]);

  const registerCall = firebaseAuthFake.callLog.find(
    (c) => c.kind === 'fetch' && c.url === 'http://api.test/api/register',
  );
  assert.deepEqual(registerCall, {
    kind: 'fetch',
    method: 'POST',
    url: 'http://api.test/api/register',
    body: '{"auth_methods":"google"}',
    authHeader: 'Bearer fresh-firebase-token',
  });
  assert.equal(firebaseAuthFake.signOutCalls.length, 0);

  const state = useAuthStore.getState();
  assert.equal(state.isAuthenticated, true);
  assert.equal(state.isLoading, false);
  assert.equal(state.error, null);
  assert.deepEqual(state.user, fullProfile);
});
