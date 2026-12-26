import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@/lib/api';
import type { Room, RoomParticipant, SharedExtract } from '@/types/room';

interface LivestreamState {
  // Room state
  currentRoomId: string | null;
  availableRooms: Room[];
  isLoadingRooms: boolean;
  
  // Participants state
  participants: RoomParticipant[];
  currentUserRole: string | null;
  isLoadingParticipants: boolean;
  
  // Connection state
  token: string;
  isConnecting: boolean;
  isConnected: boolean;
  
  // Research interests
  availableInterests: string[];
  isLoadingInterests: boolean;
  
  // Shared extract state
  currentSharedExtract: SharedExtract | null;
  sharedExtracts: SharedExtract[];
  isLoadingExtracts: boolean;
  
  // Actions
  setCurrentRoom: (roomId: string | null) => void;
  setToken: (token: string) => void;
  setConnectionStatus: (isConnecting: boolean, isConnected: boolean) => void;
  setAvailableRooms: (rooms: Room[]) => void;
  setLoadingRooms: (isLoading: boolean) => void;
  setParticipants: (participants: RoomParticipant[]) => void;
  setCurrentUserRole: (role: string | null) => void;
  setLoadingParticipants: (isLoading: boolean) => void;
  setAvailableInterests: (interests: string[]) => void;
  setLoadingInterests: (isLoading: boolean) => void;
  setCurrentSharedExtract: (extract: SharedExtract | null) => void;
  addSharedExtract: (extract: SharedExtract) => void;
  clearSharedExtracts: () => void;
  setLoadingExtracts: (isLoading: boolean) => void;
  setSharedExtracts: (extracts: SharedExtract[]) => void;
  
  // Room operations
  fetchRooms: () => Promise<void>;
  fetchParticipants: (roomId: string) => Promise<void>;
  createRoom: (title: string, research_interests: string[]) => Promise<Pick<Room, 'id' | 'room_id'>>;
  joinRoom: (roomId: string, username: string, role?: string) => Promise<string | null>;
  leaveRoom: () => void;
  deleteRoom: (roomId: string) => Promise<boolean>;
  updateParticipantRole: (roomId: string, participantId: number | string, newRole: string) => Promise<boolean>;
  fetchResearchInterests: () => Promise<string[]>;
  shareExtractInRoom: (roomId: string, extractData: any) => Promise<boolean>;
  fetchSharedExtracts: (roomId: string) => Promise<void>;
}

