# backend/django_backend/test_settings_dev_login.py
import importlib
import os
from unittest import mock

from django.test import SimpleTestCase

from django_backend import settings

MISSING = object()


class DevLoginSettingTests(SimpleTestCase):
    def _reload_dev_login(self, value=None):
        env = {k: v for k, v in os.environ.items() if k not in ('FIREBASE_SERVICE_ACCOUNT', 'DEV_LOGIN')}
        if value is not None:
            env['DEV_LOGIN'] = value
        # load_dotenv is stubbed so a developer's .env cannot turn DEV_LOGIN on or re-init Firebase
        with mock.patch.dict(os.environ, env, clear=True), mock.patch('dotenv.load_dotenv'), \
                self.assertLogs('django_backend.settings', 'WARNING'):
            importlib.reload(settings)
        return getattr(settings, 'DEV_LOGIN', MISSING)

    def test_dev_login_is_off_unless_set_to_1(self):
        # catches: DEV_LOGIN enabled by default, or any value other than '1' turning it on
        for raw in (None, '', '0', 'false', 'true'):
            with self.subTest(DEV_LOGIN=raw):
                self.assertIs(self._reload_dev_login(raw), False)

    def test_dev_login_is_on_when_set_to_1(self):
        # catches: DEV_LOGIN hardcoded to False or reading the wrong env var
        self.assertIs(self._reload_dev_login('1'), True)

    def test_test_users_get_their_own_database(self):
        # catches: test users written into the developer's own database, or that database no longer used without them
        names = {}
        for raw in ('1', None):
            self._reload_dev_login(raw)
            names[raw] = settings.DATABASES['default']['NAME'].name
        self.assertEqual(names, {'1': 'dev.sqlite3', None: 'db.sqlite3'})
