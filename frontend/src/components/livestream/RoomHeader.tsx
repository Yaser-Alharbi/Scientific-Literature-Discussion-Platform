'use client';

import { useLivestreamStore } from '@/store/livestreamStore';

const RoleBadge = ({ role }: { role: string | null }) => {
  if (!role) return null;
  
  const getBadgeColor = (role: string) => {
    switch (role) {
      case 'host':
        return 'bg-red-600';
      case 'guest':
        return 'bg-green-600';
      default:
        return 'bg-gray-600';
    }
  };
  
  return (
    <span className={`${getBadgeColor(role)} text-white text-xs font-medium px-2.5 py-0.5 rounded-full uppercase`}>
      {role}
    </span>
  );
};

export default function RoomHeader({ roomId, role }: { roomId: string; role: string | null }) {
  const { availableRooms } = useLivestreamStore.getState();
  const room = availableRooms.find(r => r.room_id === roomId) || { title: 'Unknown' };

  return (
    <div className="bg-black bg-opacity-70 p-2 flex justify-between items-center border-b border-gray-800">
      <div className="flex items-center space-x-2">
        <span className="text-white text-sm">Your role:</span>
        <RoleBadge role={role} />

        {role === 'guest' && (
          <span className="text-gray-400 text-xs ml-2">
            (You can use mic, camera, and screen share)
          </span>
        )}
      </div>
      <div className="text-white text-lg font-bold justify-center">{room.title}</div>
      <div className="text-white text-sm">Room ID: {roomId}</div>
    </div>
  );
}
