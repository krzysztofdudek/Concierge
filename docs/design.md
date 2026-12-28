# Concierge: the design

A signed-in browser as a window on the world: an agent does things on pages that have no API, and learns them on demand. It works alone, on one computer, for one person. What has no code yet is marked `(not built yet)`.

**It does not** bring ready scripts for any service, get round the protection of a page, or decide what happens to the material.

## A day with it

```
$ concierge profiles add home
profile "home" is made
$ concierge sign-in home https://quotes.toscrape.com/login
the window of "home" is open: sign in there, then close it
the window is closed
$ concierge requests home https://quotes.toscrape.com/scroll
GET 200 application/json https://quotes.toscrape.com/api/quotes?page=1
    {"has_next":true,"page":1,"quotes":[...
$ concierge run home quotes
page 1: 10 quotes
...
```

The person signs in once. The agent looks for what the page itself asks its server for, writes a script from it, and from then on only runs the script.

## Profiles and sign-in

- One profile for each area of work. A profile is made with `profiles add` and never by a typing mistake: an unknown name ends with 2 and says how to make it.
- **Without a name** a command takes the profile called like the area of work of the folder it runs in. The cards of the areas lie in `~/.oma/areas/`, else in `~/.config/areas/`, one JSON file each, as House Rules writes them: `name`, and under `recognise` the `repositories` and `folders` that belong to the area. The repository around the folder decides first, by the address of its `origin`; then the folder, where the longer pattern wins. The name of the area in small letters, with dashes for spaces, is the name of the profile.

  ```
  $ concierge look https://quotes.toscrape.com
  profile: garden (the area of this folder)
  ...
  ```

  The line goes where the progress goes, and `result.json` names the profile. This holds for `sign-in`, `check`, `look`, `requests`, `run`, `scripts`, `turns` and `close`; `forget` always wants the name. When there is no card, none that fits, or two that fit alike, the command ends with 2 and lists the profiles; when the area has no profile yet, it says how to make it. Only `scripts`, where no card fits or two fit alike, lists the general folder and does not fail: a person without areas has one folder. A name on the command line always wins, and nothing is refused because of an area.
- `sign-in` opens an ordinary window with a tab for each address, and ends when the person closes the window. Meanwhile other commands work in the same window, each in its own tab. Nobody but the person types a password.
- Cookies, tokens and sign-in links stay in the profile. No command prints or saves them. The folder that holds them is marked for backup programs to leave out: with `CACHEDIR.TAG`, and on a Mac also for Time Machine.
- `forget <profile>` deletes a profile. Without `--yes` it deletes nothing and says what goes:

  ```
  $ concierge forget home
  this deletes the profile "home" with all its sign-ins. They cannot come back: you would sign in again.
  Learned scripts and results stay. To do it: concierge forget home --yes
  ```

  It ends with 1 then, so that a program does not take it for done. With `--yes` it waits for its turn and for scripts with tabs open, ends the browser, and deletes the profile, its queue and its line in `config.json`. A name that is not there ends with 2. A `forget` that was cut short leaves no profile behind that works, and the next one finishes it; so does `profiles add` of that name, before it makes the profile anew, and it makes none when it cannot. A profile that is a link loses the link, what it points to stays, and the command says so.

## The browser

- It is a process of its own that outlives every command. Commands attach to it, open their own tabs and close only those. No command owns it, so none closes it on another.
- It runs in the background. It has a window during `sign-in`, or always when the profile says `"window": true`.
- Only `close` ends it, or a `sign-in` that needs a window where there is none, or the next command after the person closed the window. Each waits until no script has a tab open.
- Sign-ins that a browser drops when it ends are kept, because it goes on with its last session. The tabs of that session are closed at the start.
- It starts like an ordinary Chromium, so that sign-ins work as they do in a window of your own.
- It takes the language and the time zone of the computer. `"language"` in `config.json` gives it another language from its next start.
- On Linux too the browser stays after its last window is closed, and keeps the sign-ins it would drop with its last tab.
- Where Chromium cannot start for lack of a system library or of a sandbox, the message says what mends it. The sandbox is never switched off.
- It is a copy of Chromium of Concierge's own, fetched once, apart from every other browser on the computer.

