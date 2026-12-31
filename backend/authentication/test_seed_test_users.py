# backend/authentication/test_seed_test_users.py
"""The seed_test_users management command and Full's seeded closed room."""

import io
from collections import Counter
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from django.utils import timezone
from livestream.models import Participant, Room, SharedExtract
from papers.models import PaperExtract
from testsupport.api import FirebaseApiCase, make_user
from testsupport.auth import fake_firebase
from testsupport.fakes import FakeLiveKit

from authentication.models import ResearchInterest, User

EXPECTED_UIDS = ('dev-new', 'dev-empty', 'dev-full', 'dev-awkward')


def run_seed():
    out = io.StringIO()
    call_command('seed_test_users', stdout=out)
    return out.getvalue()


class SeedTestUsersOffTests(TestCase):
    @override_settings(DEV_LOGIN=False)
    def test_command_refuses_when_dev_login_is_off_and_writes_nothing(self):
        # catches: seeding test users when DEV_LOGIN is off
        make_user('alice')
        with self.assertRaises(CommandError):
            run_seed()
        self.assertEqual(list(User.objects.values_list('firebase_uid', flat=True)), ['uid-alice'])


class SeedTestUsersTests(TestCase):
    @override_settings(DEV_LOGIN=True)
    def test_creates_all_four_test_users_with_expected_profiles_and_flags(self):
        # catches: wrong uids, emails, flags, or profile shapes for New, Empty, Full or Awkward
        run_seed()

        users = {u.firebase_uid: u for u in User.objects.filter(firebase_uid__in=EXPECTED_UIDS)}
        self.assertEqual(set(users.keys()), set(EXPECTED_UIDS))

        for name in ('new', 'empty', 'full', 'awkward'):
            user = users[f'dev-{name}']
            self.assertEqual(user.username, user.email)
            self.assertEqual(user.email, f'{name}@test.example.com')
            self.assertEqual(user.auth_methods, 'EMAIL')
            self.assertFalse(user.password_set)
            self.assertFalse(user.has_usable_password())
            self.assertFalse(user.is_staff)
            self.assertFalse(user.is_superuser)

        new_user = users['dev-new']
        self.assertEqual((new_user.first_name, new_user.last_name, new_user.institution, new_user.bio), ('', '', '', ''))
        self.assertEqual(new_user.research_interests.count(), 0)
        self.assertEqual(new_user.paper_extracts.count(), 0)
        self.assertEqual(new_user.hosted_rooms.count(), 0)

        empty_user = users['dev-empty']
        self.assertTrue(all((empty_user.first_name, empty_user.last_name, empty_user.institution, empty_user.bio)))
        self.assertEqual(empty_user.research_interests.count(), 3)
        self.assertEqual(empty_user.paper_extracts.count(), 0)
        self.assertEqual(empty_user.hosted_rooms.count(), 0)

        full_user = users['dev-full']
        self.assertTrue(all((full_user.first_name, full_user.last_name, full_user.institution, full_user.bio)))
        self.assertEqual(full_user.research_interests.count(), 5)

        awkward_user = users['dev-awkward']
        self.assertEqual(len(awkward_user.first_name), 150)
        self.assertEqual(len(awkward_user.last_name), 150)
        self.assertEqual(len(awkward_user.institution), 100)
        self.assertEqual(len(awkward_user.bio), 5000)
        self.assertEqual(awkward_user.research_interests.count(), 15)
        self.assertEqual(awkward_user.hosted_rooms.count(), 0)

    @override_settings(DEV_LOGIN=True)
    def test_full_extracts_and_closed_room_match_specification(self):
        # catches: wrong extract counts, DOI formatting, or misconfigured closed room for Full
        run_seed()

        full = User.objects.filter(firebase_uid='dev-full').first()
        self.assertIsNotNone(full)

        extracts = list(full.paper_extracts.all())
        self.assertEqual(len(extracts), 24)
        counts_by_title = Counter(e.title for e in extracts)
        self.assertEqual(len(counts_by_title), 8)
        self.assertTrue(all(count == 3 for count in counts_by_title.values()))

        titles_without_pdf = {e.title for e in extracts if not e.pdf_link}
        titles_with_pdf = {e.title for e in extracts if e.pdf_link}
        self.assertEqual((len(titles_without_pdf), len(titles_with_pdf)), (2, 6))
        for extract in extracts:
            self.assertEqual(extract.publication_link, extract.link)
            self.assertTrue(extract.doi.startswith('10.'), extract.doi)
            self.assertTrue(extract.authors and extract.link)

        rooms = list(full.hosted_rooms.all())
        self.assertEqual(len(rooms), 1)
        room = rooms[0]
        self.assertEqual(room.room_id, str(full.id))
        self.assertFalse(room.is_active)
        self.assertTrue(room.name)
        self.assertEqual(room.metadata, {'title': room.name, 'creatorId': str(full.id)})
        self.assertEqual(room.research_interests.count(), 2)
        self.assertEqual(room.participants.count(), 0)
        shared = list(room.shared_extracts.select_related('original_extract'))
        self.assertEqual(len(shared), 2)
        for item in shared:
            self.assertEqual(item.shared_by_id, full.id)
            self.assertIsNotNone(item.original_extract)
            self.assertEqual(item.original_extract.user_id, full.id)

    @override_settings(DEV_LOGIN=True)
    def test_awkward_extracts_cover_all_six_edge_cases(self):
        # catches: missing or truncated edge-case extracts for Awkward
        run_seed()

        awkward = User.objects.filter(firebase_uid='dev-awkward').first()
        self.assertIsNotNone(awkward)

        extracts = list(awkward.paper_extracts.all())
        self.assertEqual(len(extracts), 6)
        self.assertTrue(any(len(e.title) == 500 for e in extracts))
        self.assertTrue(any(len(e.title) == 300 and ' ' not in e.title for e in extracts))
        self.assertTrue(
            any(e.authors == '' and e.doi is None and e.pdf_link == '' and e.link == '' for e in extracts)
        )
        self.assertTrue(any(len(e.extract) == 10000 for e in extracts))
        self.assertTrue(any(len(e.authors) == 500 and not e.authors.isascii() for e in extracts))
        self.assertTrue(any(e.title == 'Untitled' and e.publication_info == '' for e in extracts))

    @override_settings(DEV_LOGIN=True)
    def test_extracts_have_different_times_even_when_the_clock_stands_still(self):
        # catches: rows saved within one tick of the Windows clock, which the extracts page then lists in any order
        now = timezone.now()
        with mock.patch('django.utils.timezone.now', return_value=now):
            run_seed()

        for uid, count in (('dev-full', 24), ('dev-awkward', 6)):
            with self.subTest(uid=uid):
                times = PaperExtract.objects.filter(user__firebase_uid=uid).values_list('created_at', flat=True)
                self.assertEqual(len(set(times)), count)
                self.assertLessEqual(max(times), now)

        newest = PaperExtract.objects.filter(user__firebase_uid='dev-awkward').first()
        self.assertEqual(newest.title, 'Untitled')

    @override_settings(DEV_LOGIN=True)
    def test_every_seeded_row_fits_its_column_limits(self):
        # catches: seeded text exceeding PostgreSQL max_length (SQLite does not enforce it)
        run_seed()

        self.assertEqual(User.objects.filter(firebase_uid__in=EXPECTED_UIDS).count(), 4)
        self.assertEqual(PaperExtract.objects.count(), 30)
        self.assertEqual(Room.objects.count(), 1)
        self.assertEqual(SharedExtract.objects.count(), 2)

        for model in (User, ResearchInterest, PaperExtract, Room, SharedExtract):
            for obj in model.objects.all():
                obj.full_clean()

    @override_settings(DEV_LOGIN=True)
    def test_rerunning_command_resets_modified_test_users(self):
        # catches: re-run leaving profile edits, deleted/added extracts, or room changes behind
        run_seed()

        full = User.objects.filter(firebase_uid='dev-full').first()
        self.assertIsNotNone(full)
        starting_first = full.first_name
        starting_bio = full.bio

        full.first_name = 'Changed'
        full.bio = 'Edited bio'
        full.save()
        full.paper_extracts.first().delete()
        PaperExtract.objects.create(user=full, title='Added Later', extract='Temporary note')
        room = full.hosted_rooms.get()
        room.is_active = True
        room.save()
        others = User.objects.filter(firebase_uid__in=('dev-new', 'dev-empty', 'dev-awkward')).order_by('firebase_uid')
        starting_others = list(others.values_list('firebase_uid', 'first_name', 'bio'))
        others.update(first_name='Changed', bio='Edited bio')

        run_seed()

        reset_full = User.objects.get(firebase_uid='dev-full')
        self.assertEqual(User.objects.filter(firebase_uid__in=EXPECTED_UIDS).count(), 4)
        self.assertEqual((reset_full.first_name, reset_full.bio), (starting_first, starting_bio))
        self.assertEqual(list(others.values_list('firebase_uid', 'first_name', 'bio')), starting_others)
        self.assertEqual(reset_full.paper_extracts.count(), 24)
        self.assertFalse(reset_full.paper_extracts.filter(title='Added Later').exists())
        reset_room = reset_full.hosted_rooms.get()
        self.assertFalse(reset_room.is_active)
        self.assertEqual(reset_room.shared_extracts.count(), 2)
        self.assertEqual(reset_room.research_interests.count(), 2)
        self.assertEqual(reset_room.participants.count(), 0)

    @override_settings(DEV_LOGIN=True)
    def test_command_leaves_ordinary_user_and_their_data_untouched(self):
        # catches: seed_test_users deleting or altering a non-test account, its extracts, interests, room or participation
        alice = make_user('alice', first_name='Alice', last_name='Smith', bio='Keep me')
        alice_extract = PaperExtract.objects.create(user=alice, title='Alice Paper', extract='Alice note')
        alice_room = Room.objects.create(room_id=str(alice.id), name='Alice Room', host=alice, is_active=True)
        interest = ResearchInterest.objects.create(name='Marine Biology')
        alice.research_interests.add(interest)
        alice_room.research_interests.add(interest)
        alice_part = Participant.objects.create(room=alice_room, user=alice, role='host')

        run_seed()
        full = User.objects.filter(firebase_uid='dev-full').first()
        self.assertIsNotNone(full)
        # Full is in Alice's room, so deleting Full reaches into it
        Participant.objects.create(room=alice_room, user=full, role='viewer')
        run_seed()

        self.assertEqual(User.objects.filter(firebase_uid__in=EXPECTED_UIDS).count(), 4)
        alice_after = User.objects.get(pk=alice.pk)
        self.assertEqual((alice_after.first_name, alice_after.bio), ('Alice', 'Keep me'))
        self.assertTrue(PaperExtract.objects.filter(pk=alice_extract.pk, title='Alice Paper').exists())
        self.assertTrue(Room.objects.filter(pk=alice_room.pk, name='Alice Room', is_active=True).exists())
        self.assertEqual(list(alice_after.research_interests.values_list('name', flat=True)), ['Marine Biology'])
        self.assertEqual(list(alice_room.research_interests.values_list('name', flat=True)), ['Marine Biology'])
        self.assertEqual(list(alice_room.participants.values_list('pk', 'role')), [(alice_part.pk, 'host')])


