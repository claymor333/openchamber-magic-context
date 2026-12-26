# Dashboard pages

The extension has a full-screen page with views of Magic Context data. It opens from **Magic Context** under the sidebar's extension pages, and on a phone from the sessions list's More menu. The page adds no permission. With the **Allow editing** setting off, which is the default, it has no control that changes Magic Context or OpenCode data. With it on, the [**Workspaces**](#workspaces) page and the workspace menu of the [project cards](#projects) change Magic Context's workspaces, the controls of [User directives](#user-directives) and of the notes of an [opened session](#sessions) change directives and notes, the [Memories tab](#memories) changes memories, and [the Config view](#config) and the Dreamer tab of a project change `magic-context.jsonc` settings; no control changes OpenCode data. [Editing](editing.md) describes the setting and the protection of each change. The only thing it stores is the Cache view's [**Show unmanaged** choice](#cache). The Sidebar, Diagnostics, and command-result views stay metadata-only and do not use anything described here.

## Page frame

On a page at least 780 px wide, the frame has the look of the Magic Context dashboard v0.21.7: the menu at the left and a status bar at the bottom. The menu has the pages of the dashboard: **Projects**, **Workspaces**, **Cache**, **User Directives**, **Config**, and **Logs**. The status bar shows the database with its size, the memory, compartment, fact, and note rows of all projects, the time the open page was read, and **Refresh**. **Database not found** stands there when the database is missing.

A narrower page keeps the pages as tabs at the top, with the same status line and **Refresh** under them.

The page is dark when OpenChamber is dark and light when it is light, with the dashboard's colors. It has no theme switch of its own, and no dashboard update notice.

The page shows one view at a time and reads only that view. **Refresh** reads it again. The Cache view also reads again each second while the page has the focus and every 10 seconds without it, and the Logs view every 3 seconds, until **Pause**. The page is a frame inside OpenChamber, so it has the focus only after the user clicks in it. Until then, **Live** reads every 10 seconds. A timed read of the Cache view lists the sessions and reads the selected session's steps only after that session moved. The two cache reads run on a thread of their own, so that they do not hold up the Sidebar. The reads of the sessions, messages, memories, Dreamer, primers, workspaces, and Claude Code and Codex routes run on the same thread and close their databases after each read. The two cache reads keep their read-only database connections from one read to the next and close them 15 seconds after the last read, so that Magic Context commands and a restore do not meet an open database. A replaced database, or a removed or replaced `-wal` or `-shm` file, opens a new connection at the next read. A message is parsed again only after OpenCode changed its `time_updated`. On OpenCode 2, the session list looks up the newest message of every session each 10 seconds. In between, it looks only at the sessions that it listed last and at sessions with a new message, so a session outside the list can move up to 10 seconds late when only an older message of it changed. All refreshing stops while the page is hidden. The view is read again when the page is shown or its tab is opened, but a paused Cache or Logs view keeps what it shows. It reads only what it does not have yet, and **Refresh** always reads it. A list that arrives in pages, such as the sessions or the messages of a session, also keeps the pages that it has when you return, and **Refresh** starts it again with the first page. A write, a new read, and a redraw leave the reading position where it is, also in a box or a row of a view that scrolls by itself. A page that gets shorter can only move up to its new end.

The status bar says when the view was read. For an opened session, it is the time of the oldest data on screen. When a read fails, the page keeps the last good data, says that it is old, and names the reason. A missing database or table is shown as unavailable, never as an empty list.

The page keeps at most 4 requests to the service open, because the service answers 8 at most and the Sidebar asks the same service. Further reads wait in order, with the status line and the Cache view ahead. A read of the Claude Code and Codex session folders can be slow, so at most 2 of those are open, and other reads go past the ones that wait. A read that waits is not sent when its view, project, tab, search, or filter is no longer on screen.

All stored text is inserted as text, so markup in it stays visible and does nothing. Interface text follows the OpenChamber language. Ages on every page are written as the dashboard writes them: whole units, rounded down, such as **10m ago**, **yesterday**, or **in 5h**; other languages use their own narrow form.

## Projects

One card per project identity that has a session, newest activity first, with a search over name, directory, identity, and workspace name. A card shows the project name, its OpenCode store badges (`OC`, `OC2`), its Magic Context workspace, the number of sessions and memories, and the time of the last activity. The directory is the card's tooltip. The first read shows **Loading projects…**; a later read keeps the cards on screen until the new ones arrive.

Selecting a card opens the project.

With [editing](editing.md) on, each card also has the dashboard's workspace menu: the **⋯** button, a right click, or the Menu key or **Shift+F10** on the card. It reads the workspaces when it opens and lists them: **Add to workspace** for a project that is in none, else **Move to workspace** with the current one marked. A workspace that already has a member with the same display name cannot be picked, and the home folder has no targets. An add and a move first ask in a dialog that names the project, the workspace, and the effect on running sessions. A move leaves the old workspace and joins the new one in one write, with the same display name, or changes nothing. Both move the memory epoch of the projects of the workspaces concerned, so each running session of them has one prompt-cache miss on its next turn. A move keeps the old rows in a [recovery copy](editing.md#recovery-copies). A project that Magic Context manages, or a workspace with one, cannot be changed. Why a change was refused stays above the cards until you dismiss it or leave the page.

Unlike the dashboard, the workspaces are listed in the menu itself, not in a submenu, and there is a button because a touch screen has no right click.

The counting rules are those of the Magic Context dashboard v0.21.7:

- Sessions are the live primary OpenCode sessions. Archived sessions do not count, and neither do sessions that Magic Context flagged as subagents. A child session without that flag counts here, as in the Magic Context dashboard; the Cache list also treats a session with a parent ID as a subagent. A session that both OpenCode stores hold counts once, in the newer store.
- A session belongs to the project that Magic Context recorded for it (`session_projects`). A session without that record is not listed.
- Memories are the `active` and `permanent` rows of `memories` for the identity, including older rows that stored the directory.
- The name comes from the project's directory. A main checkout wins over a worktree, then the shorter path. Archived sessions make no card and give no name or directory to one.
- A project without memories is left out when it has only subagent sessions or its directory no longer exists.

The cards count OpenCode sessions only. Claude Code, Codex, and Pi sessions make no card and are not counted.

## Workspaces

The page follows the **Workspaces** page of the Magic Context dashboard v0.21.7. While **Allow editing** is off it is for reading. Each workspace is a card with its name, the five memory categories with a mark on the shared ones (**Project rules**, **Architecture**, **Constraints**, **Config values**, **Naming**), and its members. A member shows its display name, the number of its `active` and `permanent` memories, and its directory. Workspaces are sorted by name, and so are their members. A workspace whose stored category list is missing or damaged shares every category, as Magic Context treats it.

With [editing](editing.md) on, the page also has the dashboard's changes:

- **Create.** A name field and **Create** above the cards. The name is trimmed. A new workspace changes no running session.
- **Staged changes.** The name, the shared categories, the members, and their display names are changed on the card first. Nothing is written before **Save changes**, and **Discard** drops them. **Remove** asks for a second click. **+ Add member** offers the project list of the Memories page, and says when that list is cut; a display name is optional. A project can be in one workspace only, a workspace holds at most 200 members, and the home folder cannot be added.
- **Delete** asks in a dialog that names the workspace and the number of its members. Their memories stay with their projects.

A save sends only what the user changed, so a change of another writer to the rest stays. A new workspace name alone changes no session. A change of members, display names, or shared categories, and a delete, moves the memory epoch of the projects of the workspace: each running session of them rebuilds its memory block on its next turn, which is one prompt-cache miss. A workspace with a project that Magic Context manages cannot be changed. A workspace with more than 200 members has no controls. Before a delete, or a save that removes or renames something, the old rows go to a [recovery copy](editing.md#recovery-copies).

After a refused save the staged changes stay, and the page reads again. A save after that uses what it read. When a workspace with unsaved changes is no longer in the list, the changes are dropped and the page says so. The same holds for the name typed for a member that is no longer in its workspace; the other changes stay. **Save changes** does not take a member name that was typed and not confirmed with its own **Save**; after the write, the page says so. While something typed or staged is not saved, OpenChamber asks before it closes the page. Another view and back keeps what you typed or staged; the page keeps no stored name or folder meanwhile. While a change is being saved, the fields are read-only. When editing is turned off, or the setting cannot be read, the cards are for reading and what you typed or staged is kept: the page says so above the cards, with the reason of a refused save, and only **Discard changes** there gives it up. When editing is on again, the changes are on the cards. A save of them is checked against the workspace that they were made on, so when another program changed it meanwhile, the save is refused, the page reads again, and a save after that uses what it read.

**No workspaces yet** means that the database has none. A database from before workspaces shows **Update the Magic Context plugin and start a session to enable workspaces**, never an empty list. The page reads when it is opened, when you return to it, and on **Refresh**. Credentials in names and directories are hidden. A memory count shows **—** when the database has no memory table. The reader returns at most 200 workspaces and 200 members for each, and at most 7,500,000 bytes of entries, and the page says when the list is cut.

## Project page

A project page has a back button, which returns the keyboard focus to the project's card, the project's name (the directory or identity is its tooltip), its harness badges and workspace, and a tab bar with **Sessions**, **Memories**, **Dreamer**, and **Primers**. As in the dashboard, opening another view, or this view again, goes back to the cards.

### Sessions

The list shows the project's OpenCode sessions, newest activity first: the harness badge, the title (or the start of the ID, when there is none), a **subagent** badge, the project name, and the time of the last activity. Archived sessions are left out.

The controls are a search over title, project name, and ID, which starts 300 ms after the last key and takes up to 200 characters; a harness menu (**All**, **OpenCode**, **OpenCode 2**); and **Subagents**, which adds subagent sessions. The dashboard also offers Pi and OMP, which this page does not read. The list loads 50 sessions, and the next 50 when its end comes into view. **Refresh** starts again with the first 50. Credentials in titles are hidden, and the search looks only at the hidden form.

Selecting a session opens it on the whole page, with a back button, the title, a tab for each part, and a card with the harness, project name, session ID, and the dashboard's **OpenCode session JSON available** label. The part that opens first is **Compartments**: a strip with one bar per compartment, as wide as its share of the messages and colored by its importance, and below it one card per compartment, newest first, with its message range, importance, episode types, and dates. Selecting a card or a bar opens the compartment, where **P1** to **P4** choose the stored text tier. An empty tier shows the next denser one. Each text is cut after 16,000 characters, and the card says so. All compartments are read, up to 2,000.

**Messages** is the only place in the extension that shows the messages of a session, and only of the session that you opened. Other views can still hold pieces of conversation text: compartments can quote you, and log lines can contain fragments. It reads the newest 50 messages when you open the tab, and **Load older messages** reads 50 more, and keeps what was on screen in its place. Each message has its role, time, ID, and at most 500 characters of text, with credentials hidden before the text is cut. A run of messages that a compartment covers is closed under the compartment's number and title, with the number of messages that were read, and opens on request. Selecting another tab, leaving the session, or leaving the page removes the text, and the next visit reads it again. Nothing keeps it between requests. Unlike dashboard v0.21.7, the text of your own OpenCode 2 messages is shown.

**Facts** lists the session's facts under their categories. **Notes** lists the session's active notes, and then the project's smart notes that are not dismissed, each with its trigger, status, and ready reason. With **Allow editing** on, a session note has **Edit** and **Delete**, and a smart note has **Dismiss** and **Delete**, as in the dashboard; [Editing](editing.md#notes-of-a-session) says what each one writes. A running session sees the change at its next note read. **Delete** asks in a dialog and **Dismiss** for a second click; the dashboard asks in a system dialog before it deletes or dismisses a note. A note that is cut or has a hidden part cannot be edited, but can be deleted or dismissed. A write is refused when the note changed after it was read; the typed text stays, also after the session was left, and the card shows the text that is stored now. Facts have no controls.

**Historian** is a table of the session's Historian, editor, and recomp runs, newest first: start, subagent (with **↳** for a child run and a **fallback** badge), provider and model, status, duration, tokens in and out (all four counts in the tooltip), and error. The dashboard shows an error in a card on hover. Here the **!** button opens it in a row below the run, so that touch and keyboard can read it too.

**Meta** shows the stored session values, the **Magic Context overhead** per subagent, and the **Context Token Breakdown** of the last request: system prompt, compartments, facts, memories, and the rest as conversation, with the total. As in the dashboard, facts are not estimated and show 0 tokens. Both parts come from the header's read.

A part is read only when it is shown. Leaving the session removes what was read from the page. **Refresh** reads the open part again.

### Memories

The tab shows the project's memories that are not archived, under their categories. The categories are in name order, each with its number of memories. In a category the newest update is first. Memories with the same update time stand as in the dashboard: its query sorts by the time only, so SQLite takes them in the order of the index that it walks, and that order can change with the project and status filters. The page sends the same kind of query to get the same order. Each card has the memory's number and first 100 characters, its status, source, and importance, its scope when it is not the project, a **shareable** mark, how often it was seen and retrieved, when it last changed, and whether it has an embedding. Selecting a category's heading closes or opens it, and **Expand all** and **Collapse all** do that for every category. Each open category reads its own list, up to 200 memories at first. A longer one says **showing X of Y**, and **Load more** reads the next 200. A closed category is not read, also not by **Refresh**. Credentials are hidden in the service before the text is sent.

The search box takes text or a memory's number, such as **#42**, which then comes first. It starts 300 ms after the last key and takes up to 200 characters, and it looks only at the text with credentials hidden. The status menu offers **Not archived**, which is the choice at the start, **All status**, **Active**, **Permanent**, and **Archived**, and the category menu one category or all of them. The counts follow the search and the status. The next visit starts without filters.

Selecting a memory opens a panel with all of its text, its category, status, source, importance, scope, and project, how often it was seen and retrieved, when it was first and last seen, created, and changed, whether it has an embedding, and which memories were merged into it. **✕ Close**, a click beside the panel, or Escape closes it. The panel reads nothing of its own; when its list is read again, it shows the new text. A memory that the new read does not hold stays in the panel as it was. A category whose list was cut by the size limit says that only the newest entries are shown.

While [**Allow editing**](editing.md) is on, the tab can also [change memories](editing.md#memory-writes): the status of one in the panel or of several that are selected in the list, and, in the panel, the text and the category, or delete the memory or the selected ones.

When the project has a memory mural, it is above the search box with the time it was made and its token estimate, and its heading closes and opens it. The picture is not shown when a memory on it has a hidden credential, when it cannot be checked against the current memories, or when it is too large; the section then says which. The dashboard shows it in each of these cases.

Memory text is read only while the tab is open. Selecting another tab or leaving the project or the page removes it. While editing is off, the tab has no control that changes a memory.

### Dreamer

The first line rates the project with a colored dot (red when an enabled task last failed, amber while a broad verification is unfinished or an enabled task never ran, green after a success, else gray), and shows **{count} on**, **{count} failed**, **per-project** or **inherited**, and the project directory, with the identity as its tooltip.

Below it is one card per task of the dashboard's registry: its name, description, a dot for its last run, its schedule in words, and the time to its next run or **overdue**, or **Disabled**. A schedule that the page cannot describe with certainty shows as stored. Schedule times are in the time zone of the host, where Magic Context runs them; **Started** in the run history is in the time zone of the browser. A card shows the failure of the task's newest listed run, or else the stored error, cut after two lines with the full text in its tooltip. An unfinished broad verification shows that it resumes by itself. The `evaluate-smart-notes` task is left out when the user file sets `smart_notes.enabled` to false.

**Run History** lists the last 50 runs, newest first: start, task, status, duration, output, tokens in and out (with the cache counts in the tooltip), backlog, changed memories, and detail (the progress, the skip reason, or the failure). The table scrolls sideways on a narrow page. Selecting a run that changed memories shows the written, merged, and archived ones with their categories. They are read once, and **Retry** reads them again after a failure. Older runs recorded only counts; as in the dashboard, the memories listed for them are those that changed while the run ran.

The history shows **Loading dream history...** and then **No dream runs yet** when there is none. **No dreamer activity** appears when the project has no task, no run was found, and no lease or earlier run is recorded. A list, a schedule, or a value that could not be read is shown as unavailable or **—**, never as empty or zero, and a shortened list says so.

#### Changing the schedules

While [Allow editing](editing.md) is on, each task card has the dashboard's on/off switch, and the first line has the settings button (**⚙**). The tab has these only for a project that Magic Context keeps task state for; the schedules of another project are set on the [Config page](#config). Both write the project's `magic-context.jsonc` through the [config writer](config-writing.md), which keeps a backup first.

- **The switch** asks for a second click within 3 seconds. Off writes an empty schedule. On writes the task's default schedule, or `0 3 * * *` for a task without one. The answer shows on the card that was clicked.
- **⚙** opens the schedules in place of the cards: for each task a list (**Nightly (3am)**, **Weekly (Sun 4am)**, **Every 6 hours**, **Hourly**, **Disabled**, **Custom cron…**), the cron expression with its meaning, and for `review-user-memories` and `promote-primers` the **Promotion threshold** (2–20). **Save** sends only what was changed. **Cancel** gives the text up.
- **Model override** of each task, for the harness chosen with **OpenCode**, **Pi**, or **OMP**: the model as `provider/model`, and the variant (OpenCode) or thinking level (Pi, OMP). An emptied field removes the setting. The hint is the model of the user file. For OpenCode, **Choose…** opens OpenChamber's model picker where the host has one. When the picker closes, with a choice or without one, the page puts the focus back on **Choose…**, as OpenChamber leaves it outside the page. An entry that the file holds with its own settings (`{ "model": …, "variant": … }`) is shown and not changed. In the model cards each of its settings has a row of its own, such as **Model · Variant**, with that note.
- **Revert to inherited** asks in a dialog that names the count. It removes the project's listed Dreamer settings; other keys and comments stay. Where a task entry keeps a key that is not listed, or `verify-broad` would otherwise change, the inherited schedule is written instead of nothing.

The page says beforehand when a change turns the Dreamer on, because the settings have no `dreamer` block yet, and when the Dreamer is off. The old setting `dreamer.enabled: false` shows as off, on the read-only page too; turning the Dreamer on removes it with the same **Save**. When the user settings have it, a project's switch cannot be changed and the page says to turn the Dreamer on there. While the user file or the project's file has Dreamer keys in an old form, nothing under `dreamer.tasks` can be changed there; the page says how to convert them and names the file that has them. On the user page that can be a project's file: only while the user file has no `dreamer.tasks`, and only for a project whose tasks the first one of the user file would turn off (an old key and no `dreamer.tasks` of its own). When the file changed after it was read, nothing is written and the typed text stays. **Save** keeps an empty `dreamer` block in the project file when the user settings have none, so that the Dreamer of the project does not stop; **Revert to inherited** says in its dialog that it then turns off. A schedule is never removed by **Save**, and the first task entry writes `verify-broad` with the value it had, because Magic Context would otherwise turn it off.

Text that is typed stays when you leave the tab, and nothing else that was read stays. When you come back and the fields cannot be filled, because editing is off or the settings cannot be read, the tab says that there is unsaved text and offers **Discard changes**. The fields are read-only while a write runs.

Differences from dashboard v0.21.7: the schedules open in the tab, not in a window of their own; a switch asks for a second click; **Revert to inherited** keeps hand-written keys and comments instead of removing the whole `dreamer` block; and a value that the dashboard would leave blank or cannot show is marked as unavailable.

The dashboard has a State, Lease, and Last Run banner only on its view of all projects, which v0.21.7 no longer opens, so this page does not show it.

Leaving the tab or the project removes what was read from the page, and the next visit reads it again. **Refresh** reads the tasks, the runs, and the open run again, and forgets the changes of the runs that were closed, so that a run that is opened again reads again. The read time of the page is that of the oldest data shown.

### Primers

**Promoted** lists the project's primers, by status and then by the last time the question recurred, newest first. A card has the question, the status, the support count, the dates **seen** and **refreshed** (or **never**), and the answer, or **Answer not synthesized yet.** **Candidates** lists the questions that wait to recur, newest first: the question, the date it was observed, the session ID (cut, with the whole ID in the tooltip), and the compartment range, which, as in the dashboard, is left out when it starts at 0. Both lists show their count, and say when they are empty. A list that could not be read says so and has no count. The tab has no controls.

Leaving the tab or the project removes what was read from the page, and the next visit reads it again.

## Cache

The view looks and behaves like the Cache Diagnostics page of the Magic Context dashboard v0.21.7. It uses the full width of the page frame.

From top to bottom: the title **Cache Diagnostics** with the controls, **Recent sessions**, **Cache hit timeline**, and **Turns**. The controls are **Recent: 200** to **Recent: 1000**, **Harness: All**, **Show unmanaged**, **Show subagents**, the **Live** state, and **Pause**.

**Recent sessions** shows one row of cards: as many as fit at 180 px each, from 1 to 10. A narrow page shows 10 cards and scrolls them sideways. The cards are the sessions with the newest activity that made at least one model request, of OpenCode, Claude Code, and Codex together. Archived OpenCode sessions are left out. Subagent sessions of OpenCode are left out until **Show subagents** is on. **Harness** limits the list to OpenCode, OpenCode 2, Claude Code, or Codex. The selected session is known by its tool and its ID, since two tools can use the same ID. It stays selected while a list is read or failed, and while session files are unread. The newest session is selected when the selected one is gone: a complete new list lacks it and a read of its steps brings none, also when the whole session folder of its tool was removed. A session that newer ones only pushed out of its list keeps its steps and stays selected. A change of **Harness**, **Show unmanaged**, or **Show subagents** is different: once the new lists are read without a failure and do not have the selected session, the newest one is selected, without a check of the steps. The **Show unmanaged** choice is kept, as in dashboard v0.21.7. The view waits 1 second at most for the kept choice and then lists with it off. When a kept **on** arrives later and you made no choice in between, it turns on and the Claude Code and Codex list is read again. The page is a sandboxed frame without browser storage, so OpenChamber keeps the choice in its extension storage, which needs no permission of its own; it is one choice for every browser of that OpenChamber, where the dashboard keeps one for each computer. **Show subagents**, **Harness**, and **Recent** start at their defaults on each load. A card shows the session title, the harness badge and ID, the share of prompt tokens read from the cache, the number of loaded steps, and the number of busts.

### Claude Code and Codex

Their sessions come from the session files under `~/.claude/projects` and `~/.codex/sessions` of the user that runs OpenChamber. The folders are walked at most every 5 seconds, also while files are unread, so a new session can take that long to appear. One request reads 32 MiB at most: each tool has half of it, and what Claude Code leaves of its half goes to Codex. While files are unread the view says so, and it does not say that there are no cache events. Another line says when a limit on files or folder levels leaves older session files out. A card is named after the last folder of the session's working directory. As in dashboard v0.21.7, a session that Magic Context holds no state for is **unmanaged**: it is listed only while **Show unmanaged** is on, its card says so, and a smaller prompt in it is shown as **Prompt tokens dropped**. Magic Context runs inside OpenCode, so every OpenCode session is managed. A session of these tools has no recorded cause. Codex records no cache writes, so its steps are graded by the share of the prompt that came from the cache.

Only real files and folders below the two folders are read, and links are not followed. At most 5,000 files and 6 folder levels per tool, lines of up to 1 MiB, and 32 MiB per request are read, newest files first. Only new bytes are read after that, and the folders are walked no more than once in 5 seconds: while files are unread, each request reads further in the files of the last walk. From each line only IDs, times, the folder name, the model, token counts, and the finish reason are kept, never text. Large folders are read over several requests after the service starts, and until then the list and the figures of a session can be incomplete.

The selected session shows its newest model, the context use against the context window, a timeline with one bar per model request, and the list of turns. **Recent** sets how many of the newest requests are loaded: 200, 400, 600, 800, or 1,000. A bar's tooltip shows its time, state, and token counts. Selecting a bar shows its turn in the list. The arrow, Home, and End keys move between bars.

The rules are those of the Magic Context dashboard v0.21.7:

- A request is compared with the one before it. The expected cache read is the earlier read plus the earlier cache write, or plus the earlier uncached input when nothing was written.
- A step is **Stable** when it reads at least 95% of that, **Warning** from 80%, **Bust** below 80%, and **Full bust** when it reads nothing.
- A step's cache hit is the share of the expected read. It can be slightly over 100%. Without an earlier cache read, it is the share of the prompt that came from the cache.
- A session with no cache read at all is shown as **No cache data** and is not graded.
- A prompt that is at least 15,000 tokens smaller than the one before marks **Magic Context reclaimed context**, with its cause or **Cause not recorded**. The legend calls the mark **Context reduced**. A step without such a drop shows its cause on its own tooltip line.
- The dashboard credits Magic Context only in sessions that it manages, and shows **Prompt tokens dropped** elsewhere. The two dashboard sentences about the request size need the size of each request, which OpenCode does not record.
- The cause comes from `transform_decisions`: a failed transform, emergency compaction, or the recorded reason. A recorded pass names a cause only when it changed the prompt: it was an `execute` pass, it has one of Magic Context's rebuild reasons, or the host released its frozen replay (`lkg_frozen_release:`) without `first_changed=none`. A pass that only replayed the earlier prompt explains nothing. A bust with no recorded cause and no failed transform can be a loss on the provider's side. It is shown in the secondary text color with an explanation, not as something Magic Context did:
  - **Cache expired after N min idle** (hours from 120 minutes on): the time since the earlier request is longer than the cache lifetime.
  - **Provider cache miss**: the time is shorter than the lifetime, the earlier request read the cache, this one read less than the earlier prompt minus max(64, the uncached input of the earlier request), and the prompt did not get smaller. With cache writes in the loaded steps, uncached input counts like a read.
  - The lifetime is `session_meta.cache_ttl` of the session (a number with `s`, `m`, or `h`; a plain number means milliseconds). Without a duration there, Anthropic has 5 to 60 minutes and other providers have none, so they get neither label.
  - A bust with none of these is **Unattributed cache bust**. All causes that v0.21.7 names have a translated name. Others show as Magic Context recorded them.
- The context window is `session_meta.last_usage_context_limit`. Without it, the largest loaded prompt stands in and the page says so.
- On OpenCode 1 a turn starts at a user message. The turn row shows the figures of its last step, the new tokens of all its steps, and the status of its worst step. On OpenCode 2 every step has its own row, as in the dashboard.

A turn that began before the loaded steps shows only its loaded steps. Dashboard v0.21.7 reads no parent message and no finish reason from OpenCode 2 for this list, so this page does not group OpenCode 2 steps either.

Times are shown as `Dec 25 17:20`, on a 24-hour clock.

**No cache events found** is shown only after the view read the session list. When the first read fails, the notice says that the data is unavailable.

Differences from the dashboard:

- Pi, Oh My Pi, and Broca sessions are not listed.
- There is no theme switch. The status bar also has the time of the last read and **Refresh**.
- Credentials in session titles are hidden.
- A notice above the view says when the shown data is old or could not be read.
- Below 600 px, which the dashboard does not support, the controls wrap, the cards scroll sideways, a turn takes two lines, and the whole view scrolls.
- The other 11 languages translate the dashboard's English texts.

Layout, styles, labels, icons, formats, and rules are copied from the dashboard, which has the MIT license. See [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

## Config

The page looks like the **Configuration** page of the Magic Context dashboard v0.21.7. It changes settings only while [Allow editing](editing.md) is on; see [Changing settings](#changing-settings). **User Config** shows the user's `~/.config/cortexkit/magic-context.jsonc`: its path, **Show config keys**, and the numbered section index of the dashboard (General, Context window, History, Memory & search, Background models, Dreamer schedule, Prompt surface, Smart notes, Advanced), with one section on screen. Each of these has the settings of the dashboard, in its order. As on the dashboard, a setting that belongs to a switch or a provider shows there only when that switch is on or that provider is chosen. A last section, **Other settings**, has every other setting. **Project Configs** lists the project directories that have a config file as cards; a card opens that project's settings, and **Back to projects** returns.

Each setting shows its name, its description, and its value as a control that cannot be changed while editing is off: a switch with **Enabled** or **Disabled** for a true or false value, and a box for any other. A switch that the file does not set also says **Default: on** or **Default: off**. `dreamer.disable` shows as **Dreamer agent enabled**, so its switch is the inverse of the value. **Output Language** shows the English name with the code, as in **German (de)**. In the other boxes, **default**, **not set**, **set, hidden**, and **unknown setting, value hidden** mark these cases. **Restart** marks each setting that Magic Context 0.49.167 does not read again while it runs: every setting that is not in its `LIVE_RELOAD_CONFIG_PATHS`, a list that the page holds in `dashboard/config-fields.ts`. **Reload / restart** keeps the dashboard's mark on the Smart Drops switches. The dashboard marks fewer settings. After a change that needs it, the page says that OpenCode must start again, also when the change creates the first `dreamer` block, because Magic Context starts no Dreamer without one. Names and descriptions come from the dashboard, else from the Magic Context schema, and are in English. The settings that the dashboard has in its per-model table (`cache_ttl`, `execute_threshold_percentage`, `execute_threshold_tokens`, `output_reserve`, `keep_reasoning_tokens`) have the table's column names and descriptions; a row for one model adds the model to the name. A **?** beside a setting opens the dashboard's help text with a **Read more** link to the Magic Context documentation, which OpenChamber opens. **Protected Tools** has the dashboard's **Example and caveats**. No **Live** badge is shown: the v0.21.7 source has one, but no page of the dashboard draws it.

As Magic Context does, both read `magic-context.json` when there is no `magic-context.jsonc`, and the user file is looked for under `XDG_CONFIG_HOME` when that is an absolute path. The older config places that Magic Context still reads before it moves them are not read here.

The user page has every setting of the Magic Context 0.49.167 schema: the value from the file, or **default** with the built-in default, or **not set**. A token threshold that the file does not set has one row, although Magic Context also names its default as a setting. A project page has only what its file sets, and only the sections that have a setting. A setting that the dashboard offers only for the user file, such as `storage.enforce_private_permissions` or `pi.subagent_extensions`, shows on a project page in **Other settings** when the project file sets it. There is no Raw JSONC view; see [Changing settings](#changing-settings) for **Save** and the model choices. On a narrow page the sections are a strip that scrolls sideways.

The service parses each file and sends only settings:

- Comments never leave.
- A setting that the schema does not have shows its name, and its value is hidden. Below an unknown object, nothing is listed.
- A key named like a secret, such as `api_key` or `token`, shows only **set, hidden**.
- `{env:NAME}` and `{file:path}` references show as written. They are never resolved.
- An `endpoint` or `url` shows its origin, and its path only when that is `/v1`.
- Other text goes through credential redaction.

A file that cannot be parsed, or is larger than 256 KiB, shows that and nothing else. A project file is not read when it or its `.cortexkit` folder is a symbolic link. The user's own file may be a link.

While editing is off, the page also differs from the dashboard in this: lists, per-model tables, and the Dreamer task schedules show as settings with their keys and values, without the dashboard's tables and harness tabs, and **Background models** lists the OpenCode, Pi, and OMP settings one after another, where the dashboard has a tab for each; see [Model choices](#model-choices) for the form with editing on. The settings that the dashboard leaves to its raw view are in **Other settings**.

The settings table is `service/config-settings.ts`. After a Magic Context upgrade, generate it again with `node scripts/generate-config-settings.mjs <magic-context.schema.json> <version>`. Until then, a new setting shows as unknown.

While the extension keeps [recovery copies or config backups](editing.md#recovery-copies), a line at the bottom says how many there are, with **Delete recovery copies**. After a delete that worked, a line says so until you leave the view. Without any, the view is as before.

### Changing settings

While Allow editing is on, the page takes the arrangement of the dashboard: the name and the description of a setting stand on the left, the control on the right, and a line separates the rows. Below a panel width of 440 px the control stands below the text. The two columns are those of the dashboard from a panel width of 640 px; the panel is narrower inside OpenChamber, so below that the right column is narrower. A setting that takes values for single models only, such as `execute_threshold_tokens`, has one row, for its default, as in the dashboard. While the page can change the file, the values for single models and the fields that add one stand in one closed line, **Per-model overrides**, with the number of models; unsaved or refused text opens it. A value for all models that is typed and not yet saved becomes the default when a value for one model is added, so **Save** sends one change. When the file has got a value for each model since the text was typed, the text is not sent, because it would replace them; the page says so, and **Discard changes** removes it. An empty field says what Magic Context takes instead, in the dashboard's words, such as **Default: 10000**, **Unset: use percentage**, **Derived from model window**, or **Use harness default**. With editing off the page stays as before. There is one addition: while text of the shown file is typed and not saved, and the page has no Save button for it because editing is off, the settings cannot be read, or the file cannot be changed, the page says so and offers **Discard changes**. Where that button goes away with the text, the focus moves to the tab of the shown section.

**Output Language** is a list with **No override** and the languages of the dashboard, by their English name and code. **No override** removes the setting. A code that the file holds and the list does not have stays selected.

While Allow editing is on, the general settings that the [config writer](config-writing.md) permits have a control: a switch, or a field. A redraw keeps the keyboard focus on the control that has it, also on **Per-model overrides** and **Example and caveats**. The controls show when the settings that the writer can change have been read; until then the page is the one for reading only. After a failed read, or for a file that cannot be changed safely, it stays that page and says why; **Refresh** reads again. What a save answered stays on it. The focus stays when the controls arrive. Where the page is scrolled down, the first setting on screen stays at its place, as far as the new page can scroll, also when the text about a save takes a line above the buttons. Every other setting stays as shown before, and so does a value that holds a secret. The project form also lists the permitted settings that the project does not set, with **Inherited:** or **Default:** as the hint of the empty field.

- The card of the file has **Discard changes** and the Save button, which reads **Saved** while nothing is changed and **● Save changes** otherwise. Saving writes only what was changed, to the one file on screen, with one backup. **Discard changes** gives the texts up, also a text in an add field and one that Save would not send. A file that can no longer be changed keeps that button while it holds unsaved text. Each file keeps its own unsaved texts, and a section with one has a dot. The add form of the values for single models refuses `default` as a model name, as that is the value for all models.
- An emptied field removes the setting from the file. An emptied Dreamer schedule is written as `""`, which turns the task off.
- A setting with one value for each model has **Remove** on its entries and a form that adds one. `cache_ttl`, `execute_threshold_percentage`, and `output_reserve` need a `default` beside those entries. When the file holds no such map, the page adds the default itself and says so: the file's single value, else the user file's value, else the value of Magic Context, which the output reserve does not have. All of it is written in one change. **Save** stays off while the default is empty or removed and values for single models stay, where the dashboard writes its schema default. A project's `cache_ttl` default of `5m` replaces the built-in `30m` that Magic Context uses for GPT-5.6 and later while nothing is set, as in the dashboard; so does a user file's.
- A number outside its range is marked and keeps **Save** off.
- A switch that shows other settings shows them at once. A setting with unsaved text stays in its section.
- The page checks a number, model, cache time, language, and schedule with the rules of the service before it sends them. It names a setting that the service would refuse, and **Save** stays off
- When the selected profile sets a model that the user file also sets, the Config view says that the profile overrides it. A project file's own model wins over the profile. As in Magic Context, one profile that is not valid turns all profiles off, and the page then says nothing about a profile and takes no dreamer block from one. The Dreamer tab of a project does not say this
- On a project, the page says which `execute_threshold_percentage` and `execute_threshold_tokens` values Magic Context 0.49.167 ignores: a project file can only raise a threshold that the user has (65% when the user sets no percentage). The value can still be saved.
- The page says beforehand when a change turns the Dreamer on, and keeps the Dreamer tasks read-only while a file has old Dreamer keys. A file that the writer cannot change safely has no controls.
- While a save runs the fields are read-only, until the file has been read again. When the file changed after it was read, nothing is written and the texts stay; a second **Save** writes them over the new file.

The settings are written to `~/.config/cortexkit/magic-context.jsonc` or the project's `.cortexkit/magic-context.jsonc`; a file that does not exist yet is created, unless only an old legacy file has the settings.

#### Dreamer schedule table

**Dreamer schedule** shows the two settings of the Dreamer itself, then the dashboard's table with a tab for each harness: **Task**, **Schedule** in words, **Model override**, and **On/off**. The task name opens the detail below its row: **Schedule** (the list of the Dreamer tab and the cron text), **Task variant** or **Task thinking level**, and the promotion threshold of the two tasks that have one. The schedules follow the rules of the project's [Dreamer tab](#dreamer). Each change is unsaved text like any other: the switch saves nothing by itself, and turns a task on again with the schedule it had, else the default. A dot marks a task or tab with unsaved text. Below a panel width of 440 px, as on a phone, each row stacks, where the dashboard's table scrolls sideways. A part of an entry that the table has no place for stays listed below it.

#### Model choices

**Background models** has a tab for OpenCode, Pi, and OMP, as on the dashboard. Each tab holds a **Historian** card and a **Dreamer** card with **Model**, **Default variant** (**Default thinking level** for Pi and OMP), and **Fallback Models**. A tab with unsaved text has a dot, and the chosen tab stays after a save. A project has only the Dreamer card and says that the Historian's models are user settings. Differences from the dashboard: there is no **Primary variant**, which is stored on a model entry with its own settings and the page does not write such entries. OpenChamber gives an extension no list of a model's variants, so the OpenCode variant is a text field that suggests the dashboard's common names. The Pi thinking levels are not narrowed to those of the chosen model.

The model settings have the same kind of controls: a model as `provider/model` (with **Choose…** for OpenCode, where the host has a model picker), the variant or thinking level, and the fallback list, where **Remove** takes a model out and **Add** puts one at the end. An emptied list removes the setting. The model of one task for one harness is set in the [schedule table](#dreamer-schedule-table). The Historian's models are in the user file only, because Magic Context reads them from there only. A choice of a model sends memory and conversation history to that model's provider; the page says this before **Save**.

The page writes a model as its name. An entry that a file holds with its own settings (`{ "model": …, "variant": … }`), and a fallback list with such an entry or with a hidden value, are shown and not changed, so that nothing of them is lost. The same holds for a hidden value: the table offers no field over either, and **Save** sends nothing for text typed there before the file changed; the page names the setting that stays. A model list from the dashboard's own catalogue is not here: OpenCode models come from the host's picker, Pi and OMP models are typed. The variant is typed too.

Differences from the dashboard: one **Save changes** for the file without the raw editor or a test of the embedding connection, a model is typed and not chosen from a list in the per-model rows, and only the settings listed in [config-writing](config-writing.md) can be changed. The written bytes are those of the dashboard, with three exceptions: a comment inside a Dreamer task stays when a schedule is written, a new block is written over several lines, and **Revert to inherited** keeps a task entry that holds a comment.

## User directives

The page looks like the **User Memories** page of the Magic Context dashboard v0.21.7: the two counts, a status picker (All status, Active, Dismissed), the **Stable User Memories**, and the **Candidates**. Both are the global directives that Magic Context learned about the user (`user_memories` and `user_memory_candidates`), newest first. Items with the same creation time stand as in the dashboard, which sorts by that time only.

A memory card shows its number, the full text, its status, when it was promoted, its source candidate IDs, and its age. A candidate card shows its number, the full text, the first eight characters of its session ID with the whole ID in the tooltip, its compartment range, and its age.

With **Allow editing** on, the cards have the controls of the dashboard, under the same conditions: **Edit**, **Dismiss** (active) or **Restore** (dismissed), and **Delete** on a memory; **Promote** and **Delete** on a candidate. With editing off there are none. [Editing](editing.md#user-directives) says what each one writes.

| Control | Confirmation | Effect on a running session |
|---|---|---|
| Edit, then Save | Save | Keeps the old text and also gets the new one, if it fits. |
| Dismiss | second click | Keeps the memory until its context is rebuilt. |
| Restore | second click | Gets the memory as an addition. |
| Delete | dialog | Keeps the memory until its context is rebuilt. |
| Promote | second click | Gets the new memory as an addition. |
| Delete a candidate | dialog | None. |

Differences from the dashboard:

- The controls need **Allow editing**.
- **Delete** asks in a dialog; the dashboard asks for a second click. **Dismiss**, **Restore**, and **Promote** ask for a second click; the dashboard acts at once.
- A memory with a hidden part cannot be edited.
- A write is refused when the entry changed after it was read. The typed text stays, the card shows the text that is stored now, and the next **Save** replaces that one.
- **Promote** also stores which session and compartments the candidate came from, as the plugin does.
- The counts at the top stay the totals of all directives when the picker filters the list.
- A memory with an open text field or a message of a write stays listed with each status in the picker.
- Credentials are hidden in the texts.

## Logs

The view looks like the **Logs** page of the Magic Context dashboard v0.21.7: a **Live** mark and **Pause**, a search box, **All sessions** and **All components** lists, and one row per entry with the local time to the millisecond, the shortened session ID, the component in its color, and the whole message with its fields and continuation lines. The search and the two lists filter the entries on screen. A line that gives `cache.read` and `cache.write` also has the dashboard's cache bar. Unlike the dashboard, a warning or error row says so, and the line above the list gives the number of entries and of log files. The list follows the newest entry until you scroll up. Then the entry at the top stays where it is while entries are added or removed. When that entry itself is removed, the nearest one that is left takes the top.

A line without a time belongs to the entry above it. The session of an entry is the ID that its line names, of any harness: `ses_…` for OpenCode, a UUID for Pi and Oh My Pi. `global` and an empty value name no session. A value of more than 128 characters, or with characters other than letters, digits, `_`, `.`, and `-`, is not taken as an ID and stays in the message. An ID with the form of a credential is not shown at all. The view reads both line forms of the Magic Context logger as the dashboard does. The logger name `magic-context.<part>:` with its bracket of fields, and the `magic-context`, `session=…`, and `tag=…` of older lines, are not part of the message, and the component comes from the message alone. Unlike the dashboard's, the search does not look at these removed parts. The component follows the rules of the Magic Context dashboard, and as there, `key=value` fields at the end of a message do not count for it. Credentials are removed before an entry is sent. An entry can still quote conversation text, because Magic Context writes it into some log lines.

The view reads every log that the dashboard v0.21.7 reads, as one list in time order: the temp log of each harness (`opencode`, `opencode2`, `pi`, `omp`) and of the dashboard, `logs/magic-context.<harness>.log` and `logs/magic-context.log` in the storage folder, the storage places that Diagnostics reads, and the `magicContextLogPath` of the extension's configuration when it is set. Unlike Magic Context and its dashboard, the extension does not read `MAGIC_CONTEXT_LOG_PATH`, `MAGIC_CONTEXT_STORAGE_DIR`, or `XDG_DATA_HOME` to find logs: it uses the temp folder of its own process, the default storage folder in the home folder, and the paths of its configuration file. The line above the list says how many logs were read, as in **10 of 10 entries · 3 log files**. Their paths are in a tooltip on that count, which opens under the pointer, on the keyboard, and on a tap, and closes with **Escape**, a second tap, or a tap elsewhere.

The first read takes the last 512 KiB of each log and keeps the newest 200 entries of all of them. Later reads take only what is new, and the page holds at most 500 entries. When a log has more than 512 KiB of new text, or there are more than 500 new entries, the page says that entries were not read. A log that is truncated, replaced, or removed starts the list again; a log that appears is added to it. An entry longer than 65,536 characters is cut after redaction, and lines added to it later are not shown. A default log in the shared temp folder that another account owns is left out. A default log that cannot be read is passed over. The view shows an error when no other log is left, or when the configured log cannot be read. Diagnostics still reads one log.

The log text is read only while this view is open. It never enters notifications, the extension's own output, or model input.

## Data and limits

The service reads the configured Magic Context database read-only, with `PRAGMA query_only`. Each view has its own fixed routes, and no route accepts a path.

OpenCode or Magic Context can hold a database for a moment, for example while SQLite rebuilds the index of a write-ahead log that was left behind. A read then waits up to 200 ms, once, however many databases it opens. A database that is still busy shows as unavailable until the next read.

| Read | Limit |
| --- | --- |
| Projects | every session row for the counts; at most 200 cards, and the page says when the list is cut. |
| Session list | every session row of both OpenCode stores; 50 per page. |
| Messages | pages of 50, 500 characters each. |
| Compartments, facts, notes | pages of 100, at most 2,000 of each; 16,000 characters per text. |
| Memories | 200 for each open category at a time, and at most 7,500,000 bytes of entries as sent; a mural picture of at most 4 MiB. |
| Workspaces | at most 200 workspaces and 200 members for each, and at most 7,500,000 bytes of entries as sent. |
| Dreamer | the last 50 runs, 100 tasks per run, and 4,000 characters per error or progress text; 500 memories per group of changes. |
| Primers | 200 promoted primers and 200 candidates. |
| Cache cards | 10 sessions, each over the selected number of requests. |
| Cache session | the newest 200 to 1,000 requests. From message rows only IDs, times, token counts, model names, and how a step ended are read, never message text. |
| Claude Code and Codex | 5,000 files and 6 folder levels per tool, 1 MiB per line, 32 MiB per request, the newest 1,000 requests of a file, 50 listed sessions. |
| Config | the user file and the project files, 256 KiB each; at most 200 listed projects and 1,000 rows for each file. |
| Logs | 512 KiB per read; 200 entries on the first read, 500 on the page; 65,536 characters per entry. |
| Directives, candidates | newest 500 of each, and at most 7,500,000 bytes of entries as sent, because OpenChamber drops an answer over 8,000,000 bytes. Whole entries are left out, memories first in line. The counts stay exact, and the page says when the list is cut. |

## Credential redaction

The service removes credentials from every text before it sends it to the page: memory and directive text, session titles, Dreamer errors and progress, primers and candidate questions, configuration strings, and log messages. Search looks only at the redacted text.

`service/redaction.ts` ports the rules that Magic Context applies when it writes its log, and adds these:

- `Cookie` and `Set-Cookie` values
- PEM blocks, including a block that is cut off
- `curl -u user:password` and `--user`
- a token in the user part of a URL, every URL query value, and URL fragments
- assignments to names that end in `_PASS`, `_PASSWD`, `_PWD`, `_KEY`, `_TOKEN`, or `_SECRET`
- `passphrase`, `passwd`, and `pass` before `=` or `:`, and as JSON keys. `pass=defer` and `pass=priced` are how Magic Context writes about its own passes, and they stay.
- strings of 32 characters or more without a label that mix upper case, lower case, and digits. Magic Context and OpenCode IDs (`ses_`, `msg_`, `prt_`, `toolu_`, `call_`, `evt_`) and strings with three or more hyphens stay.

Redaction is a best effort. These still show:

- a short token without a label
- a token without a label that has no upper-case letter, such as a hexadecimal key
- a password written in a sentence
- a plain word after `pass:`, such as `pass: hunter`. Magic Context writes prose there, as in `two-pass: editor accepted`, so a word without digits, mixed case, or other signs of a token stays, and so does a `name=value` field.
- the second and later words of a password that is written without quotes
- a long key that `/` splits into parts shorter than 32 characters
- a token that starts with one of the ID prefixes above or has three or more hyphens