## Turns

- One command at a time has the browser of a profile. The oldest goes first. Two profiles do not wait for each other.
- A command that waits says for whom: `waits for the browser: run quotes (process 4711) since 14:05:10 has it`. After an hour, or `--wait <minutes>`, it ends with 75.
- A script calls `step()` between its steps; there a waiting command goes in between, and the script goes on where it was.
- A command that died leaves nothing behind that holds up the next one, and the next one closes the tabs it left.

## Looking at a page

`look <profile> <url>` prints and saves the text of the page exactly as a person sees it, frames in the page included, with nothing hidden or changed.

- `--picture` saves a picture of the whole page, `--html` its HTML. In the HTML the values of hidden fields and the inside of scripts are left out, because tokens stand there and nobody sees them.
- A picture may take three minutes. One that does not come is named under `missing`, the text is kept, and the command ends with 1.
- `--files` saves the files that the page links to: links marked as a download, or with a common ending of a file, each under its name, with a GET from the signed-in browser. A file that does not come is named under `missing` with the reason.
- `--click <text>` clicks what shows that text first; it may be given several times. A click that would send anything but GET or HEAD is held back: the request does not leave, and the command ends with 1 and names it. `--reads <text>` lets those through whose address holds that text: with it the agent says that they only read.
- `check` says of each address whether it opens signed in. An address that leads to a sign-in page, or a page that shows a field for a password, is not.
- A `look` that failed also leaves `result.json`, with what is missing.

## Finding the API of a page

`requests <profile> <url>` lists what the page asks its server for: the method, the address, the status, the type and the start of the answer. Of a request that is not a GET it shows the body too, and of each the names of its headers. Values of cookies and headers are never shown, and a secret in an address, a body or an answer is replaced by `REDACTED`.

Many pages ask only when somebody scrolls or clicks. So `requests` scrolls through the page, and takes `--click` and `--reads` as `look` does. A request that was held back is listed as `held back`, and the command goes on: this is how an agent sees what a button does without doing it.

## Learned scripts

The scripts lie in the folder that `scripts` in `config.json` names, best a private repository. A profile may have a folder of its own, `profiles.<name>.scripts`: then a command with that profile lists and runs the scripts of that folder only, and those of the general folder belong to the profiles without one. So the scripts for a client lie apart from the rest. A path given to `run` is taken as it is.

An agent saves a new script there without asking, and commits it with a plain message when the folder is a repository. Concierge itself does nothing with git.

A script is a folder: `script.mjs`, and `About.md` with what it does, which page, what it needs and what was learned about the page.

- `call(url, { like })` asks the page's API from inside the page. `like` copies the headers that the page itself sent, and only to the site it sent them to.
- `call(url, { method: 'POST', body, reads: true })` is for an API that reads by POST. With `reads` the author of the script says that nothing changes on the page.
- `save(name, data)` writes into the folder of results, `log(text)` tells how it goes.
- Every run leaves `result.json`: what was asked, what was got, and what is missing. A run that failed leaves it too.
- A run whose tab, window or browser is gone ends with 1 and leaves `result.json`, also when the script waits on something of its own.
- `scripts [<profile>]` lists the learned scripts of a profile, each with its page and what it does, from `About.md`, and says first which folder it read. So the next agent finds them before it learns a page anew.

## Reading, writing, refusals

