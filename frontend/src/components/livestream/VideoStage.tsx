'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import {
  GridLayout,
  ParticipantTile,
  useLocalParticipantPermissions,
  useRoomContext,
  useTracks,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import { isOnStage } from '@/lib/participantRole';
import { useLivestreamStore } from '@/store/livestreamStore';

export default function VideoStage() {
  const room = useRoomContext();
  const roomId = useParams()?.roomId as string;
  const { currentUserRole, fetchParticipants } = useLivestreamStore();
  const canPublish = useLocalParticipantPermissions()?.canPublish;
  
  // LiveKit reports the permission change as soon as the host promotes or demotes this user
  useEffect(() => {
    if (canPublish !== undefined) fetchParticipants(roomId);
  }, [canPublish, roomId, fetchParticipants]);
  
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
      { source: Track.Source.Microphone, withPlaceholder: true },
    ],
    { 
      onlySubscribed: true
    }
  );
  
  const filteredTracks = tracks.filter(track => {
    const participant = track.participant;
    
    if (participant.isLocal) {
      return currentUserRole === 'host' || currentUserRole === 'guest';
    }
    
    const { availableRooms } = useLivestreamStore.getState();
    const hostId = availableRooms.find(r => r.room_id === room.name)?.hostId;
    return isOnStage(participant, hostId);
  });
  
  if (filteredTracks.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-white">
        No video streams available
      </div>
    );
  }
  
  return (
    <GridLayout 
      tracks={filteredTracks}
      style={{ 
        height: '100%',
        width: '100%',
      }}
    >
      <ParticipantTile />
    </GridLayout>
  );
}