export const useLivestreamStore = create<LivestreamState>()(
  persist(
    (set, get) => ({
      // Initial state
      currentRoomId: null,
      availableRooms: [],
      isLoadingRooms: false,
      participants: [],
      currentUserRole: null,
      isLoadingParticipants: false,
      token: '',
      isConnecting: false,
      isConnected: false,
      availableInterests: [],
      isLoadingInterests: false,
      currentSharedExtract: null,
      sharedExtracts: [],
      isLoadingExtracts: false,
      
      // Actions to update state
      setCurrentRoom: (roomId) => {
        set({ currentRoomId: roomId });
      },
      
      setToken: (token) => {
        set({ token });
      },
      
      setConnectionStatus: (isConnecting, isConnected) => {
        set({ isConnecting, isConnected });
      },
      
      setAvailableRooms: (rooms) => {
        set({ availableRooms: rooms });
      },
      
      setLoadingRooms: (isLoading) => {
        set({ isLoadingRooms: isLoading });
      },
      
      setParticipants: (participants) => {
        set({ participants });
      },
      
      setCurrentUserRole: (role) => {
        set({ currentUserRole: role });
      },
      
      setLoadingParticipants: (isLoading) => {
        set({ isLoadingParticipants: isLoading });
      },
      
      setAvailableInterests: (interests) => {
        set({ availableInterests: interests });
      },
      
      setLoadingInterests: (isLoading) => {
        set({ isLoadingInterests: isLoading });
      },
      
      setCurrentSharedExtract: (extract) => {
        set({ currentSharedExtract: extract });
      },
      
      addSharedExtract: (extract) => {
        // for if extract already exists to avoid duplicates
        const { sharedExtracts } = get();
        const exists = sharedExtracts.some(e => e.id === extract.id && e.shared_at === extract.shared_at);
        
        if (!exists) {
          set((state) => ({ 
            sharedExtracts: [...state.sharedExtracts, extract],
            currentSharedExtract: extract 
          }));
        }
      },
      
      clearSharedExtracts: () => {
        set({ sharedExtracts: [], currentSharedExtract: null });
      },
      
      setLoadingExtracts: (isLoading) => {
        set({ isLoadingExtracts: isLoading });
      },
      
      setSharedExtracts: (extracts) => {
        // Sort extracts by shared_at timestamp
        const sortedExtracts = [...extracts].sort((a, b) => 
          new Date(a.shared_at).getTime() - new Date(b.shared_at).getTime()
        );
        
        set({ 
          sharedExtracts: sortedExtracts,
          currentSharedExtract: sortedExtracts.length > 0 ? sortedExtracts[sortedExtracts.length - 1] : null
        });
      },
      
      // Room operations
      fetchRooms: async () => {
        const { setLoadingRooms, setAvailableRooms } = get();
        
        try {
          setLoadingRooms(true);
          setAvailableRooms(await api.getRooms());
        } catch (error) {
          console.error('Error fetching rooms:', error);
        } finally {
          setLoadingRooms(false);
        }
      },
      
      fetchParticipants: async (roomId) => {
        const { setLoadingParticipants, setParticipants, setCurrentUserRole } = get();
        
        try {
          setLoadingParticipants(true);
          const data = await api.getParticipants(roomId);
          setParticipants(data.participants);
          
          // null for visitors who are not signed in
          if (data.currentUserRole) {
            setCurrentUserRole(data.currentUserRole);
          }
        } catch (error) {
          console.error('Error fetching participants:', error);
        } finally {
          setLoadingParticipants(false);
        }
      },
      
      createRoom: async (title: string, research_interests: string[] = []) => {
        try {
          const data = await api.createRoom(title, research_interests);
          
          // Refresh the room list
          await get().fetchRooms();
          return data;
        } catch (error) {
          console.error('Error creating room:', error);
          throw error; // Re-throw to let component handle the error
        }
      },
      
      joinRoom: async (roomId, username, role = 'viewer') => {
        const { setCurrentRoom, setToken, setConnectionStatus, fetchParticipants } = get();
        
        try {
          setConnectionStatus(true, false);
          
          const data = await api.getRoomToken(roomId, username, role);
          
          if (data.token) {
            setToken(data.token);
            setCurrentRoom(roomId);
            setConnectionStatus(false, true);
            
            // Set the role immediately from the response
            if (data.role) {
              get().setCurrentUserRole(data.role);
            }
            
            // Fetch participants with a delay
            setTimeout(() => fetchParticipants(roomId), 2000);
            
            return data.token;
          } else {
            console.error('No token in response:', data);
            setConnectionStatus(false, false);
            return null;
          }
        } catch (error) {
          console.error('Error joining room:', error);
          setConnectionStatus(false, false);
          return null;
        }
      },
      
      leaveRoom: () => {
        const { setCurrentRoom, setToken, setConnectionStatus, currentRoomId, setParticipants, setCurrentUserRole, setCurrentSharedExtract, clearSharedExtracts } = get();
        
        // Only clear if we actually have a room to leave
        if (currentRoomId) {
          setCurrentRoom(null);
          setToken('');
          setConnectionStatus(false, false);
          setParticipants([]);
          setCurrentUserRole(null);
          setCurrentSharedExtract(null);
          clearSharedExtracts();
        }
      },
      
      deleteRoom: async (roomId) => {
        try {
          const data = await api.deleteRoom(roomId);
          
          if (data.success) {
            // Refresh the room list
            await get().fetchRooms();
            
            // If we're in this room, leave it
            if (get().currentRoomId === roomId) {
              get().leaveRoom();
            }
            
            return true;
          }
          
          return false;
        } catch (error) {
          console.error('Error deleting room:', error);
          return false;
        }
      },
      
      updateParticipantRole: async (roomId, participantId, newRole) => {
        try {
          await api.updateParticipantRole(roomId, participantId, newRole);
          
          // Refresh the participants list to reflect the new role
          if (roomId === get().currentRoomId) {
            await get().fetchParticipants(roomId);
          }
          
          return true;
        } catch (error) {
          console.error('Error updating participant role:', error);
          return false;
        }
      },
      
      fetchResearchInterests: async () => {
        try {
          const { setAvailableInterests, setLoadingInterests } = get();
          
          setLoadingInterests(true);
          
          const data = await api.getResearchInterests();
          
          setAvailableInterests(data);
          setLoadingInterests(false);
          return data;
        } catch (error) {
          console.error('Error fetching research interests:', error);
          get().setLoadingInterests(false);
          return [];
        }
      },
      
      fetchSharedExtracts: async (roomId) => {
        const { setLoadingExtracts, setSharedExtracts } = get();
        setLoadingExtracts(true);
        
        try {
          // call backend API to get all shared extracts for the room
          const data = await api.getSharedExtracts(roomId);
          
          if (data.extracts && Array.isArray(data.extracts)) {
            setSharedExtracts(data.extracts);
          } else {
            setSharedExtracts([]);
          }
          
          // still broadcast the request to make sure local and server state are in sync
          const livekitRoom = (window as any).__lk_room;
          if (livekitRoom?.localParticipant) {
            const encoder = new TextEncoder();
            const payload = encoder.encode(JSON.stringify({
              type: 'request_extract_refresh',
              roomId: roomId,
              timestamp: Date.now()
            }));
            
            livekitRoom.localParticipant.publishData(payload, {
              reliable: true
            });
          }
        } catch (error) {
          console.error('Error fetching shared extracts:', error);
          setSharedExtracts([]);
        } finally {
          setLoadingExtracts(false);
        }
      },
      
      shareExtractInRoom: async (roomId, extractData) => {
        try {
          const data = await api.shareExtract(roomId, extractData);
          
          // Add the extract to our local state
          if (data.extract) {
            get().addSharedExtract(data.extract);
          }
          
          return true;
        } catch (error) {
          console.error('Error sharing extract:', error);
          return false;
        }
      }
    }),
    {
      name: 'livestream-storage',
      // Only persist certain fields, not the token or connection state
      partialize: (state) => ({
        currentRoomId: state.currentRoomId,
        currentUserRole: state.currentUserRole,
      }),
    }
  )
);






