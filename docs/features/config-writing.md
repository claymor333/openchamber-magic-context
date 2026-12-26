# Changing Magic Context config files

The extension has a module that can change `magic-context.jsonc` files safely. No route and no page control calls it yet, so the extension still changes no file.

## Permitted settings

`service/config-keys.ts` holds the fixed list. Every other key is refused. Each new value has the type and range of the Magic Context 0.49.167 schema. A new value or model name with `{env:` or `{file:` is refused, because Magic Context replaces these with a variable or a file of the host.

The list has two groups. **General** settings are switches, numbers, the per-model thresholds, the language, and the Dreamer schedules. **Model** settings are the models, fallback models, and variant or thinking level of the Historian and the Dreamer. A model value is `provider/model`, at most 200 characters, and no address.

A project file cannot change `language`, `smart_notes.enabled`, `protected_tokens`, `output_reserve`, `compaction.enabled`, the `sqlite` settings, or the Historian's models. Magic Context only raises, and never lowers, an execute threshold from a project file. The legacy switch `dreamer.enabled` can only be removed, together with a change of `dreamer.disable`.
