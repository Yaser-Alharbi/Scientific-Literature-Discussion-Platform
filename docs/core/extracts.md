# Extracts: what was wrong and what changed

Stage 2, PR `s2-extracts`.

| Problem | Verdict | What happens now |
|---|---|---|
| Two seconds after a save, the window closed even if it was open for another paper by then, and the text typed in it was lost. | fix | A save only closes the window it was started from. |
| Closing the window during a save and opening another paper showed "Extract saved successfully!" for the wrong paper and then closed it. | fix | The result of a save is ignored once its window is gone. |
| For two seconds after a save the button worked again, so a second click saved a second copy. | fix | The button stays off until the window closes. |
| A page number over 20 digits could not be saved on PostgreSQL. | fix | The box stops at 20 digits, which is what the database holds. |
| Saving, listing and deleting stopped working about an hour after login, because they sent a login token saved at that time. | fix | They use the shared client, which always sends a fresh token. |
| Two quick deletes could bring one extract back in the list. | fix | Each delete removes its extract from the list as it is at that moment. |
| An error on the extracts page stayed after a later load worked. | fix | The list loads once per visit, so no old error is left. |
| In a room, a failed load said "You don't have any saved extracts yet". | fix | It says "Could not load your extracts" and why. |
| In a room, a second click on "Select Extract to Present" during a slow load sent a second request. If one of the two failed, the error could hide the list. | fix | One load runs at a time. |
| An extract picked in a room's list stayed picked after Cancel, and could be shared later while the list showed an error. | fix | Opening the list starts with nothing picked. |
| `shareExtract` in the paper store called a route that does not exist. | fix | Removed, with `sharedExtract`, `setSharedExtract` and `clearResults`, which nothing used. Sharing in a room has its own code. |

Code: `frontend/src/store/paperStore.ts`, `frontend/src/lib/paperApi.ts`, `frontend/src/components/papers/ExtractModal.tsx`, `frontend/src/app/(user-data)/extracts/page.tsx` and the extract list in `frontend/src/components/livestream/ReferencesPanel.tsx`. The server code did not change.

## Good to know
- If you close the window while a save is running, the extract is still saved. If that save fails, no message appears.
- Extracts saved before `s2-paper-search` keep "[object Object]" as their authors. Delete and save them again to correct that.

The server routes, the requests and the store's save and load actions have tests. The save window, the extracts page and the room's list do not, because the test runner cannot render components. The click-through below covers them.

## Click-through
Sign in as the test user Full (see "Test users" in `docs/testing.md`).

1. Search for a paper, click "Save Extract", fill it in and save. Close the window with ✕ at once, open another paper and type something. The second window stays open and keeps your text.
2. Open the extracts page and reload it. Your extracts are listed, newest first.
3. Delete two extracts quickly, one after the other. Neither comes back.
4. Open a room you host, click "Select Extract to Present" and share an extract. It appears in the room.