- **It reads.** `call`, `look` and `requests` send GET and HEAD, and anything else only when the agent says that it reads. What a page sends by itself while it loads or is scrolled goes out as in any browser. This guards against a mistake of an agent, not against somebody who wants to get round it: a script can click in its page, a click there is not held back, and its author answers for it.
- **A write** goes through a word of its own, `write`, which names exactly the thing, needs the person's yes to exactly that, works once, and saves what was there before. `(not built yet)`
- **A refusal ends the run.** After 401, 403 or a captcha, on the page itself, after a click or in a `call`, there is no second try. The message says what refused. Where the browser had no window, it says that the profile can keep one; when that is refused too, Concierge stops and says so. A 401 or 403 to a request that the page itself sends to its own site is named under `missing`, for many pages live with one. A 429 there ends the run.
- **It goes gently, so that no account gets blocked.** This is built in, and no script has to think of it. The pace holds within one command.
  - `call` and the files of `look` ask one site one thing at a time, with half a second between an answer and the next question. `call(url, { pause: 2000 })` makes it longer. Nothing makes it shorter than 0.3 seconds.
  - At "too many" (429) or "not now" (503) a `call`, and a file of `look`, waits as long as the answer says in `Retry-After`, or 30 seconds (the longest, where the header came more than once), says so in a line, and asks again, three times at most. An answer that asks for more than five minutes ends the run at once and says for how long, because coming back sooner would make it worse. After the third time the page has refused.
  - A script sends 500 requests by `call` at most in one `run`, unless `--most <n>` says otherwise; what the page asks by itself is not counted. The one after ends the run, and `missing` says so. What was saved stays.
  - `result.json` says how many requests the script sent, to which site, and how often it had to wait.

## What a command ends with

0 done · 1 failed · 2 wrong command · 3 signed out · 4 the page refused · 75 the browser is busy · 130 and 143 stopped from outside, with its tabs closed. An error is one sentence that says what to do; of what the browser or a script says, only the first line is shown.

`status` says whether Concierge works. It asks no page, starts nothing and changes nothing.

```
$ concierge status
concierge 0.1.0 works: 2 profiles, home (its browser runs), work
$ concierge status
concierge 0.1.0 waits for you: there is no profile yet. "concierge profiles add <name>", then "concierge sign-in <name> <address>"
```

A profile counts as signed in once a `sign-in` has ended there; one made before this mark counts as signed in. It ends with 0 when it works, with 3 when it waits for the person (no profile, or none in which anybody signed in yet), and with 1 when something is broken: settings that cannot be read, a browser that does not answer, a folder that cannot be written. Then one sentence says what, and what mends it: `concierge 0.1.0 is broken: …`. A profile that a cut `forget` left half deleted is broken too, for its sign-ins are still on the computer. Every line of `status` begins with the version, for a report of a fault. A Chromium that is not here yet is not broken: the line adds that the first command fetches it. Whether a site still knows the person, only `check` can say.

## How an agent learns of it

This repository is also a plugin for Claude Code, Codex, GitHub Copilot, Cursor and Antigravity. It carries one skill, `concierge`, and one line at the start of a session. Both say nothing on a computer where the command `concierge` is not found: the line is not printed, and the skill's first words send the agent away.

The line: `A signed-in browser stands here: concierge. For a page without an API, or one behind a sign-in, open the skill concierge.`

The skill says, in this order: when to use it, look among the learned scripts first, then find the API of the page, then write the script with its `About.md`, and clicking last; that only the person signs in, and how to ask them; that a refusal ends it, and that Concierge keeps the pace by itself; that what was learned about a page goes into `About.md` in the same session, a trap and a broken way included, so that nobody learns it twice, and a line that proved wrong is replaced; that a write needs the person's yes to exactly that; what the exit codes mean; and how to report a fault of Concierge.

## Later, one line each
- A site that refused is remembered, so that no other command asks it again at once. `(not built yet)`
- A script runs on a schedule; when it fails, one agent looks for the cause and no second one starts. `(not built yet)`
- An agent on another computer asks for something and gets the result with what is missing. `(not built yet)`
