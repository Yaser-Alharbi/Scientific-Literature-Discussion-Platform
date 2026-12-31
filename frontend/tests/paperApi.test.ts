import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ApiError, createApiClient } from '../src/lib/apiClient.ts';
import { createPaperApi } from '../src/lib/paperApi.ts';
import type { ExtractFormData } from '../src/types/paper.ts';

function setup(responder?: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ method?: string; url: string; authorization: string | null; body: unknown }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method,
      url,
      authorization: new Headers(init.headers).get('Authorization'),
      body: init.body,
    });
    return responder ? responder(url, init) : new Response('{}');
  }) as unknown as typeof fetch;
  const client = createApiClient({ baseUrl: 'http://api.test', getToken: async () => 'fresh', fetchImpl });
  return { papers: createPaperApi(client), calls };
}

test('search sends GET /api/papers/search/ once with token and returns results', async () => {
  // catches: wrong search path, missing token, or returning the wrapper object instead of results
  const sample = {
    title: 'CRISPR',
    authors: 'Jane Doe',
    publication_info: 'Nature, 2024',
    link: 'https://doi.org/10.1000/1',
    doi: '10.1000/1',
    pdf_link: null,
    snippet: null,
    cited_by: 5,
    cited_by_link: 'https://openalex.org/works?filter=cites:W1',
  };
  const { papers, calls } = setup(() => new Response(JSON.stringify({ results: [sample] })));
  const results = await papers.search('CRISPR');
  assert.deepEqual(results, [sample]);
  assert.deepEqual(calls, [
    {
      method: 'GET',
      url: 'http://api.test/api/papers/search/?query=CRISPR',
      authorization: 'Bearer fresh',
      body: undefined,
    },
  ]);
});

test('search escapes &, # and spaces in the query', async () => {
  // catches: unescaped query string splitting on & or truncating at #
  const { papers, calls } = setup(() => new Response(JSON.stringify({ results: [] })));
  await papers.search('a&b #1 test');
  assert.equal(calls.length, 1);
  const parsed = new URL(calls[0].url);
  assert.equal(parsed.pathname, '/api/papers/search/');
  assert.equal(parsed.hash, '');
  assert.equal(parsed.searchParams.get('query'), 'a&b #1 test');
  assert.equal(parsed.searchParams.size, 1);
});

test('search surfaces 429 as ApiError after one request', async () => {
  // catches: R7 (retrying on error or hiding the 429 status from the caller)
  const { papers, calls } = setup(
    () => new Response(JSON.stringify({ error: 'Rate limit exceeded.' }), { status: 429 }),
  );
  await assert.rejects(
    () => papers.search('CRISPR'),
    (err: unknown) => err instanceof ApiError && err.status === 429,
  );
  assert.equal(calls.length, 1);
});

test('extract methods hit the extract endpoints with the token', async () => {
  // catches: wrong HTTP method, missing trailing slash, missing JSON body, or missing token
  const extract: ExtractFormData = {
    title: 'CRISPR',
    authors: 'Jane Doe',
    publication_info: 'Nature, 2024',
    doi: '10.1000/1',
    link: 'https://doi.org/10.1000/1',
    pdf_link: '',
    publication_link: '',
    extract: 'Key finding',
    page_number: '4',
    additional_info: '',
  };
  const { papers, calls } = setup(() => new Response('[]'));
  await papers.getExtracts();
  await papers.saveExtract(extract);
  await papers.deleteExtract(5);

  assert.deepEqual(calls.map((c) => c.authorization), ['Bearer fresh', 'Bearer fresh', 'Bearer fresh']);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    [
      'GET http://api.test/api/papers/extracts/',
      'POST http://api.test/api/papers/extracts/save/',
      'DELETE http://api.test/api/papers/extracts/5/',
    ],
  );
  assert.equal(calls[1].body, JSON.stringify(extract));
});
