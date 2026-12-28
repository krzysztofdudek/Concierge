# Changelog

## 0.2.1 (2026-12-28)

### Changed

- Chromium, `ssh` and the commands that `serve` starts get only the environment variables they need: the usual ones of your account, your language and time zone, the proxy variables, and on Linux those of your desktop. `ssh` also gets `SSH_AUTH_SOCK`. If one of them needed another variable of yours, it no longer gets it.
- `status` on the computer with the browser says whether `concierge serve` runs and which of the computers in `config.json` are connected. It ends with 1 when `config.json` names computers and `serve` does not run.
- `status` on the other computer says since when the computer with the browser is not connected. If no connection is recorded there yet, it says what to put into `config.json` there.

### Fixed

- The browser no longer closes when the agent session in which it was started ends.

## 0.2.0 (2026-12-28)

### Added

- `ask` asks one address of a page's API from inside that page, prints the status and the answer, and saves it. So an agent sees what an API answers before it writes a script.
- `close --all` ends the browsers of all profiles and says each.
- Agents on another computer can use the browser of yours. There `config.json` says `"browser": "elsewhere"`; on the computer with the browser it names that computer under `"computers"` with the profiles it may use, and `concierge serve` connects to it over SSH. `look`, `requests`, `check`, `ask`, `run` and `scripts` then work there and write their results there. `concierge help` says what is refused from another computer.

### Changed

- Only `http://` and `https://` are addresses. A command with a `file:` address or any other ends with 2, and so does a page that leads to one.
- A command whose terminal closes now ends in order, as one that is stopped, and closes its tabs.
- `status` names the profiles in which nobody signed in yet, also when others work.
- `status` says when the last start of Chromium lacked a system library or a sandbox, and what mends it. It ends with 1 then.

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
