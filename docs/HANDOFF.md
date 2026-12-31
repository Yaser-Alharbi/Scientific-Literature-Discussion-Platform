# Handoff

Updated 31 December 2026, at the end of stage 2. It says where the project stands, which tests are still owed and how to run it. The plan is in `docs/ROADMAP.md`.

## Where things stand
A web app for finding papers, saving extracts and discussing them in live video rooms (Next.js 14, Django/DRF, Firebase auth, LiveKit, OpenAlex). The aim is to turn the old version into a live portfolio demo.

- **Stage 1, room security, is done.**
- **Stage 2, core fixes, is done.** Login, paper search, extracts and rooms work with the real services. `docs/reports/stage-2-core.md` lists what changed and what was not tested.
- **Next is stage 3**, security checks and full verification.

Do not deploy before stage 3 is finished.

## Tests still to do
The ticked ones passed on 2026-12-27. Setup and full steps are under "Your click-through" in `docs/reports/phase-4.md`; the numbers match. All of them need the real `.env` files.

**By hand (needs your Google account, inbox or Firebase console)**
- [x] 3. Sign up with Google
- [x] 4. Log in with Google, and try a Google account that is not registered
- [x] 7. Set a password on a Google account, then log in with it
- [ ] 8. Forgot password: set the reset link in the Firebase console, open the email, reset, log in. The reset page itself passed on 2026-12-31 with a real Firebase code. The link in the email still opens the old university server, see Stage 5 in the parking lot of `docs/ROADMAP.md`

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
Needs **Python 3.12** (3.13 cannot install the requirements) and **Node 22.15 or newer**. The README has the start commands.

Two files are not in git and must be kept or copied by hand: `backend/.env` and `frontend/.env.local`. `.env.example` lists the variables. The Firebase, LiveKit and OpenAlex keys were last confirmed working on 31 December 2026.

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
| `docs/core/` | What was wrong in each area, what changed, and the click-through |
| `docs/reports/stage-2-core.md` | What stage 2 changed and which checks ran |
| `docs/reports/phase-4.md` | What phase 4 changed, and the real-Firebase test steps |
| `docs/testing.md` | Testing rules and how the checks work |
| `docs/future-todos.md` | Things deliberately left undone |
