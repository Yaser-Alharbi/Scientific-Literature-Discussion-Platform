import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import type { Extract, PaperResult } from '../src/types/paper.ts';
import { loadStores, setFetchHandler } from './support/loadStore.ts';

let usePaperStore: Awaited<ReturnType<typeof loadStores>>['usePaperStore'];
let useAuthStore: Awaited<ReturnType<typeof loadStores>>['useAuthStore'];

before(async () => {
  ({ usePaperStore, useAuthStore } = await loadStores());
});

const paperA: PaperResult = {
  title: 'Paper A',
  authors: 'Alice Smith',
  publication_info: 'Nature, 2024',
  link: 'https://doi.org/10.1000/a',
  doi: '10.1000/a',
  pdf_link: null,
  snippet: null,
  cited_by: 10,
  cited_by_link: 'https://openalex.org/works?filter=cites:W1',
};

const paperB: PaperResult = {
  title: 'Paper B',
  authors: 'Bob Jones',
  publication_info: 'Science, 2025',
  link: 'https://doi.org/10.1000/b',
  doi: '10.1000/b',
  pdf_link: null,
  snippet: null,
  cited_by: 4,
  cited_by_link: 'https://openalex.org/works?filter=cites:W2',
};

const sampleExtract: Extract = {
  id: 1,
  title: 'Paper A',
  authors: 'Alice Smith',
  publication_info: 'Nature, 2024',
  doi: '10.1000/a',
  link: 'https://doi.org/10.1000/a',
  pdf_link: '',
  publication_link: 'https://doi.org/10.1000/a',
  extract: 'Key finding',
  page_number: '4',
  additional_info: '',
  created_at: '2026-01-01T00:00:00Z',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  usePaperStore.setState(usePaperStore.getInitialState(), true);
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  setFetchHandler((url) => {
    throw new Error(`Unexpected fetch: ${url}`);
  });
});

test('saveExtract closes the modal 2 seconds after succeeding', async (t) => {
  // catches: breaking the existing 2-second auto-close after a successful save
  t.mock.timers.enable({ apis: ['setTimeout'] });
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  setFetchHandler(() => new Response('{}'));

  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First extract' });
  await usePaperStore.getState().saveExtract();

  assert.equal(usePaperStore.getState().saveExtractSuccess, true);
  assert.equal(usePaperStore.getState().extractModalOpen, true);

  t.mock.timers.tick(1999);
  assert.equal(usePaperStore.getState().extractModalOpen, true);

  t.mock.timers.tick(1);
  assert.equal(usePaperStore.getState().extractModalOpen, false);
  assert.equal(usePaperStore.getState().currentPaper, null);
});

test('opening another paper within 2 seconds of a save keeps the new modal open with its text', async (t) => {
  // catches: R9a (2-second close timer closing a different paper modal and dropping typed text)
  t.mock.timers.enable({ apis: ['setTimeout'] });
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  setFetchHandler(() => new Response('{}'));

  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First extract' });
  await usePaperStore.getState().saveExtract();

  t.mock.timers.tick(1000);
  usePaperStore.getState().openExtractModal(paperB);
  usePaperStore.getState().updateExtractFormData({ extract: 'Second extract' });

  t.mock.timers.tick(2000);
  const state = usePaperStore.getState();
  assert.equal(state.extractModalOpen, true);
  assert.equal(state.currentPaper?.title, 'Paper B');
  assert.equal(state.extractFormData.extract, 'Second extract');
});

test('closing the modal mid-save and opening another paper ignores the first save succeeding', async (t) => {
  // catches: R9b (in-flight save leaving saveExtractLoading true, marking a new modal succeeded, and closing it)
  t.mock.timers.enable({ apis: ['setTimeout'] });
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  const pending = deferred<Response>();
  setFetchHandler(() => pending.promise);

  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First extract' });
  const saving = usePaperStore.getState().saveExtract();
  assert.equal(usePaperStore.getState().saveExtractLoading, true);

  usePaperStore.getState().closeExtractModal();
  usePaperStore.getState().openExtractModal(paperB);
  usePaperStore.getState().updateExtractFormData({ extract: 'Second extract' });
  assert.equal(usePaperStore.getState().saveExtractLoading, false);

  pending.resolve(new Response('{}'));
  await saving;

  assert.equal(usePaperStore.getState().saveExtractLoading, false);
  assert.equal(usePaperStore.getState().saveExtractSuccess, false);
  assert.equal(usePaperStore.getState().extractModalOpen, true);

  t.mock.timers.tick(2000);
  assert.equal(usePaperStore.getState().extractModalOpen, true);
  assert.equal(usePaperStore.getState().extractFormData.extract, 'Second extract');
});

test('closing the modal mid-save and reopening the same paper ignores the first save succeeding', async (t) => {
  // catches: R9b (comparing currentPaper by reference without cloning on open, so reopening the same paper still receives the stale save result)
  t.mock.timers.enable({ apis: ['setTimeout'] });
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  const pending = deferred<Response>();
  setFetchHandler(() => pending.promise);

  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First attempt' });
  const saving = usePaperStore.getState().saveExtract();

  usePaperStore.getState().closeExtractModal();
  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'Second attempt' });
  assert.equal(usePaperStore.getState().saveExtractLoading, false);

  pending.resolve(new Response('{}'));
  await saving;

  assert.equal(usePaperStore.getState().saveExtractLoading, false);
  assert.equal(usePaperStore.getState().saveExtractSuccess, false);
  assert.equal(usePaperStore.getState().extractModalOpen, true);

  t.mock.timers.tick(2000);
  assert.equal(usePaperStore.getState().extractModalOpen, true);
  assert.equal(usePaperStore.getState().extractFormData.extract, 'Second attempt');
});

