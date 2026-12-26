// Mirrors the room endpoints in backend/livestream/views.py.
export interface Room {
  id: number;
  room_id: string;
  title: string;
  numParticipants?: number;
  hostId?: string;
  hostName?: string;
  research_interests?: string[];
}

export interface RoomParticipant {
  /** "temp-<userId>" when the caller has not joined yet. */
  id: number | string;
  /** The same id as the participant's identity in LiveKit, which is a string there. */
  userId: number;
  displayName: string;
  role: string;
  joinedAt: string;
  lastActive: string;
  isCurrentUser: boolean;
}

export interface SharedExtract {
  id: number;
  title: string;
  authors: string;
  doi?: string;
  link: string;
  pdf_link?: string;
  publication_link?: string;
  extract: string;
  shared_by: string;
  shared_at: string;
  page_number?: string;
}
