# backend/papers/tests/test_openalex.py
"""Tests for the OpenAlex paper result format, exercised through GET /api/papers/search/."""

from authentication.models import User
from django.test import TestCase, override_settings
from testsupport.auth import fake_firebase
from testsupport.fakes import make_response

from papers.models import PaperExtract
from papers.tests.base import OPENALEX, FakedNetworkMixin, fixture

URL = '/api/papers/search/'


def make_work(**overrides):
    work = {
        'id': 'https://openalex.org/W100',
        'doi': 'https://doi.org/10.1000/test.1',
        'display_name': 'Sample Paper',
        'publication_year': 2024,
        'cited_by_count': 12,
        'authorships': [{'author': {'display_name': 'Jane Doe'}}],
        'primary_location': {
            'landing_page_url': 'https://example.test/paper/1',
            'source': {'display_name': 'Journal of Testing'},
        },
        'best_oa_location': {'pdf_url': 'https://example.test/paper/1.pdf'},
        'abstract_inverted_index': {'Short': [0], 'abstract.': [1]},
    }
    work.update(overrides)
    return work


@override_settings(OPENALEX_API_KEY='openalex-key-literal')
class OpenAlexFormatTests(FakedNetworkMixin, TestCase):
    def setUp(self):
        super().setUp()
        User.objects.create(username='alice', auth_methods='email', firebase_uid='uid-alice')
        self.enterContext(fake_firebase({'tok-alice': 'uid-alice'}))

    def search_with_works(self, works, query='test'):
        self.http.queue(OPENALEX, make_response(200, {'meta': {'count': len(works)}, 'results': works}))
        response = self.client.get(URL, {'query': query}, HTTP_AUTHORIZATION='Bearer tok-alice')
        self.assertEqual(response.status_code, 200)
        return response.json()['results']

    def test_complete_and_all_null_records_match_paper_contract(self):
        # catches: wrong key names, missing null handling, or wrong field mapping on real OpenAlex records
        self.http.queue(OPENALEX, make_response(200, fixture('openalex_works')))
        response = self.client.get(URL, {'query': 'CRISPR'}, HTTP_AUTHORIZATION='Bearer tok-alice')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                'results': [
                    {
                        'title': 'Off-target effects in CRISPR/Cas9 gene editing',
                        'authors': 'Congting Guo, Xiaoteng Ma',
                        'publication_info': 'Frontiers in Bioengineering and Biotechnology, 2023',
                        'link': 'https://doi.org/10.3389/fbioe.2023.1143157',
                        'doi': '10.3389/fbioe.2023.1143157',
                        'pdf_link': 'https://www.frontiersin.org/articles/10.3389/fbioe.2023.1143157/pdf',
                        'snippet': (
                            'Gene editing stands for the methods to precisely make changes '
                            'to a specific nucleic acid sequence.'
                        ),
                        'cited_by': 851,
                        'cited_by_link': 'https://openalex.org/works?filter=cites:W4323666400',
                    },
                    {
                        'title': 'Untitled',
                        'authors': '',
                        'publication_info': '',
                        'link': 'https://openalex.org/W9999999',
                        'doi': None,
                        'pdf_link': None,
                        'snippet': None,
                        'cited_by': 0,
                        'cited_by_link': 'https://openalex.org/works?filter=cites:W9999999',
                    },
                ]
            },
        )

    def test_authors_truncate_after_ten_with_et_al(self):
        # catches: saving >10 authors without truncation, or adding et al. at exactly 10 authors, or crashing on a null name
        unnamed = [{'author': {'display_name': None}}, {'author': {'display_name': 'Jane Doe'}}]
        ten = [{'author': {'display_name': f'Author {i}'}} for i in range(1, 11)]
        twelve = [{'author': {'display_name': f'Author {i}'}} for i in range(1, 13)]
        results = self.search_with_works([
            make_work(authorships=ten),
            make_work(authorships=twelve),
            make_work(authorships=[]),
            make_work(authorships=unnamed),
        ])
        self.assertEqual(
            results[0]['authors'],
            'Author 1, Author 2, Author 3, Author 4, Author 5, Author 6, Author 7, Author 8, Author 9, Author 10',
        )
        self.assertEqual(
            results[1]['authors'],
            'Author 1, Author 2, Author 3, Author 4, Author 5, Author 6, Author 7, Author 8, Author 9, Author 10 et al.',
        )
        self.assertEqual(results[2]['authors'], '')
        self.assertEqual(results[3]['authors'], 'Jane Doe')

    def test_long_title_is_cut_to_what_a_saved_extract_can_hold(self):
        # catches: a title longer than PaperExtract.title, which PostgreSQL refuses to save
        limit = PaperExtract._meta.get_field('title').max_length
        fits, too_long = self.search_with_works([
            make_work(display_name='x' * limit),
            make_work(display_name='word ' * 200),
        ])
        self.assertEqual(fits['title'], 'x' * limit)
        self.assertLessEqual(len(too_long['title']), limit)
        self.assertTrue(too_long['title'].startswith('word word'))
        self.assertTrue(too_long['title'].endswith('word...'))

    def test_publication_info_omits_missing_venue_or_year(self):
        # catches: stray commas or "None" when venue or publication_year is missing
        results = self.search_with_works([
            make_work(primary_location={'landing_page_url': None, 'source': {'display_name': 'Nature'}}, publication_year=2024),
            make_work(primary_location={'landing_page_url': None, 'source': {'display_name': 'Nature'}}, publication_year=None),
            make_work(primary_location={'landing_page_url': None, 'source': None}, publication_year=2024),
            make_work(primary_location=None, publication_year=None),
        ])
        self.assertEqual(
            [r['publication_info'] for r in results],
            ['Nature, 2024', 'Nature', '2024', ''],
        )

    def test_link_falls_back_from_landing_page_to_doi_to_id(self):
        # catches: missing fallback when landing_page_url or doi is null
        results = self.search_with_works([
            make_work(
                id='https://openalex.org/W1',
                doi='https://doi.org/10.1000/one',
                primary_location={'landing_page_url': 'https://journal.test/one', 'source': None},
            ),
            make_work(
                id='https://openalex.org/W2',
                doi='https://doi.org/10.1000/two',
                primary_location={'landing_page_url': None, 'source': None},
            ),
            make_work(
                id='https://openalex.org/W3',
                doi=None,
                primary_location=None,
            ),
        ])
        self.assertEqual(
            [(r['link'], r['doi'], r['cited_by_link']) for r in results],
            [
                ('https://journal.test/one', '10.1000/one', 'https://openalex.org/works?filter=cites:W1'),
                ('https://doi.org/10.1000/two', '10.1000/two', 'https://openalex.org/works?filter=cites:W2'),
                ('https://openalex.org/W3', None, 'https://openalex.org/works?filter=cites:W3'),
            ],
        )

    def test_snippet_rebuilds_abstract_collapses_whitespace_and_truncates_on_word_boundary(self):
        # catches: inverted index misordered, whitespace left uncollapsed, or snippet exceeding 300 chars / cutting mid-word
        messy_index = {'  First\n': [0], 'word\t': [1, 3], 'second': [2]}
        long_index = {'alpha': list(range(0, 60, 2)), 'beta': list(range(1, 60, 2))}
        results = self.search_with_works([
            make_work(abstract_inverted_index=messy_index),
            make_work(abstract_inverted_index=long_index),
            make_work(abstract_inverted_index=None),
        ])
        self.assertEqual(results[0]['snippet'], 'First word second word')

        long_snippet = results[1]['snippet']
        self.assertIsNotNone(long_snippet)
        self.assertLessEqual(len(long_snippet), 300)
        self.assertGreater(len(long_snippet), 280)
        self.assertTrue(long_snippet.endswith('...'))
        self.assertTrue(long_snippet.startswith('alpha beta alpha beta'))
        words_before_ellipsis = long_snippet[:-3].rstrip().split()
        self.assertTrue(all(w in ('alpha', 'beta') for w in words_before_ellipsis))

        self.assertIsNone(results[2]['snippet'])
