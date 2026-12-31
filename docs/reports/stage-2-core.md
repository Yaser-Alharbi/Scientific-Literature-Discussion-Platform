# Stage 2: core fixes

Login, paper search, extracts and rooms work with the real services. Each area's document lists every problem, what happens now and the click-through.

| Area | Main changes | Details |
|---|---|---|
| Login | A short outage does not log anyone out. The sign-up and password forms show why they failed. No copy of the login token is kept in the browser. | [auth.md](../core/auth.md) |
| Paper search | One request to OpenAlex replaces SerpAPI, CrossRef and Unpaywall. Answers are kept for 24 hours. The Search button works with the mouse. | [paper-search.md](../core/paper-search.md) |
| Extracts | A save closes only its own window and cannot run twice. Quick deletes do not bring an extract back. | [extracts.md](../core/extracts.md) |
| Rooms | A reload no longer ends the room or takes away a guest's role. Everyone sees the host and every guest. The room page is split into components. | [rooms.md](../core/rooms.md) |
| Development | `npm run dev` starts both servers. The login page offers test users. Logged-out people go straight to the login page. | [testing.md](../testing.md) |

## Paper search time
Measured on 2026-12-27 through `/api/papers/search/`, with an empty cache, the real OpenAlex key and the same 10 queries as before.

| | Before | After |
|---|---|---|
| First search, median of 10 | about 26 s | 0.62 s (0.52 to 0.88 s) |
| Same search again | not saved | under 0.01 s |

The 10 searches returned 200 papers. 197 have a DOI and 119 have a PDF link.

## Checks
Run on 2026-12-31, on the last change of the stage.

- Frontend: 88 tests, lint, typecheck and the production build pass.
- Backend: 219 tests pass and 12 Selenium tests are skipped. No migration is missing.
- An assistant did the click-throughs in `docs/core/` instead of the user, in a hidden browser with the real Firebase, LiveKit and OpenAlex. Every step passed except the ones below.

Not tested on the last change:
- **Google sign-up and login.** They need the user's Google account. They passed on 2026-12-27. Since then the code behind them changed, and only tests with a fake Firebase cover the change.
- **The password reset email.** Firebase accepts the request, and the reset page works with a real code. The link in the email opens the old university server, which no longer answers. Stage 5 corrects it.
- **"Cited by" links.** They open OpenAlex, which shows automated browsers a "looks like you're a bot" page.
- **A real camera, microphone and screen.** The hidden browser uses fake ones.
