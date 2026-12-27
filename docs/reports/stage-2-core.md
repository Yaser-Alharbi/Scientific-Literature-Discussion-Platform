# Stage 2: core fixes

## Paper search time
Measured on 2026-12-27 through `/api/papers/search/`, with an empty cache, the real OpenAlex key and the same 10 queries as before.

| | Before | After |
|---|---|---|
| First search, median of 10 | about 26 s | 0.62 s (0.52 to 0.88 s) |
| Same search again | not saved | under 0.01 s |

The 10 searches returned 200 papers. 197 have a DOI and 119 have a PDF link.
