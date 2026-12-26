# backend/livestream/tests/test_room_views.py
"""Who may delete a room, who may publish in it, and what the public room endpoints reveal about people."""

from unittest import mock

from livekit.api import TokenVerifier

from authentication.models import User
from livestream.models import Participant, Room, SharedExtract
from testsupport.api import FirebaseApiCase, make_user
from testsupport.fakes import LIVEKIT_KEY, LIVEKIT_SECRET, FakeLiveKit

ROOMS = '/api/livestream/rooms'


class RoomViewCase(FirebaseApiCase):
    """Room 'room-1' hosted by Alice Smith, with Bob, who never gave a name, as a viewer."""

    def setUp(self):
        super().setUp()
        self.alice = make_user('alice', first_name='Alice', last_name='Smith')
        self.bob = make_user('bob')
        self.room = Room.objects.create(room_id='room-1', name='Papers', host=self.alice)
        Participant.objects.create(room=self.room, user=self.alice, role='host')
        self.bob_row = Participant.objects.create(room=self.room, user=self.bob, role='viewer')
        self.livekit = self.enterContext(FakeLiveKit().installed())


class DeleteRoomTests(RoomViewCase):
    def assert_not_deleted(self, response, status):
        self.assertEqual(response.status_code, status)
        self.assertTrue(Room.objects.filter(room_id='room-1', is_active=True).exists())
        self.assertEqual(Participant.objects.count(), 2)
        self.assertEqual(self.livekit.delete_requests, [])

    def test_anonymous_visitor_cannot_delete_a_room(self):
        # catches: the check running only for signed-in users
        self.assert_not_deleted(self.call('delete', f'{ROOMS}/room-1/delete'), 401)

    def test_another_user_cannot_delete_the_room(self):
        # catches: any signed-in user being enough
        self.assert_not_deleted(self.call('delete', f'{ROOMS}/room-1/delete', 'tok-bob'), 403)

    def test_host_deletes_the_room_here_and_in_livekit(self):
        response = self.call('delete', f'{ROOMS}/room-1/delete', 'tok-alice')
        self.assertEqual((response.status_code, response.json()), (200, {'success': True}))
        self.assertFalse(Room.objects.exists())
        self.assertEqual([r.room for r in self.livekit.delete_requests], ['room-1'])


class RoomTokenTests(RoomViewCase):
    """The server decides the role. The token is what LiveKit enforces, so the tests read its claims."""

    def join(self, token=None, query=''):
        response = self.call('get', f'{ROOMS}/room-1/token/{query}', token)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        grants = TokenVerifier(LIVEKIT_KEY, LIVEKIT_SECRET).verify(body['token']).video
        self.assertEqual(body['can_publish'], grants.can_publish)
        return body['role'], grants

    def test_asking_for_a_role_does_not_grant_it(self):
        # catches: ?role= trusted for the token or for the saved role
        for asked in ('host', 'moderator', 'guest'):
            with self.subTest(asked=asked):
                role, grants = self.join('tok-bob', f'?role={asked}')
                self.assertEqual((role, grants.can_publish, grants.room_admin), ('viewer', False, False))
                self.bob_row.refresh_from_db()
                self.assertEqual(self.bob_row.role, 'viewer')

    def test_viewers_can_still_chat(self):
        # catches: data messages, which carry the chat, blocked together with audio and video
        _, grants = self.join('tok-bob')
        self.assertEqual((grants.can_publish_data, grants.can_subscribe), (True, True))

    def test_first_visit_is_saved_as_a_viewer(self):
        self.bob_row.delete()
        role, grants = self.join('tok-bob', '?role=guest')
        self.assertEqual((role, grants.can_publish), ('viewer', False))
        self.assertEqual(Participant.objects.get(user=self.bob).role, 'viewer')

    def test_guest_keeps_the_role_the_host_gave(self):
        # catches: the saved role overwritten by the default on a new token
        self.bob_row.role = 'guest'
        self.bob_row.save()
        role, grants = self.join('tok-bob')
        self.assertEqual((role, grants.can_publish, grants.room_admin), ('guest', True, False))

    def test_host_can_publish_and_is_saved_as_host(self):
        # a reopened room has no row for the host until they join
        Participant.objects.filter(user=self.alice).delete()
        role, grants = self.join('tok-alice')
        self.assertEqual((role, grants.can_publish, grants.room_admin), ('host', True, True))
        self.assertEqual(Participant.objects.get(user=self.alice).role, 'host')

    def test_anonymous_visitor_is_a_viewer_and_adds_no_rows(self):
        # catches: a permanent user row for every anonymous request
        role, grants = self.join(query='?role=host&username=Visitor')
        self.assertEqual((role, grants.can_publish, grants.room_admin), ('viewer', False, False))
        self.assertEqual((User.objects.count(), Participant.objects.count()), (2, 2))

    def test_closed_room_gives_no_token_to_anyone(self):
        self.room.is_active = False
        self.room.save()
        Participant.objects.all().delete()
        for token in (None, 'tok-bob', 'tok-alice'):
            with self.subTest(token=token):
                response = self.call('get', f'{ROOMS}/room-1/token/', token)
                self.assertEqual((response.status_code, response.json()), (403, {'error': 'This room is closed'}))
        self.assertEqual(Participant.objects.count(), 0)


