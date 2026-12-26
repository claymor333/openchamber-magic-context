# Changing Magic Context config files

The extension has a module that can change `magic-context.jsonc` files safely. The routes `/dashboard/write/config-save` and `/dashboard/write/config-revert` call it through the [gate of editing](editing.md#the-config-write), for the controls of the [Config view and the Dreamer tab](dashboard.md#config). The extension changes a file only while **Allow editing** is on.

## Permitted settings

`service/config-keys.ts` holds the fixed list. Every other key is refused. Each new value has the type and range of the Magic Context 0.49.167 schema. `historian_timeout_ms` also has a maximum of 2147483647, the longest time of a Node.js timer. A new value or model name with `{env:` or `{file:` is refused, because Magic Context replaces these with a variable or a file of the host. A model name, a list entry, or a map key with the mark of a hidden value, such as `<REDACTED:long-string>`, is refused too: the page can have such a mark in place of the stored text.

The list has two groups. **General** settings are switches, numbers, the per-model thresholds, the language, and the Dreamer schedules. **Model** settings are the models, fallback models, and variant or thinking level of the Historian and the Dreamer. A model value is `provider/model`, at most 200 characters, no address, and no `-` at the start.

A project file cannot change `language`, `smart_notes.enabled`, `protected_tokens`, `output_reserve`, `compaction.enabled`, the `sqlite` settings, or the Historian's models. Magic Context only raises, and never lowers, an execute threshold from a project file. The legacy switch `dreamer.enabled` can only be removed, together with a change of `dreamer.disable`.

## How a file is written

`service/config-writer.ts` has two functions. `configToken(target)` returns a token for the file as it is now. The token is keyed with the token that OpenChamber gives the service at each start, so a read on one thread of the service makes a token that the other thread accepts, and a restart makes old tokens invalid. `writeConfig({ target, token, changes, backupDir })` changes it and returns a fixed code. Neither returns text of a file, a value, or a parser message.

A `target` is the user's file or one project folder. A change is `{ path, value }` or `{ path, remove: true }`. A path is a list of names, so a model name with dots is one part: `['cache_ttl', 'openai/gpt-5.5']`. One request has at most 100 changes. If one of them is refused, nothing is written.

The writer takes the file that Magic Context reads: `magic-context.jsonc`, else `magic-context.json`, else it creates `magic-context.jsonc`. It creates none while Magic Context still reads a legacy file from an older location, because a new file would hide all settings of that one. It follows a link of the user's file and writes the target. It refuses a link for a project file or its `.cortexkit` folder.

In order: the request is checked, the file is read, the token is compared, only the given values are changed, the result is parsed, a backup is made, a temporary file is written, the file is read again and compared, and the temporary file replaces it. Writes of one service run one at a time. A service that stops in the middle of a write can leave the temporary file, `.<file name>.<16 hex digits>.openchamber-tmp`, which can hold a key. The next write of that file deletes such files that are more than 5 minutes old, and nothing with a different name. The writer takes no lock against other programs, so a change that another program saves between the last comparison and the replacement is lost. The backup has the text from before the write.

Comments, order, spaces, line ends, and settings that are not changed keep their bytes. A comment next to a removed setting stays. Comments inside a value that is replaced, such as a list, go with it. A map of models is changed one entry at a time; it can be replaced by one value for all models. When a removal empties an object without a comment, the object is removed too. The `dreamer` object of the user's file stays, also when it is empty, because Magic Context runs the Dreamer only when this block exists. In a project file it is removed, unless the caller asks to keep it: **Save** does so when neither the user's file nor a selected profile has a `dreamer` block, so that the project's Dreamer does not stop.

A user file ends readable by its owner only (0600). A project file keeps its mode, and a new one gets 0600. Backups are in the folder that the caller gives: folder 0700, files 0600, the last five of each config file. They are never in the project. The writer compares the real paths of the project and the folder, so a project that contains the data folder, such as a home directory, gets `backup_failed` for each change of an existing file. A backup holds the whole file, which can contain a key.

A new config file is put in place with a hard link, so that it never replaces a file that appeared meanwhile. On a file system without hard links the writer cannot create a new config file and returns `write_failed`; it can still change a file that exists.

A file over 256 KiB, before or after the change, is refused, as is one that is not UTF-8 or cannot be parsed, or that has a changed setting twice.

| Code | Meaning |
|---|---|
| `written`, `unchanged` | The file was replaced, or already said all of it. |
| `invalid_request` | The request has the wrong form, or the project folder does not exist. |
| `key_refused`, `value_refused` | A setting is not permitted, or a value is outside its type or range, or a map would lack its `default`. |
| `changed` | The file is not the one that the token was made from. |
| `unreadable`, `too_large`, `unparsable`, `duplicate_key`, `shape_mismatch` | The file cannot take the change. |
| `link_refused`, `legacy_config` | A link that is not followed, or a legacy file that is still in use. |
| `backup_failed`, `write_failed` | The backup or the file could not be written. |

## For the route and the page

The writer changes what it is told. These rules of Magic Context 0.49.167 mean that one small change can do more than it says. The **combined config** below is the user's file and the project's file, merged key by key as the plugin merges them. Old keys and defaults are applied after the merge.

| Fact | What the route does |
|---|---|
| The Dreamer runs when the combined config has a `dreamer` block and `dreamer.disable` is not `true` (`config/agent-disable.ts`). Thus the first `dreamer` key other than `disable: true`, also a model or `inject_docs`, turns it on with its default schedules. | When the combined config has no block, the page says before the confirmation that the change turns the Dreamer on. |
| A removal never turns the Dreamer off in the user's file, because the empty block stays. | The off switch writes `dreamer.disable: true`. |
| A selected `profile` with Dreamer models also makes the block. | Read `profile` and `profiles` before the route says that there is no block. |
| While the combined config has no `verify-broad` entry, Magic Context derives one from `verify` at each load when `dreamer.tasks` exists: weekly if `verify` has a schedule, else off (`config/migrate-dreamer-v2.ts`, `reconcileV2TasksObject`). This also holds for an empty `tasks` object. Without `dreamer.tasks`, it runs weekly. Thus turning `verify` off or on also changes `verify-broad`. | With each change under `dreamer.tasks`, when the combined config has no `verify-broad` entry and the change does not set one, also write `dreamer.tasks.verify-broad.schedule` with the value in effect before the change (`service/dreamer-schedules.ts`). A write of the user's file uses the user's file alone: a project that sets `verify` and no `verify-broad` then takes the user's `verify-broad`. |
| With an old Dreamer key (`schedule`, `user_memories`, `pin_key_files`, `task_timeout_minutes`, `max_runtime_minutes`), the first `dreamer.tasks` entry turns off `verify`, `curate`, and `verify-broad` where the record does not name them, and an old `user_memories` block replaces the schedule of `review-user-memories` (`migrateDreamerV2`). `tasks` as a list, and the task names `maintain-memory`, `consolidate`, `archive-stale`, and `improve`, are old forms too. | Refuse each change under a project's `dreamer.tasks` while the user file or that project file has an old form. Refuse such a change of the user file while it has an old form itself, or, while it has no `dreamer.tasks`, while a project file has an old key and no `dreamer.tasks` of its own: with the first task of the user file, the load then turns `verify`, `curate`, and `verify-broad` off in that project (checked with the loader of 0.49.167). Another project's old form changes nothing else there. `npx @cortexkit/magic-context doctor` converts the user's file; a project file is converted by hand. |
| A task entry without a `schedule` is off, not at its default. An entry with only a `promotion_threshold` is such an entry, and so is one that keeps only a comment after a removal. | Never remove a task schedule. "Back to default" writes the default schedule. Write a threshold, and its removal, together with the schedule that is in effect: without it, removing the last value of an entry would turn the task on again. |
| `dreamer.disable: false` has no effect while the merged files have `dreamer.enabled: false`, where the project's own `enabled` wins over the user's (`config/index.ts`, `config/agent-disable.ts`, `migrateLegacyEnabledForAgent`). | The page shows the Dreamer as off. When the file has `dreamer.enabled`, its removal goes together with `dreamer.disable`, so one **Save** is enough. When the user's file has `enabled: false`, a project's switch cannot be changed and the page names the user settings. |
| A token belongs to one file and its bytes. A token taken after the values were read would accept a change that came in between. | Call `configToken` before you read the values for the page, and send that token with the write. It does not cover the other file. |
