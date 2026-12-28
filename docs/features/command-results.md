# Command results

On OpenCode 2, a Magic Context `/ctx-*` command answers HTTP 204 and sends its text only to the reply queue of the Magic Context terminal app. OpenChamber shows nothing. The extension reads that queue and shows the reply text. It also shows what a command left in the Magic Context database, which is all it can show when Magic Context has no channel.

## Reply text

**It needs Bun.** Magic Context 0.49 opens its channel only when OpenCode runs under Bun. OpenChamber's bundled OpenCode server runs under Node; to get replies, set OpenChamber's OpenCode binary to an installed `opencode` that runs under Bun. Without a channel the views keep their other content, and the panel says why there is no reply text.

- **Work Status section**: the newest reply of the open session, between the card and the rows, with the command, the time when the extension first saw it, and at most 4 lines. A longer reply says that it continues in **Open details**, which then opens the panel with that reply fully shown: Work Status passes the panel an item (`openSurface` with a `link` item) that names the reply. The panel then scrolls that reply into view, also when it is already open and scrolled down; a refresh never scrolls.
- **Height**: OpenChamber shows at most 480 px of a section. When the card, the reply, and the rows are taller, Work Status gives up, only as far as needed and in this order: the rows that say that a command was requested, the rows without a run, two of the four reply lines, the other rows from the bottom, a third reply line, and last the reply. The rows of the card itself are never given up. **Open details** shows a left-out reply fully in the panel. The panel shows all of them. A long language and a phone usually need this while a reply is shown.
- **Panel, Sidebar tab**, block "Command replies": up to 5 replies of the session, newest first, with their text up to 8,000 characters. Only the newest reply shows; the older ones are behind one button that says how many there are, such as **4 older replies**, so that the context below stays in reach. The user's choice to show them stays for the session while the panel is loaded, and **Open details** for one of them shows them too. When the newest reply is open and a newer one arrives, the older replies are shown at that moment, so that the open reply stays in sight; the user can close them again. The newest reply shows at most 6 lines and each older reply its name, time, and one line; lines that wrap count. A longer reply has a **Show all** button that shows all of it and hides it again, with the command name in its label for screen readers, and a reply that the user opened stays open while the panel is loaded. A short reply shows whole. A Markdown heading is shown without `#`; all other text is shown as written, never as HTML. While there is a reply, the block is directly below the context card.
- **`/ctx-status`** sends no text, only a signal to open the terminal dialog. Both views say in one line that the [context card](work-status-card.md) shows the current values.
- **`/ctx-recomp`** sometimes waits for a confirmation in the terminal app. Both views say that the rebuild did not start, and to confirm it in the terminal app, or to close that app and send the command again. The entry goes when the session has a newer `/ctx-recomp` entry.
- A "started" notice gives its place to what the same command says later. A repeated `/ctx-status` or confirmation signal is shown once.
- A `/ctx-dream` with nothing to do queues its summary before its "started" notice, so the notice is left out when the summary is the entry before it in the same read. A second run that nothing else separates from an old summary that no view had read loses its notice this way; its summary shows when it ends.
- A first heading that only repeats the command name is left out.

### How it is read

The service connects to the channel of each running Magic Context process of the session's project folder, which it takes from OpenCode's session record. It sends two `hello` messages, one with the session and one without, and closes. The second one takes the socket off the session again: Magic Context counts a socket on a session as a terminal, and then `/ctx-recomp` waits for that terminal to confirm. The service sends nothing else and never acknowledges a reply, so a terminal app that connects later still gets it. A terminal app that is already open on the session gets each reply at once and acknowledges it, which takes it out of the queue, so the extension can miss that reply.

The Work Status section reads every 5 seconds while it is open and visible, and the panel every 5 seconds while its Sidebar tab is visible. Both use one service, which asks Magic Context at most once in 4.5 seconds for each session, and never starts a second read beside a slow one. A read ends after 1 second, after 256 messages, or after 4 million characters; a message of more than 65,536 characters is left out.

Only the replies of the six commands are taken. The other notices that Magic Context sends on the same channel are ignored, and so is a reply of another session. A result dialog of the session under a title that is not known is shown as "Magic Context". A toast without a title is known only by its text, so a new or reworded text of Magic Context is not shown until the extension knows it.

### What is kept

