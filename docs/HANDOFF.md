# Handoff

Written 26 December 2026, when work paused to move to T3. It says what is done, which tests are still owed and how to run the project. The plan is in `docs/ROADMAP.md`.

## Where things stand
A web app for finding papers, saving extracts and discussing them in live video rooms (Next.js 14, Django/DRF, Firebase auth, LiveKit, SerpAPI). The aim is to turn the old version into a live portfolio demo.

- **Phases 1-3 are done:** cleanup, reorganising, and the test, lint and typecheck setup.
- **Phase 4 is built:** login, signup, profile, the shared API client and consistent API errors. All automated checks passed, but they use a fake Firebase. Email and Google accounts have been tested with real Firebase. **Setting a password on a Google account and the password reset email have not**; see "Tests still to do".
- **The rest is in `docs/ROADMAP.md`:** six stages, starting with room security. The known problems that used to be listed here are now in the stage that fixes them.

Do not deploy before stage 3 is finished.

Tests named `test_known_bug_*` pin known problems on purpose. When you fix the bug, change its test.

## Tests still to do
The ticked ones passed on 2026-12-27, on branch `s2-auth`. Setup and full steps are under "Your click-through" in `docs/reports/phase-4.md`; the numbers match. All of them need the real `.env` files.

**By hand (needs your Google account, inbox or Firebase console)**
- [x] 3. Sign up with Google
- [x] 4. Log in with Google, and try a Google account that is not registered
- [ ] 7. Set a password on a Google account, then log in with it
- [ ] 8. Forgot password: set the reset link in the Firebase console, open the email, reset, log in

**An agent can do these** if it runs on the machine with the `.env` files and can control a browser. They create real accounts in Firebase, so use a throwaway email and delete it afterwards.
- [x] 1. Email signup
- [x] 2. Logout and email login, with a wrong and a right password
- [x] 5. Edit the profile and check it is saved
- [x] 6. Interest suggestions show when creating a room
- [x] 9. The password sync route refuses a request with no login
- [x] 10. Signup works again after failing with the backend stopped
- [x] 11. A stale session does not log you out
- [x] 12. Migrations run on an empty PostgreSQL database (no Firebase needed)

Optional: 13, logging in with the computer's clock 30 seconds behind.

## Running it
Needs **Python 3.12** (3.13 cannot install the requirements) and **Node 22.12 or newer**. The README has the start commands.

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
| `docs/ROADMAP.md` | The plan, settled decisions, parking lot |
| `docs/core/foundations.md` | Phase 4 analysis and approved decisions |
| `docs/reports/phase-4.md` | What phase 4 changed, and the real-Firebase test steps |
| `docs/testing.md` | Testing rules and how the checks work |
| `docs/future-todos.md` | Things deliberately left undone |
