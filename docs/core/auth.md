# Auth: what was wrong and what changed

Stage 2. Everything here is a **fix**. Nothing was redesigned.

| Problem | Verdict | What happens now |
|---|---|---|
| When Google's certificates could not be fetched, every request with a token failed with a 500, also on public pages. | fix | The API answers 503 with "Sign-in could not be checked. Please try again in a moment." This also happens on public pages. Treating the caller as anonymous there would turn a host into a viewer without telling them. |
| Any error while loading the profile signed the person out, so a short backend outage logged everyone out. | fix | Only a 401 signs the person out. After any other error they stay signed in and see the error. |
| A person counted as signed in before their profile had loaded. | fix | `isAuthenticated` becomes true only when the profile has loaded. If the profile fails to load during a Google sign-up, the sign-up fails with a message. |
| The email sign-up form never showed why it failed, for example when the address was already in use. The form cleared the error before showing it. | fix | The form shows the error. |
| During sign-up, Firebase tells the app about the new user before the backend knows them. The app asked for their profile, got a 401 and could sign them out in the middle of signing up. | fix | While a login or sign-up is running, the Firebase listener leaves loading the profile to that action. |
| The login store saved a copy of Firebase's token in the browser. It went stale after an hour. | fix | No copy is kept. Every request asks Firebase for the current token. |
| Changing the password returned without an error when the app had lost its token, and the form said it had worked. | fix | The form shows an error. |
| After a failed sign-up the app did not wait for Firebase to sign out, so an error there was never caught. | fix | It waits, and the person sees the sign-up error. |

Code: `backend/authentication/authentication.py`, `frontend/src/store/authStore.ts` and `frontend/src/components/authentication/SignupForm.tsx`.

The backend and the login store have tests with a fake Firebase (`frontend/tests/authStore.test.ts`). The forms do not. The click-through below covers them.

## Click-through
Set up the app as described under "Your click-through" in `docs/reports/phase-4.md`.

1. Sign up with a new email address. You land on `/profile` and stay signed in.
2. Log out. Log in with a wrong password, then with the right one.
3. Sign in, stop the backend and reload `/profile`. You are still signed in and see an error.
4. With the backend still stopped, clear `auth-storage` in the browser's local storage and reload. You are not shown as signed in.
5. Start the backend and reload. Your profile loads without logging in again.
6. Log out, stop the backend and sign up with a new email address. You see an error. Start the backend and sign up again with the same address. It works.
7. Sign up and log in with Google. These need your own Google account.
8. On the profile page, open Security and change the password of an email account. Log out. The old password is refused and the new one works.
