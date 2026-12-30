# backend/authentication/test_dev_login.py
"""GET /api/test-users and POST /api/test-users/sign-in."""

from django.test import override_settings
from testsupport.api import FirebaseApiCase, make_user
from testsupport.auth import fake_custom_token

from authentication.models import User

LIST_URL = '/api/test-users'
SIGN_IN_URL = '/api/test-users/sign-in'


def seed_user(uid, label):
    email = f'{label}@test.example.com'
    return User.objects.create(
        firebase_uid=uid,
        email=email,
        username=email,
        auth_methods='EMAIL',
        password_set=False,
    )


class DevLoginOffTests(FirebaseApiCase):
    @override_settings(DEV_LOGIN=False)
    def test_list_returns_404_when_dev_login_is_off(self):
        # catches: GET /api/test-users listing users when DEV_LOGIN is off
        seed_user('dev-full', 'full')
        response = self.call('get', LIST_URL)
        self.assertEqual(response.status_code, 404)
        self.assertIn('error', response.json())

    @override_settings(DEV_LOGIN=False)
    def test_sign_in_returns_404_when_dev_login_is_off(self):
        # catches: POST /api/test-users/sign-in minting a token when DEV_LOGIN is off
        seed_user('dev-full', 'full')
        with fake_custom_token() as token_calls:
            response = self.call('post', SIGN_IN_URL, data={'uid': 'dev-full'})
        self.assertEqual(response.status_code, 404)
        self.assertIn('error', response.json())
        self.assertEqual(token_calls, [])


class DevLoginListTests(FirebaseApiCase):
    @override_settings(DEV_LOGIN=True)
    def test_list_is_empty_when_no_test_users_are_seeded(self):
        # catches: listing unseeded test users or returning ordinary accounts
        make_user('alice')
        response = self.call('get', LIST_URL)
        self.assertEqual((response.status_code, response.json()), (200, []))

    @override_settings(DEV_LOGIN=True)
    def test_list_returns_only_existing_test_users_in_order_without_email(self):
        # catches: wrong order, extra fields such as email, or including unseeded/ordinary users
        make_user('alice')
        seed_user('dev-awkward', 'awkward')
        seed_user('dev-full', 'full')
        seed_user('dev-new', 'new')

        response = self.call('get', LIST_URL)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertIsInstance(body, list)
        self.assertEqual([item['uid'] for item in body], ['dev-new', 'dev-full', 'dev-awkward'])
        for item in body:
            self.assertEqual(set(item.keys()), {'uid', 'label', 'description'})
            self.assertTrue(isinstance(item['label'], str) and item['label'])
            self.assertTrue(isinstance(item['description'], str) and item['description'])
            self.assertNotIn('@', item['label'])
            self.assertNotIn('@', item['description'])

        seed_user('dev-empty', 'empty')
        uids = [item['uid'] for item in self.call('get', LIST_URL).json()]
        self.assertEqual(uids, ['dev-new', 'dev-empty', 'dev-full', 'dev-awkward'])

    @override_settings(DEV_LOGIN=True)
    def test_list_ignores_bad_authorization_header(self):
        # catches: missing @authentication_classes([]), turning a stale token into a 401
        seed_user('dev-full', 'full')
        response = self.call('get', LIST_URL, token='expired-token')
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item['uid'] for item in response.json()], ['dev-full'])


class DevLoginSignInTests(FirebaseApiCase):
    @override_settings(DEV_LOGIN=True)
    def test_sign_in_returns_the_custom_token_of_a_seeded_test_user(self):
        # catches: str() on Firebase's bytes, which gives "b'...'", or a token for the wrong uid
        seed_user('dev-full', 'full')
        with fake_custom_token() as token_calls:
            response = self.call('post', SIGN_IN_URL, data={'uid': 'dev-full'})
        self.assertEqual((response.status_code, response.json()), (200, {'token': 'custom-token-dev-full'}))
        self.assertEqual(token_calls, ['dev-full'])

    @override_settings(DEV_LOGIN=True)
    def test_sign_in_ignores_bad_authorization_header(self):
        # catches: missing @authentication_classes([]), turning a stale token into a 401 on sign-in
        seed_user('dev-full', 'full')
        with fake_custom_token():
            response = self.call('post', SIGN_IN_URL, token='expired-token', data={'uid': 'dev-full'})
        self.assertEqual((response.status_code, response.json()), (200, {'token': 'custom-token-dev-full'}))

    @override_settings(DEV_LOGIN=True)
    def test_sign_in_rejects_ordinary_user_and_unknown_or_unseeded_uids(self):
        # catches: signing in any DB user, matching by 'dev-' prefix, or minting a token for an unseeded test user
        seed_user('dev-full', 'full')
        make_user('alice')
        User.objects.create(
            firebase_uid='dev-impostor',
            email='impostor@example.com',
            username='impostor@example.com',
            auth_methods='EMAIL',
        )

        with fake_custom_token() as token_calls:
            # control: a real seeded test user still signs in
            control = self.call('post', SIGN_IN_URL, data={'uid': 'dev-full'})
            self.assertEqual((control.status_code, control.json()), (200, {'token': 'custom-token-dev-full'}))

            for bad_uid in ('uid-alice', 'dev-impostor', 'unknown-uid', 'dev-empty'):
                with self.subTest(uid=bad_uid):
                    response = self.call('post', SIGN_IN_URL, data={'uid': bad_uid})
                    self.assertEqual(response.status_code, 404)
                    self.assertIn('error', response.json())

        self.assertEqual(token_calls, ['dev-full'])

    @override_settings(DEV_LOGIN=True)
    def test_sign_in_rejects_missing_or_non_string_uid(self):
        # catches: KeyError or TypeError (500) when uid is missing, null, a list, a dict or a number
        seed_user('dev-full', 'full')

        with fake_custom_token() as token_calls:
            control = self.call('post', SIGN_IN_URL, data={'uid': 'dev-full'})
            self.assertEqual(control.status_code, 200)

            for payload in ({}, {'uid': None}, {'uid': ['dev-full']}, {'uid': {'uid': 'dev-full'}}, {'uid': 123}):
                with self.subTest(payload=payload):
                    response = self.call('post', SIGN_IN_URL, data=payload)
                    self.assertEqual(response.status_code, 404)
                    self.assertIn('error', response.json())

        self.assertEqual(token_calls, ['dev-full'])
