# backend/papers/services.py
import textwrap

import requests
from django.conf import settings

OPENALEX_URL = 'https://api.openalex.org/works'
OPENALEX_FIELDS = (
    'id,display_name,doi,publication_year,cited_by_count,'
    'authorships,primary_location,best_oa_location,abstract_inverted_index'
)
RESULTS_PER_SEARCH = 20
MAX_AUTHORS = 10
TITLE_LENGTH = 500  # what PaperExtract.title holds
SNIPPET_LENGTH = 300


class OpenAlexError(Exception):
    def __init__(self, status):
        super().__init__(f'OpenAlex answered with status {status}')
        self.status = status


def search_openalex(query):
    """Returns a list of papers in the format of PaperResult in frontend/src/types/paper.ts."""
    # the key goes in a header because requests puts the full URL in its error messages
    headers = {}
    if settings.OPENALEX_API_KEY:
        headers['Authorization'] = f'Bearer {settings.OPENALEX_API_KEY}'

    response = requests.get(
        OPENALEX_URL,
        params={
            'search': query,
            'rerank': 'true',
            'per_page': RESULTS_PER_SEARCH,
            'select': OPENALEX_FIELDS,
        },
        headers=headers,
        timeout=15,
    )
    if response.status_code != 200:
        raise OpenAlexError(response.status_code)
    return [_to_paper(work) for work in response.json()['results']]


def _to_paper(work):
    # OpenAlex sends null for anything it does not know, including whole nested records
    location = work['primary_location'] or {}
    venue = (location.get('source') or {}).get('display_name')
    doi_url = work['doi']
    openalex_id = work['id'].rsplit('/', 1)[-1]

    return {
        'title': textwrap.shorten(work['display_name'] or 'Untitled', TITLE_LENGTH, placeholder='...'),
        'authors': _authors(work['authorships']),
        'publication_info': ', '.join(str(part) for part in (venue, work['publication_year']) if part),
        'link': location.get('landing_page_url') or doi_url or work['id'],
        'doi': doi_url.removeprefix('https://doi.org/') if doi_url else None,
        'pdf_link': (work['best_oa_location'] or {}).get('pdf_url'),
        'snippet': _snippet(work['abstract_inverted_index']),
        'cited_by': work['cited_by_count'] or 0,
        'cited_by_link': f'https://openalex.org/works?filter=cites:{openalex_id}',
    }


def _authors(authorships):
    names = [(authorship['author'] or {}).get('display_name') for authorship in authorships or []]
    names = [name for name in names if name]
    # the database field for a saved extract holds 500 characters, and some papers have 100 authors
    return ', '.join(names[:MAX_AUTHORS]) + (' et al.' if len(names) > MAX_AUTHORS else '')


def _snippet(inverted_index):
    """OpenAlex sends an abstract as {word: [positions]}."""
    if not inverted_index:
        return None
    words = sorted((position, word) for word, positions in inverted_index.items() for position in positions)
    return textwrap.shorten(' '.join(word for _, word in words), SNIPPET_LENGTH, placeholder='...')
