# Command results

On OpenCode 2, a Magic Context `/ctx-*` command answers HTTP 204 and sends its text only to the dialog queue of the Magic Context terminal app. OpenChamber shows nothing. The extension reads what a command left in the Magic Context database and shows that instead.

## Where it shows

- **Work Status section** "Magic Context commands": one line for each result, a summary of the newest run in the collapsed header, and "Open details", which opens the panel. It reads every 5 seconds while the section is open and the document is visible. Change the section order or hide it in Work Status.
- **Panel, Sidebar tab**, block "Command results": the same lines with a note that command text is not shown. It reads with the snapshot.

A failed read keeps the last good result of the session and says so. The text follows the app language in the 12 panel languages; task names are Magic Context identifiers and are not translated.

## What can be shown

| Data | Source | Command that changes it |
| --- | --- | --- |
| Latest rebuild of the session: status, sections, message range, time | `historian_runs` (run kinds `recomp`, `partial-recomp`, `upgrade`) | `/ctx-recomp` |
| Latest history update of the session: status, sections, time | `historian_runs` (run kind `incremental`) | `/ctx-wrapup`, and automatic updates |
| Latest Dreamer run of the session's project: task names, succeeded and failed counts, time | `dream_runs`, project from `session_projects` | `/ctx-dream`, and scheduled runs |
| Drops that wait for the next pass | `pending_ops` | `/ctx-flush` |
| Sections with a stored embedding | `compartments`, `compartment_chunk_embeddings` | `/ctx-embed` |

One rebuild writes one row for each pass. The service joins the passes of the latest rebuild: each earlier pass starts lower, ends where the next one begins, and is at most 30 minutes older. A rebuild is shown as running while its latest pass is under 30 minutes old and the session is still compacting.

## Command requests

Magic Context writes one log line when `/ctx-recomp`, `/ctx-wrapup`, or `/ctx-embed start` runs. The service keeps only the time of the last line of each command, for up to 200 sessions, in memory. The line shows that a command was requested, not how it ended. The service reads the last 256 KiB of the log when it starts and then only new text, so an older request is not shown.

## What cannot be shown

- The dialog text of a command.
- That `/ctx-status`, `/ctx-flush` with nothing queued, or `/ctx-embed status` or `pause` ran. They leave no database row, event, or log line.
- Which run came from a command. A stored run does not say whether a command or a schedule started it.

## Service route

`GET /commands?sessionId=ses_…` returns a validated object. It requires the service token and accepts no other parameter. `null` means the data is unavailable, because the table, the columns, or the project identity is missing. `latest: null` means that no run has happened.

## Data and privacy

The database is opened read-only. Only counts, times, statuses, message numbers, and task names leave the service. Failure reasons, task results, and error texts are never returned.
