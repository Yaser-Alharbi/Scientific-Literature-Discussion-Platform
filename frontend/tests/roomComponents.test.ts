import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import React from 'react';

import type ChatPanelType from '../src/components/livestream/ChatPanel.tsx';
import type ParticipantsListType from '../src/components/livestream/ParticipantsList.tsx';
import type ReferencesPanelType from '../src/components/livestream/ReferencesPanel.tsx';
import type RoomHeaderType from '../src/components/livestream/RoomHeader.tsx';
import type VideoStageType from '../src/components/livestream/VideoStage.tsx';
import {
  importSrcModule,
  livekitFake,
  loadRoomTestEnv,
  navigationFake,
  renderComponent,
  resetRoomTestEnv,
  stripTags,
  TrackSource,
} from './support/renderComponent.ts';

let useLivestreamStore: Awaited<ReturnType<typeof loadRoomTestEnv>>['useLivestreamStore'];
let RoomHeader: typeof RoomHeaderType;
let VideoStage: typeof VideoStageType;
let ChatPanel: typeof ChatPanelType;
let ParticipantsList: typeof ParticipantsListType;
let ReferencesPanel: typeof ReferencesPanelType;

before(async () => {
  ({ useLivestreamStore } = await loadRoomTestEnv());
  [
    { default: RoomHeader },
    { default: VideoStage },
    { default: ChatPanel },
    { default: ParticipantsList },
    { default: ReferencesPanel },
  ] = await Promise.all([
    importSrcModule<{ default: typeof RoomHeaderType }>('components/livestream/RoomHeader.tsx'),
    importSrcModule<{ default: typeof VideoStageType }>('components/livestream/VideoStage.tsx'),
    importSrcModule<{ default: typeof ChatPanelType }>('components/livestream/ChatPanel.tsx'),
    importSrcModule<{ default: typeof ParticipantsListType }>('components/livestream/ParticipantsList.tsx'),
    importSrcModule<{ default: typeof ReferencesPanelType }>('components/livestream/ReferencesPanel.tsx'),
  ]);
});

beforeEach(() => {
  resetRoomTestEnv();
});

// RoomHeader
test('RoomHeader shows title, room id, role, and the guest capability hint only for guests', () => {
  // catches: missing room title/id/role badge or showing the guest hint to host/viewer
  useLivestreamStore.setState({
    availableRooms: [{ id: 1, room_id: 'room-42', title: 'Quantum Reading Group', hostId: '10' }],
  });

  const guestText = stripTags(renderComponent(React.createElement(RoomHeader, { roomId: 'room-42', role: 'guest' })));
  assert.match(guestText, /Quantum Reading Group/);
  assert.match(guestText, /Room ID: room-42/);
  assert.match(guestText, /\bguest\b/);
  assert.match(guestText, /\(You can use mic, camera, and screen share\)/);

  const hostText = stripTags(renderComponent(React.createElement(RoomHeader, { roomId: 'room-42', role: 'host' })));
  assert.match(hostText, /Quantum Reading Group/);
  assert.match(hostText, /Room ID: room-42/);
  assert.match(hostText, /\bhost\b/);
  assert.doesNotMatch(hostText, /\(You can use mic, camera, and screen share\)/);

  const viewerText = stripTags(renderComponent(React.createElement(RoomHeader, { roomId: 'room-42', role: 'viewer' })));
  assert.match(viewerText, /\bviewer\b/);
  assert.doesNotMatch(viewerText, /\(You can use mic, camera, and screen share\)/);
});

test('RoomHeader omits the role badge when role is null and falls back to Unknown title', () => {
  // catches: rendering an empty/placeholder role badge when role is null or crashing on unknown roomId
  const html = renderComponent(React.createElement(RoomHeader, { roomId: 'missing-room', role: null }));
  const text = stripTags(html);

  assert.match(text, /Your role:/);
  assert.doesNotMatch(html, /<span[^>]*><\/span>/, 'no empty badge');
  assert.match(text, /Unknown/);
  assert.match(text, /Room ID: missing-room/);
  assert.doesNotMatch(text, /\b(host|guest|viewer)\b/);
  assert.doesNotMatch(text, /\(You can use mic, camera, and screen share\)/);
});

