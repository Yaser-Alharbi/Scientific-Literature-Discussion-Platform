import { existsSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';

import type { api as Api } from '../../src/lib/api.ts';
import type { useAuthStore as UseAuthStore } from '../../src/store/authStore.ts';
import type { usePaperStore as UsePaperStore } from '../../src/store/paperStore.ts';

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooks = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => unknown;

export type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

export interface FakeFirebaseUser {
  email: string | null;
  providerData: Array<{ providerId: string }>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  delete: () => Promise<void>;
}

export interface EmailPasswordCredential {
  providerId: string;
  signInMethod: string;
  email: string;
  password: string;
}

export type CallRecord =
  | { kind: 'signInWithCustomToken'; token: string }
  | { kind: 'signInWithEmailAndPassword'; email: string; password: string }
  | { kind: 'createUserWithEmailAndPassword'; email: string; password: string }
  | { kind: 'signInWithPopup'; providerId: string }
  | { kind: 'reauthenticateWithCredential'; email: string; password: string }
  | { kind: 'updatePassword'; newPassword: string }
  | { kind: 'getIdToken'; forceRefresh: boolean }
  | { kind: 'deleteUser'; email: string | null }
  | { kind: 'signOut' }
  | { kind: 'fetch'; method: string; url: string; body?: BodyInit | null; authHeader: string | null };

export class FakeFirebaseError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'FirebaseError';
  }
}

export type CustomTokenHandler = (
  auth: unknown,
  token: string,
) => Promise<{ user: { getIdToken: (forceRefresh?: boolean) => Promise<string> } }>;
export type EmailPasswordHandler = (
  auth: unknown,
  email: string,
  password: string,
) => Promise<{ user: FakeFirebaseUser }>;
export type PopupHandler = (
  auth: unknown,
  provider: { providerId: string },
) => Promise<{ user: FakeFirebaseUser }>;
export type ReauthHandler = (
  user: FakeFirebaseUser,
  credential: EmailPasswordCredential,
) => Promise<{ user: FakeFirebaseUser }>;
export type UpdatePasswordHandler = (user: FakeFirebaseUser, newPassword: string) => Promise<void>;
export type SignOutHandler = (auth: unknown) => Promise<void>;

interface FirebaseAuthHooks {
  getCurrentUser: () => FakeFirebaseUser | null;
  signInWithCustomToken: CustomTokenHandler;
  signInWithEmailAndPassword: EmailPasswordHandler;
  createUserWithEmailAndPassword: EmailPasswordHandler;
  signInWithPopup: PopupHandler;
  reauthenticateWithCredential: ReauthHandler;
  updatePassword: UpdatePasswordHandler;
  signOut: SignOutHandler;
  initializeAuth: (options: unknown) => void;
}

const globalWithHooks = globalThis as typeof globalThis & {
  __firebaseAuthHooks?: FirebaseAuthHooks;
  __FakeFirebaseError?: typeof FakeFirebaseError;
};

globalWithHooks.__FakeFirebaseError = FakeFirebaseError;

const callLog: CallRecord[] = [];

/** Firebase takes time to answer. Its calls are logged when they finish, so a missing await changes the order. */
const firebaseAnswers = () => new Promise((resolve) => setImmediate(resolve));

const signInWithCustomTokenCalls: Array<{ auth: unknown; token: string }> = [];
const signOutCalls: Array<{ auth: unknown }> = [];
const initializeAuthCalls: unknown[] = [];

function createFakeUser(options?: {
  email?: string | null;
  providerData?: Array<{ providerId: string }>;
  token?: string;
}): FakeFirebaseUser {
  const email = options?.email === undefined ? 'user@example.com' : options.email;
  const providerData = options?.providerData ?? [{ providerId: 'password' }];
  const token = options?.token ?? 'fresh-firebase-token';
  const user: FakeFirebaseUser = {
    email,
    providerData,
    getIdToken: async (forceRefresh = false) => {
      if (forceRefresh) await firebaseAnswers();
      callLog.push({ kind: 'getIdToken', forceRefresh: Boolean(forceRefresh) });
      return token;
    },
    delete: async () => {
      callLog.push({ kind: 'deleteUser', email });
      if (currentUser === user) currentUser = null;
    },
  };
  return user;
}

let currentUser: FakeFirebaseUser | null = createFakeUser();

const defaultSignInWithCustomToken: CustomTokenHandler = async () => {
  await firebaseAnswers();
  const user = createFakeUser();
  currentUser = user;
  return { user };
};

