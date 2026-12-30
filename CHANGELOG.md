# Changelog

## 0.6.0 (2026-12-30)

### For the agent that updates
- **Why:** A computer in OrbStack is connected only with `there` in its entry from now on. A version before 0.6.0 does not know `there` and connects all the same (0.5.0 then lets that computer ask nothing), so the program comes first and the setting after it. A `concierge serve` that was started before the update runs the old code.
- **Do:** Update Concierge. Stop `concierge serve`. For a computer in OrbStack, or one that a connection would start, add `there` to its entry in `config.json`: a command with its arguments that ends with 0 while it runs and does not start it. Start `concierge serve` again.
- **Only when:** `config.json` on this computer names `computers`.
- **Restarts:** `concierge serve`. The browsers keep running and keep their sign-ins. A command that another computer had running through it ends and has to be asked again.
- **Check:** `concierge status` begins with `concierge 0.6.0` and names each computer as connected or off. In the first minute after the start it may still say `not connected`.

### Added

- `there`, in the entry of a computer in `config.json`, is a command that says whether that computer runs. `concierge serve` connects only after it ended with 0. While the computer is off, `status` says so and ends as it would without that computer. After a connection ends, it takes a minute or more until the computer is connected again.
- `"needs": "attic"` in a schedule: while the attic is off, the run is left out without a fault and without an alarm. It runs once when the attic is back. `schedules` says `waits: attic is off`.

### Changed

- A computer in OrbStack is not connected without `there`, because connecting would start it. `status` then ends with 1 and says what to add. The log of `serve` says it too.
- A computer whose entry holds a key that is not known is not connected until you mend the entry, unless it has a `there`. Before, it was connected and could ask nothing.

## 0.5.0 (2026-12-29)

### For the agent that updates
- **Why:** A `concierge serve` that was started before the update runs the old code. It does not hand `may` over, so what it starts ends with 2 while `config.json` holds a `may`.
- **Do:** Stop `concierge serve` and start it again.
- **Only when:** `concierge serve` was running on this computer during the update.
- **Restarts:** `concierge serve`. The browsers keep running and keep their sign-ins. A command that another computer had running through it ends and has to be asked again.
- **Check:** `concierge status` begins with `concierge 0.5.0`, and with computers in `config.json` says that `serve` runs.

### Added

- `may`, in the entry of a computer in `config.json`, says what that computer may ask: the sites that `look`, `requests`, `check` and `ask` open, and the scripts that `run` starts, each with the names of its arguments. Anything else ends with 2, and `status` there says what it may. A `may` that cannot be read lets that computer ask nothing. Without `may` it may ask what it could before. With `sites`, `look`, `requests` and `ask` leave out what a frame of another site shows and say that it is missing. When a click leads a frame to another site, the command ends with 2. The computer with the browser needs 0.5.0 for it, the other one needs no update.

### Changed

- While `config.json` on the computer with the browser cannot be read, nothing that another computer asks is done.
- A key other than `ssh`, `command`, `profiles` and `may` in the entry of a computer lets that computer ask nothing until you remove it. The log of `serve` and `status` name the key.

### Fixed

- A window that stayed open after the window that opened it had closed could ask addresses of your computer or of your private network during a command from another computer.
- `check` from another computer always ended with 2.
- While a command from another computer ran, a tab of your own did not load an address of your computer or of your private network.

## 0.4.2 (2026-12-29)

### For the agent that updates
- **Why:** A browser and a `concierge serve` that were started before the update run the old code, and the two icons stay in the menu bar until the browser starts anew.
- **Do:** Run `concierge close --all`. Stop `concierge serve` and start it again.
- **Only when:** A browser of Concierge or `concierge serve` was running on this computer during the update.
- **Restarts:** The browsers and `concierge serve`. The browsers keep their sign-ins. A command that was running through either ends and has to be asked again.
- **Check:** `concierge status` begins with `concierge 0.4.2`, and with computers in `config.json` says that `serve` runs.

### Fixed

- On a Mac, each browser of Concierge put two icons into the menu bar, also without a window.

## 0.4.1 (2026-12-28)

