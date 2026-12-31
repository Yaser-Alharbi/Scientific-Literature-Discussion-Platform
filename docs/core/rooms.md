# Rooms: what was wrong and what changed

Stage 2, how rooms open, how people leave and how rooms end.

| Problem | Verdict | What happens now |
|---|---|---|
| A host who reloaded the page or opened the room in a second tab ended the room for everyone. | redesign | Only the Leave button ends the room at once. Otherwise LiveKit closes it 60 seconds after the last person has left. |
| A guest who reloaded came back as a viewer. | redesign | Leaving hides a person from the list and keeps their role until the room ends. |
| Anonymous viewers caused an error when they joined and when they left. | fix | They have no entry in the database, so the server ignores both events. |
| Viewers and other guests heard a guest but did not see them. | fix | Everyone sees the camera and the screen of the host and of every guest. |
| LiveKit's own leave button only disconnected. | fix | Everyone has the same Leave Room button. |
| A reopened room showed the extracts of its last session. | fix | Opening a room deletes them. |
| A reopened room kept its old research interests when none were chosen. | fix | It has the interests chosen for the new session. |
| A person could be left in the list after a room closed, and was in the next session with their old role. | fix | A room opens with only the host in it. |
| A second room with the same name failed with an error and left an unused room in LiveKit. | fix | Rooms may share a name. If opening a room fails, nothing is left behind and a closed room keeps its old content. |

Code: `create_room` in `backend/livestream/views.py`, `backend/livestream/webhook_events.py`, `Participant` in `backend/livestream/models.py`, `frontend/src/lib/participantRole.ts`, `frontend/src/app/(livestream)/room/[roomId]/page.tsx` (joining, leaving and layout) and `frontend/src/components/livestream/` (the header, video, chat, participants and references).

## Good to know
- A host who closes the tab waits about a minute before opening another room, or joins again and clicks Leave Room. Until then the page says "You already have an active room".
- The host can only change the role of somebody who is in the room. A guest who left keeps the role until the room ends.
- The server learns who left from LiveKit's webhooks. LiveKit Cloud cannot reach a backend on localhost, so there a room stays in the list until its host clicks Leave Room.
- If LiveKit's report that somebody joined gets lost, that person is missing from the list and the host cannot invite them. A reload repairs it.

The server, the rule for who is on camera, and what each part of the room page shows have tests. Clicks, cameras and live updates do not. The click-through below covers them.

## Click-through
Use two tabs. Sign in as the test user Full in the first, who is the host, and as Empty in the second (see "Test users" in `docs/testing.md`). On the room list, clear the interest filter first: it starts with your own interests and hides rooms without any of them.

1. Open a room and join it with the second account. Click "Invite to Guests", then turn on the guest's camera and share their screen. Both appear for everyone.
2. Reload the guest's page. They are still a guest.
3. Reload the host's page. The room is still open, and you are still the host.
4. Duplicate the host's tab, which keeps the login. The first tab goes to the room list and the room stays open.
5. Share an extract, then click Leave Room as the host. The guest goes to the room list and the room is gone.
6. Reset the test users (see "Test users" in `docs/testing.md`) and sign in as Full again. Full now has a closed room with two extracts and two interests. Open a room as Full. It shows none of them.
7. Open a room with the same name from the second account. Both are in the list.
