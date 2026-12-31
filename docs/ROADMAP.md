# Roadmap

Status: `[ ]` todo, `[~]` in progress, `[x]` done. Tick a stage in its final PR into `main`.

**Goal:** a live portfolio demo that a reviewer can open, use alone and be impressed by. Same stack and same features, fixed and made much better. No new features.

| # | Stage | Branch | Status |
|---|---|---|---|
| 1 | Room security | `stage-1-room-security` | [x] |
| 2 | Core fixes | `stage-2-core` | [x] |
| 3 | Security checks and full verification | `stage-3-security` | [ ] |
| 4 | Looks | `stage-4-looks` | [ ] |
| 5 | Deploy | `stage-5-deploy` | [ ] |
| 6 | Demo | `stage-6-demo` | [ ] |

Stages run in order. The branch and PR rules are in `AGENTS.md`. The groups inside a stage are a starting point for its PRs, not a fixed list.

**Before the stages:** phases 1-4 of the old plan are done (cleanup, reorganising, test setup, login and profile). Reports are in `docs/reports/`.

**Old phase numbers:** some tests and older docs still name phases 5-12. Paper search (5), extracts (6) and rooms (7) are now stages 1 and 2. UI (8) is stage 4. Demo user (9) and README (11) are stage 6. Maintenance (10) is split between stages 1 and 3. Deploy (12) is stage 5, and its production settings are in stage 3.

## 1. Room security
**Automatic checks (first PR)**
- GitHub Actions runs the backend tests, migration check, lint, typecheck, frontend tests and build on every PR. No real keys: tests are faked and the build uses placeholders.
- Oxlint replaces ESLint, with its config in the repo. First check that it covers the rules in `frontend/lint-baseline.json` and report any it does not. Keep the rule that old findings are allowed and new ones fail.
- `.gitignore` ignores every `scripts` folder. Add exceptions for `backend/scripts` and `frontend/scripts`.

**Who can do what**
- Room requests use the shared client in `frontend/src/lib/api.ts`, which sends a fresh token. Then restore the strict 401 for bad tokens: remove `FirebaseAuthentication._allows_anonymous` and flip `test_invalid_token_on_a_public_view_is_treated_as_anonymous` and `test_unregistered_uid_on_a_public_view_is_treated_as_anonymous`.
- `delete_room` lets anyone who is not logged in delete any room. Require the host. The frontend sends no token on delete, so change both sides together.
- `get_room_token` trusts `?role=` and lets every token publish. The server decides the role, and viewers cannot publish.
- Promoting and demoting must change the person's permissions in LiveKit. Today promotion only works because every token can already publish, and a demoted guest keeps that ability.
- The browser accepts a `role_update` message from any participant. Take the role from the server instead.
- Closed rooms still issue tokens.
- Every anonymous token request adds a permanent user row.

**Webhook**
- It accepts any `Bearer` header, so anyone can close a room. Verify the signature with LiveKit's `WebhookReceiver`, and flip `test_known_bug_accepts_unsigned_bearer_token`.
- Test it with real events from a local LiveKit server, because LiveKit Cloud cannot reach localhost.

**Leaked data**
- Usernames are email addresses, and the public participant list, room list and shared extracts return them. Anyone can read them without logging in. Return a display name instead.
- `search_scholar` returns raw exception text. If the connection to SerpAPI fails, that text includes the API key.

Done when: only the host can delete a room or change roles, viewers cannot publish, fake webhooks are rejected, no public response contains an email address or key, and each of these has a test that failed first.

## 2. Core fixes
From rooms on, all work happens on one branch, `stage-2-fixes`. Each PR goes from it into `stage-2-core`, instead of one new branch per PR.

Work in this order. Each area starts with a short analysis in `docs/core/<area>.md` that marks each problem **fix** or **redesign**. The user approves redesigns before any code changes. It ends with the user clicking through the feature.

**Auth**
- Run the tests with real Firebase listed in `docs/HANDOFF.md`, and fix what fails.
- If Firebase's certificates cannot be fetched, requests that send a token fail with a 500, even on public pages.

**Paper search**
- A first search takes about 26 s (median of 10). Show results when SerpAPI replies, which takes about 1.4 s, then fill in DOIs and PDF links. Measure again afterwards, with the same 10 queries.
- Cache SerpAPI results. The free plan is limited.
- Give the DOI cache a stable key. `hash(title)` changes on every restart, so a shared cache would never hit.
- Flip `test_known_bug_serpapi_request_has_no_timeout`, `test_known_bug_serpapi_auth_error_returned_as_401` and `test_known_bug_rate_slot_consumed_on_failure`.
- `paperStore` search runs the same fetch twice on retry.

