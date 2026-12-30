# backend/livestream/tests/test_webhook_view.py
"""Tests for POST/GET /api/livestream/webhook/, through the real URLconf and signature check."""

import json
import os
from unittest import mock

from livekit.api import AccessToken, VideoGrants

from livestream.models import Participant
from livestream.tests.base import LiveKitCase, make_user
from testsupport.fakes import LIVEKIT_KEY, LIVEKIT_SECRET, sign_webhook

URL = '/api/livestream/webhook/'
ROOM_FINISHED = {'event': 'room_finished', 'room': {'name': 'room-1'}}
SIGNED = object()


class WebhookViewTests(LiveKitCase):
    def setUp(self):
        super().setUp()
        # remaining=3 matches the three participant rows, so no handler resyncs by accident
        self.use_livekit(remaining=3)

    def post(self, payload, auth=SIGNED):
        """Posts the payload signed the way LiveKit signs it, unless another Authorization is given."""
        body = payload if isinstance(payload, str) else json.dumps(payload)
        if auth is SIGNED:
            auth = sign_webhook(body)
        extra = {'HTTP_AUTHORIZATION': auth} if auth is not None else {}
        return self.client.post(URL, data=body, content_type='application/webhook+json', **extra)

    def assert_rejected(self, auth):
        with self.assertLogs('livestream.views', level='ERROR'):
            response = self.post(ROOM_FINISHED, auth=auth)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {'error': 'Invalid authorization header'})
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.usernames_in(self.room), ['alice', 'bob', 'host'])

    def test_get_reports_the_endpoint_is_active(self):
        # catches: the GET probe returning anything but success
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json()['success'], True)

    def test_missing_authorization_is_rejected_without_side_effects(self):
        # catches: stage1/M01 (signature not checked)
        with self.assertLogs('livestream.views', level='ERROR'):
            response = self.post({'event': 'room_finished', 'room': {'name': 'room-1'}}, auth=None)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {'error': 'Invalid authorization header'})
        self.assertTrue(self.room_is_active())

    def test_non_bearer_authorization_is_rejected(self):
        # catches: stage1/M01, or the check accepting any Authorization scheme
        with self.assertLogs('livestream.views', level='ERROR'):
            response = self.post({'event': 'room_finished', 'room': {'name': 'room-1'}}, auth='Basic x')
        self.assertEqual(response.status_code, 401)
        self.assertTrue(self.room_is_active())

    def test_unsigned_bearer_token_is_rejected(self):
        # catches: stage1/M01, or a check of the header's shape instead of its signature
        self.assert_rejected('Bearer anything')

    def test_token_signed_with_another_secret_is_rejected(self):
        # catches: the token being decoded without verifying it
        self.assert_rejected(sign_webhook(json.dumps(ROOM_FINISHED), secret='not-the-livekit-secret-at-all-000'))

    def test_signature_of_another_body_is_rejected(self):
        # catches: a captured webhook token being reused for a different event
        self.assert_rejected(sign_webhook(json.dumps({'event': 'room_started', 'room': {'name': 'room-1'}})))

    def test_room_token_of_a_participant_is_rejected(self):
        # catches: stage1/M02. Room tokens are signed with the same secret, and every visitor gets one.
        token = AccessToken(LIVEKIT_KEY, LIVEKIT_SECRET).with_identity('1').with_grants(
            VideoGrants(room='room-1', room_join=True)
        )
        self.assert_rejected(token.to_jwt())

    def test_missing_livekit_secret_rejects_every_webhook(self):
        # catches: an unconfigured server skipping the check
        with (
            mock.patch('livestream.services.LIVEKIT_API_KEY', new=None),
            mock.patch('livestream.services.LIVEKIT_API_SECRET', new=None),
            mock.patch.dict(os.environ),
            self.assertLogs('livestream.views', level='ERROR'),
        ):
            os.environ.pop('LIVEKIT_API_KEY', None)
            os.environ.pop('LIVEKIT_API_SECRET', None)
            response = self.post(ROOM_FINISHED)
        self.assertEqual(response.status_code, 400)
        self.assertTrue(self.room_is_active())

    def test_invalid_json_returns_400(self):
        # catches: M03 (invalid JSON answered with 200)
        with self.assertLogs('livestream.views', level='ERROR'):
            response = self.post('{not json')
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.json()['error'].startswith('Invalid JSON data'))

    def test_unknown_event_is_acknowledged_without_changes(self):
        # catches: an unknown event being routed to a handler
        response = self.post({'event': 'track_published', 'room': {'name': 'room-1'}})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'success': True})
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.usernames_in(self.room), ['alice', 'bob', 'host'])

    def test_room_finished_event_ends_the_room(self):
        # catches: M02 (room_finished and participant_left dispatch swapped)
        response = self.post({'event': 'room_finished', 'room': {'name': 'room-1'}})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(self.room_is_active())
        self.assertEqual(self.usernames_in(self.room), [])

    def test_participant_joined_event_adds_the_participant(self):
        # catches: participant_joined not dispatched to its handler
        carol = make_user('carol')
        response = self.post({
            'event': 'participant_joined',
            'room': {'name': 'room-1'},
            'participant': {'identity': str(carol.id), 'name': 'carol'},
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Participant.objects.get(room=self.room, user=carol).role, 'viewer')

    def test_participant_left_event_hides_the_participant(self):
        # catches: M02 (dispatch swapped), participant still listed after leave, or leave calling LiveKit
        response = self.post({
            'event': 'participant_left',
            'room': {'name': 'room-1'},
            'participant': {'identity': str(self.alice.id), 'name': 'alice', 'sid': 'PA_alice'},
        })
        self.assertEqual(response.status_code, 200)
        listed = self.client.get('/api/livestream/rooms/room-1/participants/').json()['participants']
        self.assertEqual(sorted(p['userId'] for p in listed), sorted([self.bob.id, self.host.id]))
        self.assertTrue(self.room_is_active())
        self.assertEqual(self.livekit.list_requests, [])

    def test_handler_exception_returns_400_with_error(self):
        # catches: a handler failure turning into a 200 or an unhandled 500
        self.livekit.update_error = RuntimeError('livekit down')
        with self.assertLogs('livestream.views', level='ERROR'):
            response = self.post({
                'event': 'participant_joined',
                'room': {'name': 'room-1'},
                'participant': {
                    'identity': str(self.alice.id),
                    'name': 'alice',
                    'sid': 'PA_alice',
                    'permission': {'canSubscribe': True, 'canPublish': True},
                },
            })
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'error': 'livekit down'})

    def test_anonymous_join_returns_200_and_adds_no_row(self):
        # catches: anonymous viewer join failing with 400 or creating a participant row
        response = self.post({
            'event': 'participant_joined',
            'room': {'name': 'room-1'},
            'participant': {'identity': 'anonymous-1234', 'name': 'anonymous-1234', 'sid': 'PA_anon'},
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Participant.objects.count(), 3)
