interface RoomMember {
  identity: string;
  permissions?: { canPublish: boolean };
}

/** Uses the publish permission because only our server and the room's host can change it. */
export const participantRole = ({ identity, permissions }: RoomMember, hostId: string | undefined) => {
  if (hostId && identity === hostId) return 'host';
  return permissions?.canPublish ? 'guest' : 'viewer';
};
