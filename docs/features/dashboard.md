# Dashboard pages

The extension has a full-screen page with read-only views of Magic Context data. It opens from **Magic Context** under the sidebar's extension pages, and on a phone from the sessions list's More menu. The page has no action that writes, and it adds no permission. The Sidebar, Diagnostics, and command-result views stay metadata-only and do not use anything described here.

## Views and refreshing

The page shows one view at a time and reads only that view. **Refresh** reads it again. All refreshing stops while the page is hidden, and the view is read again when the page is shown.

A line below the tabs says when the view was read. When a read fails, the page keeps the last good data, says that it is old, and names the reason. A missing database or table is shown as unavailable, never as an empty list.

A status line shows the Magic Context database size and its memory, compartment, fact, and note rows, in all projects.

All stored text is inserted as text, so markup in it stays visible and does nothing. Interface text follows the OpenChamber language.

## User directives

The view shows the global directives that Magic Context learned about the user (`user_memories`): full text, status, promotion time, source candidate IDs, and creation time, newest first, with an All / Active / Dismissed filter. Below them are the candidates (`user_memory_candidates`) with their session and compartment range.

## Data and limits

The service reads the configured Magic Context database read-only, with `PRAGMA query_only`. Each view has its own fixed route, and no route accepts a path.

| Read | Limit |
| --- | --- |
| Directives, candidates | newest 500 of each, and at most 5,000,000 characters of text. The counts stay exact, and the page says when the list is cut. |

## Credential redaction

The service removes credentials from every text before it sends it to the page: memory and directive text, session titles, configuration strings, and log messages. Search looks only at the redacted text.

`service/redaction.ts` ports the rules that Magic Context applies when it writes its log, and adds these:

- `Cookie` and `Set-Cookie` values
- PEM blocks, including a block that is cut off
- `curl -u user:password` and `--user`
- a token in the user part of a URL, every URL query value, and URL fragments
- assignments to names that end in `_PASS`, `_PASSWD`, `_PWD`, `_KEY`, `_TOKEN`, or `_SECRET`
- strings of 32 characters or more without a label that mix upper case, lower case, and digits. Magic Context and OpenCode IDs (`ses_`, `msg_`, `prt_`, `toolu_`, `call_`, `evt_`) and strings with three or more hyphens stay.

Redaction is a best effort. These still show:

- a short token without a label
- a token without a label that has no upper-case letter, such as a hexadecimal key
- a password written in a sentence
- a long key that `/` splits into parts shorter than 32 characters
- a token that starts with one of the ID prefixes above or has three or more hyphens
