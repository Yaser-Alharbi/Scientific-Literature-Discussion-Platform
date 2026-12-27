# backend/papers/tests/test_extracts.py
"""Characterization tests for saving, listing and deleting paper extracts."""

from datetime import UTC, datetime

from testsupport.api import FirebaseApiCase, make_user

from papers.models import PaperExtract

LIST_URL = '/api/papers/extracts/'
SAVE_URL = '/api/papers/extracts/save/'


class PaperExtractTests(FirebaseApiCase):
    def setUp(self):
        super().setUp()
        self.alice = make_user('alice')
        self.bob = make_user('bob')

    def test_save_extract_stores_every_field_for_caller_and_returns_201(self):
        # catches: fields dropped on save, wrong user attached, or wrong status code
        payload = {
            'title': 'Off-target effects in CRISPR/Cas9 gene editing',
            'authors': 'Congting Guo, Xiaoteng Ma',
            'publication_info': 'Frontiers in Bioengineering and Biotechnology, 2023',
            'doi': '10.3389/fbioe.2023.1143157',
            'link': 'https://doi.org/10.3389/fbioe.2023.1143157',
            'pdf_link': 'https://www.frontiersin.org/articles/10.3389/fbioe.2023.1143157/pdf',
            'publication_link': 'https://example.test/journal',
            'extract': 'A major concern is off-target effects.',
            'page_number': '12',
            'additional_info': 'Check figure 2',
        }
        response = self.call('post', SAVE_URL, 'tok-alice', payload)
        self.assertEqual(response.status_code, 201)
        saved = PaperExtract.objects.get(id=response.json()['id'])
        self.assertEqual(saved.user, self.alice)
        self.assertEqual(saved.title, 'Off-target effects in CRISPR/Cas9 gene editing')
        self.assertEqual(saved.authors, 'Congting Guo, Xiaoteng Ma')
        self.assertEqual(saved.publication_info, 'Frontiers in Bioengineering and Biotechnology, 2023')
        self.assertEqual(saved.doi, '10.3389/fbioe.2023.1143157')
        self.assertEqual(saved.link, 'https://doi.org/10.3389/fbioe.2023.1143157')
        self.assertEqual(saved.pdf_link, 'https://www.frontiersin.org/articles/10.3389/fbioe.2023.1143157/pdf')
        self.assertEqual(saved.publication_link, 'https://example.test/journal')
        self.assertEqual(saved.extract, 'A major concern is off-target effects.')
        self.assertEqual(saved.page_number, '12')
        self.assertEqual(saved.additional_info, 'Check figure 2')

    def test_list_extracts_returns_only_callers_own_newest_first(self):
        # catches: returning another user's extracts or wrong ordering
        older = PaperExtract.objects.create(user=self.alice, title='Older paper', extract='First note')
        newer = PaperExtract.objects.create(user=self.alice, title='Newer paper', extract='Second note')
        other = PaperExtract.objects.create(user=self.bob, title='Bobs paper', extract='Private note')
        PaperExtract.objects.filter(pk=older.pk).update(created_at=datetime(2025, 1, 1, 10, 0, tzinfo=UTC))
        PaperExtract.objects.filter(pk=newer.pk).update(created_at=datetime(2025, 1, 2, 10, 0, tzinfo=UTC))
        PaperExtract.objects.filter(pk=other.pk).update(created_at=datetime(2025, 1, 3, 10, 0, tzinfo=UTC))

        response = self.call('get', LIST_URL, 'tok-alice')
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item['title'] for item in response.json()], ['Newer paper', 'Older paper'])

    def test_user_can_delete_own_extract(self):
        # catches: delete failing for the owner or leaving the row behind
        extract = PaperExtract.objects.create(user=self.alice, title='Mine', extract='Note')
        response = self.call('delete', f'{LIST_URL}{extract.id}/', 'tok-alice')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(PaperExtract.objects.filter(pk=extract.pk).exists())

    def test_deleting_another_users_extract_returns_404_and_keeps_it(self):
        # catches: delete not scoped to request.user
        extract = PaperExtract.objects.create(user=self.bob, title='Bobs', extract='Note')
        response = self.call('delete', f'{LIST_URL}{extract.id}/', 'tok-alice')
        self.assertEqual(response.status_code, 404)
        self.assertTrue(PaperExtract.objects.filter(pk=extract.pk).exists())

    def test_unauthenticated_extract_requests_are_401(self):
        # catches: extract endpoints open to anonymous callers
        self.assertEqual(self.call('get', LIST_URL).status_code, 401)
        self.assertEqual(self.call('post', SAVE_URL, data={'title': 'T', 'extract': 'E'}).status_code, 401)
        self.assertEqual(self.call('delete', f'{LIST_URL}1/').status_code, 401)
