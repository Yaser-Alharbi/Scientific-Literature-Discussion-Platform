'use client';

import {
  ControlBar,
  RoomAudioRenderer,
  LiveKitRoom,
  LayoutContextProvider,
} from '@livekit/components-react';
import type { Track } from 'livekit-client';
import '@livekit/components-styles';
import { useEffect, useState, useRef, useCallback } from 'react';
import ChatPanel from '@/components/livestream/ChatPanel';
import ParticipantsList from '@/components/livestream/ParticipantsList';
import ReferencesPanel from '@/components/livestream/ReferencesPanel';
import RoomHeader from '@/components/livestream/RoomHeader';
import { ChatIcon, ParticipantIcon, ReferencesIcon } from '@/components/livestream/RoomIcons';
import VideoStage from '@/components/livestream/VideoStage';
import { useAuthStore } from '@/store/authStore';
import { useLivestreamStore } from '@/store/livestreamStore';
import { useParams } from 'next/navigation';
import { useRouter } from 'next/navigation';

export default function Page() {
  const params = useParams();
  const router = useRouter();
  const roomId = params?.roomId as string || 'quickstart-room';
  
  const [isChatVisible, setIsChatVisible] = useState(true);
  const [activeTab, setActiveTab] = useState<'chat' | 'participants' | 'references'>('chat');
  
  const hasAttemptedFetch = useRef(false);
  
  const [error, setError] = useState<string | null>(null);
  
  const { user, isAuthenticated } = useAuthStore();
  
  const { 
    token,
    isConnecting,
    joinRoom,
    leaveRoom,
    currentUserRole,
    fetchParticipants,
    fetchRooms
  } = useLivestreamStore();

  const joinRoomWithUserInfo = useCallback(() => {
    if (hasAttemptedFetch.current) {
      return;
    }
    
    (async () => {
      try {
        setError(null);
        hasAttemptedFetch.current = true;
        
        await fetchRooms();
        
        // the server decides the role and joinRoom saves it
        const newToken = await joinRoom(roomId, 'guest-user');
        
        if (!newToken) {
          throw new Error('Failed to get token');
        }
      } catch (err: any) {
        console.error('Error getting token:', err);
        
        let errorMessage = err.message || 'Failed to get token';
        
        if (err.cause?.details) {
          errorMessage += `: ${err.cause.details}`;
        }
        
        if (errorMessage.includes('misconfigured')) {
          errorMessage = 'Server configuration error: LiveKit API keys missing. Please check server setup.';
        } else if (errorMessage.includes('500')) {
          errorMessage = 'Server error: Token generation failed. Check browser console for details.';
        }
        
        setError(errorMessage);
      }
    })();
  }, [roomId, joinRoom, fetchRooms]);

  // Only the Leave button ends the host's room. A disconnect can be a reload or a second tab.
  const goToRooms = () => {
    leaveRoom();
    router.push('/rooms');
  };

  const handleLeaveRoom = () => {
    if (currentUserRole === 'host') {
      const { currentRoomId, deleteRoom } = useLivestreamStore.getState();
      if (currentRoomId) {
        deleteRoom(currentRoomId).catch(err => {
          console.error('Error deleting room:', err);
        });
      }
    }
    
    goToRooms();
  };
  
  const handleDeviceError = (error: { source: Track.Source; error: Error }) => {
    console.error(`Device error with ${error.source}:`, error.error);
  };
  
  useEffect(() => {
    if (!token || !currentUserRole) return;
    
    fetchParticipants(roomId);
  }, [token, currentUserRole, roomId, fetchParticipants]);

  const toggleChat = () => {
    if (!isChatVisible) {
      setActiveTab('chat');
    }
    setIsChatVisible(!isChatVisible);
  };

  useEffect(() => {
    setTimeout(() => {
      joinRoomWithUserInfo();
    }, 300);
    
    return () => {
      if (hasAttemptedFetch.current) {
        leaveRoom();
      }
    };
  }, [roomId, joinRoomWithUserInfo]);
  
  useEffect(() => {
    if (!user || !isAuthenticated) return;
    
    if (!useLivestreamStore.getState().currentUserRole) {
      fetchParticipants(roomId);
    }
  }, [user, isAuthenticated, roomId, fetchParticipants]);

  if (error) {
    return (
      <div className="flex flex-col h-screen bg-black">
        <RoomHeader roomId={roomId} role={currentUserRole} />
        <div className="flex items-center justify-center flex-grow">
          <div className="text-center">
            <div className="text-xl text-red-500 mb-4">Error: {error}</div>
            <button 
              className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded"
              onClick={() => {
                hasAttemptedFetch.current = false;
                window.location.reload();
              }}
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="flex flex-col h-screen bg-black">
        <RoomHeader roomId={roomId} role={currentUserRole} />
        <div className="flex items-center justify-center flex-grow">
          <div className="text-lg text-white">Getting token... {isConnecting ? '(in progress)' : ''}</div>
        </div>
      </div>
    );
  }

  return (
    <LiveKitRoom 
      serverUrl={process.env.NEXT_PUBLIC_LIVEKIT_URL || ''} 
      token={token}
      connect={true}
      audio={false}
      video={false}
      options={{
        adaptiveStream: true,
        dynacast: true
      }}
      onDisconnected={goToRooms}
    >
      <LayoutContextProvider>
        <div data-lk-theme="default" className="flex flex-col h-screen w-full bg-black">
          <RoomHeader roomId={roomId} role={currentUserRole} />
          <div className="flex flex-grow overflow-hidden relative">
            <div className={`flex flex-col ${isChatVisible ? 'w-3/4' : 'w-full'} transition-all duration-300 h-full`}>
              <div className="flex-grow pb-20">
                <VideoStage />
              </div>
              
              {currentUserRole && (
                <div className="fixed bottom-4 left-0 right-0 z-10 flex justify-start items-center ml-6">
                  <div className="flex items-center gap-4 bg-gray-900/90 backdrop-blur-sm rounded-full px-6 py-2 shadow-lg border border-gray-700">
                    {currentUserRole !== 'viewer' && (
                      <ControlBar 
                        className="!p-0"
                        style={{
                          display: 'flex',
                          background: 'transparent',
                          border: 'none',
                          boxShadow: 'none',
                          padding: 0
                        }}
                        variation="verbose"
                        controls={{
                          microphone: true,
                          camera: true,
                          screenShare: true,
                          chat: false,
                          leave: false,
                          settings: false
                        }}
                        onDeviceError={handleDeviceError}
                      />
                    )}
                    
                    <button 
                      className="lk-button flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white"
                      onClick={handleLeaveRoom}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                        <polyline points="16 17 21 12 16 7"></polyline>
                        <line x1="21" y1="12" x2="9" y2="12"></line>
                      </svg>
                      <span>Leave Room</span>
                    </button>
                    
                    <button 
                      className="lk-button flex items-center justify-center gap-2"
                      onClick={toggleChat}
                    >
                      <ChatIcon />
                      <span>Chat</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            
            <div 
              className={`transition-all duration-300 border-l border-gray-800 flex flex-col bg-gray-900 h-full ${
                isChatVisible ? 'w-1/4' : 'w-0 border-l-0 overflow-hidden'
              }`}
            >
              <div className="p-3 bg-gray-950 border-b border-gray-800 flex justify-between items-center">
                <div className="flex">
                  <button 
                    className={`text-white font-medium px-3 py-1 rounded-t-md flex items-center ${activeTab === 'chat' ? 'bg-gray-800' : 'hover:bg-gray-800/50'}`}
                    onClick={() => setActiveTab('chat')}
                  >
                    <ChatIcon /> <span className="ml-1">Chat</span>
                  </button>
                  <button 
                    className={`text-white font-medium px-3 py-1 ml-2 rounded-t-md flex items-center ${activeTab === 'participants' ? 'bg-gray-800' : 'hover:bg-gray-800/50'}`}
                    onClick={() => setActiveTab('participants')}
                  >
                    <ParticipantIcon /> <span className="ml-1">Participants</span>
                  </button>
                  <button 
                    className={`text-white font-medium px-3 py-1 ml-2 rounded-t-md flex items-center ${activeTab === 'references' ? 'bg-gray-800' : 'hover:bg-gray-800/50'}`}
                    onClick={() => setActiveTab('references')}
                  >
                    <ReferencesIcon /> <span className="ml-1">References</span>
                  </button>
                </div>
                <button 
                  onClick={toggleChat}
                  className="text-gray-400 hover:text-white transition-colors"
                >
                  &times;
                </button>
              </div>
              <div className="flex-grow overflow-hidden pb-16">
                {activeTab === 'chat' ? (
                  <ChatPanel />
                ) : activeTab === 'participants' ? (
                  <ParticipantsList />
                ) : (
                  <ReferencesPanel />
                )}
              </div>
            </div>
          </div>
          <RoomAudioRenderer />
        </div>
      </LayoutContextProvider>
    </LiveKitRoom>  
  );
} 