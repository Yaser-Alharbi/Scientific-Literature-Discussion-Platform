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
export type CustomTokenHandler = (
  auth: unknown,
  token: string,
) => Promise<{ user: { getIdToken: () => Promise<string> } }>;

interface FirebaseAuthHooks {
  signInWithCustomToken: CustomTokenHandler;
  signOut: (auth: unknown) => Promise<void>;
  initializeAuth: (options: unknown) => void;
}

const globalWithHooks = globalThis as typeof globalThis & {
  __firebaseAuthHooks?: FirebaseAuthHooks;
};

const signInWithCustomTokenCalls: Array<{ auth: unknown; token: string }> = [];
const signOutCalls: Array<{ auth: unknown }> = [];
const initializeAuthCalls: unknown[] = [];

const defaultSignInWithCustomToken: CustomTokenHandler = async () => ({
  user: { getIdToken: async () => 'fresh-firebase-token' },
});

let customTokenHandler: CustomTokenHandler = defaultSignInWithCustomToken;

globalWithHooks.__firebaseAuthHooks = {
  signInWithCustomToken: (auth, token) => {
    signInWithCustomTokenCalls.push({ auth, token });
    return customTokenHandler(auth, token);
  },
  signOut: async (auth) => {
    signOutCalls.push({ auth });
  },
  initializeAuth: (options) => {
    initializeAuthCalls.push(options);
  },
};

export const firebaseAuthFake = {
  signInWithCustomTokenCalls,
  signOutCalls,
  initializeAuthCalls,
  setSignInWithCustomToken(handler: CustomTokenHandler): void {
    customTokenHandler = handler;
  },
  reset(): void {
    signInWithCustomTokenCalls.length = 0;
    signOutCalls.length = 0;
    customTokenHandler = defaultSignInWithCustomToken;
  },
};

const srcUrl = new URL('../../src/', import.meta.url).href;
const dataModule = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

const AUTH_EXPORTS = [
  'signInWithEmailAndPassword',
  'createUserWithEmailAndPassword',
  'signOut',
  'signInWithCustomToken',
  'UserCredential',
  'GoogleAuthProvider',
  'signInWithPopup',
  'updatePassword',
  'EmailAuthProvider',
  'reauthenticateWithCredential',
]
  .map((name) => {
    if (name === 'signInWithCustomToken' || name === 'signOut') {
      return `export const ${name} = (...args) => globalThis.__firebaseAuthHooks.${name}(...args);`;
    }
    return `export const ${name} = undefined;`;
  })
  .join('');

const FAKES: Record<string, string> = {
  'firebase/app': dataModule('export const initializeApp = () => ({}); export class FirebaseError extends Error {}'),
  'firebase/auth': dataModule(
    'export const getAuth = () => ({ authStateReady: async () => {}, currentUser: { getIdToken: async () => "fresh-firebase-token" }, onAuthStateChanged: () => () => {} });' +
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