The replies stay in the memory of the service only: at most 20 for each of the 20 sessions that were asked for last. Credentials are hidden before a long text is cut. The text goes to no file, log, notification, or model input.

- **Magic Context keeps the queue in memory** and holds at most 100 entries for all sessions. A reply that is pushed out before a view reads it is lost, and so is every unread reply when OpenCode restarts.
- **After a restart of OpenCode** the views keep the replies that were already read, until OpenChamber or the extension service restarts.
- **"Seen"** is the time of the first read, not the time of the command. When a view opens, the queued older replies are seen together.
- A failed read keeps the replies that are shown.
- An entry is recognised by its process, its number in the queue, and its content. The numbers start again when OpenCode loads the plugin's code anew in the same process, such as after an update of Magic Context; a reply that is equal to an earlier one and has its number is then not shown again. Neither the entry nor the channel says that the numbers started again.
- A terminal app that runs its own server has its own queue. Its replies are read only when that server is a running process of the same project.

## Stored results

### Where they show

- **Work Status section** "Magic Context", below the [context card](work-status-card.md) and the newest reply: one line for each result except the queued drops, which the card shows, a summary of the newest run in the collapsed header, and "Open details", which opens the panel. On a phone the panel is a tab of the workspace drawer. If the panel cannot open, the section says so under the button, until it opens or the session changes. It reads every 5 seconds while the section is open and the document is visible. Change the section order or hide it in Work Status.
- **Panel, Sidebar tab**, block "Command results": the same lines and the queued drops. It reads with the snapshot.

A failed read keeps the last good result of the session and says so; a first read that fails says that the results could not be read. The text follows the app language in the 12 panel languages; task names are Magic Context identifiers and are not translated.

### What the database holds

| Data | Source | Command that changes it |
| --- | --- | --- |
| Latest rebuild of the session: status, sections, message range, time | `historian_runs` (run kinds `recomp`, `partial-recomp`, `upgrade`) | `/ctx-recomp` |
| Latest history update of the session: status, sections, time | `historian_runs` (run kind `incremental`) | `/ctx-wrapup`, and automatic updates |
| Latest Dreamer run of the session's project: task names, succeeded and failed counts, time | `dream_runs`, project from `session_projects` | `/ctx-dream`, and scheduled runs |
| Drops that wait for the next pass | `pending_ops` | `/ctx-flush` |
| Sections with a stored embedding | `compartments`, `compartment_chunk_embeddings` | `/ctx-embed` |

One rebuild writes one row for each pass. The service joins the passes of the latest rebuild: each earlier pass starts lower, ends where the next one begins, and is at most 30 minutes older. A rebuild is shown as running while it is not yet published, its latest pass is under 30 minutes old, and the session is compacting; an ordinary history run that compacts the session later does not make a published rebuild run again. If the database cannot say whether a successful pass was published (no `compartments.created_at`), the rebuild is shown as unavailable and sends no notification; a failed pass is still shown as failed.

### Command requests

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

- Without a channel: the reply text, and that `/ctx-status`, `/ctx-flush` with nothing queued, or `/ctx-embed status` or `pause` ran. They leave no database row, event, or log line.
- Which stored run came from a command. A stored run does not say whether a command or a schedule started it.

## Service routes

`GET /replies?sessionId=ses_…` returns the channel state and the replies. The state is `ready`; `none` when no channel is there, which is the case for a session that OpenCode does not know, for no port file, and for port files whose server refuses the connection; `error` when a channel is there and the read of it failed; or `unchecked` when that cannot be found out, such as for a busy OpenCode database, an invalid extension configuration, a discovery folder or port file that cannot be read, or a server without a clear answer. Each of the last three has its own text in the panel. A page whose first request fails says that the text could not be read. It requires the service token and accepts no other parameter: a page cannot give a folder, an address, a method, or a message.

`GET /commands?sessionId=ses_…` returns a validated object. It requires the service token and accepts no other parameter. `null` means the data is unavailable, because the table, the columns, or the project identity is missing. `latest: null` means that no run has happened.

## Data and privacy

The databases are opened read-only. Apart from the reply text above, only counts, times, statuses, message numbers, and task names leave the service. Stored failure reasons, task results, and error texts are never returned; a reply can quote them, because Magic Context wrote them for the user.