// VideoStage
test('VideoStage shows host, remote guests and local guest, and never a remote viewer', () => {
  // catches: showing a remote viewer on stage or hiding the host or a guest
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    currentUserRole: 'guest',
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Stage Test', hostId: '10' }],
  });
  livekitFake.setRoom({
    name: 'room-1',
    localParticipant: { identity: '40', name: 'Local Guest', isLocal: true, permissions: { canPublish: true } },
  });
  livekitFake.setTracks([
    {
      // no permission yet: only the room's host id puts this person on stage
      participant: { identity: '10', name: 'Host', isLocal: false, permissions: { canPublish: false } },
      source: TrackSource.Camera,
    },
    {
      participant: { identity: '20', name: 'Remote Guest', isLocal: false, permissions: { canPublish: true } },
      source: TrackSource.Camera,
    },
    {
      participant: { identity: '30', name: 'Remote Viewer', isLocal: false, permissions: { canPublish: false } },
      source: TrackSource.Camera,
    },
    {
      participant: { identity: '40', name: 'Local Guest', isLocal: true, permissions: { canPublish: true } },
      source: TrackSource.Camera,
    },
  ]);

  const text = stripTags(renderComponent(React.createElement(VideoStage)));
  assert.match(text, /\[track:10:camera\]/);
  assert.match(text, /\[track:20:camera\]/);
  assert.match(text, /\[track:40:camera\]/);
  assert.doesNotMatch(text, /\[track:30:camera\]/);
  assert.doesNotMatch(text, /No video streams available/);
});

test('VideoStage shows the host their own tile', () => {
  // catches: only guests seeing themselves on stage
  useLivestreamStore.setState({ currentUserRole: 'host' });
  livekitFake.setTracks([
    {
      participant: { identity: '10', name: 'Host', isLocal: true, permissions: { canPublish: true } },
      source: TrackSource.Camera,
    },
  ]);

  assert.match(stripTags(renderComponent(React.createElement(VideoStage))), /\[track:10:camera\]/);
});

test('VideoStage hides a viewer own tile and shows empty state when nobody is on stage', () => {
  // catches: showing a viewer their own local tile or omitting the empty-stage message
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    currentUserRole: 'viewer',
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Stage Test', hostId: '10' }],
  });
  livekitFake.setRoom({
    name: 'room-1',
    localParticipant: { identity: '40', name: 'Local Viewer', isLocal: true, permissions: { canPublish: false } },
  });
  livekitFake.setTracks([
    {
      participant: { identity: '40', name: 'Local Viewer', isLocal: true, permissions: { canPublish: false } },
      source: TrackSource.Camera,
    },
    {
      participant: { identity: '30', name: 'Remote Viewer', isLocal: false, permissions: { canPublish: false } },
      source: TrackSource.Camera,
    },
  ]);

  const text = stripTags(renderComponent(React.createElement(VideoStage)));
  assert.doesNotMatch(text, /\[track:40:camera\]/);
  assert.doesNotMatch(text, /\[track:30:camera\]/);
  assert.match(text, /No video streams available/);
});

// ChatPanel
test('ChatPanel shows the sender name for present participants and falls back to identity when they left', () => {
  // catches: dropping sender names, failing when a sender has left the room, or omitting the message text
  livekitFake.setParticipants([{ identity: '10', name: 'Ada Lovelace' }]);
  livekitFake.setRoom({
    name: 'room-1',
    localParticipant: { identity: '20', name: 'Grace Hopper', isLocal: true },
  });
  livekitFake.setChatMessages([
    { timestamp: Date.UTC(2026, 0, 15, 12, 0), message: 'Hello everyone', from: { identity: '10' } },
    { timestamp: Date.UTC(2026, 0, 15, 12, 1), message: 'I left the room', from: { identity: '99' } },
  ]);

  const text = stripTags(renderComponent(React.createElement(ChatPanel)));
  assert.match(text, /Ada Lovelace/);
  assert.match(text, /Hello everyone/);
  assert.match(text, /99/);
  assert.match(text, /I left the room/);
});