class RoleChangeTests(RoomViewCase):
    def change(self, role, token='tok-alice'):
        return self.call('post', f'{ROOMS}/room-1/participants/{self.bob_row.id}/role/', token, {'role': role})

    def saved_role(self):
        return Participant.objects.get(pk=self.bob_row.pk).role

    def sent_to_livekit(self):
        return [
            (r.room, r.identity, r.permission.can_publish, r.permission.can_publish_data, r.permission.can_subscribe)
            for r in self.livekit.update_requests
        ]

    def test_promotion_lets_the_person_publish(self):
        # catches: the role saved here while LiveKit still refuses the camera
        self.assertEqual(self.change('guest').status_code, 200)
        self.assertEqual(self.saved_role(), 'guest')
        self.assertEqual(self.sent_to_livekit(), [('room-1', str(self.bob.id), True, True, True)])

    def test_demotion_stops_the_person_publishing(self):
        # catches: a demoted guest who keeps their camera, or loses chat
        self.bob_row.role = 'guest'
        self.bob_row.save()
        self.assertEqual(self.change('viewer').status_code, 200)
        self.assertEqual(self.saved_role(), 'viewer')
        self.assertEqual(self.sent_to_livekit(), [('room-1', str(self.bob.id), False, True, True)])

    def test_only_the_host_changes_roles(self):
        for token, status in ((None, 401), ('tok-bob', 403)):
            with self.subTest(token=token):
                self.assertEqual(self.change('guest', token).status_code, status)
        self.assertEqual((self.saved_role(), self.sent_to_livekit()), ('viewer', []))

    def test_role_stays_the_same_when_livekit_refuses(self):
        # catches: a demotion reported as done while the person still publishes
        self.bob_row.role = 'guest'
        self.bob_row.save()
        self.livekit.update_error = RuntimeError('livekit down')
        with self.assertLogs('livestream.views', level='ERROR'):
            response = self.change('viewer')
        self.assertEqual((response.status_code, response.json()), (502, {'error': 'Could not change the role. Please try again.'}))
        self.assertEqual(self.saved_role(), 'guest')

    def test_person_who_leaves_during_a_failed_demotion_does_not_come_back_as_a_guest(self):
        # catches: the old role saved with save(), which inserts the row again after the leave webhook deleted it
        self.bob_row.role = 'guest'
        self.bob_row.save()

        def leave_and_fail(*args):
            Participant.objects.filter(pk=self.bob_row.pk).delete()
            raise RuntimeError('participant not found')

        # patched here because the LiveKit fake runs in an event loop, where the ORM is not allowed
        with mock.patch('livestream.views.set_can_publish', leave_and_fail), self.assertLogs('livestream.views', level='ERROR'):
            self.assertEqual(self.change('viewer').status_code, 502)
        self.assertFalse(Participant.objects.filter(user=self.bob).exists())


class DisplayNameTests(RoomViewCase):
    """Usernames are email addresses, so no response may contain one."""

    def get(self, path, token=None):
        response = self.call('get', f'{ROOMS}{path}', token)
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('@', response.content.decode())
        return response.json()

    def test_room_list_shows_the_host_by_name(self):
        self.assertEqual(self.get('/')[0]['hostName'], 'Alice Smith')

    def test_room_list_does_not_fall_back_to_the_email(self):
        # catches: the username used when the host has no first or last name
        self.room.host = self.bob
        self.room.save()
        self.assertEqual(self.get('/')[0]['hostName'], f'User {self.bob.id}')

    def test_participant_list_shows_names(self):
        participants = self.get('/room-1/participants/')['participants']
        self.assertEqual([p['displayName'] for p in participants], ['Alice Smith', f'User {self.bob.id}'])

    def test_participant_list_shows_the_name_of_a_caller_who_has_not_joined(self):
        # catches: the temporary entry for the caller still carrying their email
        self.bob_row.delete()
        participants = self.get('/room-1/participants/', 'tok-bob')['participants']
        self.assertEqual([p['displayName'] for p in participants], ['Alice Smith', f'User {self.bob.id}'])

    def test_shared_extracts_show_the_name_of_the_person_sharing(self):
        SharedExtract.objects.create(room=self.room, shared_by=self.alice, title='T', extract='E')
        self.assertEqual(self.get('/room-1/shared-extracts/')['extracts'][0]['shared_by'], 'Alice Smith')

    def test_sharing_an_extract_answers_with_a_name(self):
        response = self.call('post', f'{ROOMS}/room-1/share-extract/', 'tok-alice', {'title': 'T', 'extract': 'E'})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['extract']['shared_by'], 'Alice Smith')

    def test_role_change_answers_with_a_name(self):
        response = self.call(
            'post', f'{ROOMS}/room-1/participants/{self.bob_row.id}/role/', 'tok-alice', {'role': 'guest'}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['participant']['displayName'], f'User {self.bob.id}')
        self.assertNotIn('@', response.content.decode())

    def test_livekit_token_carries_the_name(self):
        # catches: the email reaching everyone in the room through LiveKit
        body = self.get('/room-1/token/', 'tok-alice')
        claims = TokenVerifier(LIVEKIT_KEY, LIVEKIT_SECRET).verify(body['token'])
        self.assertEqual((claims.identity, claims.name), (str(self.alice.id), 'Alice Smith'))
        self.assertEqual(body['name'], 'Alice Smith')
