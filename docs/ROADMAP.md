# Roadmap

Status: `[ ]` todo · `[~]` in progress · `[x]` done. Update on completion.

Each phase is built on its own branch (see the Branch column), merged into `cleanup` through a PR by the user; the phase is ticked in that PR.

Direction: **fix and rebuild the core first; deploy last.** Same stack (Django, Next.js, Firebase, LiveKit), same features (auth/profile, paper search, extracts, rooms). The existing code is the base: fix and clean up first, redesign a piece only when that is clearly better, and reuse what the old version got right.

| # | Phase | Branch | Status |
|---|-------|--------|--------|
| 1 | Repo hygiene | `phase-1-hygiene` | [x] done, credentials verified by user (see `docs/audit.md`) |
| 2 | Move/organize only | `phase-2-organizer` | [x] done and approved by user |
| 3 | Tooling (lint, typecheck, test setup) | `phase-3-tooling` | [x] done, report in `docs/reports/phase-3.md` |
| 4 | Core: foundations (shared infrastructure, auth, profile) | `phase-4-foundations` | [x] built, **not tested with real Firebase** (see `docs/HANDOFF.md`), report in `docs/reports/phase-4.md` |
| 5 | Core: paper search | `phase-5-papers` | [ ] |
| 6 | Core: extracts | `phase-6-extracts` | [ ] |
| 7 | Core: rooms (live discussion) | `phase-7-rooms` | [ ] |
| 8 | UI cleanup | `phase-8-ui` | [ ] |
| 9 | Demo user | `phase-9-demo-user` | [ ] |
| 10 | Maintenance (CI, Docker, deps) | `phase-10-maintenance` | [ ] |
| 11 | README and portfolio polish | `phase-11-readme` | [ ] |
| 12 | Deploy (final step) | `phase-12-deploy` | [ ] |

## 1. Repo hygiene (done)
Removed cruft, dead code and debug output; credentials verified. See `docs/audit.md`.

## 2. Move/organize only (done)
Split `livestream/views.py` (LiveKit helpers to `services.py`, webhook handlers to `webhook_events.py`) and `papers/views.py` (enrichment to `services.py`); renamed `PageLoadDelay.tsx`. No logic changes.

## 3. Tooling
Make the "Definition of done" in `AGENTS.md` real, so every later phase can run the same checks. No feature or behavior changes. Follow `docs/testing.md`.
- Frontend: add a `typecheck` script (`tsc --noEmit`). Get `npm run lint` to a known state: either fix the existing problems (mostly `no-explicit-any`) or record a baseline so new problems fail. Ask the user which. Add a frontend test runner only if the core phases need frontend logic tests (new package, needs approval).
- Backend: a test setup that runs without a browser, using Django's built-in runner (no new packages) with SerpAPI, LiveKit, Firebase and network calls faked at the boundary. The existing Selenium suite stays, clearly marked as optional and skipped by default. Make `pip install -r backend/requirements.txt` work cleanly (re-encode the UTF-16 file to UTF-8, document the supported Python version; any version bump needs approval).
- Seed the suite with characterization tests that pin today's behavior of the code the core phases will touch (starting with the webhook handlers and paper enrichment, which have no tests).
- Document the exact check commands in `AGENTS.md`'s Definition of done (propose the edit; the user applies it).
Done when: lint, typecheck, build and `manage.py test` all run from a clean checkout and pass (or match the recorded baseline), and each seeded test has passed the mutation check in `docs/testing.md`.

## Core rebuild (phases 4-7): shared method
Each core phase is one feature area, done in this order, because later ones build on earlier ones.
1. **Analyze first.** Read the feature end to end (backend, store, pages) and write `docs/core/<area>.md`: what works, what is broken, what is fragile, and for each issue a recommendation of **fix** or **redesign** with the reason.
2. **Get user approval** of that list before changing code. Redesigns need explicit approval, one by one.
3. **Fix before redesign.** When redesigning, start from the existing implementation (keep what works, keep the data model unless there is a reason, keep the user-facing behavior unless approved).
4. **No new features.** Enhancing means better reliability, error handling, validation, performance and code quality, not new capabilities, unless the user asks.
5. **Tests for what you change** (backend tests with mocked third parties; frontend type and build checks). Credential-dependent checks (Firebase, LiveKit, SerpAPI) are listed for the user to run.
6. Follow `AGENTS.md` and `docs/testing.md`: tests are written first and watched failing (or, for refactors, characterization tests that pin current behavior are written first and mutation-checked); keep refactors and behavior changes in separate commits; no new dependencies without approval.
7. Each phase ends with a short "Done when" check, the user's manual click-through of that feature, and an updated parking lot.

