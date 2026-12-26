# Editing

The protection for every change that the [dashboard pages](dashboard.md) make. It is the only way a page can write. Only the controls that are listed here write, and only while **Allow editing** is on.

## Allow editing

**Settings → Extensions → Magic Context → Allow editing.** It is off by default. While it is off, the pages look and work as they did before, and the service refuses every write.

- The service reads the setting again for each write. If it cannot read it within 5 seconds, or OpenChamber gave it no way to read it, the write is refused.
- A page reads the setting with the views that have edit controls, and shows the controls only when the service said that editing is on.
- The setting needs OpenChamber 2.11.1 or later, which is the extension's minimum version. 2.11.0 drops settings from the manifest.
- OpenChamber adds no permission prompt for it. The service already has the file access of the user who runs OpenChamber.

## Write routes

A write is `POST /dashboard/write/<name>` with a JSON body. Each name is a function that the service has registered; no route takes SQL, a path, or a table name. All other routes stay `GET`.

The service refuses a request without its token, a content type other than `application/json`, a body over 64 KiB, a query string, text that is not UTF-8 JSON, a field that is unknown or has the wrong type, and a name that is not registered. The page sends no request that would not arrive: a body over 64,000 characters or 64 KiB of UTF-8, or over 80 KB as OpenChamber carries it, in a JSON string. It answers that the text is too long.

OpenChamber refuses a write from another website or origin before it reaches the service, and the service is reached only with a token that pages never see. This was checked in an isolated OpenChamber 2.11.1 on both routes that reach an extension service, `service/request` and `service/transfer`, and on the settings route.

**Who else can write.** The extension cannot tell its own page from another caller that OpenChamber lets through: the service gets the same request with the same token. Without a UI password, OpenChamber 2.11.1 lets these through, so with editing on they can change the data:

- every program on the same computer, also one of another user, because a request without an `Origin` header passes;
- a page served from exactly `http://localhost` or `https://localhost` (port 80 or 443), which OpenChamber trusts as one of its own apps;
- when OpenChamber runs with `OPENCHAMBER_ALLOW_DEV_ORIGINS=1` or `OPENCHAMBER_ELECTRON_DEV=1`, a page from `localhost` or `127.0.0.1` on any port;
- when OpenChamber is told to listen on the network without a password, every computer that reaches it, the same way. It refuses to start so unless this is also allowed explicitly.

These callers can also change the extension's settings, so they can turn **Allow editing** on themselves: without a UI password, leaving it off does not protect the data from them. Set a UI password where you do not accept this; it stops callers that have no session. It does not stop a page served from `http://localhost` or `https://localhost` in a browser that is signed in to OpenChamber at another `localhost` port: the browser counts both as one site and sends the session with the page's requests, and OpenChamber lets these two origins use it. All of this is read from the OpenChamber 2.11.1 source; the refusals of other origins were also tested, a UI password was not. Another extension's frame is refused, but another extension's service is such a local program; it runs with your full access and can change the files directly.

## The database write

A write runs in one transaction. It opens its own connection, closes it at once, and waits at most 200 ms for another writer. Inside `BEGIN IMMEDIATE`, before any change:

