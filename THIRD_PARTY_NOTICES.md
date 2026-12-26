# Third-party notices

## jsonc-parser 3.3.1

`service/config-patch.ts` uses the parser and scanner of `jsonc-parser` (https://github.com/microsoft/node-jsonc-parser), which the bundle includes. MIT License, Copyright (c) Microsoft, with the same license text as below.

## Magic Context dashboard v0.20.0 and v0.21.7

The Cache view of the dashboard page copies layout, styles, labels, icons, number and time formats, and cache rules from the Magic Context dashboard (`packages/dashboard`): `dashboard/view-cache.ts`, `dashboard/cache-format.ts`, `dashboard/cache-poll.ts`, `dashboard-cache-model.ts`, `service/dashboard-cache.ts`, `service/dashboard-tool-cache.ts`, `dashboard/copy-cache.ts`, and `dashboard/styles-cache.ts`. The project page copies layout, styles, labels, and formats of v0.21.7: `dashboard/project-page.ts`, `dashboard/styles-project.ts`, `dashboard/age.ts`, `dashboard/controller-session.ts`, the `dashboard/session-*.ts` files, the `*-sessions.ts` files, and the Memories tab's `dashboard/controller-memories.ts`, `dashboard/view-memories.ts`, `dashboard/memory-detail.ts`, `dashboard/memory-mural.ts`, `dashboard/styles-memories.ts`, and `dashboard/copy-memories.ts`; and the Dreamer tab (`dashboard/*-dreamer.ts`, `dashboard/dreamer-rules.ts`, with the task names, descriptions, and icons), and the Primers tab (`dashboard/*-primers.ts`).

The frame and the views of the dashboard page copy layout, styles, labels, and icons from the Magic Context dashboard (`packages/dashboard`): `dashboard/styles-shared.ts`, `dashboard/styles-frame.ts`, `dashboard/icons.ts`, `dashboard/filter-select.ts`, `dashboard/styles-config.ts`, `dashboard/styles-config-edit.ts`, the language list in `dashboard/languages.ts`, the schedule table in `dashboard/config-tasks.ts`, `dashboard/styles-logs.ts`, `dashboard/view-logs.ts`, `dashboard/view-workspaces.ts`, `dashboard/edit-workspaces.ts`, `dashboard/styles-workspaces.ts`, `dashboard/view-config.ts`, `dashboard/view-directives.ts`, `dashboard/entry-writes.ts`, `dashboard/view-badges.ts`, the order of the Config sections and settings in `dashboard/config-layout.ts`, and the setting names, descriptions, and help texts in `dashboard/config-fields.ts`. The line forms and component rules of the Logs view in `service/dashboard-logs.ts` follow its `log_parser.rs`. The statements that change directives and notes in `service/dashboard-writes-directives.ts` and `service/dashboard-writes-notes.ts` follow its `src-tauri/src/db.rs`. The statements and checks of `service/dashboard-writes-workspaces.ts` follow its `src-tauri/src/workspaces.rs`. The workspace menu of a project card in `dashboard/edit-projects.ts` follows its `ProjectCardMenu.tsx` and `workspace-menu-options.ts`, and the move in `service/dashboard-writes-workspaces.ts` their order of steps. `service/config-patch.ts` changes a config file as its `src/lib/jsonc.ts` does: only the value that differs, and a new property before the closing brace. It has the same MIT License and copyright notice as below.

The memory controls of the page, in `dashboard/memory-editing.ts`, copy layout and labels of v0.21.7. `service/dashboard-writes-memories.ts` follows the memory statements of its `src-tauri/src/db.rs`, and for a new text the plugin's `updateMemoryContent` (`packages/plugin/src`), under the same license.

The ranges of the permitted settings in `service/config-keys.ts` come from the Magic Context plugin's schema, and its check of a Dreamer schedule follows the plugin's cron parser (`packages/plugin/src`). The plugin has the same MIT License and copyright notice.

`service/dreamer-schedules.ts` holds the default Dreamer schedules of the plugin (`packages/plugin/src`) and its rules for a task without a schedule.

The controls that change settings copy behavior, labels, and confirmations of dashboard v0.21.7: `dashboard/dreamer-editing.ts` follows `DreamerPanel.tsx` and `DreamerProjectConfigPanel.tsx`.

`dashboard/config-editing.ts` follows the dashboard's `ConfigEditor.tsx`.

`dashboard/model-field.ts` and `dashboard/copy-models.ts` follow the model fields of `ConfigEditor.tsx` and `DreamerPanel.tsx`.

    MIT License
    
    Copyright (c) 2025 Ufuk Altinok
    
    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:
    
    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.
    
    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
