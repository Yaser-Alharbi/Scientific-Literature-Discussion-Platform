import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createApiClient } from '../src/lib/apiClient.ts';
import { createRoomApi } from '../src/lib/roomApi.ts';

function setup() {
  const calls: Array<{ method?: string; url: string; authorization: string | null; body: unknown }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method,
      url,
      authorization: new Headers(init.headers).get('Authorization'),
      body: init.body,
    });
    return new Response('{}');
  }) as unknown as typeof fetch;
  const client = createApiClient({ baseUrl: 'http://api.test', getToken: async () => 'fresh', fetchImpl });
  return { rooms: createRoomApi(client), calls };
}

test('deleting a room sends the host\'s token', async () => {
  // catches: the delete sent without a token, which the server refuses even for the host
  const { rooms, calls } = setup();
  await rooms.deleteRoom('7');
  assert.deepEqual(calls, [
    { method: 'DELETE', url: 'http://api.test/api/livestream/rooms/7/delete', authorization: 'Bearer fresh', body: undefined },
  ]);
});

test('joining, listing participants, creating, sharing and role changes send the token', async () => {
  // catches: a signed-in user treated as an anonymous visitor
  const { rooms, calls } = setup();
  await rooms.getRoomToken('7', 'guest-user', 'viewer');
  await rooms.getParticipants('7');
  await rooms.createRoom('Papers', ['ML']);
  await rooms.shareExtract('7', { title: 'T' });
  await rooms.updateParticipantRole('7', 3, 'guest');
  assert.deepEqual(calls.map((call) => call.authorization), Array(5).fill('Bearer fresh'));
  assert.deepEqual(calls.map((call) => `${call.method} ${call.url.slice('http://api.test/api/livestream/rooms'.length)}`), [
    'GET /7/token?username=guest-user&role=viewer',
    'GET /7/participants/',
    'POST /create',
    'POST /7/share-extract/',
    'POST /7/participants/3/role/',
  ]);
  assert.equal(calls[2].body, '{"name":"Papers","research_interests":["ML"]}');
  assert.equal(calls[4].body, '{"role":"guest"}');
});

test('the public room list and shared extracts send no token', async () => {
  // catches: a rejected token turning a public page into a 401
  const { rooms, calls } = setup();
  await rooms.getRooms();
  await rooms.getSharedExtracts('7');
  assert.deepEqual(calls.map((call) => call.authorization), [null, null]);
});

test('names and room ids are escaped in the URL', async () => {
  const { rooms, calls } = setup();
  await rooms.getRoomToken('a/b', 'x&role=host', 'viewer');
  assert.equal(calls[0].url, 'http://api.test/api/livestream/rooms/a%2Fb/token?username=x%26role%3Dhost&role=viewer');
});