## 4. Core: foundations
Shared infrastructure the other features depend on.
- Frontend: one typed API client and one env/config module (replace scattered `fetch` calls and `NEXT_PUBLIC_API_BASE_URL` reads), consistent error handling, store cleanup (`authStore`, shared types, `no-explicit-any`).
- Backend: one authentication helper replacing the repeated Firebase token blocks in `authentication/views.py`; serializer convention (replace inline response dicts) and consistent error responses; logging via `logger` everywhere (remaining prints in `papers/views.py`, `authentication/authentication.py`, `settings.py`); research interests served by one view.
- Auth and profile flows: signup, login (email and Google), password set/reset, profile update.
- Migrations: duplicate `authentication` `0007/0008_alter_user_id`, gap at `livestream` `0004` (decide, do not edit applied migrations blindly).
- Tests: write them with the tooling from phase 3, following `docs/testing.md`; do not add tooling here.

## 5. Core: paper search
Search flow (SerpAPI), DOI and open-access enrichment (CrossRef, Unpaywall), caching and rate limiting, `paperStore` search and retry (the retry duplicates the same fetch), results UI behavior, error and empty states. Also: unused `json` import in `papers/views.py`.
- Scope: search and enrichment code in `papers/`, the search side of `paperStore.ts`, and the papers page. Build on the phase 4 foundations. Analysis goes in `docs/core/papers.md`.

## 6. Core: extracts
Saving, listing, deleting extracts, the extract modal, the extracts page, and sharing from the library. **Known bug:** `paperStore.ts:392` calls `/api/papers/extracts/${id}/share/`, which has no backend route. Decide fix or redesign with the rooms sharing flow in mind (`share_extract_in_room`).
- Scope: extract endpoints, `paperStore` extract actions, the extracts page and modal. Analysis goes in `docs/core/extracts.md`.

## 7. Core: rooms (live discussion)
- **Do this FIRST, before any other phase 7 work:** Restore strict 401 for bad/expired tokens on public livestream views once all frontend calls use the shared API client with a fresh token; flip the lenient test back (`test_invalid_token_on_a_public_view_is_treated_as_anonymous` and `test_unregistered_uid_on_a_public_view_is_treated_as_anonymous` in `backend/authentication/test_firebase_auth.py`) and remove the `AllowAny` leniency in `FirebaseAuthentication._allows_anonymous`. (Phase 4 made public views ignore a bad token on purpose, so stale persisted tokens do not break them in the meantime.)
Room create/list/delete, tokens and roles (host, guest, viewer), participants, webhook handling, shared extracts in a room, and the 1,415-line room page.
- **Security:** the LiveKit webhook accepts any `Bearer <anything>` header, so anyone can post fake `room_finished`/`participant_left` events and deactivate or delete rooms. Verify the signature with LiveKit's `WebhookReceiver`.
- Redesign candidates: `participant_left` in `livestream/webhook_events.py` (three nested `delete_room` blocks, two near-identical host-left branches), room page split into components (it was skipped in phase 2 on purpose), role flow.
- Also: unused `Q` import in `livestream/views.py`.
- Scope: the `livestream/` backend, `livestreamStore.ts`, the rooms and room pages. Re-test webhook behavior with LiveKit mocked. Analysis goes in `docs/core/rooms.md`.

## 8. UI cleanup
Design tokens, shared components, loading/empty/error states, mobile, landing page. Presentation only: do not change logic or APIs. Check visually in a browser at desktop and mobile widths.

## 9. Demo user
"Try as demo" button, seeded rooms/extracts/papers via a management command, SerpAPI usage cap/caching. Works locally; no deploy needed to build or test it.
- Smallest possible change. The demo account must be sandboxed: no destructive access, no password changes.

## 10. Maintenance
GitHub Actions (lint, build, test), Docker, dependency updates.
- Keep workflows minimal. Upgrade dependencies one at a time, each with approval.

## 11. README and portfolio polish
Screenshots/GIF, architecture diagram, license, setup docs (fix the port mismatch: the old Selenium tests used 4000, the app uses 8000). Leave a placeholder for the live link; phase 12 fills it in. Use real screenshots, and describe only what exists.

## 12. Deploy (final step)
Frontend on Vercel; backend + Postgres on Render or Railway; Firebase and LiveKit Cloud unchanged. Re-test Firebase (authorized domains must include the deployed URL), LiveKit and SerpAPI on the deployed environment. Add the live link to the README.
- Test the credentials live before starting. Confirm the platforms with the user before provisioning anything. Keep config env-driven, with minimal code changes.
Production readiness list (collected from earlier phases):
- Django: `DEBUG=True`, `ALLOWED_HOSTS=*`, hardcoded QMUL CORS/CSRF origins, insecure cookie flags, disabled password validators, `DATABASE_PASSWORD` default; static files.
- `next.config.js`: wildcard CORS with credentials, `eslint.ignoreDuringBuilds`, the `localhost:8000` rewrite and its redundant second rewrite (`/api/livestream/token/:params*` is covered by `/api/:path*`).
- `.env.example` is missing `CROSSREF_EMAIL` and the `DATABASE_*` keys.
- `requirements.txt` is UTF-16, pins a `psycopg2-binary` that fails to build on Python 3.13, and includes selenium and debug-toolbar.
- `backend/.s2i/` (QMUL OpenShift script): keep or remove.
Done when: signup/login, paper search, extracts and a room all work on the live URL.

