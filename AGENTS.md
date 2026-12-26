# Project Context

Scientific Literature Discussion Platform: Next.js 14 frontend (`frontend/`) + Django/DRF backend (`backend/`).
Firebase auth, LiveKit rooms, SerpAPI paper search (enriched via CrossRef/Unpaywall), PostgreSQL.

## Current goal
Turn this old project into a live portfolio demo that impresses reviewers. **No new features.** Order: room security, core fixes, security checks, looks, deploy, demo.
Fix and clean up first; redesign a piece only when clearly better and approved by the user, and build redesigns on the existing implementation.

## How we work
- The plan and live status are in `docs/ROADMAP.md`. Read it first; update it when a stage finishes.
- Stay inside your stage's scope; note out-of-scope findings in `docs/ROADMAP.md` under "Parking lot" instead of fixing them.
- Stages run in order.
- Never commit secrets. Ask before deleting anything not listed in the stage scope.
- Each stage gets one branch, cut from up-to-date `main` and named in `docs/ROADMAP.md`, for example `stage-1-room-security`.
- Work reaches the stage branch through a series of PRs. Each PR has its own branch, cut from the stage branch and named `s<n>-<slug>`, for example `s1-webhook-signature`. Make each PR one sizable, reviewable piece that leaves the checks passing.
- When the stage is finished and tested, one last PR merges the stage branch into `main`. That PR ticks the stage in `docs/ROADMAP.md`. Start the next stage after it is merged.
- Docs changes that belong to no stage get their own `docs-<slug>` branch and a PR into `main`.
- Never commit or push directly to `main` or to a stage branch. The only exception is creating the stage branch.
- AI assistants open the PRs. **Only the user reviews, approves and merges them.** Never merge a PR or turn on auto-merge.
- Commits are authored by Yaser <yaser.e.alharbi@gmail.com>; AI assistants appear only as a `Co-Authored-By` trailer, never as sole author.
- Write every commit message as a Conventional Commit, using the `/anthropic-skills:commit-msg` skill where available; its "no AI attribution" line doesn't apply to the `Co-Authored-By` trailer.
- Never assume third-party credentials (Firebase, LiveKit, SerpAPI) still work; test them.
- Don't upgrade frameworks or dependencies unless the stage explicitly says so.

## Environment setup
- Install from existing manifests only: `cd frontend && npm ci`; `pip install -r backend/requirements.txt`. Adding or upgrading packages needs approval.
- Start PostgreSQL per session if a check needs it.

## Code changes
- Smallest diff that solves the task. No drive-by refactors, renames or reformatting.
- One concern per change; never mix refactor with behaviour change.
- Reuse existing helpers and patterns; search before writing new ones.
- No new dependencies, abstractions or config options without approval.
- No dead code, commented-out code, TODOs or placeholder stubs.
- Handle errors at boundaries (views, API clients), not with blanket try/except.
- Comments explain why, not what.
- Never invent APIs; check the installed version.
- Never edit tests just to make them pass.

## Workflow per task
1. Read the relevant code and `docs/ROADMAP.md`.
2. State a short plan; wait for approval if it touches more than 3 files or ~100 lines.
3. Before refactoring, add or confirm tests that pin current behaviour.
4. Implement, then run the Definition of done.
5. Report: what changed and why, files touched, checks run, parking-lot entries.

Stop and ask if scope is unclear, a fix needs out-of-scope changes, or a failure can't be explained.

## Definition of done
- Frontend (`frontend/`): `npm run lint` (baseline ratchet, inline disables ignored) · `npm run typecheck` · `npm run test` · `npm run build` (needs the `NEXT_PUBLIC_*` variables from `.env.example`; placeholders are enough)
- Backend (`backend/`, Python 3.12): `python manage.py test` (network blocked; Selenium suite runs only with `RUN_SELENIUM=1`) · `python manage.py makemigrations --check --dry-run`
- When changing tested production code: `python scripts/mutation_check.py` (runs every phase's patches) must report every patch killed. A changed behavior starts with a failing test; see `docs/testing.md` for stale patches.
All available checks must pass and actually be run. Report which ones ran and name any failure.

## Architecture
- Auth: Firebase ID token sent by frontend → verified in DRF by `FirebaseAuthentication` in `backend/authentication/authentication.py` (`auth.verify_id_token`).
- LiveKit: room tokens issued by backend at `GET /api/livestream/rooms/<room_id>/token/` (`get_room_token` in `backend/livestream/views.py`); frontend never holds the API secret.
- Paper search: SerpAPI called from `search_scholar` in `backend/papers/views.py`, enriched via CrossRef/Unpaywall in `backend/papers/services.py` (`enrich_results_with_doi`, `enrich_results_with_unpaywall`); SerpAPI results not cached yet (stage 2 adds this); CrossRef/Unpaywall lookups cached in Django's default per-process locmem cache.
- Frontend never calls third-party APIs that need secret keys.

## Project risks
- SerpAPI is paid and rate-limited: cache results, never call it in loops, always mock it in tests.
- CrossRef/Unpaywall: send a contact email, respect rate limits.
- Migrations: never edit applied migrations; destructive migrations need approval.
- Config via env only; keep `.env.example` in sync with every new variable.

## Decisions
Settled choices live in `docs/ROADMAP.md` under "Decisions". Don't reopen them without the user.