const defaultSignInWithEmailAndPassword: EmailPasswordHandler = async (auth, email) => {
  void auth;
  await firebaseAnswers();
  const user = createFakeUser({ email, providerData: [{ providerId: 'password' }] });
  currentUser = user;
  return { user };
};

const defaultCreateUserWithEmailAndPassword: EmailPasswordHandler = async (auth, email) => {
  void auth;
  await firebaseAnswers();
  const user = createFakeUser({ email, providerData: [{ providerId: 'password' }] });
  currentUser = user;
  return { user };
};

const defaultSignInWithPopup: PopupHandler = async () => {
  await firebaseAnswers();
  const user = createFakeUser({ email: 'google@example.com', providerData: [{ providerId: 'google.com' }] });
  currentUser = user;
  return { user };
};

const defaultReauthenticateWithCredential: ReauthHandler = async (user) => ({ user });

const defaultUpdatePassword: UpdatePasswordHandler = async () => {};

const defaultSignOut: SignOutHandler = async () => {
  currentUser = null;
};

let customTokenHandler: CustomTokenHandler = defaultSignInWithCustomToken;
let emailSignInHandler: EmailPasswordHandler = defaultSignInWithEmailAndPassword;
let reauthHandler: ReauthHandler = defaultReauthenticateWithCredential;
let updatePasswordHandler: UpdatePasswordHandler = defaultUpdatePassword;
let signOutHandler: SignOutHandler = defaultSignOut;

globalWithHooks.__firebaseAuthHooks = {
  getCurrentUser: () => currentUser,
  signInWithCustomToken: (auth, token) => {
    callLog.push({ kind: 'signInWithCustomToken', token });
    signInWithCustomTokenCalls.push({ auth, token });
    return customTokenHandler(auth, token);
  },
  signInWithEmailAndPassword: (auth, email, password) => {
    callLog.push({ kind: 'signInWithEmailAndPassword', email, password });
    return emailSignInHandler(auth, email, password);
  },
  createUserWithEmailAndPassword: (auth, email, password) => {
    callLog.push({ kind: 'createUserWithEmailAndPassword', email, password });
    return defaultCreateUserWithEmailAndPassword(auth, email, password);
  },
  signInWithPopup: (auth, provider) => {
    callLog.push({ kind: 'signInWithPopup', providerId: provider.providerId });
    return defaultSignInWithPopup(auth, provider);
  },
  reauthenticateWithCredential: async (user, credential) => {
    await firebaseAnswers();
    callLog.push({ kind: 'reauthenticateWithCredential', email: credential.email, password: credential.password });
    return reauthHandler(user, credential);
  },
  updatePassword: async (user, newPassword) => {
    await firebaseAnswers();
    callLog.push({ kind: 'updatePassword', newPassword });
    return updatePasswordHandler(user, newPassword);
  },
  signOut: (auth) => {
    callLog.push({ kind: 'signOut' });
    signOutCalls.push({ auth });
    return signOutHandler(auth);
  },
  initializeAuth: (options) => {
    initializeAuthCalls.push(options);
  },
};

export const firebaseAuthFake = {
  callLog,
  signInWithCustomTokenCalls,
  signOutCalls,
  initializeAuthCalls,
  createUser: createFakeUser,
  setCurrentUser(user: FakeFirebaseUser | null): void {
    currentUser = user;
  },
  setSignInWithCustomToken(handler: CustomTokenHandler): void {
    customTokenHandler = handler;
  },
  setSignInWithEmailAndPassword(handler: EmailPasswordHandler): void {
    emailSignInHandler = handler;
  },
  setReauthenticateWithCredential(handler: ReauthHandler): void {
    reauthHandler = handler;
  },
  setUpdatePassword(handler: UpdatePasswordHandler): void {
    updatePasswordHandler = handler;
  },
  setSignOut(handler: SignOutHandler): void {
    signOutHandler = handler;
  },
  reset(): void {
    callLog.length = 0;
    signInWithCustomTokenCalls.length = 0;
    signOutCalls.length = 0;
    currentUser = createFakeUser();
    customTokenHandler = defaultSignInWithCustomToken;
    emailSignInHandler = defaultSignInWithEmailAndPassword;
    reauthHandler = defaultReauthenticateWithCredential;
    updatePasswordHandler = defaultUpdatePassword;
    signOutHandler = defaultSignOut;
  },
};

const srcUrl = new URL('../../src/', import.meta.url).href;
const dataModule = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