**Extracts**
- Remove `shareExtract` from `paperStore.ts`. It calls a route that does not exist and nothing uses it. Sharing inside a room has its own route.
- Review saving, listing, deleting, the extract modal and the extracts page.

**Rooms**
- Rewrite `handle_participant_left`: anonymous viewers are never removed. Flip `test_known_bug_anonymous_participant_not_removed`, `test_known_bug_anonymous_join_raises` and `test_known_bug_anonymous_join_returns_400`.
- Reopening a room shows the extracts from its last session, because the room row is reused.
- Reusing another room's name fails with a 500 after the LiveKit room is already created.
- Split the 1,415-line room page into components. Do it here so stage 4 only changes the design.

**Test users**
Sign-in for local testing, so a check does not start with creating accounts and filling them in. How to use them is in `docs/testing.md`.
- In development the login page lists test users. Clicking one signs in as that person, without a password.
- A management command creates the users. Running it again puts them back to their starting data. It changes no other account.

| Test user | Starts with |
|---|---|
| New | Only just signed up: no name, no profile details, no extracts |
| Empty | A complete profile, but no extracts and no past room |
| Full | A complete profile, many extracts and a closed room to reopen |
| Awkward | Very long names and texts, and papers without authors, DOI or PDF |

- The backend gives the browser a Firebase sign-in token for the chosen test user, so everything after that click is the normal login. It does this for the test users only.
- It is off unless `DEV_LOGIN` is set in `backend/.env`. When it is off the server answers 404, and a production build of the frontend never shows the list.
- In development a login lasts as long as its tab, so nobody is signed in from an earlier session. For two people in one room, use two tabs.
- Changing a password, Google login and the reset email still need a real account.
- Then the user does the click-throughs in `docs/core/` for paper search, extracts and rooms. The one for rooms has not been done yet.

**Across all areas**
- Move the remaining raw `fetch` calls to the shared client. Then remove the saved `token` and `refreshToken` from `authStore`, because the saved copy goes stale after an hour.
- `authStore.syncAuthState` marks the user as signed in before the profile has loaded.

Done when: the user has clicked through login, search, extracts and rooms with the real services, test users can sign in with one click, no `test_known_bug_*` test is left, and first-search time has been measured again.

## 3. Security checks and full verification
Check everything as an attacker would, then as a user would. Nothing moves to Looks until this passes.

**Security**
- List every endpoint with who may call it. Test each as anonymous, a normal user, another user and the owner.
- Login and accounts: expired, forged and unregistered tokens, linking Google and email accounts, and password set and reset. Decide whether Django should still receive a copy of the password (`docs/future-todos.md`).
- Rooms: repeat the stage 1 attacks against a real LiveKit server.
- Input: length limits, unsafe links such as `javascript:` in extracts, and lists or text of the wrong type.
- Errors: no response contains exception text, keys or other users' details.
- Abuse: limits on search, room creation and anonymous joins, so nobody can use up the paid quotas.
- Production settings: `DEBUG=True`, `ALLOWED_HOSTS=*`, old QMUL origins, insecure cookies, CSRF middleware turned off, password rules turned off, test user sign-in left on (`DEV_LOGIN`), the default database password, and wildcard CORS with credentials in `next.config.js`.
- Dependencies and secrets: scan for known vulnerabilities and search the git history for keys. Upgrades are approved one at a time.

**Everything works as intended**
- Write one checklist covering every core feature, including failures: no network, expired login, empty results, camera refused, two users in one room.
- Run it with real Firebase, LiveKit and OpenAlex, and on PostgreSQL.
- Record each finding with its severity in `docs/reports/stage-3-security.md`.

Done when: every checklist item passes and no critical, high or medium finding is open. Low findings are fixed or accepted by the user in writing.

## 4. Looks
Presentation only: no changes to logic or APIs.
- One design for the whole app: shared colours, type, spacing and components.
- Landing page, search, extracts, rooms and profile.
- Loading, empty and error states, mobile layouts and accessibility.

Done when: every page has been checked in a browser at desktop and mobile widths, and the user approves the design.