test('closing the modal mid-save and opening another paper hides a failure from the first save', async () => {
  // catches: R9b (failed in-flight save writing its error message into a newly opened modal)
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  const pending = deferred<Response>();
  setFetchHandler(() => pending.promise);

  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First extract' });
  const saving = usePaperStore.getState().saveExtract();

  usePaperStore.getState().closeExtractModal();
  usePaperStore.getState().openExtractModal(paperB);

  pending.resolve(new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 500 }));
  await saving;

  assert.equal(usePaperStore.getState().saveExtractError, null);
  assert.equal(usePaperStore.getState().saveExtractLoading, false);
  assert.equal(usePaperStore.getState().extractModalOpen, true);
});

test('a failed save shows its error in the modal it was started from and keeps the text', async () => {
  // catches: a guard against late saves that also hides the error of the modal still open
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  setFetchHandler(() => new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 500 }));

  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First extract' });
  await usePaperStore.getState().saveExtract();

  const state = usePaperStore.getState();
  assert.equal(state.saveExtractError, 'Database unavailable');
  assert.equal(state.saveExtractLoading, false);
  assert.equal(state.extractModalOpen, true);
  assert.equal(state.extractFormData.extract, 'First extract');
});

test('saveExtract sends the current Firebase token, not the stored token, and works when stored token is null', async (t) => {
  // catches: R9e / R17 (saveExtract reading stale token from authStore or failing when authStore.token is null)
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const authHeaders: Array<string | null> = [];
  setFetchHandler((_url, init) => {
    authHeaders.push(new Headers(init?.headers).get('Authorization'));
    return new Response('{}');
  });

  useAuthStore.setState({ isAuthenticated: true, token: 'stale-store-token' });
  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'First extract' });
  await usePaperStore.getState().saveExtract();

  useAuthStore.setState({ isAuthenticated: true, token: null });
  usePaperStore.getState().openExtractModal(paperB);
  usePaperStore.getState().updateExtractFormData({ extract: 'Second extract' });
  await usePaperStore.getState().saveExtract();

  assert.deepEqual(authHeaders, ['Bearer fresh-firebase-token', 'Bearer fresh-firebase-token']);
  assert.equal(usePaperStore.getState().saveExtractError, null);
  assert.equal(usePaperStore.getState().saveExtractSuccess, true);
});

test('fetchUserExtracts sends the current Firebase token, not the stored token, and works when stored token is null', async () => {
  // catches: R9e / R17 (fetchUserExtracts reading stale token from authStore or skipping the request when authStore.token is null)
  const authHeaders: Array<string | null> = [];
  setFetchHandler((_url, init) => {
    authHeaders.push(new Headers(init?.headers).get('Authorization'));
    return new Response(JSON.stringify([sampleExtract]));
  });

  useAuthStore.setState({ isAuthenticated: true, token: 'stale-store-token' });
  await usePaperStore.getState().fetchUserExtracts();

  useAuthStore.setState({ isAuthenticated: true, token: null });
  await usePaperStore.getState().fetchUserExtracts();

  assert.deepEqual(authHeaders, ['Bearer fresh-firebase-token', 'Bearer fresh-firebase-token']);
  assert.deepEqual(usePaperStore.getState().userExtracts, [sampleExtract]);
});

test('saveExtract sends nothing and sets an error when isAuthenticated is false', async () => {
  // catches: R9e (checking authStore.token instead of isAuthenticated, or calling the server while signed out)
  let calls = 0;
  setFetchHandler(() => {
    calls += 1;
    return new Response('{}');
  });

  useAuthStore.setState({ isAuthenticated: false, token: 'leftover-token' });
  usePaperStore.getState().openExtractModal(paperA);
  usePaperStore.getState().updateExtractFormData({ extract: 'Finding' });
  await usePaperStore.getState().saveExtract();

  assert.equal(calls, 0);
  assert.equal(usePaperStore.getState().saveExtractError, 'You must be logged in to save extracts');
});

test('fetchUserExtracts stores the server error message in extractsError and clears it on a later success', async () => {
  // catches: R9h (swallowing fetch failures so the room picker shows the empty-list message, or leaving a stale error after retry)
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });

  setFetchHandler(() => new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 500 }));
  await usePaperStore.getState().fetchUserExtracts();

  assert.equal(usePaperStore.getState().loadingExtracts, false);
  assert.equal(usePaperStore.getState().extractsError, 'Database unavailable');

  setFetchHandler(() => new Response(JSON.stringify([sampleExtract])));
  await usePaperStore.getState().fetchUserExtracts();

  assert.equal(usePaperStore.getState().loadingExtracts, false);
  assert.equal(usePaperStore.getState().extractsError, null);
  assert.deepEqual(usePaperStore.getState().userExtracts, [sampleExtract]);
});

test('asking for the extracts again while they load sends one request', async () => {
  // catches: a second click in a room starting a second load, whose failure would hide the list that did load
  useAuthStore.setState({ isAuthenticated: true, token: 'tok' });
  const pending = deferred<Response>();
  let calls = 0;
  setFetchHandler(() => {
    calls += 1;
    return calls === 1 ? pending.promise : new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 500 });
  });

  const first = usePaperStore.getState().fetchUserExtracts();
  await usePaperStore.getState().fetchUserExtracts();
  pending.resolve(new Response(JSON.stringify([sampleExtract])));
  await first;

  assert.equal(calls, 1);
  assert.equal(usePaperStore.getState().extractsError, null);
  assert.deepEqual(usePaperStore.getState().userExtracts, [sampleExtract]);
});
