# Context card

A card for the open session shows how the context is filled. It is at the start of two views:

- the **Magic Context** section of Work Status, without opening the panel. The newest [command reply](command-results.md#reply-text), the stored command results, and **Open details** follow it.
- the **Sidebar** tab of the panel, above **Command replies** and the detailed rows. See [Sidebar](sidebar.md).

Both views make the card with the same code from the same data, so they show the same values for the same snapshot. Each view reads at its own times, so for a few seconds one can show a newer value than the other.

## What it shows

The first rows are those that OpenChamber's own Session card has, so that one card can stand in for both. A value that does not exist has no row.

- **Operation in progress**: a warning for a merge, rebase, cherry-pick, revert, or bisect.
- **Project**: the folder name of the main checkout of the session's repository, also for a worktree.
- **Branch**: the branch, or `HEAD` when it is detached, with the commits ahead (↑) and behind (↓). Without an upstream branch, ahead counts the commits that no remote has, from the branch that it was made from or else the main branch; without any of these there is no count. A detached `HEAD` is counted the same way. Choosing the row opens OpenChamber's Git panel.
- **Changed files**: their number, with the added and removed lines. The row is absent without changes. Choosing it opens OpenChamber's changes view.
- **Cost**: beside the percentage and tokens, the cost of the session and of all sessions under it at every level, as OpenChamber counts them: its subagents, the sessions that OpenChamber started for it, and its workflow agents. When these have cost, a line shows **Session** and **Subagents** apart. An archived session counts only under an archived session. A session that OpenChamber hides does not count, and neither does one that another machine owns. It is written as OpenChamber writes it. There is no cost when one of the costs is unknown, when the total is zero, or with more than 1,000 sessions in the tree.
- **Context**: a bar in five parts with a mark at the compacting point, and the used percentage and tokens. The percentage is Magic Context's: it is measured against the context limit that Magic Context reports, which can be smaller than the model's window. It can therefore differ from the percentage of OpenChamber's own Session card.
- **Legend**: the tokens of System, History (sections and session facts), Memories, Conversation, and Tools (calls and definitions). **Other** is the rest of the total that no part covers, for example the user directives. It is not shown when nothing is left.
- **Cache**: the share of the prompt that was read from the cache in the newest response of the session: cache read ÷ (input + cache read + cache write). It is the definition of **Prompt cache** on OpenChamber's Session card.
- **Compacts at**: the execute threshold that Magic Context reports, or "Compaction off".
- **History**: the sections of the session and the queued operations. The side panel names this line **Stored history**, because its legend also has a **History**: the tokens of the history that is in the context. Work Status keeps the short name, because the longer one takes a second line there in some languages.
- **Dreamer**: "Running", or the age of the last run of the session's project.
- Memories of the project, notes of the session, and whether the Historian runs.

The bar has a text for screen readers with every part.

## What the built-in card has and this one does not

The extension interface gives no way to show these: the pull request and its checks, the session goal, the switch that keeps the cache warm, and the warning colours of cost limits. It also leaves out the rows for a space, another machine, and a nested repository. Stacked branches are not followed when commits ahead are counted without an upstream branch. The project name is the folder name, not a name that you gave the project in OpenChamber.

## Live, saved, and old values

With live RPC the card shows every part. Without it, for example when OpenCode runs under Node, the card says **Saved values** with the time of the last response and shows only what the databases hold:

- History and Memories are unavailable.
- The conversation value includes the history and memory text, and its label says so.
- Tools are the tool calls only. Tool definitions fall into **Other**.
- The compacting point is unavailable and has no mark.

A value that is unknown shows "—". Before the first response the card says "No response yet". When the parts add up to more than the total, the bar shows the total only.

A failed read keeps the last good values of the session. The card does not say so after one failed or partial read: it reads once more after 2 seconds, and says that the values are old when that read fails too. Reads that keep failing get no further retries. An old Magic Context database alone does not mark the card: while the live values give every value that it shows, the card says nothing, and the Diagnostics tab keeps the real state of the source. It also says so when no read has answered within the normal interval, the 2 seconds and 3 seconds for the answer (15 seconds in Work Status; a repository read gets 10 seconds for its answer, so 22 seconds there). A read of another session or directory is never shown.

## Text size

Text, icons, dots, and the bar follow the text size of OpenChamber (**Appearance → Interface font size**), and change with it while the section is open. They have the size of OpenChamber's own Work Status rows. A touch screen alone does not make the text larger; the **Open details** button is taller there.

The host gives the section only its chat text size, so the extension works the row size out as OpenChamber 2.11.1 and 2.12.0 do (`text-size.ts`). The root size is that chat size on a touch screen up to 1024 px wide, and the chat size divided by 0.875 elsewhere.

| Layout of Work Status | Rows | Notes | Icons |
| --- | --- | --- | --- |
| Desktop card, also on a touch screen such as a tablet | 0.8125 | 0.6875 | 0.8125 |
| Touch status pane, screen up to 1024 px | 1 | 1 | 1 |
| Touch status pane, wider screen | 0.84375 | 0.78125 | 1 |

The numbers are parts of the root size. The layout is the touch one on a touch screen when the section is wider than 300 px (the desktop card is not), or the screen is at most 768 px wide or has a short side under 600 px.

The extension sees the screen and its own frame, not the app window. It can therefore be wrong by about 1 to 3 px in these cases: a split screen or a narrow window on a touch device with a wider screen; a tablet that was turned between upright and sideways across 1024 px while the app kept running; and a fork with other layout rules or another card width. A host that gives no text size gets the desktop sizes of 12 and 11 px.

The cost and the repository are read apart from the Magic Context values and from each other, so a slow or failed one delays nothing else. The same rules apply to them: a failed read keeps what was shown, and the card says that values are old after the retry.

## Data and refresh

The card needs no new permission. For the Magic Context values it reads the service's `/snapshot` route, the same as the panel: the `sidebar-snapshot` and `status-detail` RPC methods, the Magic Context database, and the token counts of the OpenCode database. See [Sidebar](sidebar.md). The route answers with counts and metadata only.

The cost comes from the `/cost` route: the `id`, `parent_id`, `cost`, and `time_archived` columns of the session rows of the OpenCode database, read-only. From the `metadata` of a row it reads only the kind, parent ID, and remote owner of the link that OpenChamber keeps under `openchamber`, and the `hidden` mark. No message is read. No index serves the link in the metadata, so each read looks once at every session row without a parent ID: in a test this took about 12 ms with 10,000 sessions and 100 ms with 100,000.

The repository comes from the `/repository` route. The service finds the folder in the session row; a page names only the session. It runs these Git commands and no others: `rev-parse`, `symbolic-ref`, `config --get-regexp '^(filter|lfs)\.'` and `config --get branch.<name>.gh-merge-base`, `status`, `ls-files`, `diff --cached`, `diff-files`, `reflog show`, `remote`, and `rev-list`. It checks a few marker files in the Git folder for the operation in progress. To count the added lines of new files, which Git does not count, it reads up to 200 regular files of at most 1 MB each and keeps only the counts. It opens no symbolic link and no file whose folder leads out of the work tree. A new folder with more than 1,000 files, or whose list of files is more than the output limit, counts as one entry, as in the built-in card.

- No shell, and the values of a repository are arguments, never part of a command line.
- Git is found in the absolute entries of the `PATH` of the service and started by its full path, for each read, so a Git that you install or move is found without a restart. Empty and relative entries are left out, for Git and for the programs that Git starts. On Windows only `git.exe` counts.
- No write to the repository, not even of the index (`--no-optional-locks`), and no network: every protocol is off, as is the fetch of missing objects. There is one exception: a filter of your own settings runs as it does for you, and Git LFS keeps a copy of a changed large file in `.git/lfs` (or in the folder that `lfs.storage` names) when Git reads that file.
- Nothing that a repository configures can start a program: the file system monitor, hooks, external diff and textconv programs, pagers, prompts, and signature checks are off, submodules are not entered, and each filter in the repository's own configuration is switched off. Git LFS also starts the `lfs.extension.*` programs of the repository, so such a key there counts as a filter that cannot be switched off. A filter from your own settings, such as Git LFS, runs as it does for you. A filtered file of the repository's own filter can therefore show as changed. When a filter cannot be switched off, the changed files are not read.
- Each command ends after 5 seconds and the whole read after about 8, with at most 4 MB of output.

All views share one read for each folder. After a read, the next one waits ten times as long as that read took, and at least 9 seconds and at most a minute. The wait starts when a read ends, so a view that reads every 10 seconds gets a new read each time. After a failed read the shortest wait is 1.5 seconds, and after a read that ran out of time the wait is a minute. So the values of a slow repository can be up to a minute old without the notice. A page waits up to 10 seconds for an answer before it counts a repository read as failed. A read of a repository with 14,000 files took about 0.06 seconds in a test. Because the service never writes the index, a repository whose index is out of date everywhere, such as a fresh copy of its files, took about 2.7 seconds until a Git command of yours brought the index up to date.

Work Status reads when the session or directory changes and then every 10 seconds, while the section is expanded, Work Status is open, and the document is visible. OpenChamber removes the frame of a collapsed section, so a collapsed section reads nothing. A section that stays mounted but is not drawn, such as one behind a full page or on another drawer tab, reads nothing either, and reads at once when it is drawn again. The panel adds no read for the card: it draws it from the snapshot that it reads every 15 seconds. The panel replaces only the lines of the card that changed, so that a text selected in another line stays; the Dreamer age is one that changes each minute.

The height of the section follows the content. OpenChamber limits a section to 480 px and scrolls the rest. The card gives up none of its rows for that; the command rows and the reply make room, see [Command results](command-results.md). On a narrow phone, a card with every row, a notice, and a warning can be taller than 480 px by itself, and then **Open details** is reached by scrolling.

The texts follow the app language in the 12 panel languages.
