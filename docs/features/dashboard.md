# Dashboard pages

The extension has a full-screen page with read-only views of Magic Context data. The Sidebar, Diagnostics, and command-result views stay metadata-only and do not use anything described here.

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