test('ChatPanel falls back to You for an unnamed local sender and unknown when sender is missing', () => {
  // catches: blank sender label for local user without a name or crashing on a message without from
  livekitFake.setParticipants([]);
  livekitFake.setRoom({
    name: 'room-1',
    localParticipant: { identity: '20', isLocal: true },
  });
  livekitFake.setChatMessages([
    { timestamp: Date.UTC(2026, 0, 15, 12, 2), message: 'My note', from: { identity: '20' } },
    { timestamp: Date.UTC(2026, 0, 15, 12, 3), message: 'System note' },
  ]);

  const text = stripTags(renderComponent(React.createElement(ChatPanel)));
  assert.match(text, /You/);
  assert.match(text, /My note/);
  assert.match(text, /unknown/);
  assert.match(text, /System note/);
});

// ParticipantsList grouping and current user
test('ParticipantsList groups participants under Hosts, Guests and Viewers with counts and marks current user once', () => {
  // catches: wrong group counts, wrong role bucket, missing (You) marker, or duplicating the current user
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    currentUserRole: 'guest',
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Group Test', hostId: '10' }],
  });
  const localGuest = { identity: '20', name: 'Guest User', isLocal: true, permissions: { canPublish: true } };
  livekitFake.setRoom({ name: 'room-1', localParticipant: localGuest });
  livekitFake.setParticipants([
    { identity: '10', name: 'Host User', isLocal: false, permissions: { canPublish: true } },
    localGuest,
    { identity: '30', name: 'Viewer One', isLocal: false, permissions: { canPublish: false } },
    { identity: '31', name: 'Viewer Two', isLocal: false, permissions: { canPublish: false } },
  ]);

  const text = stripTags(renderComponent(React.createElement(ParticipantsList)));
  assert.match(text, /4 participants in this room/);

  const hostsIdx = text.indexOf('Hosts (1)');
  const guestsIdx = text.indexOf('Guests (1)');
  const viewersIdx = text.indexOf('Viewers (2)');
  assert.ok(hostsIdx !== -1, 'expected Hosts (1) heading');
  assert.ok(guestsIdx !== -1, 'expected Guests (1) heading');
  assert.ok(viewersIdx !== -1, 'expected Viewers (2) heading');

  const hostsSection = text.slice(hostsIdx, guestsIdx);
  const guestsSection = text.slice(guestsIdx, viewersIdx);
  const viewersSection = text.slice(viewersIdx);

  assert.match(hostsSection, /Host User/);
  assert.match(guestsSection, /Guest User \(You\)/);
  assert.match(viewersSection, /Viewer One/);
  assert.match(viewersSection, /Viewer Two/);
  assert.equal((text.match(/Guest User \(You\)/g) ?? []).length, 1);
});

test('ParticipantsList includes the current user when absent from useParticipants and labels empty groups', () => {
  // catches: omitting the current user before LiveKit lists them or wrong total count
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    currentUserRole: 'viewer',
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Group Test', hostId: '10' }],
  });
  livekitFake.setRoom({
    name: 'room-1',
    localParticipant: { identity: '40', name: 'Late Viewer', isLocal: true, permissions: { canPublish: false } },
  });
  livekitFake.setParticipants([
    { identity: '10', name: 'Host User', isLocal: false, permissions: { canPublish: true } },
  ]);

  const text = stripTags(renderComponent(React.createElement(ParticipantsList)));
  assert.match(text, /2 participants in this room/);
  assert.match(text, /Hosts \(1\)/);
  assert.match(text, /Guests \(0\) No participants/);
  assert.match(text, /Viewers \(1\).*Late Viewer \(You\)/);
});

