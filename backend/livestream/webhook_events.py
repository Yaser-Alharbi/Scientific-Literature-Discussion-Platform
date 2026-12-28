# backend/livestream/webhook_events.py

import logging
from .models import Room, Participant
from .services import set_can_publish

logger = logging.getLogger(__name__)


def is_registered(identity):
    """Registered users join with their user id. Anonymous viewers join as 'anonymous-...' and have no row."""
    return bool(identity) and identity.isdecimal()


def handle_room_finished(event_data):
    room_info = event_data.get('room', {})
    room_name = room_info.get('name')
    
    # Mark room as inactive in database
    try:
        room = Room.objects.get(room_id=room_name)
        room.is_active = False
        room.save()
        
        # Clear all participants for this room
        Participant.objects.filter(room=room).delete()
        
    except Room.DoesNotExist:
        logger.warning(f"[ROOM FINISHED] Room {room_name} not found in database")


def handle_participant_joined(event_data):
    room_info = event_data.get('room', {})
    participant_info = event_data.get('participant', {})
    
    room_name = room_info.get('name')
    participant_identity = participant_info.get('identity')
    
    # Make sure participant is in database
    if room_name and is_registered(participant_identity):
        try:
            room = Room.objects.get(room_id=room_name)
            
            # Get user
            from django.contrib.auth import get_user_model
            User = get_user_model()
            
            try:
                user = User.objects.get(id=participant_identity)
                
                # Create participant if doesn't exist
                participant = room.join(user)
                participant.is_connected = True
                participant.livekit_sid = participant_info.get('sid', '')
                participant.save(update_fields=['is_connected', 'livekit_sid'])

                # A token keeps the permissions it was issued with, so it can be older than the last role change
                can_publish = participant_info.get('permission', {}).get('canPublish', False)
                if can_publish != participant.can_broadcast():
                    set_can_publish(room_name, participant_identity, participant.can_broadcast())

            except User.DoesNotExist:
                logger.warning(f"[PARTICIPANT JOINED] User with ID {participant_identity} not found")
        
        except Room.DoesNotExist:
            logger.warning(f"[PARTICIPANT JOINED] Room {room_name} not found in database")


def handle_participant_left(event_data):
    """Hide the person but keep their row, so they get their role back when they return."""
    room_name = event_data.get('room', {}).get('name')
    participant_info = event_data.get('participant', {})
    participant_identity = participant_info.get('identity')

    if not room_name or not is_registered(participant_identity):
        return

    try:
        room = Room.objects.get(room_id=room_name)
    except Room.DoesNotExist:
        logger.warning(f"[PARTICIPANT LEFT] Room {room_name} not found in database")
        return

    # A reload or a second tab is a new connection, and the old one can be reported as left after it has joined
    room.participants.filter(
        user_id=participant_identity,
        livekit_sid__in=['', participant_info.get('sid', '')],
    ).update(is_connected=False)
