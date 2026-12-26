import type { createApiClient } from './apiClient';
import type { Room, RoomParticipant, SharedExtract } from '@/types/room';

const ROOMS = '/api/livestream/rooms';
const roomPath = (roomId: string, rest: string) => `${ROOMS}/${encodeURIComponent(roomId)}/${rest}`;

export const createRoomApi = (client: ReturnType<typeof createApiClient>) => ({
  // public: no token is sent, so a rejected one cannot hide the list
  getRooms: () => client.request<Room[]>(ROOMS, { auth: false }),

  getSharedExtracts: (roomId: string) =>
    client.request<{ extracts: SharedExtract[] }>(roomPath(roomId, 'shared-extracts/'), { auth: false }),

  getParticipants: (roomId: string) =>
    client.request<{ participants: RoomParticipant[]; currentUserRole: string | null }>(
      roomPath(roomId, 'participants/'),
    ),

  /** `username` names visitors who are not signed in; the server uses the profile name for everyone else. */
  getRoomToken: (roomId: string, username: string, role: string) =>
    client.request<{ token: string; role: string }>(
      roomPath(roomId, `token?${new URLSearchParams({ username, role })}`),
    ),

  createRoom: (name: string, researchInterests: string[]) =>
    client.request<Pick<Room, 'id' | 'room_id'>>(`${ROOMS}/create`, {
      method: 'POST',
      body: { name, research_interests: researchInterests },
    }),

  deleteRoom: (roomId: string) =>
    client.request<{ success: boolean }>(roomPath(roomId, 'delete'), { method: 'DELETE' }),

  updateParticipantRole: (roomId: string, participantId: number | string, role: string) =>
    client.request(roomPath(roomId, `participants/${participantId}/role/`), { method: 'POST', body: { role } }),

  shareExtract: (roomId: string, extract: object) =>
    client.request<{ extract: SharedExtract }>(roomPath(roomId, 'share-extract/'), { method: 'POST', body: extract }),
});
