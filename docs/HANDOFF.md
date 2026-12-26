# Handoff

Written 26 December 2026, when work paused to move to T3. Read this first. It says where the project stands; the older docs hold the detail.

## Where things stand
A web app for finding papers, saving extracts and discussing them in live video rooms (Next.js 14, Django/DRF, Firebase auth, LiveKit, SerpAPI). The aim is to turn the old version into a deployed portfolio demo: fix the core, polish it, deploy last.

- **Phases 1-3 are done:** cleanup, reorganising, and the test, lint and typecheck setup.
- **Phase 4 is built:** login, signup, profile, the shared API client and consistent API errors. All automated checks passed, but they use a fake Firebase. **There is no record of it being tested with real Firebase.** It was merged untested on purpose; see "Tests still to do".
- **Phases 5-12 are not started:** paper search, extracts, rooms, UI, demo user, maintenance, README, deploy.

## The plan is being redone
Treat phases 5-12 in `docs/ROADMAP.md` as input, not as the plan. Its phase descriptions and "Parking lot" are still a useful list of known problems. The phase workflow in `CLAUDE.md` and the agents in `.claude/agents/` belong to the old plan: keep, change or drop them.

Do not deploy until the security problems below are fixed.

## Known problems
**Security, all in rooms (`backend/livestream/`)**
- **Anyone can delete any room without logging in.** `delete_room` only checks for the host when the caller is signed in. Confirmed by running it. Not in the roadmap.
- **Any signed-in user can make themselves a moderator or guest** by asking for a token with `?role=moderator`, without the host promoting them. Confirmed by running it. Every token, including a viewer's, also allows publishing audio and video. Not in the roadmap.
- **Anyone can send fake LiveKit events** and shut down a room, because the webhook accepts any `Bearer` header. Fix: LiveKit's `WebhookReceiver`.

**Broken or fragile**
- Sharing an extract from the library calls a backend route that does not exist (`/api/papers/extracts/<id>/share/`, called from `frontend/src/store/paperStore.ts`).
- When a host leaves, the LiveKit room is deleted twice. Anonymous viewers are never removed from a room.
- Paper search has no timeout on SerpAPI, passes a bad SerpAPI key back as a 401 (which looks like a logged-out user), and a failed search still uses up the rate limit.
- If Firebase's certificates cannot be fetched, requests that send a token fail with a 500, even on public pages.
- Papers, extracts and rooms still use raw `fetch` with a saved token that goes stale after an hour. Login and profile already use the new client in `frontend/src/lib/api.ts`.

Tests named `test_known_bug_*` pin some of these on purpose. When you fix the bug, change its test.

## Tests still to do
None of these have been done. Setup and full steps are under "Your click-through" in `docs/reports/phase-4.md`; the numbers match. All of them need the real `.env` files.

**By hand (needs your Google account, inbox or Firebase console)**
- [ ] 3. Sign up with Google
- [ ] 4. Log in with Google, and try a Google account that is not registered
- [ ] 7. Set a password on a Google account, then log in with it
- [ ] 8. Forgot password: set the reset link in the Firebase console, open the email, reset, log in

**An agent can do these** if it runs on the machine with the `.env` files and can control a browser. They create real accounts in Firebase, so use a throwaway email and delete it afterwards.
- [ ] 1. Email signup
- [ ] 2. Logout and email login, with a wrong and a right password
- [ ] 5. Edit the profile and check it is saved
- [ ] 6. Interest suggestions show when creating a room
- [ ] 9. The password sync route refuses a request with no login
- [ ] 10. Signup works again after failing with the backend stopped
- [ ] 11. A stale session does not log you out
- [ ] 12. Migrations run on an empty PostgreSQL database (no Firebase needed)

Optional: 13, logging in with the computer's clock 30 seconds behind.

## Running it
Needs **Python 3.12** (3.13 cannot install the requirements) and **Node 22.6 or newer**. The README has the start commands.

Two files are not in git and must be kept or copied by hand: `backend/.env` and `frontend/.env.local`. `.env.example` lists the variables. The Firebase, LiveKit and SerpAPI keys were last confirmed working in October 2026.

## Checks
```bash
# from backend/
python manage.py test
python manage.py makemigrations --check --dry-run
python scripts/mutation_check.py   # slow; run after changing tested code

# from frontend/, after npm ci
npm run lint
npm run typecheck
npm run test
npm run build                      # needs the NEXT_PUBLIC_* variables; placeholders work
```
`mutation_check.py` puts known bugs into the code one at a time and confirms the tests catch each one. `docs/testing.md` explains it, along with the testing rules.

## Where to look
| File | What it holds |
|---|---|
| `docs/ROADMAP.md` | Old plan, settled decisions, parking lot |
| `docs/core/foundations.md` | Phase 4 analysis and approved decisions |
| `docs/reports/phase-4.md` | What phase 4 changed, and the real-Firebase test steps |
| `docs/testing.md` | Testing rules and how the checks work |
| `docs/future-todos.md` | Things deliberately left undone |