1. The schema version is one that was tested. This version of the extension knows **95**. A newer or older one is read only.
2. Every table and column that the statements use exists.
3. The entry that the write changes is the one the page read, and each text that it saves over was sent to the page whole. A read gives each entry a version token: a keyed hash over the stored fields that the page showed and the write changes. It has no time field, so an agent that only reads a memory does not cause a conflict. A restart of the service makes every token old.
4. Magic Context's Rust module does not manage the project (`authority_managed`, `authority_repair_pending`), also when an old row names it by its folder.
5. The old values that the write would lose are kept on disk. See [Recovery copies](#recovery-copies).

A failed check, a failed statement, and a failed commit all roll back. The service also refuses every write when its SQLite is older than 3.51.3, which can lose a part of a commit of a database in WAL mode.

A write refuses to save over a text that the service had hidden on its way to the page or that its reader had cut, such as a note over 16,000 characters. It also refuses a new text that holds a redaction mark. Each write names the texts that it saves over, and the gate checks them.

What a write needs from outside the database, such as the folder of a project, it reads before the database is opened.

## The config write

A write of a config file passes the same setting, route and body checks, and none of the database ones. The [config writer](config-writing.md) checks the file, keeps its backup in `config-backups/` in the service data folder, and replaces it. Writes and clears run one at a time, so a clear cannot remove a backup before its write is done. Without a data folder the write is refused. When the writer breaks, the answer says nothing about the file, and the page says that the result is unknown.

`GET /dashboard/settings?scope=user` or `scope=project&id=…` gives what a control needs before a change: the file's version token, or why the file cannot be changed, the listed settings that the file and, for a project, the user file set (a value that holds a secret is not sent), and what the Dreamer makes of them. A project is named by `id` or `project`, never by a path. `config-save` takes the scope, the token and at most 100 changes of listed settings, and adds what Magic Context needs: a schedule with a threshold or with its removal, `verify-broad` with a change of a task, and the removal of `dreamer.enabled` together with `dreamer.disable`. It keeps an empty `dreamer` block in a project file when nothing else gives the project one. It refuses the removal of a schedule, and each task change while a file has old Dreamer keys. That file is the user file; for a change to a project file, also that project's file; and, for a change to a user file that has no `dreamer.tasks`, the file of any project that has old Dreamer keys and no `dreamer.tasks` of its own. `config-revert` takes a project and the token and removes its listed Dreamer settings. The answer of the read also lists the settings that the file can change with their types, ranges and fixed values, so that the page draws the right controls. Model choices go through the same `config-save` route; OpenChamber's model picker (`host.pickModel`, where the host has `features.modelPicker`) only fills a field of the page.

## Answers

A write answers `{ "done": true }`, or `{ "error": "<code>" }` when nothing was changed. The page has a text for each code in all 12 languages: editing is off, the setting cannot be read, the request was not accepted, the text is too long, editing is unavailable, this SQLite cannot write safely, the database is missing, the schema is not supported, Magic Context manages the project, the entry changed, the text is not whole, the name is in use, the same content is already there, the change is not allowed, the database is busy, the settings file cannot be changed safely, the copy of the old values failed, the change failed, or the service is busy. Clearing the copies has one more: not all copies could be deleted.

When no answer comes, or one that says nothing, the page says that the result is unknown. It never sends a write a second time.

## In the page

- A large change opens a dialog that names it. The focus starts on **Cancel** and stays in the dialog; Escape and a tap beside it cancel. A sandboxed frame has no browser dialogs.
- A small change asks for a second click within 3 seconds. The category of a memory is the exception: one press on **Apply** saves it.
- While a save runs, its text field takes no typing.
- A field keeps the focus, the caret, and the selection when the page draws again. While an input method composes text in a field, for example for Chinese or Japanese, the page waits with its drawing until the composition ends. A search box does not wait, so that its results follow what is typed.
- After **Save** and **Cancel**, the focus that was in the text field or on its buttons goes to **Edit**. **Dismiss** and **Restore** keep the focus on the same button. When a delete, a promotion, or the dismissal of a smart note takes the entry off the list, the focus goes to the next control, or to the one before at the end of the list.
- Leaving the view closes a text field that you did not change. A changed text stays open. The directives are forgotten and read again on return.
- While a text is not saved, the page tells OpenChamber, which asks before it closes the page. This works while the page stays open: a reload drops the text.
- When the fields of unsaved text cannot be shown because a read failed, or for a memory or a workspace because editing is off, the view says that there are unsaved changes and offers **Discard changes**. This holds for User Directives, the notes of a session, memories, and Workspaces. **Discard changes** does nothing while a write of that text runs, also in Dreamer, because a refused write would otherwise leave nothing of it. A project that is closed and opened again meanwhile knows of the running write too: its memory and Dreamer fields are read-only until the answer, and then it reads again.
- A write goes ahead of the reads that wait, and it is not dropped when the user leaves the view.
- After a write, `reloadFresh` of a resource reads once more when a read that may be older is still open. A list in pages reads its first pages again. If the user left the view meanwhile, the read is dropped and the list is forgotten. With no read open, only a resource that still has data is read again, so that no text comes back into a view that was emptied.
- A failed read of the setting shows no edit controls and marks no view as old.

## User directives

The controls of the [User Directives](dashboard.md#user-directives) page. The statements are the ones of dashboard v0.21.7. Each takes the number of the entry and the version that the page read; the version covers the text and the status of a memory, and the text, session, and compartment range of a candidate. A memory is global, so no managed project refuses these writes.

| Write | What it changes | Recovery copy |
|---|---|---|
| `directive-edit` | The trimmed text and the update time. An empty text is refused, and so is a text with a hidden part. | the old row |
| `directive-dismiss`, `directive-restore` | The status, only from active or from dismissed, and the update time. | none: the other one takes it back |
| `directive-delete` | Removes the row. | the old row |
| `candidate-promote` | Adds an active memory with the text of the candidate, its ID, and its provenance, and removes the candidate. | the candidate |
| `candidate-delete` | Removes the candidate. | the candidate |

All but `candidate-delete` raise the version of the global user profile (`__global__` in `project_state`), which tells running sessions that the profile changed.

## Notes of a session

The controls of the **Notes** part of an [opened session](dashboard.md#sessions). The statements are the ones of dashboard v0.21.7. Each takes the number of the note and the version that the page read; the version covers its type, status, content, session, project, and trigger, and not the times that a smart-note check moves. A note of a [managed project](#the-database-write), by its own project or by the project of its session, is refused.

| Write | What it changes | Recovery copy |
|---|---|---|
| `note-edit` | The content, as typed, and the update time of an active session note. An empty text is refused, and so is a note whose content is cut or has a hidden part. | the old row |
| `note-delete` | Removes a session note or a smart note that is listed. | the old row |
| `note-dismiss` | Sets a smart note to dismissed, with the update time. No control brings it back. | the old row |

## Workspaces

The controls of the [Workspaces](dashboard.md#workspaces) page and the workspace menu of a [project card](dashboard.md#projects). The statements follow dashboard v0.21.7. A write of an existing workspace takes its number and the version that the page read, which covers its name, its shared categories, and the folder and display name of each member.

| Write | What it changes | Recovery copy |
|---|---|---|
| `workspace-create` | Adds a workspace with the trimmed name. | none: delete takes it back |
| `workspace-delete` | Removes the workspace and its members. Their memories stay. | the workspace and its members |
| `workspace-save` | The staged name, shared categories, added and removed members, and display names, in one transaction. | the workspace and its members, when the save removes or replaces something |
| `workspace-move` | Adds one project to a workspace, or moves it there from another, in one transaction. | for a move, the workspace that it leaves and its members |

A project that Magic Context manages refuses each write of its workspace, a new name too. A delete, a move, an add, and a save of members, display names, or shared categories raise the memory epoch of the projects concerned (`project_state`).

## Recovery copies

A write that deletes an entry or changes stored text keeps the old rows first.

- One JSON file for each action in `recovery/` in the extension's service data folder, with the action, the time, and the complete old rows. A bytes column is kept as base64.
- The folder has mode 0700 and each file mode 0600. A link in the place of the folder is refused.
- The file is written and synced to disk inside the transaction, before the commit. If it cannot be written, the write is refused. If the write then fails, the file is removed.
- After a commit, only the last 100 actions are kept. A crash between the copy and the commit can leave the copy of a write that did not happen.
- **Restoring is by hand.**

The copies hold stored text as it is, so **they can contain a secret**, and config backups in `config-backups/` in the same folder can contain keys. OpenChamber deletes the folder when the extension is removed.

### Deleting the copies

While something is kept, the **Config** view says how many copies there are and offers **Delete recovery copies**. It asks first, then removes `recovery/` and `config-backups/`. It works while editing is off, and it changes no Magic Context data. After the removal, a line says that the copies and backups were deleted; it takes the focus, unless you went to another control while the delete ran, and it stays until you leave the view. It is `POST /dashboard/write/recovery-clear` with `{}`, which removes only those two folders. If something cannot be removed, the page says that not all copies are gone. Without an answer from the service, it says that the result is unknown, also when nothing is kept any more. Either line goes when you leave the view.

## Memory writes

The rules are those of dashboard v0.21.7. A memory is named by its number and the version that the page read, which covers its project, category, text, status, and expiry date. A new text is checked against the version of the text alone, which covers its project and text.

The writes are `memory-status`, `memory-content`, `memory-category`, `memory-delete`, and `memory-bulk-delete`.

### Status

The panel offers **active**, **permanent**, and **archived** with **Apply**, and **Archive** under the memory. Each asks for a second click. The list has checkboxes on the cards and category headings; a heading stands for the loaded memories of its category. Only memories of open categories are selected: closing a category gives up its selection, and its heading has no checkbox. While something is selected, a bar offers **Archive**, **Restore** (to active), and **Make permanent** for up to 200 memories at once, each with a dialog. The bar also has [**Delete**](#delete-of-several-memories). A change of a filter clears the selection.

- **Active** removes an expiry date that has passed and keeps one that has not. **Permanent** removes each expiry date. **Archived** keeps it.
- A memory that a merge replaced stays linked to the memory that replaced it, as in the dashboard, so a restored one can be injected beside that one. The panel names that memory, and the dialogs of **Restore** and **Make permanent** give the number of merged memories.
- A project's memory epoch, and that of each project in its workspace, goes up only when a memory becomes active or permanent and its status changed or it had expired. Running sessions then rebuild their memory block.
- A memory that becomes archived gets an `archive` entry in the mutation log, once. Running sessions get it as a small update the next time they renew their prompt cache.
- The rows that lose an expiry date are kept in a recovery copy.
- Several memories change in one transaction: all of them or none.

The row keeps its stored project path. The log and the epochs use the project's identity.

### Text and category

**Edit Content** in the panel puts the text in a box, with **Save** and **Cancel**. The text is saved trimmed, and an empty one is refused. **Save** is off while the trimmed text is the stored one. There is no edit button for a memory with a hidden credential.

- The rules are those of Magic Context's own update, which does more than the dashboard's: the memory becomes private (not shareable), its classification marker and memory mural cue are cleared, and its file links and embedding are deleted, so that Magic Context makes them again. The log gets an `update` entry. The epoch does not change.
- The old row and its file links are kept in a recovery copy.
- A text that is not saved stays while the page is open, also after the tab is left. It is saved only against the text that the edit began with, so a change of the text by another is not overwritten: the message then says to copy what was typed, press **Cancel**, and edit again. A change of the category or the status, also by the user, does not end the edit. When a search, a filter, or a closed category leaves its card out, the text stands over the list with **Save** and **Cancel**.
- While a save runs, the box is read-only and **Cancel** does nothing, so nothing that is typed is lost with the answer.
- One write runs at a time. A different action that is confirmed while it runs is not sent, and the page says that the service is busy.

The category is one of the five of Magic Context. After a pick, **Apply** saves it. The memory block of the project and its workspace is built again; the log gets no entry and no copy is kept.

Both are refused with a message when another memory of the category has the same text, however it is written in upper and lower case and spaces.

### After a write

The message that says why a write was not made stands beside the control that sent it: under **Save**, in the row of the category or the status menu, or with **Archive** and **Delete**. When the panel no longer has its controls, it is at the top of the panel, and for several selected memories it is under their bar. A change of a filter clears the selection but keeps that message. A read after a write takes as many pages of a list as it had, so a memory of a later page stays listed and selected. When the control that had the keyboard focus goes away, the focus goes to the next one that can be used: in the panel the edit button, the category menu, or **✕ Close**; in the list the checkbox of all, or the search box.

### Delete

**Delete** in the panel opens a dialog. It removes the memory, its file links, and its embedding, and adds a `delete` entry to the log. The old row and file links are kept in a recovery copy; the embedding is not, because Magic Context makes it from the text again. A text of that memory that was not saved is given up.

### Delete of several memories

**Delete** in the bar over the list opens a dialog with the number of selected memories, and the number for each project when they are of more than one. It says that the page cannot undo the delete and that a recovery copy is kept, and, when one of them has text that was typed and not saved, that the text is given up. The focus starts on **Cancel**, and the button that deletes has the number. The delete uses the memories and versions that the page showed when the button was pressed. A refusal keeps the selection and says why under the bar.

The write `memory-bulk-delete` takes up to 200 memories, each with its version, and deletes them in one transaction: all of them, or none when one changed, is gone, or is managed. Each is deleted as one alone is, with its own `delete` log entry, and as with one and with the dashboard no memory epoch changes. One recovery copy holds all their rows and file links.

A running session takes in the log entries the next time it renews its prompt cache. When it then has more than 40 changes to take in, Magic Context 0.49.167 builds its memory block again; the dialogs of the bulk **Archive** and **Delete** say so when more than 40 memories that are not archived are changed.

The write runs on the service's main thread. 200 memories of 500 characters stop it for 0.1–0.2 s, of 100,000 characters for about 3 s (synthetic store). Live memory texts were at most 1,434 characters, and a write thread would change the shared write gate, which is more risk than this delay.

### Putting a deleted memory back by hand

1. Find the file in `recovery/` by its `action` (`memory-delete` or `memory-bulk-delete`) and `time`.
2. In one transaction on the Magic Context database, with `PRAGMA foreign_keys = ON`, insert the `rows` of the `memories` table first, each with all its columns, its `id` included, then the rows of `memory_verifications`. The search index follows by itself, and Magic Context makes the embedding again.
3. Raise `project_memory_epoch` in `project_state` for the project of the memory and for the others of its workspace, so that running sessions take it in again. `project_path` there is the project's identity, `git:…` or `dir:…`.

The insert is refused when a memory with the same text is in that project and category again, and for a project that Magic Context manages.

## For a new write

1. In `service/dashboard-writes-<view>.ts`, make a `DataWrite` (see `service/dashboard-write.ts`):
   - `body`: a strict object;
   - `tables`: the columns that the statements use;
   - `prepare`, if needed: what is read outside the database. It gets the data paths and the time of the write, may wait, and may throw `WriteRefused`. `readProjectFolders` of `service/dashboard-projects.ts` gives the folder of each project as it is on disk; the folder on a card can be hidden in part, so never send it back;
   - `entries`: the changed rows with their version tokens;
   - `touches`: the projects and sessions;
   - `text`: each stored text that is saved over, with the new one and the most characters that its reader sends. Empty when the write saves no text;
   - `recovery`: the old rows to keep;
   - `apply`: the statements.

   The parts after `prepare` are synchronous, get `{ now, prepared }` after their input, and get a database object that cannot start or end a transaction. A statement that fails ends the write. A broken unique or primary key answers `duplicate`; a write that finds one itself throws `WriteRefused('duplicate')`.
2. Spread it into `dashboardWrites` in `service/dashboard-writes.ts`. A write of a config file is a `ConfigWrite` there instead: its `run` gets the body, then the paths, the time and `backupDir`, and returns what `writeConfig` returned.
3. Give the entry a `version` in the reader's answer with `entryVersion(kind, columns)` from `service/write-version.ts`, and use the same object in the write.
4. In the page, add `page.editing.state` last to the view's `resources()`, show controls only when `page.editing.allowed()`, confirm with `confirmDialog` or `secondClickButton`, send with `page.editing.write(name, body)`, and show `writeMessage(result, locale)`. When the write is done, call `reloadFresh` of what it changed.

## Who owns which files

The writes are built in lines, each in its own clone:

| Line | Its files |
|---|---|
| Directives | `service/dashboard-writes-directives.ts`, `service/dashboard-directives.ts`, `dashboard-directives-shared.ts`, and in `dashboard/` the `*-directives.ts` files, with `entry-writes.ts`, which the notes use too |
| Notes | `service/dashboard-writes-notes.ts`, `service/dashboard-session-detail.ts`, and in `dashboard/` `session-facts-notes.ts`, `controller-session.ts`, `copy-sessions.ts`, `styles-sessions.ts` |
| Memories | `service/dashboard-writes-memories.ts`, `service/dashboard-memories.ts`, and in `dashboard/` `memory-editing.ts`, `controller-memories.ts`, `view-memories.ts`, `memory-detail.ts`, `copy-memories.ts`, `styles-memories.ts` |
| Settings | `service/dashboard-writes-settings.ts`, `service/dashboard-settings.ts`, `service/dashboard-routes-settings.ts`, `service/dreamer-schedules.ts`, `dashboard-settings-shared.ts`, and in `dashboard/` `dreamer-editing.ts`, `config-editing.ts`, `model-field.ts`, `copy-models.ts` |
| Workspaces and project cards | `service/dashboard-writes-workspaces.ts`, `service/dashboard-workspaces.ts`, `service/dashboard-projects.ts`, `dashboard-projects-shared.ts`, and in `dashboard/` the `*-workspaces.ts` and `*-projects.ts` files |

Shared by all of them:

- `service/dashboard-writes.ts`: each line adds one spread, nothing else.
- `dashboard-records-shared.ts`: the answer shapes of notes, memories and workspaces. Change only your own schema.
- The gate and its page parts (`service/dashboard-write.ts`, `service/dashboard-editing.ts`, `service/write-version.ts`, `service/recovery.ts`, `dashboard-editing-shared.ts`, and in `dashboard/` `editing.ts`, `confirm.ts`, `drafts.ts`, `copy-editing.ts`, `resource.ts`, `paged.ts`, `request-queue.ts`): do not change them in a line. Ask the lead, so that the lines stay mergeable.
- The bundles `dashboard/main.js` and `service/main.js`: build them in each clone, and build them again after the lines are put together. Never merge them by hand.

## Limits

- One entry is checked at the time of the write, but a running Magic Context may keep older values in memory until it rebuilds its context.
- The checks hold against other writers through SQLite's lock. They do not hold against a program of the same user that changes the files directly.
