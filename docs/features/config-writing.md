# Changing Magic Context config files

The extension has a module that can change `magic-context.jsonc` files safely. No route and no page control calls it yet, so the extension still changes no file.

## Permitted settings

`service/config-keys.ts` holds the fixed list. Every other key is refused. Each new value has the type and range of the Magic Context 0.49.167 schema. `historian_timeout_ms` also has a maximum of 2147483647, the longest time of a Node.js timer. A new value or model name with `{env:` or `{file:` is refused, because Magic Context replaces these with a variable or a file of the host.

The list has two groups. **General** settings are switches, numbers, the per-model thresholds, the language, and the Dreamer schedules. **Model** settings are the models, fallback models, and variant or thinking level of the Historian and the Dreamer. A model value is `provider/model`, at most 200 characters, no address, and no `-` at the start.

A project file cannot change `language`, `smart_notes.enabled`, `protected_tokens`, `output_reserve`, `compaction.enabled`, the `sqlite` settings, or the Historian's models. Magic Context only raises, and never lowers, an execute threshold from a project file. The legacy switch `dreamer.enabled` can only be removed, together with a change of `dreamer.disable`.

## How a file is written

`service/config-writer.ts` has two functions. `configToken(target)` returns a token for the file as it is now. `writeConfig({ target, token, changes, backupDir })` changes it and returns a fixed code. Neither returns text of a file, a value, or a parser message.

A `target` is the user's file or one project folder. A change is `{ path, value }` or `{ path, remove: true }`. A path is a list of names, so a model name with dots is one part: `['cache_ttl', 'openai/gpt-5.5']`. One request has at most 100 changes. If one of them is refused, nothing is written.

The writer takes the file that Magic Context reads: `magic-context.jsonc`, else `magic-context.json`, else it creates `magic-context.jsonc`. It creates none while Magic Context still reads a legacy file from an older location, because a new file would hide all settings of that one. It follows a link of the user's file and writes the target. It refuses a link for a project file or its `.cortexkit` folder.

In order: the request is checked, the file is read, the token is compared, only the given values are changed, the result is parsed, a backup is made, a temporary file is written, the file is read again and compared, and the temporary file replaces it. Writes of one service run one at a time. A service that stops in the middle of a write can leave the temporary file, `.<file name>.<16 hex digits>.openchamber-tmp`, which can hold a key. The next write of that file deletes such files that are more than 5 minutes old, and nothing with a different name. The writer takes no lock against other programs, so a change that another program saves between the last comparison and the replacement is lost. The backup has the text from before the write.

Comments, order, spaces, line ends, and settings that are not changed keep their bytes. A comment next to a removed setting stays. Comments inside a value that is replaced, such as a list, go with it. A map of models is changed one entry at a time; it can be replaced by one value for all models. When a removal empties an object without a comment, the object is removed too. The `dreamer` object of the user's file stays, also when it is empty, because Magic Context runs the Dreamer only when this block exists. In a project file it is removed.

A user file ends readable by its owner only (0600). A project file keeps its mode, and a new one gets 0600. Backups are in the folder that the caller gives: folder 0700, files 0600, the last five of each config file. They are never in the project. The writer compares the real paths of the project and the folder, so a project that contains the data folder, such as a home directory, gets `backup_failed` for each change of an existing file. A backup holds the whole file, which can contain a key.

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
