# backend/papers/tests/test_search_view.py
"""Tests for GET /api/papers/search/, through the real URLconf, auth, cache and rate limit."""

from unittest import mock

import requests
from django.core.cache import cache, caches
from django.test import TestCase, override_settings

from authentication.models import User
from papers.tests.base import OPENALEX, FakedNetworkMixin, fixture
from testsupport.auth import fake_firebase
from testsupport.fakes import make_response

URL = '/api/papers/search/'
RATE_LIMIT_MESSAGE = 'Rate limit exceeded. Please wait a moment before trying again.'
UPSTREAM_UNAVAILABLE_MESSAGE = 'Paper search is unavailable right now. Please try again later.'
SEARCH_FAILED_MESSAGE = 'Paper search failed. Please try again.'
EXPECTED_SELECT = (
    'id,display_name,doi,publication_year,cited_by_count,'
    'authorships,primary_location,best_oa_location,abstract_inverted_index'
)


@override_settings(OPENALEX_API_KEY='openalex-key-literal')
class SearchViewTests(FakedNetworkMixin, TestCase):
    def setUp(self):
        super().setUp()
        User.objects.create(username='alice', auth_methods='email', firebase_uid='uid-alice')
        User.objects.create(username='bob', auth_methods='email', firebase_uid='uid-bob')
        self.enterContext(fake_firebase({'tok-alice': 'uid-alice', 'tok-bob': 'uid-bob'}))

    def search(self, query='graph neural networks', token='tok-alice'):
        extra = {'HTTP_AUTHORIZATION': f'Bearer {token}'} if token else {}
        params = {'query': query} if query is not None else {}
        return self.client.get(URL, params, **extra)

    def empty_openalex_page(self):
        return make_response(200, {'meta': {'count': 0}, 'results': []})

    def test_request_without_token_is_unauthorized(self):
        # catches: M30 (search open to anonymous users)
        response = self.search(token=None)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(self.http.calls, [])

    def test_missing_query_is_a_400_and_spends_no_api_call(self):
        # catches: the query guard removed, which would spend a search call on an empty query
        response = self.search(query=None)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'error': 'Query parameter is required'})
        self.assertEqual(self.http.calls, [])

    def test_search_calls_openalex_once_with_expected_params_header_and_timeout(self):
        # catches: wrong OpenAlex URL/params, missing timeout, API key placed in URL, or extra hosts called
        self.http.queue(OPENALEX, make_response(200, fixture('openalex_works')))
        response = self.search(query='CRISPR gene editing')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(self.http.calls), 1)
        call = self.http.calls[0]
        self.assertEqual((call.host, call.path), (OPENALEX, '/works'))
        self.assertEqual(
            {k: str(v) for k, v in call.query.items()},
            {
                'search': 'CRISPR gene editing',
                'rerank': 'true',
                'per_page': '20',
                'select': EXPECTED_SELECT,
            },
        )
        self.assertNotIn('api_key', call.query)
        self.assertNotIn('openalex-key-literal', str(call.query))
        self.assertEqual(call.kwargs.get('headers', {}).get('Authorization'), 'Bearer openalex-key-literal')
        self.assertEqual(call.kwargs.get('timeout'), 15)
        self.assertEqual(len(response.json()['results']), 2)

    @override_settings(OPENALEX_API_KEY=None)
    def test_search_sends_no_authorization_header_when_api_key_is_none(self):
        # catches: sending "Authorization: Bearer None" when OPENALEX_API_KEY is unset
        self.http.queue(OPENALEX, self.empty_openalex_page())
        response = self.search()
        self.assertEqual(response.status_code, 200)
        call = self.http.calls_to(OPENALEX)[0]
        self.assertNotIn('Authorization', call.kwargs.get('headers') or {})

    def test_wildcard_characters_are_not_sent_to_openalex(self):
        # catches: "What is p53?" or "C*-algebras" sent as typed, which OpenAlex refuses with a 400
        self.http.queue(OPENALEX, self.empty_openalex_page())
        self.assertEqual(self.search(query='C*-algebras and p53?').status_code, 200)
        sent = self.http.calls[0].query['search']
        self.assertEqual(sent.split(), ['C', '-algebras', 'and', 'p53'])

    def test_query_of_only_wildcards_is_a_400_and_spends_no_api_call(self):
        # catches: the empty check made before the wildcards are removed
        response = self.search(query=' ?* ')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.http.calls, [])

    def test_empty_results_returns_empty_list(self):
        # catches: empty OpenAlex results raising or returning the wrong shape
        self.http.queue(OPENALEX, self.empty_openalex_page())
        response = self.search()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'results': []})

    def test_repeated_query_is_cached_across_users_case_and_whitespace_without_rate_limit(self):
        # catches: missing search cache, per-user cache, unnormalized keys, or rate limit blocking cache hits
        self.http.queue(OPENALEX, make_response(200, fixture('openalex_works')))
        first = self.search(query='CRISPR gene editing', token='tok-alice')
        self.assertEqual(first.status_code, 200)

        self.clock.advance(1.0)
        same_user_repeat = self.search(query='CRISPR gene editing', token='tok-alice')
        self.assertEqual(same_user_repeat.status_code, 200)
        self.assertEqual(same_user_repeat.json(), first.json())

        other_user_normalized = self.search(query='  crispr   GENE editing  ', token='tok-bob')
        self.assertEqual(other_user_normalized.status_code, 200)
        self.assertEqual(other_user_normalized.json(), first.json())
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 1)

    def test_empty_search_result_is_cached(self):
        # catches: falsy [] treated as a cache miss
        self.http.queue(OPENALEX, self.empty_openalex_page())
        first = self.search(query='no matching papers', token='tok-alice')
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), {'results': []})

        second = self.search(query='no matching papers', token='tok-bob')
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.json(), {'results': []})
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 1)

    def test_cached_answer_expires_after_24_hours(self):
        # catches: no lifetime, or one that is much shorter or longer than a day
        self.http.queue(OPENALEX, self.empty_openalex_page(), self.empty_openalex_page())
        self.assertEqual(self.search().status_code, 200)
        self.clock.advance(23 * 60 * 60)
        self.assertEqual(self.search().status_code, 200)
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 1)
        self.clock.advance(60 * 60 + 1)
        self.assertEqual(self.search().status_code, 200)
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 2)

    def test_second_different_search_within_five_seconds_is_rate_limited(self):
        # catches: M25 (window zero), M26 (limit not per user)
        self.http.queue(OPENALEX, self.empty_openalex_page())
        self.assertEqual(self.search(query='query one').status_code, 200)
        self.clock.advance(4.0)
        response = self.search(query='query two')
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json(), {'error': RATE_LIMIT_MESSAGE})
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 1)

    def test_search_is_allowed_again_after_five_seconds(self):
        # catches: a rate-limit window longer than five seconds
        self.http.queue(OPENALEX, self.empty_openalex_page(), self.empty_openalex_page())
        self.assertEqual(self.search(query='query one').status_code, 200)
        self.clock.advance(5.0)
        self.assertEqual(self.search(query='query two').status_code, 200)
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 2)

    def test_rate_limit_is_per_user(self):
        # catches: M26 (one shared rate limit for everybody)
        self.http.queue(OPENALEX, self.empty_openalex_page(), self.empty_openalex_page())
        self.assertEqual(self.search(query='query one', token='tok-alice').status_code, 200)
        self.assertEqual(self.search(query='query two', token='tok-bob').status_code, 200)
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 2)

    def test_concurrent_search_while_first_is_in_flight_is_rate_limited(self):
        # catches: rate slot recorded only after OpenAlex responds, allowing parallel requests through
        self.http.queue(OPENALEX, self.empty_openalex_page())
        real_get = self.http._get
        concurrent_response = None

        def slow_get(*args, **kwargs):
            nonlocal concurrent_response
            if concurrent_response is None:
                concurrent_response = self.search(query='query two', token='tok-alice')
            return real_get(*args, **kwargs)

        with mock.patch('requests.get', new=slow_get):
            first = self.search(query='query one', token='tok-alice')

        self.assertEqual(first.status_code, 200)
        self.assertIsNotNone(concurrent_response)
        self.assertEqual(concurrent_response.status_code, 429)
        self.assertEqual(concurrent_response.json(), {'error': RATE_LIMIT_MESSAGE})
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 1)

    def test_second_search_arriving_at_any_cache_read_does_not_pass_too(self):
        # catches: the rate limit read and written in two steps, so a search in between also passes
        backend = caches['default']
        real_get = backend.get
        for position in (1, 2, 3):
            with self.subTest(after_cache_read=position):
                cache.clear()
                calls_before = len(self.http.calls)
                self.http.queues[OPENALEX] = [self.empty_openalex_page(), self.empty_openalex_page()]
                reads = 0

                def get_then_search(*args, **kwargs):
                    nonlocal reads
                    value = real_get(*args, **kwargs)
                    reads += 1
                    if reads == position:
                        self.search(query='query two')
                    return value

                with mock.patch.object(backend, 'get', new=get_then_search):
                    self.search(query='query one')
                self.assertEqual(len(self.http.calls) - calls_before, 1)

    def test_failed_search_releases_rate_limit_slot(self):
        # catches: a failed search leaving the user rate-limited on retry, or the failure being cached
        self.http.queue(
            OPENALEX,
            requests.ConnectionError('openalex unreachable'),
            make_response(429, {'error': 'Rate limit exceeded'}),
            self.empty_openalex_page(),
        )
        statuses = []
        with self.assertLogs('papers', level='ERROR'):
            for _ in range(3):
                statuses.append(self.search().status_code)
                self.clock.advance(1.0)
        self.assertEqual(statuses, [500, 502, 200])
        self.assertEqual(len(self.http.calls_to(OPENALEX)), 3)

    def test_openalex_error_status_returns_502_and_logs_status(self):
        # catches: upstream 401/429/500 passed straight through to the browser
        for i, status_code in enumerate((401, 429, 500)):
            with self.subTest(status_code=status_code):
                self.clock.advance(10.0)
                self.http.queue(OPENALEX, make_response(status_code, {'error': 'upstream problem'}))
                with self.assertLogs('papers', level='ERROR') as logs:
                    response = self.search(query=f'error query {i}')
                self.assertEqual(response.status_code, 502)
                self.assertEqual(response.json(), {'error': UPSTREAM_UNAVAILABLE_MESSAGE})
                self.assertIn(str(status_code), '\n'.join(logs.output))
                self.assertNotIn('openalex-key-literal', response.content.decode())
                self.assertNotIn('openalex-key-literal', '\n'.join(logs.output))

    def test_openalex_connection_timeout_and_bad_body_return_500_without_leaking_key(self):
        # catches: network/parse failures unhandled or leaking the API key in logs or response
        cases = (
            ('connection', requests.ConnectionError('failed with openalex-key-literal'), 'ConnectionError'),
            ('timeout', requests.Timeout('timed out with openalex-key-literal'), 'Timeout'),
            ('bad_json', make_response(200, raw=b'<html>not json</html>'), 'JSONDecodeError'),
        )
        for name, queued, error_type in cases:
            with self.subTest(case=name):
                self.clock.advance(10.0)
                calls_before = len(self.http.calls_to(OPENALEX))
                self.http.queue(OPENALEX, queued)
                with self.assertLogs('papers', level='ERROR') as logs:
                    response = self.search(query=f'broken query {name}')
                self.assertEqual(len(self.http.calls_to(OPENALEX)), calls_before + 1)
                self.assertEqual(response.status_code, 500)
                self.assertEqual(response.json(), {'error': SEARCH_FAILED_MESSAGE})
                self.assertIn(error_type, '\n'.join(logs.output))
                self.assertNotIn('openalex-key-literal', response.content.decode())
                self.assertNotIn('openalex-key-literal', '\n'.join(logs.output))