## Decisions
Settled choices; don't reopen without the user.
- Keep the stack: Django/DRF, Next.js 14, Firebase auth, LiveKit, SerpAPI, Postgres in production.
- Keep the features: auth/profile, paper search, extracts, rooms. No new features.
- Fix and clean up first; redesign only when clearly better and approved, built on the existing implementation.
- Core rebuild before polish; deployment is the very last step.
- Tests follow `docs/testing.md`: written first and watched failing, independent expected values, mocks only at external boundaries.
- The demo user (phase 9) is the one approved addition to the feature set; everything else stays no-new-features.
- Webhook signatures are verified with LiveKit's `WebhookReceiver` (phase 7).

## Parking lot
Out-of-scope findings go here with the phase they belong to.
- **Phase 10:** Python 3.13 cannot install `requirements.txt`: `psycopg2-binary==2.9.9` has no wheel for it and will not build. Supported Python is 3.12 until the dependency pass.
- **Phase 7:** `test_known_bug_accepts_unsigned_bearer_token` (webhook accepts any `Bearer` header), `test_known_bug_anonymous_join_raises` and `test_known_bug_anonymous_join_returns_400` (anonymous join raises `ValueError` on the integer id lookup), `test_known_bug_anonymous_participant_not_removed` (same lookup, swallowed, row stays), `test_known_bug_host_left_deletes_room_twice` (identity and name branches both end the room). Flip each test deliberately when the behavior is fixed.
- **Phase 5:** `test_known_bug_serpapi_request_has_no_timeout`, `test_known_bug_serpapi_auth_error_returned_as_401`, `test_known_bug_rate_slot_consumed_on_failure`. Flip each test deliberately when the behavior is fixed.
- **Phase 5:** the DOI cache key uses `hash(title)`. Python randomizes `hash` per process, so with a cache shared across workers (anything but per-process locmem) the DOI cache never hits. Use a stable digest.
- **Phase 10 / tooling:** no frontend test runner was added: no core phase needs one yet and a new package needs approval. Revisit if phase 4 or 6 wants frontend logic tests.
- **Phase 10:** the repo `.gitignore` ignores every directory named `scripts`, so `backend/scripts/mutation_check.py` and `frontend/scripts/lint-baseline.mjs` were added with `git add -f`. Add a negation for them to `.gitignore` so later edits show up in `git status`.
- **Phase 4:** production code still uses `print` where the test run shows it (`papers/services.py`, `authentication/authentication.py`); already listed under phase 4's logging item.
- **Phase 11:** `npm run build` needs the `NEXT_PUBLIC_*` variables set, otherwise Firebase fails prerendering `/Login`; mention it in the setup docs.
- **Phase 7 (first):** Restore strict 401 for bad/expired tokens on public livestream views once all frontend calls use the shared API client with a fresh token; flip the lenient test back (`test_invalid_token_on_a_public_view_is_treated_as_anonymous` and `test_unregistered_uid_on_a_public_view_is_treated_as_anonymous` in `backend/authentication/test_firebase_auth.py`) and remove the `AllowAny` leniency in `FirebaseAuthentication._allows_anonymous`.
- **Phase 5/6/7:** convert the remaining raw `fetch` calls to the typed client in `frontend/src/lib/api.ts` (`paperStore`, `livestreamStore`, `extracts/page.tsx`, `app/api/token/route.ts`; the room page's LiveKit URL to `lib/appConfig.ts`). Once none read `useAuthStore().token`, remove the persisted `token` and `refreshToken` from `authStore` (the persisted copy goes stale after an hour).
- **Phase 8 (UI):** `authStore.syncAuthState` sets `isAuthenticated: true` before the profile has loaded, so a signed-in UI can show for a user the backend would reject. Left alone in phase 4 because `PageLoadDelay` redirects on `isAuthenticated` and it needs a click-through to change safely.
- **Phase 10 / `AGENTS.md`:** `npm run test` (Node's built-in runner) now exists; add it to the Definition of done (the user applies the edit).
- **Phase 12:** `settings.py` still defines `AUTH_PASSWORD_VALIDATORS` twice (the second, disabled "for testing", wins), `STATIC_URL` twice, and `DEBUG=True`; the `next.config.js` `/api` rewrite is no longer used by the auth code.
