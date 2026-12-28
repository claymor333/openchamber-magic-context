# Command results

On OpenCode 2, a Magic Context `/ctx-*` command answers HTTP 204 and sends its text only to the dialog queue of the Magic Context terminal app. OpenChamber shows nothing. The extension reads what a command left in the Magic Context database and shows that instead.

## Where it shows

- **Work Status section** "Magic Context", below the [context card](work-status-card.md): one line for each result, a summary of the newest run in the collapsed header, and "Open details", which opens the panel. On a phone the panel is a tab of the workspace drawer. If the panel cannot open, the section says so under the button, until it opens or the session changes. It reads every 5 seconds while the section is open and the document is visible. Change the section order or hide it in Work Status.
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

One rebuild writes one row for each pass. The service joins the passes of the latest rebuild: each earlier pass starts lower, ends where the next one begins, and is at most 30 minutes older. A rebuild is shown as running while it is not yet published, its latest pass is under 30 minutes old, and the session is compacting; an ordinary history run that compacts the session later does not make a published rebuild run again. If the database cannot say whether a successful pass was published (no `compartments.created_at`), the rebuild is shown as unavailable and sends no notification; a failed pass is still shown as failed.

## Command requests

Magic Context writes one log line when `/ctx-recomp`, `/ctx-wrapup`, or `/ctx-embed start` runs. The service keeps only the time of the last line of each command, for up to 200 sessions, in memory. The line shows that a command was requested, not how it ended. The service reads the last 256 KiB of the log when it starts and then only new text, so an older request is not shown.

## Notifications

The extension sends a notification when a history rebuild (run kind `recomp`) ends and when a Dreamer run ends, and says whether it succeeded or failed. Ordinary history runs send nothing, and neither does a Dreamer run in which no task succeeded or failed (all tasks skipped); such a run is not counted in a grouped notification either. The Work Status section, the panel, and the section summary show it as skipped. The notification carries section counts or task names only. It needs the `notify` permission and OpenChamber 2.11.1 or later, the extension's minimum version. OpenChamber starts them muted: turn them on in **Settings → Notifications → Extensions**. While muted, ended runs are dropped, not sent later.

This is the one exception to the rule that data refreshes only while the panel needs it. The service sets `keepRunning`, so it starts with OpenChamber and reads the Magic Context database every 15 seconds with no panel open. Each read is read-only and returns at most 200 rows of each kind.

- A rebuild has ended when its latest pass failed, when it is published, or when the session stops compacting (or the latest pass is 30 minutes old). It succeeded only if every history section of the session is newer than that pass; passes that were never published count as failed. A rebuild that stops before its first pass leaves no row and sends nothing.
- **Bursts:** at most one notification of each kind per minute. Runs that end in between are grouped into one with the counts of successful and failed runs.
- **Restart:** a run that ended before the service started is never reported, so a run that ends while OpenChamber is down is lost. A run is not reported twice.
- **Locked or missing database, missing table or column:** that read is skipped and tried again 15 seconds later.
- **Delivery:** a failed delivery is tried three times and then dropped.

## What cannot be shown

- The dialog text of a command.
- That `/ctx-status`, `/ctx-flush` with nothing queued, or `/ctx-embed status` or `pause` ran. They leave no database row, event, or log line.
- Which run came from a command. A stored run does not say whether a command or a schedule started it.

## Service route

`GET /commands?sessionId=ses_…` returns a validated object. It requires the service token and accepts no other parameter. `null` means the data is unavailable, because the table, the columns, or the project identity is missing. `latest: null` means that no run has happened.

## Data and privacy

The database is opened read-only. Only counts, times, statuses, message numbers, and task names leave the service. Failure reasons, task results, and error texts are never returned.
