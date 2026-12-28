# Context card

A card for the open session shows how the context is filled. It is at the start of two views:

- the **Magic Context** section of Work Status, without opening the panel. The newest [command reply](command-results.md#reply-text), the stored command results, and **Open details** follow it.
- the **Sidebar** tab of the panel, above **Command replies** and the detailed rows. See [Sidebar](sidebar.md).

Both views make the card with the same code from the same data, so they show the same values for the same snapshot. Each view reads at its own times, so for a few seconds one can show a newer value than the other.

## What it shows

- **Context**: a bar in five parts with a mark at the compacting point, and the used percentage and tokens. The percentage is Magic Context's: it is measured against the context limit that Magic Context reports, which can be smaller than the model's window. It can therefore differ from the percentage of OpenChamber's own Session card.
- **Legend**: the tokens of System, History (sections and session facts), Memories, Conversation, and Tools (calls and definitions). **Other** is the rest of the total that no part covers, for example the user directives. It is not shown when nothing is left.
- **Cache**: the share of the prompt that was read from the cache in the newest response of the session: cache read ÷ (input + cache read + cache write). It is the definition of **Prompt cache** on OpenChamber's Session card.
- **Compacts at**: the execute threshold that Magic Context reports, or "Compaction off".
- **History**: the sections of the session and the queued operations.
- **Dreamer**: "Running", or the age of the last run of the session's project.
- Memories of the project, notes of the session, and whether the Historian runs.

The bar has a text for screen readers with every part.

## Live, saved, and old values

With live RPC the card shows every part. Without it, for example when OpenCode runs under Node, the card says **Saved values** with the time of the last response and shows only what the databases hold:

- History and Memories are unavailable.
- The conversation value includes the history and memory text, and its label says so.
- Tools are the tool calls only. Tool definitions fall into **Other**.
- The compacting point is unavailable and has no mark.

A value that is unknown shows "—". Before the first response the card says "No response yet". When the parts add up to more than the total, the bar shows the total only.

A failed read keeps the last good values of the session, and the card says that they are old. A read of another session or directory is never shown.

## Data and refresh

The card adds no source and no permission. It reads the service's `/snapshot` route, the same as the panel: the `sidebar-snapshot` and `status-detail` RPC methods, the Magic Context database, and the token counts of the OpenCode database. See [Sidebar](sidebar.md). The route answers with counts and metadata only.

Work Status reads when the session or directory changes and then every 10 seconds, while the section is expanded, Work Status is open, and the document is visible. OpenChamber removes the frame of a collapsed section, so a collapsed section reads nothing. The panel adds no read for the card: it draws it from the snapshot that it reads every 15 seconds. The panel replaces only the lines of the card that changed, so that a text selected in another line stays; the Dreamer age is one that changes each minute.

The height of the section follows the content. OpenChamber limits a section to 480 px and scrolls the rest, which can happen on a narrow phone with long translations and a notice.

The texts follow the app language in the 12 panel languages.
