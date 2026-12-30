# backend/livestream/tests/test_webhook_events.py
"""Characterization tests for the LiveKit webhook handlers, called directly with LiveKit faked."""

from django.contrib import admin
from testsupport.auth import fake_firebase

from livestream.admin import RoomAdmin
from livestream.models import Participant, Room
from livestream.tests.base import LiveKitCase, make_user
from livestream.webhook_events import (
    handle_participant_joined,
    handle_participant_left,
    handle_room_finished,
)


def event(room='room-1', identity=None, name=None, can_publish=False, sid=None):
    # LiveKit leaves false values out of the JSON
    participant = {'permission': {'canSubscribe': True, **({'canPublish': True} if can_publish else {})}}
    if identity is not None:
        participant['identity'] = identity
    if name is not None:
        participant['name'] = name
    if sid is not None:
        participant['sid'] = sid
    return {'room': {'name': room}, 'participant': participant}


class RoomFinishedTests(LiveKitCase):
    def setUp(self):
        super().setUp()
        self.other_room = Room.objects.create(room_id='room-2', name='room-2', host=self.bob)
        Participant.objects.create(room=self.other_room, user=self.alice, role='viewer')

    def test_room_goes_inactive_and_only_its_participants_are_deleted(self):
        # catches: M04 (participants kept), M05 (room stays active), a delete not scoped to the room,
        # the row of somebody who left earlier kept, which would carry their role into the next session
        Participant.objects.filter(pk=self.alice_row.pk).update(is_connected=False)
        handle_room_finished(event())
        self.assertFalse(self.room_is_active())
        self.assertEqual(self.usernames_in(self.room), [])
        self.assertEqual(self.usernames_in(self.other_room), ['alice'])
        self.assertTrue(Room.objects.get(pk=self.other_room.pk).is_active)

    def test_unknown_room_changes_nothing(self):
        # catches: a missing Room.DoesNotExist guard, or a handler that touches rows for an unknown name
        with self.assertLogs('livestream.webhook_events', level='WARNING'):
            handle_room_finished(event(room='no-such-room'))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.usernames_in(self.room), ['alice', 'bob', 'host'])


class ParticipantJoinedTests(LiveKitCase):
    def setUp(self):
        super().setUp()
        self.carol = make_user('carol')

    def test_new_participant_gets_viewer_role(self):
        # catches: M06 (default role changed)
        handle_participant_joined(event(identity=str(self.carol.id)))
        row = Participant.objects.get(room=self.room, user=self.carol)
        self.assertEqual(row.role, 'viewer')

    def test_existing_participant_keeps_their_role(self):
        # catches: M07 (get_or_create replaced by create / role overwritten on rejoin)
        Participant.objects.create(room=self.room, user=self.carol, role='guest')
        handle_participant_joined(event(identity=str(self.carol.id), can_publish=True))
        self.assertEqual(Participant.objects.filter(room=self.room, user=self.carol).count(), 1)
        self.assertEqual(Participant.objects.get(room=self.room, user=self.carol).role, 'guest')

    def test_host_without_a_row_is_saved_as_host(self):
        # catches: the host of a reopened room saved as a viewer
        self.host_row.delete()
        handle_participant_joined(event(identity=str(self.host.id), can_publish=True))
        self.assertEqual(Participant.objects.get(room=self.room, user=self.host).role, 'host')

    def test_viewer_joining_with_an_old_guest_token_cannot_publish(self):
        # catches: a demoted guest getting their camera back by reconnecting with the token from before
        self.use_livekit()
        handle_participant_joined(event(identity=str(self.alice.id), can_publish=True))
        self.assertEqual(
            [(r.room, r.identity, r.permission.can_publish) for r in self.livekit.update_requests],
            [('room-1', str(self.alice.id), False)],
        )

    def test_guest_joining_with_an_old_viewer_token_can_publish(self):
        # catches: a guest who reconnects shown as a guest while LiveKit refuses their camera
        self.alice_row.role = 'guest'
        self.alice_row.save()
        self.use_livekit()
        handle_participant_joined(event(identity=str(self.alice.id)))
        self.assertEqual(
            [(r.room, r.identity, r.permission.can_publish) for r in self.livekit.update_requests],
            [('room-1', str(self.alice.id), True)],
        )

    def test_permissions_that_match_the_role_are_left_alone(self):
        # catches: one LiveKit request for every join
        self.use_livekit()
        handle_participant_joined(event(identity=str(self.alice.id)))
        handle_participant_joined(event(identity=str(self.host.id), can_publish=True))
        self.assertEqual(self.livekit.update_requests, [])

    def test_unknown_user_adds_no_row(self):
        # catches: a row created for an identity that is not a user
        with self.assertLogs('livestream.webhook_events', level='WARNING'):
            handle_participant_joined(event(identity='999999'))
        self.assertEqual(Participant.objects.count(), 3)

    def test_unknown_room_adds_no_row(self):
        # catches: a row created without checking the room exists
        with self.assertLogs('livestream.webhook_events', level='WARNING'):
            handle_participant_joined(event(room='no-such-room', identity=str(self.carol.id)))
        self.assertEqual(Participant.objects.count(), 3)

    def test_missing_identity_adds_no_row(self):
        # catches: the identity guard removed
        handle_participant_joined(event())
        self.assertEqual(Participant.objects.count(), 3)

    def test_missing_room_name_adds_no_row(self):
        # catches: the room-name guard removed
        handle_participant_joined({'room': {}, 'participant': {'identity': str(self.carol.id)}})
        self.assertEqual(Participant.objects.count(), 3)

    def test_anonymous_join_is_ignored_without_error(self):
        # catches: non-numeric anonymous identity raising ValueError or creating a row
        with self.assertNoLogs('livestream.webhook_events', level='WARNING'):
            handle_participant_joined(event(identity='anonymous-1234', sid='PA_anon'))
        self.assertEqual(Participant.objects.count(), 3)


