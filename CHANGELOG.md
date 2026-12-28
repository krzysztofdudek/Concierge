# Changelog

## 0.1.0 (2026-12-28)

First version.

### Added

- It runs on a Mac and on Linux. On Linux, Chromium needs system libraries first; the README gives the one command that brings them.
- You sign in once in an ordinary window with `sign-in`. Each profile keeps its own sign-ins, and `check` says which addresses open signed in.
- `"language"` in `config.json` gives the browser another language than the computer's.
- `look` gives the text of a page, with a picture, the HTML or the linked files if you ask.
- `requests` lists what a page asks its server for, so an agent can ask the same.
- `run` runs a script that an agent wrote for a page, and `scripts` lists those scripts.
- `call` and the files of `look` go gently, so that no account gets blocked: within one command one question at a time to a site, half a second apart. When a site says to wait, they wait and ask again. A script sends 500 requests by `call` at most in one `run`, unless `--most` says otherwise; what the page asks by itself is not counted.
- One command at a time has the browser of a profile. `turns` shows who has it and who waits, and `close` ends it.
- Without a profile's name, a command takes the profile of the area of work of the folder it runs in.
- A profile may have a scripts folder of its own, so that the scripts for one client lie apart.
- `status` says whether Concierge works, and what mends it when it does not. `forget` deletes a profile, after it has said what goes.
- A plugin for Claude Code, GitHub Copilot CLI, OpenAI Codex, Cursor and Google Antigravity. It brings the skill `concierge` and one line at the start of a session, on a computer that has the command `concierge`.