class FullClosedRoomReopenTests(FirebaseApiCase):
    @override_settings(DEV_LOGIN=True)
    def test_opening_a_room_as_full_reuses_closed_room_and_clears_extracts_and_interests(self):
        # catches: Full's closed room not matching create_room's lookup key or keeping old extracts/interests on reopen
        run_seed()

        full = User.objects.filter(firebase_uid='dev-full').first()
        self.assertIsNotNone(full)
        closed_room = Room.objects.get(host=full)
        self.assertFalse(closed_room.is_active)
        self.assertEqual(closed_room.shared_extracts.count(), 2)
        self.assertEqual(closed_room.research_interests.count(), 2)

        with fake_firebase({'tok-full': {'uid': 'dev-full'}}), FakeLiveKit().installed():
            response = self.call(
                'post',
                '/api/livestream/rooms/create/',
                token='tok-full',
                data={'name': 'Fresh Session', 'research_interests': []},
            )

        self.assertEqual(response.status_code, 200)
        closed_room.refresh_from_db()
        self.assertTrue(closed_room.is_active)
        self.assertEqual(closed_room.name, 'Fresh Session')
        self.assertEqual(closed_room.shared_extracts.count(), 0)
        self.assertEqual(closed_room.research_interests.count(), 0)
        self.assertEqual(Room.objects.filter(host=full).count(), 1)