// ParticipantsList host controls
test('ParticipantsList shows Invite to Guests on viewers and Demote to Viewers on guests for host only, never on self', () => {
  // catches: showing promote/demote buttons on the host themselves or on the wrong role group
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    currentUserRole: 'host',
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Role Controls', hostId: '10' }],
  });
  const localHost = { identity: '10', name: 'Host User', isLocal: true, permissions: { canPublish: true } };
  livekitFake.setRoom({ name: 'room-1', localParticipant: localHost });
  livekitFake.setParticipants([
    localHost,
    { identity: '20', name: 'Guest User', isLocal: false, permissions: { canPublish: true } },
    { identity: '30', name: 'Viewer User', isLocal: false, permissions: { canPublish: false } },
  ]);

  const text = stripTags(renderComponent(React.createElement(ParticipantsList)));
  const hostsIdx = text.indexOf('Hosts (1)');
  const guestsIdx = text.indexOf('Guests (1)');
  const viewersIdx = text.indexOf('Viewers (1)');
  assert.ok(hostsIdx !== -1 && guestsIdx !== -1 && viewersIdx !== -1);

  const hostsSection = text.slice(hostsIdx, guestsIdx);
  const guestsSection = text.slice(guestsIdx, viewersIdx);
  const viewersSection = text.slice(viewersIdx);

  assert.doesNotMatch(hostsSection, /Invite to Guests|Demote to Viewers/);
  assert.match(guestsSection, /Demote to Viewers/);
  assert.doesNotMatch(guestsSection, /Invite to Guests/);
  assert.match(viewersSection, /Invite to Guests/);
  assert.doesNotMatch(viewersSection, /Demote to Viewers/);
});

test('ParticipantsList hides promote and demote buttons from guests and viewers', () => {
  // catches: leaking host moderation buttons to guests or viewers
  navigationFake.setParams({ roomId: 'room-1' });
  useLivestreamStore.setState({
    availableRooms: [{ id: 1, room_id: 'room-1', title: 'Role Controls', hostId: '10' }],
  });
  const host = { identity: '10', name: 'Host User', isLocal: false, permissions: { canPublish: true } };
  const guest = { identity: '20', name: 'Guest User', isLocal: true, permissions: { canPublish: true } };
  const viewer = { identity: '30', name: 'Viewer User', isLocal: false, permissions: { canPublish: false } };

  useLivestreamStore.setState({ currentUserRole: 'guest' });
  livekitFake.setRoom({ name: 'room-1', localParticipant: guest });
  livekitFake.setParticipants([host, guest, viewer]);
  const guestText = stripTags(renderComponent(React.createElement(ParticipantsList)));
  assert.match(guestText, /Viewer User/);
  assert.doesNotMatch(guestText, /Invite to Guests|Demote to Viewers/);

  useLivestreamStore.setState({ currentUserRole: 'viewer' });
  livekitFake.setRoom({ name: 'room-1', localParticipant: { ...viewer, isLocal: true } });
  livekitFake.setParticipants([host, { ...guest, isLocal: false }, { ...viewer, isLocal: true }]);
  const viewerText = stripTags(renderComponent(React.createElement(ParticipantsList)));
  assert.match(viewerText, /Guest User/);
  assert.doesNotMatch(viewerText, /Invite to Guests|Demote to Viewers/);
});

// ReferencesPanel share button visibility
test('ReferencesPanel shows Select Extract to Present for host and guest', () => {
  // catches: hiding the share button from host or guest
  useLivestreamStore.setState({ currentUserRole: 'host' });
  const hostText = stripTags(renderComponent(React.createElement(ReferencesPanel)));
  assert.match(hostText, /Select Extract to Present/);

  useLivestreamStore.setState({ currentUserRole: 'guest' });
  const guestText = stripTags(renderComponent(React.createElement(ReferencesPanel)));
  assert.match(guestText, /Select Extract to Present/);
});

