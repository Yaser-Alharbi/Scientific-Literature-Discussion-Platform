# backend/livestream/tests/test_room_views.py
"""Who may delete a room, and what the public room endpoints reveal about people."""

from livekit.api import TokenVerifier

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
