'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useParticipants, useRoomContext } from '@livekit/components-react';
import type { Participant } from 'livekit-client';
import { participantRole } from '@/lib/participantRole';
import { useLivestreamStore } from '@/store/livestreamStore';

export default function ParticipantsList() {
  const participants = useParticipants();
  const currentUser = useRoomContext().localParticipant;
  const router = useParams();
  const roomId = router?.roomId as string;
  const [isPromoting, setIsPromoting] = useState<Record<string, boolean>>({});
  
  useEffect(() => {
    const refreshInterval = setInterval(() => {
      useLivestreamStore.getState().fetchParticipants(roomId);
    }, 3000);
    
    return () => clearInterval(refreshInterval);
  }, [roomId]);

  const groupedParticipants = {
    hosts: [] as Participant[],
    moderators: [] as Participant[],
    guests: [] as Participant[],
    viewers: [] as Participant[]
  };

  const storeData = useLivestreamStore.getState();
  const room = storeData.availableRooms.find(r => r.room_id === roomId);
  const hostId = room?.hostId;
  const userRole = storeData.currentUserRole;
  const { updateParticipantRole } = useLivestreamStore();
  
  const handleRoleChange = async (participant: Participant, newRole: 'guest' | 'viewer') => {
    await useLivestreamStore.getState().fetchParticipants(roomId);
    
    const dbParticipants = useLivestreamStore.getState().participants;
    const dbParticipant = dbParticipants.find(p => p.userId.toString() === participant.identity);
    
    if (!dbParticipant) {
      console.error(`Could not find participant ${participant.identity} in database`);
      return;
    }
    
    setIsPromoting(prev => ({ ...prev, [participant.identity]: true }));
    
    try {
      const success = await updateParticipantRole(roomId, dbParticipant.id, newRole);
      
      if (success) {
        await useLivestreamStore.getState().fetchParticipants(roomId);
      } else {
        console.error(`Failed to update ${dbParticipant.displayName} to ${newRole}`);
      }
    } finally {
      setIsPromoting(prev => ({ ...prev, [participant.identity]: false }));
    }
  };
  
  const getParticipantRole = (participant: Participant) => {
    if (participant.isLocal) {
      return userRole || 'viewer';
    }
    
    return participantRole(participant, hostId);
  };

  groupedParticipants.hosts = [];
  groupedParticipants.moderators = [];
  groupedParticipants.guests = [];
  groupedParticipants.viewers = [];
  
  participants.forEach(participant => {
    const role = getParticipantRole(participant);
    
    if (role === 'host') {
      groupedParticipants.hosts.push(participant);
    } else if (role === 'moderator') {
      groupedParticipants.moderators.push(participant);
    } else if (role === 'guest') {
      groupedParticipants.guests.push(participant);
    } else {
      groupedParticipants.viewers.push(participant);
    }
  });

  let isCurrentUserAdded = false;
  
  Object.keys(groupedParticipants).forEach(roleGroup => {
    const index = groupedParticipants[roleGroup as keyof typeof groupedParticipants]
      .findIndex(p => p.identity === currentUser.identity);
    
    if (index !== -1) {
      groupedParticipants[roleGroup as keyof typeof groupedParticipants].splice(index, 1);
      isCurrentUserAdded = true;
    }
  });
  
  if (userRole === 'host') {
    groupedParticipants.hosts.push(currentUser);
  } else if (userRole === 'moderator') {
    groupedParticipants.moderators.push(currentUser);
  } else if (userRole === 'guest') {
    groupedParticipants.guests.push(currentUser);
  } else {
    groupedParticipants.viewers.push(currentUser);
  }

  const renderParticipantGroup = (title: string, participants: Participant[]) => {
    return (
      <div className="mb-4">
        <h3 className="text-gray-500 text-xs uppercase font-semibold mb-2 px-4">{title} ({participants.length})</h3>
        {participants.length > 0 ? (
          <ul>
            {participants.map(participant => (
              <li 
                key={participant.identity} 
                className="flex items-center px-4 py-2 hover:bg-gray-800"
              >
                <div className="w-8 h-8 rounded-full bg-gray-700 flex items-center justify-center mr-3">
                  <span className="text-sm text-white">
                    {participant.name?.charAt(0).toUpperCase() || participant.identity.charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="flex-grow">
                  <div className="text-white text-sm font-medium">
                    {participant.name || participant.identity}
                    {participant.identity === currentUser.identity && " (You)"}
                  </div>
                </div>
                
                {userRole === 'host' && participant.identity !== currentUser.identity && (
                  <div className="flex">
                    {title === 'Viewers' && (
                      <button
                        onClick={() => handleRoleChange(participant, 'guest')}
                        disabled={isPromoting[participant.identity]}
                        className="text-xs bg-green-600 hover:bg-green-700 text-white py-1 px-2 rounded"
                      >
                        {isPromoting[participant.identity] ? 'Inviting...' : 'Invite to Guests'}
                      </button>
                    )}
                    {title === 'Guests' && (
                      <button
                        onClick={() => handleRoleChange(participant, 'viewer')}
                        disabled={isPromoting[participant.identity]}
                        className="text-xs bg-yellow-600 hover:bg-yellow-700 text-white py-1 px-2 rounded"
                      >
                        {isPromoting[participant.identity] ? 'Demoting...' : 'Demote to Viewers'}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-gray-400 text-xs px-4">No participants</div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4">
        <div className="text-gray-400 text-sm mb-4">
          {participants.length + (isCurrentUserAdded ? 0 : 1)} participants in this room
        </div>
        
        {renderParticipantGroup("Hosts", groupedParticipants.hosts)}
        {renderParticipantGroup("Guests", groupedParticipants.guests)}
        {renderParticipantGroup("Viewers", groupedParticipants.viewers)}
      </div>
    </div>
  );
}
