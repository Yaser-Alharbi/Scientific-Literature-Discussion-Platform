# Paper search: what was wrong and what changed

Stage 2, PR `s2-paper-search`.

| Problem | Verdict | What happens now |
|---|---|---|
| A first search took about 26 s. The server asked SerpAPI for papers, then asked CrossRef and Unpaywall about each paper in turn. | redesign | One request to OpenAlex returns the papers with their DOIs and PDF links. SerpAPI, CrossRef and Unpaywall are gone, and there is no backup service. |
| Every search used up the search service's allowance, also when somebody had just searched for the same thing. | fix | An answer is kept for 24 hours and shared by all users. Upper and lower case and extra spaces do not matter. A saved answer is not rate limited. |
| A failed search used up the person's 5-second slot, so trying again was refused. | fix | A failed search gives the slot back. |
| The search service's own errors went straight to the browser. Its "invalid key" looked like the person's login had failed. | fix | The API answers 502 with "Paper search is unavailable right now. Please try again later." |
| A search had no time limit. | fix | It stops when OpenAlex sends nothing for 15 s. |
| After a 401 the page ran the search a second time with its own code. | fix | The page uses the shared client, which always sends a fresh token. |
| Saved extracts had "[object Object]" as their authors. | fix | Authors arrive as text. Extracts saved earlier keep the wrong text. |
| Clicking Search with the mouse did nothing. A decorative glow in the corner of the box lay over the whole button and took the clicks, so only the Enter key worked. | fix | The glow lets clicks through. The login and sign-up forms had the same glow, and it covered part of "Sign up with Google". |

Code: `backend/papers/services.py`, `search_papers` in `backend/papers/views.py`, `frontend/src/lib/paperApi.ts`, `frontend/src/store/paperStore.ts` and `frontend/src/components/papers/PaperSearch.tsx`.

## Good to know
- `OPENALEX_API_KEY` is free and allows about 500 searches a day. Results are sorted by a second ranking step (`rerank`), which doubles the cost and puts the best matches first.
- OpenAlex reads `*` and `?` as wildcards and refuses them, so the server replaces them with spaces.
- PDF links come from OpenAlex and some no longer work. Of 29 sampled, 19 returned a PDF to a script. Most of the others block scripts and may still open in a browser. One opened a "not found" page in a browser.
- Saved answers live in the server's memory. They are lost on a restart and not shared between server processes.
- Uppercase `AND`, `OR` and `NOT` mean something to OpenAlex. Because case does not matter for saved answers, "cats NOT dogs" and "cats not dogs" share one answer.

The backend, the rate limit and the search request have tests. The search part of the store has none yet, and the results page has none because the test runner cannot render components. The click-through below covers them.

Measurements are in `docs/reports/stage-2-core.md`.

## Click-through
Sign in as the test user Empty (see "Test users" in `docs/testing.md`).

1. Log in, open Papers, type "graph neural networks" and click Search with the mouse. Results appear within about 2 seconds.
2. Search for the same words again. The results appear at once.
3. Search for two different things within 5 seconds. The second search asks you to wait.
4. Open a title, an "Open PDF" button and a "Cited by" link. Each opens the right page.
5. Click "Save Extract" on a paper, write something and save it. On the extracts page the authors are names.