## 5. Deploy
- Frontend on Vercel, backend and PostgreSQL on Render or Railway. Confirm with the user before creating anything.
- Set the live URLs in Firebase's authorized domains, CORS and LiveKit's webhook settings.
- `next.config.js`: remove the `localhost:8000` rewrites and `eslint.ignoreDuringBuilds`.
- Add the `DATABASE_*` variables to `.env.example`. Set `STATIC_URL` once. Decide whether to keep `backend/.s2i/`.
- Repeat the main stage 3 checks on the live URL.

Done when: login, search, extracts and a room all work on the live URL.

## 6. Demo
- One-click demo login. It can reuse the test user sign-in from stage 2. The account is restricted: no password changes, and it cannot damage anything other visitors see.
- Papers, extracts and a room already in place, created by a management command.
- A reviewer will be alone, so let them open a second tab as a viewer and promote it.
- README: live link, screenshots, GIF, architecture diagram and setup steps, including that the build needs the `NEXT_PUBLIC_*` variables. Describe only what exists.
- Numbers for the CV, each measured and repeatable. Do not use "324 users per room": it measured LiveKit's server on one PC, and the app caps rooms at 100.

Done when: someone who has never seen the project can open the link and try every core feature without help.

## Decisions
Settled choices. Do not reopen them without the user.
- Keep the stack: Django/DRF, Next.js 14, Firebase auth, LiveKit, OpenAlex, PostgreSQL in production. OpenAlex is the only paper search service, with no backup.
- Keep the features: auth and profile, paper search, extracts, rooms. The only additions are test users for local development (stage 2) and the one-click demo login (stage 6).
- Fix first. Redesign only when clearly better and approved, building on the existing code.
- Order: room security, core fixes, security checks, looks, deploy, demo.
- Oxlint is the frontend linter, and checks run automatically on every PR.
- Tests follow `docs/testing.md`: written first and watched failing, with fakes only at external services.
- LiveKit's `WebhookReceiver` verifies webhook signatures.

## Parking lot
Findings outside the current stage go here, with the stage they belong to.
- **Stage 3:** Python 3.13 cannot install `requirements.txt`, because `psycopg2-binary==2.9.9` has no build for it. Use 3.12 until dependencies are reviewed.
- **Stage 3:** `requirements.txt` installs Selenium and debug-toolbar in production.
- **Stage 3:** A token issued before a room closed can still open that room in LiveKit until it expires, 6 hours after it was issued. Give room tokens a short lifetime.
- **Stage 3:** LiveKit's free plan has 5,000 minutes a month, and nothing limits how long a room runs or when rooms can be opened. When they run out, LiveKit refuses new requests and does not charge. Choose the limits here.
- **Stage 3:** The free OpenAlex key allows about 500 searches a day, and nothing keeps one person from using them all.
- **Stage 3:** `axios` is in `frontend/package.json`, but nothing uses it.
- **Stage 5:** The link in the password reset email opens the old university server, which no longer answers. In the Firebase console, under Authentication, Templates, Password reset, set the action URL to `/ResetPassword` on the deployed address, then test it with a real inbox.
- **Stage 5:** Search results are cached in each server process and are lost on a restart. Choose a cache that all processes share.
- **Stage 4:** The sign-up form shows Firebase's raw text, such as "Firebase: Error (auth/email-already-in-use)." The login form already turns these codes into plain sentences.
- **Stage 3:** The home page shows a person as signed in from data saved in the browser, without asking the server. Someone whose account was removed from the database looks signed in until they open a page that loads their profile.
- **Stage 3:** Logging out does not clear the search results in `paperStore`. The next person to log in in the same tab sees them until the page is reloaded.
- **Stage 3:** A paper whose DOI is over 100 characters, or whose link is over 1,000, cannot be saved as an extract on PostgreSQL. The person sees the database's own error text.
- **Stage 3:** A host who clicks Leave and opens a new room before LiveKit's "room finished" report arrives has the new room closed by it. The report took under 0.1 s on a local server. It can be late when the backend is slow or LiveKit repeats it. Saving LiveKit's room id would catch it, but must also handle a room that LiveKit creates again by itself.
- **Stage 3:** Two requests to open a room at the same moment are kept apart by a row lock, which SQLite ignores. Test it on PostgreSQL.
- **Stage 3:** A reopened room keeps its first creation date, so the room list shows it below newer rooms.
- **Stage 4:** In a room, windows up to about 1,500 px wide cut off the side panel's close button, and the menu bar covers the room's header.
- **Stage 4:** A person without a microphone track has a second, empty tile in the room, labelled "<name>'s screen".
- **Stage 4:** A room card says "N total participant/s have joined this room", but the number is the people in the room at that moment.