const HOOKED_AUTH_FUNCTIONS = [
  'signInWithEmailAndPassword',
  'createUserWithEmailAndPassword',
  'signOut',
  'signInWithCustomToken',
  'signInWithPopup',
  'updatePassword',
  'reauthenticateWithCredential',
];

const AUTH_EXPORTS = [
  ...HOOKED_AUTH_FUNCTIONS.map(
    (name) => `export const ${name} = (...args) => globalThis.__firebaseAuthHooks.${name}(...args);`,
  ),
  'export const UserCredential = undefined;',
  'export class GoogleAuthProvider { constructor() { this.providerId = "google.com"; } }',
  'export const EmailAuthProvider = { credential: (email, password) => ({ providerId: "password", signInMethod: "password", email, password }) };',
].join('');

const FAKES: Record<string, string> = {
  'firebase/app': dataModule(
    'export const initializeApp = () => ({}); export const FirebaseError = globalThis.__FakeFirebaseError;',
  ),
  'firebase/auth': dataModule(
    'export const getAuth = () => ({ authStateReady: async () => {}, get currentUser() { return globalThis.__firebaseAuthHooks.getCurrentUser(); }, onAuthStateChanged: () => () => {} });' +
      'export const initializeAuth = (app, options) => { globalThis.__firebaseAuthHooks.initializeAuth(options); return getAuth(); };' +
      'export const browserSessionPersistence = "this tab only"; export const browserPopupRedirectResolver = "popups";' +
      AUTH_EXPORTS,
  ),
};

const ENV_PLACEHOLDERS: Record<string, string> = {
  NEXT_PUBLIC_API_BASE_URL: 'http://api.test',
  NEXT_PUBLIC_LIVEKIT_URL: 'wss://livekit.test',
  NEXT_PUBLIC_FIREBASE_API_KEY: 'test',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'test.firebaseapp.com',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'test',
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'test.appspot.com',
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '1',
  NEXT_PUBLIC_FIREBASE_APP_ID: '1',
};

let fetchHandler: FetchHandler = (url) => {
  throw new Error(`Unexpected fetch: ${url}`);
};

let installed = false;

function installEnvironment(): void {
  if (installed) return;
  installed = true;

  for (const [key, value] of Object.entries(ENV_PLACEHOLDERS)) {
    process.env[key] ??= value;
  }

  const { registerHooks } = nodeModule as unknown as { registerHooks: RegisterHooks };
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (FAKES[specifier]) return { url: FAKES[specifier], shortCircuit: true };
      let resolved = specifier.startsWith('@/') ? new URL(specifier.slice(2), srcUrl).href : specifier;
      if ((resolved.startsWith('./') || resolved.startsWith('../')) && context.parentURL?.startsWith(srcUrl)) {
        resolved = new URL(resolved, context.parentURL).href;
      }
      if (resolved.startsWith(srcUrl) && !resolved.endsWith('.ts') && existsSync(fileURLToPath(`${resolved}.ts`))) {
        resolved += '.ts';
      }
      return nextResolve(resolved, context);
    },
  });

  // apiClient.ts reads globalThis.fetch once when api.ts is loaded, so forward through a replaceable handler.
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    callLog.push({
      kind: 'fetch',
      method: init?.method ?? 'GET',
      url,
      body: init?.body,
      authHeader: new Headers(init?.headers).get('Authorization'),
    });
    return Promise.resolve(fetchHandler(url, init));
  }) as typeof fetch;
}

export function setFetchHandler(handler: FetchHandler): void {
  fetchHandler = handler;
}

export async function loadStores(): Promise<{
  usePaperStore: typeof UsePaperStore;
  useAuthStore: typeof UseAuthStore;
  api: typeof Api;
}> {
  installEnvironment();
  const [{ usePaperStore }, { useAuthStore }, { api }] = await Promise.all([
    import(new URL('store/paperStore.ts', srcUrl).href),
    import(new URL('store/authStore.ts', srcUrl).href),
    import(new URL('lib/api.ts', srcUrl).href),
  ]);
  return { usePaperStore, useAuthStore, api };
}

/** Gives the process an empty localStorage and sessionStorage, like a browser. Call it before loadStores(). */
export function installBrowserStorage(): { localStorage: Storage; sessionStorage: Storage } {
  const fakeStorage = () => {
    const items = new Map<string, string>();
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    } as Storage;
  };
  const storages = { localStorage: fakeStorage(), sessionStorage: fakeStorage() };
  for (const [name, value] of Object.entries(storages)) {
    Object.defineProperty(globalThis, name, { value, configurable: true });
  }
  return storages;
}
