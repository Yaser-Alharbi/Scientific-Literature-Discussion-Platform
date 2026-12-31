import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import React from 'react';

import type PageType from '../src/app/(livestream)/room/[roomId]/page.tsx';
import {
  importSrcModule,
  livekitFake,
  loadRoomTestEnv,
  navigationFake,
  renderComponent,
  resetRoomTestEnv,
  setFetchHandler,
  stripTags,
} from './support/renderComponent.ts';

let useLivestreamStore: Awaited<ReturnType<typeof loadRoomTestEnv>>['useLivestreamStore'];
let Page: typeof PageType;

before(async () => {
  ({ useLivestreamStore } = await loadRoomTestEnv());
  ({ default: Page } = await importSrcModule<{ default: typeof PageType }>('app/(livestream)/room/[roomId]/page.tsx'));
});

beforeEach(() => {
  resetRoomTestEnv();
});

/** A request leaves only after the login token has been read, so wait for that before counting requests. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Before token arrives
test('Room page shows Getting token... before the LiveKit token arrives', () => {
  // catches: mounting LiveKitRoom without a token or dropping the loading message
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({ token: '', isConnecting: false });

  const text = stripTags(renderComponent(React.createElement(Page)));
  assert.match(text, /Getting token\.\.\./);
  assert.equal(livekitFake.liveKitRoomCalls.length, 0);
});

test('Room page shows in-progress status while connecting for a token', () => {
  // catches: dropping the connecting indicator while token fetch is in flight
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({ token: '', isConnecting: true });

  const text = stripTags(renderComponent(React.createElement(Page)));
  assert.match(text, /Getting token\.\.\. \(in progress\)/);
  assert.equal(livekitFake.liveKitRoomCalls.length, 0);
});

test('A connected room shows its title, the person\'s role, the video area and the chat', () => {
  // catches: a part of the page left out, or the header not given the role
  useLivestreamStore.setState({
    token: 'livekit-jwt',
    currentUserRole: 'viewer',
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Quantum Reading Group', hostId: '10' }],
  });

  const html = renderComponent(React.createElement(Page));
  const text = stripTags(html);
  assert.match(text, /Your role: viewer/);
  assert.match(text, /Quantum Reading Group/);
  assert.match(text, /No video streams available/);
  assert.match(html, /placeholder="Type a message\.\.\."/);
});

// Role-dependent controls and LiveKit leave button off
test('Viewer has Leave Room and no camera controls; host and guest have both with LiveKit leave button off', () => {
  // catches: showing camera controls to viewers, hiding controls from host/guest, or enabling LiveKit's own leave button
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    token: 'livekit-jwt',
    currentRoomId: 'room-1',
    currentUserRole: 'viewer',
  });

  const viewerText = stripTags(renderComponent(React.createElement(Page)));
  assert.match(viewerText, /Leave Room/);
  assert.equal(livekitFake.controlBarCalls.length, 0);

  for (const role of ['host', 'guest'] as const) {
    livekitFake.controlBarCalls.length = 0;
    useLivestreamStore.setState({ currentUserRole: role });

    const text = stripTags(renderComponent(React.createElement(Page)));
    assert.match(text, /Leave Room/);
    assert.equal(livekitFake.controlBarCalls.length, 1, `expected ControlBar for ${role}`);
    assert.equal(livekitFake.controlBarCalls[0].controls?.camera, true);
    assert.equal(livekitFake.controlBarCalls[0].controls?.microphone, true);
    assert.equal(livekitFake.controlBarCalls[0].controls?.screenShare, true);
    assert.equal(livekitFake.controlBarCalls[0].controls?.leave, false);
  }
});

test('Room page hides both Leave Room and camera controls when currentUserRole is null', () => {
  // catches: rendering controls before a role is known
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    token: 'livekit-jwt',
    currentRoomId: 'room-1',
    currentUserRole: null,
  });

  const text = stripTags(renderComponent(React.createElement(Page)));
  assert.doesNotMatch(text, /Leave Room/);
  assert.equal(livekitFake.controlBarCalls.length, 0);
});

// Disconnect behaviour
test('Disconnect navigates to /rooms, clears livestream store, and does not delete the room even for the host', async () => {
  // catches: host disconnect deleting the room on reload/second tab, failing to navigate, or leaving stale store state
  const fetchCalls: Array<{ url: string; method?: string }> = [];
  setFetchHandler((url, init) => {
    fetchCalls.push({ url, method: init?.method });
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    token: 'livekit-jwt',
    currentRoomId: 'room-1',
    currentUserRole: 'host',
    isConnected: true,
    participants: [
      {
        id: 1,
        userId: 10,
        displayName: 'Host',
        role: 'host',
        joinedAt: '2026-06-15T12:00:00Z',
        lastActive: '2026-06-15T12:00:00Z',
        isCurrentUser: true,
      },
    ],
    sharedExtracts: [
      {
        id: 1,
        title: 'Paper',
        authors: 'Author',
        link: 'https://example.com',
        extract: 'Quote',
        shared_by: 'Host',
        shared_at: '2026-06-15T12:00:00Z',
      },
    ],
  });

  renderComponent(React.createElement(Page));
  assert.equal(livekitFake.liveKitRoomCalls.length, 1);
  const onDisconnected = livekitFake.liveKitRoomCalls[0].onDisconnected;
  assert.equal(typeof onDisconnected, 'function');

  onDisconnected!();
  await settle();

  assert.equal(fetchCalls.length, 0);
  assert.deepEqual(navigationFake.pushed, ['/rooms']);

  const state = useLivestreamStore.getState();
  assert.equal(state.currentRoomId, null);
  assert.equal(state.token, '');
  assert.equal(state.currentUserRole, null);
  assert.equal(state.isConnected, false);
  assert.equal(state.participants.length, 0);
  assert.equal(state.sharedExtracts.length, 0);
});

test('Disconnect for a viewer also navigates to /rooms, clears the store, and sends no delete request', async () => {
  // catches: role-specific disconnect path leaving stale state or issuing unexpected requests for viewers
  const fetchCalls: Array<{ url: string; method?: string }> = [];
  setFetchHandler((url, init) => {
    fetchCalls.push({ url, method: init?.method });
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  });

  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    token: 'livekit-jwt',
    currentRoomId: 'room-1',
    currentUserRole: 'viewer',
    isConnected: true,
  });

  renderComponent(React.createElement(Page));
  assert.equal(livekitFake.liveKitRoomCalls.length, 1);
  livekitFake.liveKitRoomCalls[0].onDisconnected!();
  await settle();

  assert.equal(fetchCalls.length, 0);
  assert.deepEqual(navigationFake.pushed, ['/rooms']);
  assert.equal(useLivestreamStore.getState().currentRoomId, null);
  assert.equal(useLivestreamStore.getState().token, '');
  assert.equal(useLivestreamStore.getState().currentUserRole, null);
});
