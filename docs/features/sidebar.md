# Sidebar

The Sidebar tab summarizes live context and memory metadata for the active OpenCode session. The panel talks only to the extension's authenticated local service; Magic Context RPC, database, path, and compatibility details stay inside service-side providers.

On a phone, the panel is a tab of the workspace drawer. It follows the open session, as on a desktop.

## What it shows

- At the top, the [context card](work-status-card.md), the same one as in Work Status. Below it are the command replies while there is one, and the detailed rows: the values with more digits than the card, and the values that the card does not show. Compartments, the Historian state, queued operations, session notes, stored memories, and the threshold are on the card only; without a session there is no card, and these rows show. With compaction off the card shows no threshold, so its row stays.
- Current context usage, token-component breakdown, compartment/memory/note/queued-operation counts, and current Historian/Dreamer/transform state from the compatible Magic Context `sidebar-snapshot` and `status-detail` RPC methods.
- Stored memories are the active memories of the session's project, from `session_projects`. Without a session or a known project identity the count is unavailable, never the total of all projects.
- The **Context** row shows the percentage, the tokens, and the limit that the percentage was measured against. Magic Context saves the three together with each answer. The limit that it sends live is looked up again on each read: until it knows the model, as after a restart and before the first answer, it is Magic Context's default of 200,000, and can differ from the one of the percentage. The panel shows the live limit, or else the saved one, only when the percentage is what the tokens are of it; otherwise the row has no limit. The context card shows no limit.
- Saved context usage and durable counts from the Magic Context database when live RPC is unavailable. Counts are session-scoped when the supported schema has a `session_id` column and a session is selected; otherwise a count may cover the table. Soft-deleted rows are excluded when the schema has `deleted_at`. Session notes count only notes of the session with type `session` and status `active`, as Magic Context does; without a session or those columns the count is unavailable.
- Saved values when live RPC is unavailable: system-prompt, conversation, and tool-call tokens, the running-history flag, and the cache TTL from `session_meta`, and the last Dreamer run of the session's project from `task_schedule_state`. Each one is marked as saved. The token values carry the time of the session's last response; without a recorded response they are unavailable, not zero. The conversation value includes the history and memory text that Magic Context adds, and its label says so. The service never reads the cached history or memory blocks. Tool definitions, the threshold, and live progress are not estimated.
- Latest input-token and cache-read/cache-write metadata from the active OpenCode session's database row.
- Assistant rows come from `message` (OpenCode 1, role in the row data) or `session_message` (OpenCode 2, role in the `type` column). A store that OpenCode 2 migrated from OpenCode 1 has both tables; each session is read from the table that holds its newest assistant row.
- A cause is shown under one of the panel's labels: `pressure_refold` and `fit_retry` as threshold; `ttl_idle` and `ttl_expiry` as cache; `host_compaction` as compaction; the other known materialize reasons, such as `first_render` and `system_hash`, as materialized; emergency passes as emergency. A reason this version does not know is shown as another decision.
- Saved usage and transform-decision causes come from rows of OpenCode 1 (harness `opencode`) and OpenCode 2 (harness `opencode2`).
- The reply text and the stored results of the `/ctx-*` commands. See [Command results](command-results.md).
- Active session title, or an explicit no-session state. Cache samples are not queried across every session when no session is selected.

The panel never reads or displays memory contents. When an RPC method or response field is unavailable, the corresponding value stays unavailable or falls back to durable database data; the extension does not estimate live values. RPC state and each source's availability, capabilities, observation time, and freshness are visible in the panel. When Magic Context answers an RPC read with 401, the bearer-authentication capability is shown as unavailable.

The text of the panel follows the text size of OpenChamber in the same way as the [context card](work-status-card.md#text-size). The full page of the extension does not; it has fixed sizes.

## On another machine

For a chat of another machine, OpenChamber shows that machine's extensions, not this computer's. Read from the source of OpenChamber 2.11.1, not tried with two machines:

- The panel is that machine's installation of the extension, so it has the card only when the installation there is 1.6.0 or later. Its service runs on that machine and reads that machine's databases. The panel title names the machine.
- There is no Work Status section: OpenChamber makes those only from this computer's extensions. The newest reply, the section height rules, and **Open details** are therefore not available. The panel shows all replies.
- The panel works behind a bridge that gives it the context, the session, the folder, and its own service. It asks for nothing else.
- The full-screen page of the extension is not offered for the chat.
- OpenChamber unloads the panel while it is off screen. It starts again when it comes back, with the folds and the older replies closed, on the Sidebar tab, at the top.

## Refresh and failure behavior

Snapshots refresh on first load, on manual refresh, after session/project changes, and every 15 seconds while the panel is visible. Polling pauses while the document is hidden. It also pauses while the panel is not drawn: OpenChamber keeps a closed side panel, a slid-away drawer and another tab's frame mounted, and their document stays visible. The panel asks for an animation frame before each periodic read, which the browser gives only to a drawn frame, so the read waits and runs as soon as the panel shows again. A browser that never gives one keeps reading. Event deltas use a separate cursor endpoint and are polled every 3 seconds only while the Diagnostics tab is open.

Each provider reports ready, partial, missing, unsupported, error, or not-yet-observed state plus freshness and supported capabilities. Missing, failed, or changed response shapes never masquerade as authoritative empty data. The Magic Context database is partial only when it lacks a table or column that the counts need. A count without a session or a known project is unavailable and does not make the database partial. The panel retains last-good values when reads fail and labels reused values stale until a later refresh succeeds. On the Sidebar tab and in Work Status the label comes after a second failed read: the first failed or partial read reads once more after 2 seconds, and only that once until a read succeeds. A read that has not answered within the normal interval, the 2 seconds and 3 seconds for the answer counts as failed for the label. The Diagnostics tab shows the state of each source at once, and a session's first failed read is shown at once. A source is marked stale only when a shown value comes from an earlier read; a part that did not answer, such as `status-detail`, does not mark values that are current.

## Data and privacy

The service reads the Magic Context and OpenCode SQLite databases read-only. When a database is busy, a read waits up to 200 ms before it reports the database as unavailable. It returns counts and token metadata only. The live RPC credential remains service-side, RPC calls are restricted to two hard-coded read-only methods, and the panel cannot supply database paths or arbitrary RPC destinations. It does not return conversation text, memory contents, RPC free-form strings, or raw log lines. The one exception is the reply text of the `/ctx-*` commands: the panel and Work Status show what Magic Context wrote for the user, with credentials hidden, as [command results](command-results.md) describes. See the [README](../../README.md) for default paths and explicit non-default path configuration.

The service runs on the OpenChamber server host. The SDK's current project directory and session ID are validated and used only to scope project RPC discovery and session data; the service resolves the directory's real path (symlinks followed), because Magic Context names its RPC discovery folder after it, and does not read the project's files. It also reads the folder named after the spelling as given, which Magic Context 0.44.4 and earlier used. With a remote OpenChamber server, data belongs to that server's user and machine, not the browser device.

The RPC, database schemas, and field names are private Magic Context interfaces. Compatibility is probed and validated but cannot be guaranteed across Magic Context updates. The installed guest remains independent of the OpenChamber monorepo and uses only the published SDK.