### For the agent that updates
- **Why:** A `concierge serve` that was started before the update runs the old code.
- **Do:** Stop `concierge serve` and start it again.
- **Only when:** `concierge serve` was running on this computer during the update.
- **Restarts:** `concierge serve`. The browsers keep running and keep their sign-ins. A command that another computer had running through it ends and has to be asked again.
- **Check:** `concierge status` begins with `concierge 0.4.1`, and with computers in `config.json` says that `serve` runs.

### Changed

- When a command of a `"quiet": true` profile fails, it says what kind of failure it was, with the status and the site where there is one, and names a file that holds the whole reason with its address. The files lie under `data/local/why/<profile>/` on the computer with the browser. The last twenty stay, and `forget` deletes them. The alarm of a schedule carries the same.
- `call(url, { take: [401], to })` gives back a 401 from a second host that `to` names, and the run goes on. A 401 from any other host still ends the run.

### Fixed

- A failure that went to another computer could name folders of the computer with the browser. It now says `a path on <name>` in their place.

## 0.4.0 (2026-12-28)

### For the agent that updates
- **Why:** A `concierge serve` that was started before the update runs the old code.
- **Do:** Stop `concierge serve` and start it again.
- **Only when:** `concierge serve` was running on this computer during the update.
- **Restarts:** `concierge serve`. The browsers keep running and keep their sign-ins. A command that another computer had running through it ends and has to be asked again.
- **Check:** `concierge status` begins with `concierge 0.4.0`, and with computers in `config.json` says that `serve` runs.

### Added

- `call(url, { as: 'bytes' })` gives an answer as bytes, for a picture or a file.
- `call(url, { take: [403, 404] })` gives such an answer back to the script, and the run goes on. The third 403 in a row still ends it.
- `call(url, { like, to: 'https://files.example' })` sends the copied headers to one other site too, or with `https://*.files.example` to its subdomains.
- A profile with `"quiet": true` in `config.json` writes and says no address, no value of an argument and no title of a page.

### Changed

- The page of `call(url, { like, page })` is opened in a tab of its own and left the moment its request is heard, before it has loaded. So it has less time to mark something as read. The script's `page` does not show it.
- `call` with `like` checks every step of a redirect before the copied headers go along. A step to a site that neither sent them nor is in `to`, or down to `http`, goes without them. While it asks, a service worker of the site is passed by.

## 0.3.0 (2026-12-28)

### For the agent that updates
- **Why:** A `concierge serve` that was started before the update runs the old code and starts no schedule.
- **Do:** Stop `concierge serve` and start it again.
- **Only when:** `concierge serve` was running on this computer during the update.
- **Restarts:** `concierge serve`. The browsers keep running and keep their sign-ins. A command that another computer had running through it ends and has to be asked again.
- **Check:** With a schedule in `config.json`, `concierge schedules` shows a time after `last:` once that schedule's time has come. With computers in `config.json`, `concierge status` says that `serve` runs.

### Added

- `write` changes something on a page, in two steps. The first prints what would change and changes nothing. `write --yes <folder>` then does exactly that, once, and only when the page still says the same. A script that can write has `write.mjs` beside `script.mjs`, and `scripts` marks it "(changes the page)". `write` works only on the computer with the browser.
- `concierge serve` runs learned scripts at the times that `config.json` names under `"schedules"`, also when it serves no other computer. When one fails, the command under `"alarm"` gets one alarm for that fault, and none for the runs that fail after it. A run that works ends the fault. After a sign-out or a refusal the schedule rests until `schedules resume` or a sign-in.
- `schedules` lists them, and `schedules resume <profile>` lets those go on that rest after a sign-out or a refusal.
- A script can remember things from its last run in `memory`.
- With `call(url, { like, page })` a script keeps the headers of that page on your computer and asks without opening the page again. It opens the page again after a 401, after a refusal and after a sign-in.
- A script can send a body of bytes, such as a file.

### Changed

- `status` ends with 1 while a schedule has an open fault.
- `status` gives every profile its own words, as in `2 profiles: opal (signed in once, its browser runs); home (nobody signed in yet)`. A program that reads the old line has to read the new one.
- Two runs of one script in one profile now go one after the other, also when the script calls `step()`.

### Fixed

- A window that a page opened just before Concierge closed the tab no longer stays open.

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
