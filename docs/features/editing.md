# Editing

The protection for every change that the [dashboard pages](dashboard.md) make. It is the only way a page can write. No page has an edit control yet, so this version writes nothing to Magic Context or OpenCode data.

## Allow editing

**Settings → Extensions → Magic Context → Allow editing.** It is off by default. While it is off, the pages look and work as they did before, and the service refuses every write.

- The service reads the setting again for each write. If it cannot read it within 5 seconds, or OpenChamber gave it no way to read it, the write is refused.
- A page reads the setting with the views that have edit controls, and shows the controls only when the service said that editing is on.
- The setting needs OpenChamber 2.11.1 or later, which is the extension's minimum version. 2.11.0 drops settings from the manifest.
- OpenChamber adds no permission prompt for it. The service already has the file access of the user who runs OpenChamber.

## Write routes

A write is `POST /dashboard/write/<name>` with a JSON body. Each name is a function that the service has registered; no route takes SQL, a path, or a table name. All other routes stay `GET`.

The service refuses a request without its token, a content type other than `application/json`, a body over 64 KiB, a query string, text that is not UTF-8 JSON, a field that is unknown or has the wrong type, and a name that is not registered. A page cannot send a body over 64,000 characters.

OpenChamber refuses a write from another website or origin before it reaches the service, and the service is reached only with a token that pages never see. This was checked in an isolated OpenChamber 2.11.1 on both routes that reach an extension service, `service/request` and `service/transfer`, and on the settings route.

OpenChamber without a UI password trusts two callers, so with editing on they can write: a program on the same computer that sends no origin (also one of another user), and a page served from `http://localhost` or `https://localhost` (port 80 or 443). Another extension's frame is refused, but another extension's service is such a local program; it runs with your full access and can change the files directly.

## The database write

A write runs in one transaction. It opens its own connection, closes it at once, and waits at most 200 ms for another writer. Inside `BEGIN IMMEDIATE`, before any change:

1. The schema version is one that was tested. This version of the extension knows **95**. A newer or older one is read only.
2. Every table and column that the statements use exists.
3. The entry that the write changes is the one the page read. A read gives each entry a version token: a keyed hash over the stored fields that the page showed and the write changes. It has no time field, so an agent that only reads a memory does not cause a conflict. A restart of the service makes every token old.
4. Magic Context's Rust module does not manage the project (`authority_managed`, `authority_repair_pending`), also when an old row names it by its folder.
5. The old values that the write would lose are kept on disk. See [Recovery copies](#recovery-copies).

A failed check, a failed statement, and a failed commit all roll back. The service also refuses every write when its SQLite is older than 3.51.3, which can lose a part of a commit of a database in WAL mode.

A write refuses to save over a text that the service had hidden on its way to the page, and a new text that holds a redaction mark.

## Answers

A write answers `{ "done": true }`, or `{ "error": "<code>" }` when nothing was changed. The page has a text for each code in all 12 languages: editing is off, the setting cannot be read, the request was not accepted, the text is too long, editing is unavailable, this SQLite cannot write safely, the database is missing, the schema is not supported, Magic Context manages the project, the entry changed, the text is not whole, the name is in use, the change is not allowed, the database is busy, the recovery copy failed, the change failed, or the service is busy. Clearing the copies has one more: not all copies could be deleted.

When no answer comes, or one that says nothing, the page says that the result is unknown. It never sends a write a second time.

## In the page

- A large change opens a dialog that names it. The focus starts on **Cancel** and stays in the dialog; Escape and a tap beside it cancel. A sandboxed frame has no browser dialogs.
- A small change asks for a second click within 3 seconds.
- While a text is not saved, the page tells OpenChamber, which asks before it closes the page. This works while the page stays open: a reload drops the text.
- A write goes ahead of the reads that wait, and it is not dropped when the user leaves the view.

## Recovery copies

A write that deletes an entry or changes stored text keeps the old rows first.

- One JSON file for each action in `recovery/` in the extension's service data folder, with the action, the time, and the complete old rows. A bytes column is kept as base64.
- The folder has mode 0700 and each file mode 0600. A link in the place of the folder is refused.
- The file is written and synced to disk inside the transaction, before the commit. If it cannot be written, the write is refused. If the write then fails, the file is removed.
- After a commit, only the last 100 actions are kept. A crash between the copy and the commit can leave the copy of a write that did not happen.
- **Restoring is by hand.**

The copies hold stored text as it is, so **they can contain a secret**, and config backups in `config-backups/` in the same folder can contain keys. OpenChamber deletes the folder when the extension is removed.

### Deleting the copies

While something is kept, the **Config** view says how many copies there are and offers **Delete recovery copies**. It asks first, then removes `recovery/` and `config-backups/`. It works while editing is off, and it changes no Magic Context data. It is `POST /dashboard/write/recovery-clear` with `{}`, which removes only those two folders. If something cannot be removed, the page says that not all copies are gone.

## For a new write

1. In `service/dashboard-writes-<view>.ts`, make a `DataWrite` (see `service/dashboard-write.ts`): the strict body, the columns it uses, the entries with their version tokens, the projects and sessions it touches, the old rows to keep, and the statements. Each part is synchronous and gets a database object that cannot start or end a transaction. A statement that fails ends the write.
2. Spread it into `dashboardWrites` in `service/dashboard-writes.ts`.
3. Give the entry a `version` in the reader's answer with `entryVersion(kind, columns)` from `service/write-version.ts`, and use the same object in the write.
4. In the page, add `page.editing.state` last to the view's `resources()`, show controls only when `page.editing.allowed()`, confirm with `confirmDialog` or `secondClickButton`, send with `page.editing.write(name, body)`, and show `writeMessage(result, locale)`.

## Limits

- One entry is checked at the time of the write, but a running Magic Context may keep older values in memory until it rebuilds its context.
- The checks hold against other writers through SQLite's lock. They do not hold against a program of the same user that changes the files directly.