test('ReferencesPanel hides Select Extract to Present from viewers and users without a role', () => {
  // catches: allowing viewers or unauthenticated/roleless users to see the share button
  useLivestreamStore.setState({ currentUserRole: 'viewer' });
  const viewerText = stripTags(renderComponent(React.createElement(ReferencesPanel)));
  assert.match(viewerText, /Shared References/);
  assert.doesNotMatch(viewerText, /Select Extract to Present/);

  useLivestreamStore.setState({ currentUserRole: null });
  const noRoleText = stripTags(renderComponent(React.createElement(ReferencesPanel)));
  assert.match(noRoleText, /Shared References/);
  assert.doesNotMatch(noRoleText, /Select Extract to Present/);
});

// ReferencesPanel shared extracts list, date grouping, and empty state
test('ReferencesPanel renders extract details, PDF fallback, page fallback, and shares one date heading per day', () => {
  // catches: missing extract fields, wrong N/A or No PDF fallback, or duplicate date headings on the same day
  useLivestreamStore.setState({
    currentUserRole: 'viewer',
    sharedExtracts: [
      {
        id: 1,
        title: 'Attention Is All You Need',
        authors: 'Vaswani et al.',
        doi: '10.48550/arXiv.1706.03762',
        link: 'https://example.com/attention',
        pdf_link: 'https://example.com/attention.pdf',
        extract: 'Self-attention replaces recurrence.',
        page_number: '12',
        shared_by: 'Ada',
        shared_at: '2026-06-15T12:00:00Z',
      },
      {
        id: 2,
        title: 'Deep Residual Learning',
        authors: 'He et al.',
        link: 'https://example.com/resnet',
        extract: 'Shortcut connections ease optimization.',
        shared_by: 'Grace',
        shared_at: '2026-06-15T12:30:00Z',
      },
      {
        id: 3,
        title: 'ImageNet Classification',
        authors: 'Krizhevsky et al.',
        link: 'https://example.com/alexnet',
        extract: 'Deep convolutional networks reduce error.',
        page_number: '4',
        shared_by: 'Alan',
        shared_at: '2026-06-18T12:00:00Z',
      },
    ],
  });

  const html = renderComponent(React.createElement(ReferencesPanel));
  const text = stripTags(html);

  assert.match(text, /Attention Is All You Need/);
  assert.match(text, /DOI: 10\.48550\/arXiv\.1706\.03762/);
  assert.match(text, /Self-attention replaces recurrence\./);
  assert.match(text, /Page: 12/);
  assert.match(text, /Shared by: Ada/);
  assert.match(text, /Open PDF/);
  assert.match(html, /href="https:\/\/example\.com\/attention\.pdf"/);

  assert.match(text, /Deep Residual Learning/);
  assert.match(text, /Shortcut connections ease optimization\./);
  assert.match(text, /Page: N\/A/);
  assert.match(text, /No PDF available/);
  assert.match(text, /Shared by: Grace/);

  assert.match(text, /ImageNet Classification/);
  assert.match(text, /Shared by: Alan/);

  // the heading follows the computer's language, so its text cannot be a literal
  for (const day of ['2026-06-15T12:00:00Z', '2026-06-18T12:00:00Z']) {
    assert.equal(text.split(new Date(day).toLocaleDateString()).length - 1, 1, `one heading for ${day}`);
  }
});

test('ReferencesPanel shows empty message when no references have been shared', () => {
  // catches: blank panel or wrong empty-state text when sharedExtracts is empty
  useLivestreamStore.setState({ currentUserRole: 'viewer', sharedExtracts: [], isLoadingExtracts: false });

  const text = stripTags(renderComponent(React.createElement(ReferencesPanel)));
  assert.match(text, /No references have been shared yet/);
});
