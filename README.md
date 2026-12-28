# Magic Context for OpenChamber

A standalone OpenChamber guest extension with a current-session Magic Context sidebar, `/ctx-*` command results, read-only cache/transform diagnostics, and a full-screen page with views of Magic Context data. Changing data from that page is off until you turn on [Allow editing](#editing). **Without a UI password on OpenChamber, the switch does not protect the data:** see [who else can write](#who-else-can-write).

This repository is independent of the OpenChamber application monorepo. It builds only against the published `@openchamber/sdk` contract and includes the generated panel and service bundles OpenChamber installs. It has no built-in registry entry, monorepo-relative imports, or SDK changes.

## Install

In OpenChamber, open **Settings → Extensions**, enter this Git URL, then choose **Add**:

```text
https://github.com/claymor333/openchamber-magic-context.git
```

Review the service permission prompt before enabling it. The service runs on the OpenChamber server with that user's filesystem access and no OS sandbox. With a remote OpenChamber server, the extension reads files on that server, not on the browser device.

The extension supports OpenChamber web and desktop. On a phone, the full-screen page opens from the More menu of the sessions list, the **Magic Context** section of Work Status shows in the Status tab of the workspace drawer, and the Magic Context panel, with Sidebar and Diagnostics, is a tab of the same drawer. VS Code does not load guest extensions.

## What it shows

- Current-session token usage, component breakdown, memory counts, and Historian/Dreamer/transform state from Magic Context's local RPC when a compatible running instance is available.
- A read-only database fallback, marked as saved, for usage, system-prompt/conversation/tool-call tokens, the running-history flag, the cache TTL, the last Dreamer run, and bounded memory/compartment/note/queued-operation counts. Memory counts cover the active memories of the session's project; note counts cover the session's active notes.
- Up to 50 recent assistant usage samples from the active OpenCode session, including provider-reported cache-read/cache-write tokens and a normalized matching transform-decision cause.
- Incremental, bounded Magic Context log events containing only allowlisted category/level/time/token metadata.
- A card in Work Status and at the top of the panel's Sidebar tab with the project, branch, changed files, and cost of OpenChamber's own Session card, the parts of the current session's context, the compacting point, the cache rate, history, and Dreamer state. See [Work Status card](docs/features/work-status-card.md).
- The reply text of the `/ctx-*` commands of the open session, when OpenCode runs under Bun, and what the commands left in the database, in the same Work Status section and in the panel. See [Command results](docs/features/command-results.md).
- A full-screen **Magic Context** page with six views: projects (each opens to its sessions, memories, Dreamer runs, and primers), workspaces with their members and shared categories, prompt-cache health per session of OpenCode, Claude Code, and Codex, with the causes of cache busts in OpenCode sessions, the directives learned about the user, the configuration with secrets hidden, and the Magic Context log with credentials hidden. See [Dashboard pages](docs/features/dashboard.md).
- A notification when a history rebuild or a Dreamer run ends. OpenChamber starts extension notifications muted: turn them on in **Settings → Notifications → Extensions**.

The extension needs OpenChamber 2.11.1 or later. It asks for the service and notification permissions, and its service runs all the time so that it can report ended runs.

Source state, last observation, freshness, and compatibility capabilities are reported separately. A failed or unsupported provider does not turn into successful empty data, and the panel keeps last-good values with an explicit stale/error indicator. Details are in [`docs/features/sidebar.md`](docs/features/sidebar.md) and [`docs/features/diagnostics.md`](docs/features/diagnostics.md).

## Editing

Editing is off until you turn on **Settings → Extensions → Magic Context → Allow editing**. While it is off, the service refuses every change to Magic Context data and settings. Nothing is written without a press for it: a labelled **Save**, **Create**, or **Apply** button, a second click on the same control, or, for a large change, a dialog that names it.

With editing on, the page can:

- edit, dismiss, restore, and delete user directives, and promote or delete their candidates;
- edit and delete the notes of a session, and dismiss smart notes;
- create, delete, and change workspaces, and add or move a project from its card;
- change the status, text, or category of a memory, and delete one memory or up to 200 at once;
- change the general and model settings on a [fixed list](docs/features/config-writing.md#permitted-settings) in `magic-context.jsonc`, the user file or a project's, and the Dreamer's tasks.

It cannot change conversations or anything else in OpenCode's database, or the compartments, facts, primers, and run history that Magic Context wrote. It cannot create a memory by hand, change a setting that is not on the list, such as a key or an address, or edit a config file as text. A project that Magic Context's Rust module manages refuses changes to its memories, notes, and workspace.

### Recovery copies

Before a change deletes or replaces stored text, the old rows are kept, and a config file is backed up before it is written. Both are in the extension's data folder on the OpenChamber server, by default `~/.config/openchamber/guest-data/magic-context-sidebar/` (`OPENCHAMBER_DATA_DIR` replaces `~/.config/openchamber`):

- `recovery/`: one JSON file for each action, the last 100 actions;
- `config-backups/`: the last five of each config file.

Only your user can read them. They hold text as it was, so **they can contain secrets and keys**. Restoring is by hand. To delete them, open the page's **Config** view and choose **Delete recovery copies**, which also works while editing is off. **Removing the extension in OpenChamber removes the copies and backups together with it, and OpenChamber does not ask first.**

### Going back to 1.3.0

Going back to an older version in place undoes nothing:

- data that was changed stays changed;
- the recovery copies and config backups stay in the data folder;
- 1.3.0 has no button to delete them. Delete `recovery/` and `config-backups/` by hand, or delete them in the **Config** view before you go back;
- **Allow editing** stays stored in OpenChamber. 1.3.0 changes no data, and editing is on again when a version with editing returns.

Removing the extension first, then adding 1.3.0, deletes the copies and backups.

### Who else can write

**Without a UI password, any program on the computer, and a page served from `http://localhost` or `https://localhost`, can turn Allow editing on and then change the data.** OpenChamber accepts their requests to the settings and to the extension. A UI password stops callers that have no session. It does not stop a page served from `http://localhost` or `https://localhost` that you open in a browser where you are signed in to OpenChamber at another `localhost` port. [The full list of callers](docs/features/editing.md#write-routes) has the cases that open it further, such as OpenChamber listening on the network without a password.

## Compatibility and privacy

Version 1.7.0 is built against `@openchamber/sdk` 2.12.0 and was checked against the source of Magic Context 0.49.167 on OpenCode 2. The command replies were checked with Magic Context 0.49.181 on OpenCode 2.6.7 in a test installation.

**Live values need Bun.** Magic Context starts its RPC server only when OpenCode runs under Bun. On a Node-hosted OpenCode there is no server to ask, so live composition, Historian and Dreamer state, the threshold and rebuild progress stay unavailable; the panel shows the saved values instead.

The `/ctx-*` command replies go to the queue of the Magic Context terminal app, which OpenChamber does not read. The extension reads that queue on Bun without acknowledging it, and keeps the text in memory only. On Node there is no queue to read, so only the stored command results show. OpenChamber's bundled OpenCode server runs under Node: set OpenChamber's OpenCode binary to an installed `opencode` that runs under Bun to get the reply text.

Magic Context's RPC routes, discovery files, database schemas, and log formats are private interfaces, not a compatibility guarantee. The service probes the supported RPC methods, verifies the loopback server's process/instance identity, validates response shapes, and visibly degrades when a method or field is missing. This is tested compatibility, not an update-proof contract.

The panel and the Work Status section can call only the extension's fixed `/snapshot`, `/events`, `/commands`, `/replies`, `/cost`, and `/repository` service routes, and the page only the fixed `/dashboard/` routes. All of them only read, except the `POST /dashboard/write/` routes of [editing](docs/features/editing.md). The service has a hard-coded read-only RPC allowlist (`sidebar-snapshot` and `status-detail`); it never accepts a panel-selected RPC method, URL, database path, or log path. For the card the service runs a [fixed list of read-only Git commands](docs/features/work-status-card.md#data-and-refresh) in the folder of the open session. A Git LFS filter of your own settings still runs with them and can write into `.git/lfs`. For reply text the service sends only the two `hello` messages of [the read](docs/features/command-results.md#how-it-is-read). RPC credentials stay in the service. The panel and the Work Status section receive extension-owned validated DTOs, not tokens, raw logs, conversation text, or memory contents. The one exception is the reply text of the `/ctx-*` commands of the open session, with credentials hidden.

The full-screen page is different. It shows session titles, the compartments, facts, notes, and Historian runs of an opened session, the memories of an opened project, the Dreamer tasks and runs of a project with the memories that a run changed, its primers, user directives and their candidates, settings from the configuration files, and log messages, which can quote conversation text. The messages of a session are shown only when you open that session's Messages tab, and nothing keeps them afterwards. The service sends each text only to the view that is open, and hides credentials first. Redaction is a best effort; [Dashboard pages](docs/features/dashboard.md#credential-redaction) lists what can still show.

This is not a complete OpenCode or Magic Context event stream. Cache samples are provider-reported snapshots. Durable transform-decision rows omit some defer/cache-hit passes; Rust mode's separate `mc_pass_trace` store is not read by this package, although known `rust pass:` log lines are normalized to metadata; and process-local Historian/Dreamer activity can change between polls. Log parsing is best-effort and reports detected gaps, rotation, truncation, retention, and backpressure; short-lived or unknown-format records may be missed. A tested read-only Rust module-store adapter is separate follow-up work. Complete TypeScript/Rust pass coverage would require a bounded producer event contract from Magic Context, which this project does not modify.

For the Cache view it also reads the session files of Claude Code (`~/.claude/projects`) and Codex (`~/.codex/sessions`), and keeps only IDs, times, folder names, models, token counts, and finish reasons from them. The one thing the page stores is the **Show unmanaged** choice of that view, which OpenChamber keeps in its extension storage.

The service does not start the Dashboard binary, call its HTTP server, or execute shell commands. It writes to the Magic Context database and to `magic-context.jsonc` settings files only through the fixed write routes while **Allow editing** is on, and never to OpenCode's database. All reads open SQLite read-only. Before a write deletes or changes stored text, the old rows are kept in [private recovery copies](docs/features/editing.md#recovery-copies) in the extension's data folder, which the Config view can delete. If `node:sqlite` is unavailable in the server runtime, database providers are marked unsupported while the RPC/log providers can still operate.

## Paths and configuration

By default the service reads these paths on the OpenChamber server:

- Magic Context storage: `~/.local/share/cortexkit/magic-context` (`context.db` and project RPC discovery files below it). For the Cache view, `store.db` there says whether Magic Context manages a Claude Code or Codex session.
- OpenCode database: `~/.local/share/opencode/opencode.db` (`message` for OpenCode 1, `session_message` for OpenCode 2)
- Claude Code and Codex session files, for the Cache view: `~/.claude/projects` and `~/.codex/sessions`. These two folders are fixed, and a missing one is left out.
- Magic Context log: the newest of `${TMPDIR}/opencode2/magic-context/magic-context.log`, `${TMPDIR}/opencode/magic-context/magic-context.log`, and the fallback files `<storage>/logs/opencode2/magic-context.log` and `<storage>/logs/opencode/magic-context.log`, where `<storage>` is the Magic Context storage folder. Only files that the service account owns count. A configured `magicContextLogPath` replaces this list. The full-screen Logs view is wider: it merges every log that the dashboard reads, together with a configured one ([feature document](docs/features/dashboard.md#logs)).
- Magic Context configuration, for the Config view: `~/.config/cortexkit/magic-context.jsonc` and `.cortexkit/magic-context.jsonc` in each project directory that OpenCode knows. `magic-context.json` is read where there is no `.jsonc` file, and an absolute `XDG_CONFIG_HOME` replaces `~/.config` for the user file.

For non-default locations, create this server-side file:

```text
~/.config/openchamber/extensions/openchamber-magic-context.json
```

It may contain only absolute paths using these keys:

```json
{
  "magicContextStorageDir": "/srv/user-data/cortexkit/magic-context",
  "openCodeDatabasePath": "/srv/user-data/opencode/opencode.db",
  "magicContextLogPath": "/var/tmp/opencode/magic-context/magic-context.log"
}
```

Omit keys that should keep their defaults. `magicContextStorageDir` must be the Magic Context storage directory containing `context.db` and `rpc/`. The extension does not assume arbitrary host environment variables are inherited by the service. A malformed config is reported unavailable instead of silently falling back to defaults; restart the extension service after changing it.

## Refresh and runtime

While the panel is visible, snapshots refresh every 15 seconds. In the Work Status section, the card refreshes every 10 seconds, and the command results and replies every 5 seconds. The panel reads replies every 5 seconds while its Sidebar tab is visible. The log cursor is polled every 3 seconds only while the Diagnostics tab is open. On the full-screen page, the Cache view reads again every second while the page has the focus and every 10 seconds without it, the Logs view every 3 seconds, and the other views read on open and on **Refresh**. The view on screen also reads when the page is shown again, but a paused Cache or Logs view keeps what it shows, and a list that arrived in pages keeps its pages. Polling pauses when the document is hidden, and the panel and Work Status also pause while their frame is not drawn, for example after the panel or drawer is closed. The one read that runs with nothing open is the notification check, every 15 seconds; see [Command results](docs/features/command-results.md#notifications). Event cursors and the parsed in-memory event ring are bounded and are not persisted as a second history.

Requirements: Bun for development, Node.js 22.5 or newer for SQLite diagnostics, and an OpenChamber instance supporting the published guest SDK/service contract.

```bash
bun install
bun run verify   # build, type check, and tests
```

OpenChamber does not build extension source during installation. Commit the generated `panel/main.js`, `status/main.js`, `dashboard/main.js`, and `service/main.js` bundles with source changes. To test locally, use **Settings → Extensions → Add** with this checkout's absolute folder path. Folder installs run from the selected folder; Git installs are copied into OpenChamber's data directory. Bump the package version when publishing a Git update.