class ParticipantLeftTests(LiveKitCase):
    def listed_user_ids(self, room_id='room-1'):
        response = self.client.get(f'/api/livestream/rooms/{room_id}/participants/')
        self.assertEqual(response.status_code, 200)
        return sorted(p['userId'] for p in response.json()['participants'])

    def listed_participant_count(self):
        response = self.client.get('/api/livestream/rooms/')
        self.assertEqual(response.status_code, 200)
        room = next(r for r in response.json() if r['room_id'] == 'room-1')
        return room['numParticipants']

    def assert_no_livekit_calls(self):
        self.assertEqual(self.livekit.list_requests, [])
        self.assertEqual(self.livekit.delete_requests, [])
        self.assertEqual(self.livekit.update_requests, [])

    def test_leaver_disappears_from_list_and_count_without_calling_livekit(self):
        # catches: disconnected participant still counted or handler calling LiveKit on leave
        self.use_livekit(remaining=2)
        handle_participant_joined(event(identity=str(self.alice.id), sid='PA_alice'))
        handle_participant_left(event(identity=str(self.alice.id), name='alice', sid='PA_alice'))
        self.assertEqual(self.listed_user_ids(), sorted([self.bob.id, self.host.id]))
        self.assertEqual(self.listed_participant_count(), 2)
        self.assertEqual(RoomAdmin(Room, admin.site).participant_count(self.room), 2)
        self.assertTrue(self.room_is_active())
        self.assert_no_livekit_calls()

    def test_leaving_one_room_keeps_the_person_listed_in_another(self):
        # catches: every row of the user marked as gone, not only the one in this room
        other_room = Room.objects.create(room_id='room-2', name='room-2', host=self.bob)
        Participant.objects.create(room=other_room, user=self.alice, role='viewer')
        self.use_livekit(remaining=2)
        handle_participant_left(event(identity=str(self.alice.id), sid='PA_alice'))
        self.assertNotIn(self.alice.id, self.listed_user_ids())
        self.assertEqual(self.listed_user_ids('room-2'), [self.alice.id])
        self.assert_no_livekit_calls()

    def test_guest_who_leaves_and_rejoins_keeps_guest_role_and_token(self):
        # catches: leave deleting the row so a guest who reloads returns as a viewer
        self.alice.firebase_uid = 'uid-alice'
        self.alice.save()
        self.alice_row.role = 'guest'
        self.alice_row.save()
        self.use_livekit(remaining=2)
        handle_participant_joined(event(identity=str(self.alice.id), can_publish=True, sid='PA_g1'))
        handle_participant_left(event(identity=str(self.alice.id), sid='PA_g1'))
        self.assertNotIn(self.alice.id, self.listed_user_ids())
        self.assert_no_livekit_calls()

        with fake_firebase({'tok-alice': 'uid-alice'}):
            token_resp = self.client.get('/api/livestream/rooms/room-1/token/', HTTP_AUTHORIZATION='Bearer tok-alice')
        self.assertEqual(token_resp.status_code, 200)
        self.assertEqual(token_resp.json()['role'], 'guest')

        # the page asks for the role before LiveKit has reported the new connection
        with fake_firebase({'tok-alice': 'uid-alice'}):
            participants = self.client.get(
                '/api/livestream/rooms/room-1/participants/', HTTP_AUTHORIZATION='Bearer tok-alice'
            ).json()
        self.assertEqual(participants['currentUserRole'], 'guest')

        handle_participant_joined(event(identity=str(self.alice.id), can_publish=True, sid='PA_g2'))
        self.assertIn(self.alice.id, self.listed_user_ids())
        self.assertEqual(Participant.objects.get(room=self.room, user=self.alice).role, 'guest')

    def test_host_leaving_keeps_room_active_and_reload_restores_host(self):
        # catches: host reload or disconnect closing the room or losing host role
        self.host.firebase_uid = 'uid-host'
        self.host.save()
        self.use_livekit(remaining=0)
        handle_participant_joined(event(identity=str(self.host.id), can_publish=True, sid='PA_h1'))
        handle_participant_left(event(identity=str(self.host.id), name='Host Display', sid='PA_h1'))
        self.assertTrue(self.room_is_active())
        self.assertNotIn(self.host.id, self.listed_user_ids())
        self.assert_no_livekit_calls()

        with fake_firebase({'tok-host': 'uid-host'}):
            token_resp = self.client.get('/api/livestream/rooms/room-1/token/', HTTP_AUTHORIZATION='Bearer tok-host')
        self.assertEqual(token_resp.status_code, 200)
        self.assertEqual(token_resp.json()['role'], 'host')

        handle_participant_joined(event(identity=str(self.host.id), can_publish=True, sid='PA_h2'))
        self.assertIn(self.host.id, self.listed_user_ids())
        self.assertEqual(Participant.objects.get(room=self.room, user=self.host).role, 'host')

    def test_last_person_leaving_keeps_room_active_until_room_finished(self):
        # catches: leave handler closing the room instead of waiting for LiveKit room_finished
        self.bob_row.delete()
        self.host_row.delete()
        self.use_livekit(remaining=0)
        handle_participant_joined(event(identity=str(self.alice.id), sid='PA_last'))
        handle_participant_left(event(identity=str(self.alice.id), sid='PA_last'))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.listed_user_ids(), [])
        self.assertEqual(self.listed_participant_count(), 0)
        self.assert_no_livekit_calls()

    def test_second_tab_keeps_person_listed_until_new_sid_leaves(self):
        # catches: a stale leave event from an earlier tab hiding an active second tab
        self.use_livekit(remaining=3)
        handle_participant_joined(event(identity=str(self.alice.id), sid='PA_tab1'))
        handle_participant_joined(event(identity=str(self.alice.id), sid='PA_tab2'))
        handle_participant_left(event(identity=str(self.alice.id), sid='PA_tab1'))
        self.assertIn(self.alice.id, self.listed_user_ids())
        self.assertEqual(self.listed_participant_count(), 3)

        handle_participant_left(event(identity=str(self.alice.id), sid='PA_tab2'))
        self.assertNotIn(self.alice.id, self.listed_user_ids())
        self.assertEqual(self.listed_participant_count(), 2)
        self.assert_no_livekit_calls()

    def test_leaver_without_prior_joined_event_is_still_hidden(self):
        # catches: leave ignored when the row has no recorded connection sid yet
        self.use_livekit(remaining=2)
        handle_participant_left(event(identity=str(self.alice.id), sid='PA_unseen'))
        self.assertNotIn(self.alice.id, self.listed_user_ids())
        self.assertEqual(self.listed_participant_count(), 2)
        self.assert_no_livekit_calls()

    def test_leaver_named_like_host_changes_nothing_for_host(self):
        # catches: leaver matched by display name instead of identity
        self.use_livekit(remaining=2)
        handle_participant_left(event(identity=str(self.alice.id), name='host', sid='PA_a'))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.listed_user_ids(), sorted([self.bob.id, self.host.id]))
        self.assert_no_livekit_calls()

    def test_unknown_room_changes_nothing_and_makes_no_livekit_calls(self):
        # catches: missing Room.DoesNotExist guard or LiveKit queried for an unknown room
        self.use_livekit(remaining=0)
        with self.assertLogs('livestream.webhook_events', level='WARNING'):
            handle_participant_left(event(room='no-such-room', identity=str(self.alice.id), sid='PA_a'))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.listed_user_ids(), sorted([self.alice.id, self.bob.id, self.host.id]))
        self.assert_no_livekit_calls()

    def test_unknown_identity_changes_nothing_and_makes_no_livekit_calls(self):
        # catches: unknown user identity falling back to name lookup or raising
        self.use_livekit(remaining=3)
        handle_participant_left(event(identity='999999', name='bob', sid='PA_x'))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.listed_user_ids(), sorted([self.alice.id, self.bob.id, self.host.id]))
        self.assert_no_livekit_calls()

    def test_anonymous_leave_is_ignored_without_error(self):
        # catches: non-numeric anonymous identity raising or triggering LiveKit calls on leave
        self.use_livekit(remaining=3)
        with self.assertNoLogs('livestream.webhook_events', level='WARNING'):
            handle_participant_left(event(identity='anonymous-1234', name='anonymous-1234', sid='PA_anon'))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.listed_user_ids(), sorted([self.alice.id, self.bob.id, self.host.id]))
        self.assert_no_livekit_calls()
