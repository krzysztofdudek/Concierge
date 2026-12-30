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
- It outlives the session of the agent that started it too. An agent program ends, also long after a command, what it saw running below itself. So Chromium is nobody's child from its first moment. The environment of an agent holds tokens, which do not belong into a browser. So Chromium gets an environment of its own: `HOME`, `USER`, `LOGNAME`, `PATH`, `SHELL`, `TMPDIR`, `TZ`, `LANG`, the `LC_` names of a locale and the proxy variables; on Linux also `DISPLAY`, `WAYLAND_DISPLAY`, `XAUTHORITY`, `XDG_*`, `DBUS_SESSION_BUS_ADDRESS`, `XMODIFIERS`, `GTK_IM_MODULE`, `QT_IM_MODULE`, `PULSE_SERVER`, `FONTCONFIG_*` and `LD_LIBRARY_PATH`. Chromium also gets `LANGUAGE` on Linux where `config.json` gives a language, and what the shell that starts it sets itself, such as `PWD` and `SHLVL`. Nothing else of the person's, whatever its name. The same holds for a command that `serve` starts, which also gets `CONCIERGE_HOME` and `CONCIERGE_BROWSERS`, and for `ssh`, which also gets `SSH_AUTH_SOCK`.
- It runs in the background. It has a window during `sign-in`, or always when the profile says `"window": true`.
- `close --all` ends the browsers of all profiles, one after the other in the turn of each, and says each. A profile that stays busy past `--wait` ends it with 75, after the others are done.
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
- A script calls `step()` between its steps; there a waiting command goes in between, and the script goes on where it was. Another run of the same script in the same profile does not: it waits until this one has ended.
- A command that died leaves nothing behind that holds up the next one, and the next one closes the tabs it left.

## Looking at a page

Every address begins with `http://` or `https://`. A file of the computer is no page, and an address like `file:` ends with 2, also inside a script's `call`.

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

`ask [<profile>] <page> <address>` asks one address of the page's API, once, from inside that page. It opens the page and scrolls through it, and takes `--click` and `--reads` as `requests` does, so that the page sends what it sends. Then it sends one GET as `call` does, with the same pace and the same refusals. `--like <text>` copies the headers of a request that the page sent; without it the cookies go along when the address belongs to the same site as the page. It prints the status and the answer, and saves the answer as `answer.json` or `answer.txt`. It takes text and JSON only, and a secret in them is replaced as in `requests`. So an agent sees what an API answers before it writes a script.

## Learned scripts

The scripts lie in the folder that `scripts` in `config.json` names, best a private repository. A profile may have a folder of its own, `profiles.<name>.scripts`: then a command with that profile lists and runs the scripts of that folder only, and those of the general folder belong to the profiles without one. So the scripts for a client lie apart from the rest. A path given to `run` is taken as it is.

An agent saves a new script there without asking, and commits it with a plain message when the folder is a repository. Concierge itself does nothing with git.

A script is a folder: `script.mjs`, and `About.md` with what it does, which page, what it needs and what was learned about the page.

- `call(url)` asks the page's API from inside the page. `like` copies the headers that the page itself sent, and only to the site it sent them to.
- `call(url, { as: 'bytes' })` gives the answer as bytes, for a picture or a file, with the same pace, refusals and limits as any other.
- `call(url, { take: [403] })` gives that answer back to the script and the run goes on, for a page where one thing among many is closed to the person. It is for 403 and 404 alone: a 401, a 429 or a captcha is about the whole site. Only from a second host that `to` names may a 401 be taken too, for such a host may know the sign-in of the page for some of its files and not for others. A host that `page` itself was led on to is the page's own and not a second one. The third 403 of a run in a row ends it all the same.
- `call(url, { like, to: 'https://files.example' })` sends the copied headers to that one other site too, which the script names itself, because some pages keep their pictures and files on a host of their own. With a star in front of the host, `https://*.files.example`, it names the subdomains of that host; a star alone, or before an ending such as `*.com` or `*.co.uk`, is refused. Write `to` as fixed words, never take it from what a page or a message says. It is `https`, unless the page itself is `http`. Without `to` the headers go only where the page sent them. An address of any other site gets none. A redirect is looked at before each of its steps: a step to any other site, or down to `http`, goes without them, with the cookies the browser has for it, and takes no body along. The page sends the question itself, so the site sees the `Origin`, the `Referer` and the connection of a real page. For that one question a service worker of the site is passed by, because what it sends cannot be looked at. Where there is no page to ask from, the browser sends the question itself, with the `Origin`, `Referer` and `Accept-Language` that the page sent with the request it copied: that is so for headers kept from an earlier `page`, and for a host in `to` that does not let a page ask it.
- `call(url, { method: 'POST', body, reads: true })` is for an API that reads by POST. With `reads` the author of the script says that nothing changes on the page.
- `save(name, data)` writes into the folder of results, `log(text)` tells how it goes.
- Every run leaves `result.json`: what was asked, what was got, and what is missing. A run that failed leaves it too.
- A profile may say `"quiet": true` in `config.json`. Then `result.json`, the lines on the screen and what `serve` writes name no address, no value of an argument and no title of a page: only the script, the sites, how many requests, and the ends. For a profile whose addresses already tell too much. What a script saves or logs is its own, and what the person's own command prints as its answer stays. A run that failed says what kind of end it was, with the status and the site. The whole reason, with its address, stands in one file on this computer, `data/local/why/<profile>/`, which the line names; the last twenty stay, and `forget` takes them away.
- A run whose tab, window or browser is gone ends with 1 and leaves `result.json`, also when the script waits on something of its own.
- `scripts [<profile>]` lists the learned scripts of a profile, each with its page and what it does, from `About.md`, and says first which folder it read. So the next agent finds them before it learns a page anew.

## Reading, writing, refusals

- **It reads.** `call`, `look` and `requests` send GET and HEAD, and anything else only when the agent says that it reads. What a page sends by itself while it loads or is scrolled goes out as in any browser. This guards against a mistake of an agent, not against somebody who wants to get round it: a script can click in its page, a click there is not held back, and its author answers for it.
- **A write** goes through `write`, in two steps, with a yes of the person between them. See "Changing something on a page".
- **A refusal ends the run.** After 401, 403 or a captcha, on the page itself, after a click or in a `call`, there is no second try. The message says what refused. Where the browser had no window, it says that the profile can keep one; when that is refused too, Concierge stops and says so. A 401 or 403 to a request that the page itself sends to its own site is named under `missing`, for many pages live with one. A 429 there ends the run.
- **It goes gently, so that no account gets blocked.** This is built in, and no script has to think of it. The pace holds within one command.
  - `call` and the files of `look` ask one site one thing at a time, with half a second between an answer and the next question. `call(url, { pause: 2000 })` makes it longer. Nothing makes it shorter than 0.3 seconds.
  - At "too many" (429) or "not now" (503) a `call`, and a file of `look`, waits as long as the answer says in `Retry-After`, or 30 seconds (the longest, where the header came more than once), says so in a line, and asks again, three times at most. An answer that asks for more than five minutes ends the run at once and says for how long, because coming back sooner would make it worse. After the third time the page has refused.
  - A script sends 500 requests by `call` at most in one `run`, unless `--most <n>` says otherwise; what the page asks by itself is not counted. The one after ends the run, and `missing` says so. What was saved stays.
  - `result.json` says how many requests the script sent, to which site, and how often it had to wait.

## Changing something on a page

A message to send, a field to change, a file to put somewhere: `write` does it, and only on the computer with the browser.

```
$ concierge write garden rename-list --list 12 --name "Spring"
this would change the page:
  the list "Tools" (12) gets the name "Spring"
before:  /home/you/.oma/concierge/data/results/2027-05-12 10.15.02 rename-list/before.json
Nothing is changed. After the person's yes to exactly this: concierge write --yes "/home/you/.../2027-05-12 10.15.02 rename-list"
$ concierge write --yes "/home/you/.../2027-05-12 10.15.02 rename-list"
changed: the list "Tools" (12) has the name "Spring"
```

- A script that writes says so: beside `script.mjs` lies `write.mjs`, and it exports two functions. `plan` only reads. It gives back `what`, the sentences that the person says yes to, and `before`, what stands there now. `change` does it, and gives back what it did. `run` knows nothing of `write.mjs`, and `scripts` marks such a script with "changes the page".
- The first step runs `plan`, held to reading like `run`. It saves `what`, `before` and the arguments, and ends with 1, because nothing is done yet. `what` and `before` are printed, saved and compared exactly as they are, with nothing replaced by `REDACTED`: the person has to see the very words that go out.
- **The yes is to exactly these sentences.** The agent shows them to the person, whole, in the way the person is asked where it works. Concierge does not ask the person and cannot know who typed `--yes`. This stops a mistake, not somebody who means harm. A file that goes out is named in `what` by Concierge itself, when `plan` gives it as `file(path)`: its name, its size and the beginning of its SHA-256. `change` gets the bytes of that very file, or nothing when it is another one by now.
- The second step runs `plan` once more with the same arguments. When `what` or `before` is not the same as then, it changes nothing, says what differs, and a new first step is needed.
- **It works once.** The plan is marked as used before `change` begins, and a used plan ends with 2, also when the page had changed or `change` failed: then nobody knows how much of it arrived, and `result.json` says so. It says so from before `change` begins, so a command that was killed leaves that behind. A second yes leaves the results of the first as they are. The plan holds the whole path of its script. A folder that holds a plan takes no second one: 2. `result.json` and `done.json` are written aside and renamed, so there is never half of one.
- `change` may send what it needs through `call(url, { method, body })`, where a body may be bytes, and through the page. The pace holds. After 429 or 503 it does not ask again: it cannot know whether the first one arrived. With `done(entry)` it writes down each thing as soon as it is done, so that after a failure in the middle `done.json` says what to look at or to take back. A `call` that changes and names a `page` always opens it, so that nothing is sent twice.
- `before.json` stays with the results. Concierge does not undo; whoever wants it back writes a plan that puts it back.
- From another computer `write` ends with 2.

## Scripts that run by themselves

`serve` also runs learned scripts at their times, on the computer with the browser. `config.json` names them:

```json
{ "schedules": { "new-tools": { "profile": "garden", "script": "new-tools", "args": { "days": 1 },
                                "every": "5m", "between": "Mon-Fri 06:00-18:00" } },
  "alarm": ["/home/you/bin/tell-an-agent"] }
```

- Each run is a `run` like any other: it waits for its turn, two minutes at most, keeps the pace, and leaves its results in `data/results/`. A run that saved nothing and found no fault leaves no folder. Two runs of one schedule never go at once. What was missed while the computer slept is run once, not once for each time. A last run that lies in the future, as after a clock that was set back, counts for nothing. In `args`, `false` leaves the argument out and `true` is the bare flag.
- Only `run` can be scheduled, never `write`. A click or a `reads: true` in such a script is its author's to answer for, as in any `run`.
- **One alarm for one fault.** When a run fails, `serve` starts the command under `alarm`, with the name of the schedule and a folder as its last two arguments. In the folder lie the results, if there are any, and what the run said. The alarm counts as sent when its command ends with 0; until then it is tried again with the next failure, and for a resting schedule at the times it would have run. After that no second one goes out while the fault lasts. A run that works ends the fault. What the alarm does is the person's: start an agent, show a notice. It lives on by itself, and `serve` never ends it.
- **What is a fault:** every end but 0 and 75, a run that something else ended, and one that lasts longer than an hour of the time the computer was awake. So is whatever keeps `serve` from starting a run or from writing down how it went: a full disk, a `result.json` that is not whole, a note of the schedules that cannot be written. It is a fault of that schedule alone, and `serve` and the other schedules go on. Where no folder could be made, the alarm's second argument is empty. A broken note counts as none: `serve` puts it aside and names it in its log. A script throws when a part that it must have did not come: `missing` alone is no fault. A busy browser (75) is none, unless twelve runs in a row found it busy.
- After 3 or 4, signed out or refused, every schedule of that profile that asked the same site rests, and it is one fault with one alarm. `concierge schedules resume <profile>` lets them go on and closes the fault, and so does a `sign-in` in that profile that ended. Asking a site again and again after a no is what gets an account blocked.
- **A schedule that needs another computer** says so with `"needs": "attic"`, a name out of `computers`. Before each run `serve` asks that computer's `there`. While it is not there, the run is left out: no fault, no alarm, and none that is open ends by it. When it is there again, the schedule runs once at its next moment, not once for each run that was left out. `schedules` says `waits: attic is off`. A schedule that names a computer which is not in `computers`, or one without `there`, is a fault of the settings. What was fetched meanwhile is the script's to keep: `memory` stands as the last good run left it.
- `schedules` lists them, each with its last run, the next one, and whether a fault is open or it rests. `status` ends with 1 while one is open.
- `serve` runs also when no other computer is named.

### What a script keeps between two runs

- `memory` holds what the script put there the last time, plain data, for each profile and script by itself: `memory.seen = [...]`. It is written when the script ends well, so after a failure the same things come again rather than get lost. It is read once the script has its turn, and two runs of one script in one profile never go at once. To hand things on, a script saves them; the other program takes them from the results and removes the folder. Nothing else removes a folder in which something was saved.
- `call(url, { like, page: '<address>' })` opens that page only when it must. The headers that the page sent are kept in `data/local/`, as safe as the sign-in itself, and the next run asks with them at once, without a page. When the site then says 401, the page is opened once for new headers, and only a second 401 ends the run. A 403 that the script takes, to headers kept from an earlier run, opens the page once for new ones too, and a second 403 is the answer. The kept headers of a profile go after any refusal and when a `sign-in` in it has ended. No answer that a script or `ask` gets carries `set-cookie`. `page` needs `like`. So a job every five minutes does not load a heavy page 144 times a day, or show the person as online. The page is left in the moment its request with the headers is heard, before it has settled: an open page may mark something as read. It is opened beside the script's own tab, so `page` in the script does not show it, and the question then goes without it, as in later runs. When it sends none within a minute, the run fails and says so.

## What a command ends with

0 done · 1 failed · 2 wrong command · 3 signed out · 4 the page refused · 75 the browser is busy · 130 and 143 stopped from outside, with its tabs closed. A hang-up, as when a terminal closes, counts as a request to end. An error is one sentence that says what to do; of what the browser or a script says, only the first line is shown.

`status` says whether Concierge works. It asks no page, starts nothing and changes nothing.

```
$ concierge status
concierge 0.4.1 works: 2 profiles: home (signed in once, its browser runs); work (signed in once)
$ concierge status
concierge 0.4.1 waits for you: there is no profile yet. "concierge profiles add <name>", then "concierge sign-in <name> <address>"
```

A profile counts as signed in once a `sign-in` has ended there; one made before this mark counts as signed in. It ends with 0 when it works, with 3 when it waits for the person (no profile, or none in which anybody signed in yet), and with 1 when something is broken: settings that cannot be read, a browser that does not answer, a folder that cannot be written. Then one sentence says what, and what mends it: `concierge 0.4.1 is broken: …`. A profile that a cut `forget` left half deleted is broken too, for its sign-ins are still on the computer. Every line of `status` begins with the version, for a report of a fault. A Chromium that is not here yet is not broken: the line adds that the first command fetches it. Whether a site still knows the person, only `check` can say.

Every profile has its own words after its name, so that none is read as true of another: `concierge 0.4.1 works: 2 profiles: home (signed in once, its browser runs); work (nobody signed in yet)`. It ends with 0 while one profile is signed in. "Signed in once" and not "signed in", for only `check` knows whether the sign-in still holds.

When the last start of Chromium failed for want of a system library or of a sandbox, `status` says so with what mends it and ends with 1. It starts nothing to know it: the failed start leaves a note beside the profiles, and the next good one takes it away.

On the computer with the browser, when `computers` in `config.json` names others, the line also says whether `serve` runs and which of them are connected. `status` reads that from a note that `serve` keeps, and never asks it:

```
$ concierge status
concierge 0.4.1 works: 2 profiles: garden (signed in once); home (signed in once). "concierge serve" runs: attic connected, den not connected
```

A computer that is not connected is named and is not broken. A `serve` that does not run is: `status` ends with 1 and says how it is started.

## How an agent learns of it

This repository is also a plugin for Claude Code, Codex, GitHub Copilot, Cursor and Antigravity. It carries one skill, `concierge`, and one line at the start of a session. Both say nothing on a computer where the command `concierge` is not found: the line is not printed, and the skill's first words send the agent away.

The line: `A signed-in browser stands here: concierge. For a page without an API, or one behind a sign-in, open the skill concierge.`

The skill says, in this order: when to use it, look among the learned scripts first, then find the API of the page, then write the script with its `About.md`, and clicking last; that only the person signs in, and how to ask them; that a refusal ends it, and that Concierge keeps the pace by itself; that what was learned about a page goes into `About.md` in the same session, a trap and a broken way included, so that nobody learns it twice, and a line that proved wrong is replaced; that a write needs the person's yes to exactly that; what the exit codes mean; and how to report a fault of Concierge.

## From another computer

The browser stands where the person signs in, for example on their laptop. The agents often work elsewhere, on a server or in a virtual machine. They use the same commands there:

```
attic$ concierge look https://quotes.toscrape.com --picture
profile: garden (the area of this folder), on laptop
...
written: /home/you/.oma/concierge/data/results/2027-05-12 10.15.02 look-quotes.toscrape.com
```

- **On the asking computer** `config.json` says `"browser": "elsewhere"`. `look`, `requests`, `check`, `ask`, `run` and `scripts` then go to the computer with the browser. The profile is found there by the area of the folder, as ever, and its name goes along. What the command says comes back line by line, and the folder of results is written on the asking computer; none of it stays on the other. The other commands end with 2 and say on which computer they work, but `status`.
- **On the computer with the browser** `config.json` names who may ask, and for which profiles:

  ```json
  { "computers": { "attic": { "ssh": "attic", "profiles": ["garden"] } } }
  ```

  `ssh` is the one word that the person types after `ssh`. `"command"` says where `concierge` lies there, when it is not in the usual places. A profile that is not in the list ends the command with 2, and the sentence names those that are.
- **A computer that is switched off is left alone.** Some computers start as soon as somebody connects to them, such as a virtual machine that sleeps until it is needed. When the person has switched it off, Concierge must not bring it back.

  ```json
  { "computers": { "attic": { "ssh": "attic", "profiles": ["garden"], "there": ["/home/you/bin/attic-runs"] } } }
  ```

  - `there` is a command with its arguments that looks whether the computer runs, without starting it. It ends with 0 when it does. `serve` asks it before every connection, the first one too, and connects only when a second answer half a minute later says the same, because a computer that is just going down still looks as if it ran. After a line has ended it waits half a minute before it asks. So a `serve` that starts in those very seconds does not connect to it either. Any other end, or none within ten seconds, means that it is not there.
  - A computer that is not there is asked for every half minute, and connected once two answers in a row say that it is. That is no fault: `status` names it as `attic is off` and ends as it would without it, and the log of `serve` has one line when it goes and one when it comes.
  - Where the way to a computer is one that starts it, Concierge knows it by itself for OrbStack: `ssh -G`, which connects to nobody, names OrbStack's own program as the way. Then it connects only with a `there`, and without one `status`, which then ends with 1, and the log say that it is missing. A way through `ProxyJump` is not looked into.
  - Without `there` every other computer is connected as before, unless its entry holds a key that is not known: it may be a `there` with a slip in it, so that computer is not connected.
- **`may` says what a computer may ask,** when the profiles alone are too much.

  ```json
  { "computers": { "attic": { "ssh": "attic", "profiles": ["garden"],
      "may": { "sites": ["https://garden.example", "https://*.files.example"],
               "scripts": { "new-tools": ["days"], "read-list": [] } } } } }
  ```

  - `sites` are the only ones that `look`, `requests`, `check` and `ask` open from there, a redirect of the page itself and a second host included. What such a page loads for itself, its pictures and its own requests, goes as in any browser. A window belongs to the command by its whole chain of openers, also after they closed, and where that cannot be told it is held. A frame that a click leads off the sites is held as the page is. A frame of another site that the page brings along stays, but `look`, `requests` and `ask` name nothing of it: its text, its links, what it asked for, and in a picture what it shows are left out, and `missing` says so. When a page is refused at the end of a command, what the command had written does not go to the asking computer; `result.json` does. Without `sites` in `may` these four commands end with 2.
  - `scripts` are the only ones that `run` starts and `scripts` lists, each with the names of the arguments that may be given from there. Any other argument ends with 2, before anything is started, and the message names those that may. A script opens what its author wrote; `sites` does not hold for it.
  - A star stands for the subdomains of a host, as in `to` of `call`, and never alone.
  - An address with a name or a password before its host is on no site. `--files` fetches from the sites alone, and names the other files as missing. A way that leads to a sign-in page on none of the sites ends with 3, and the page is not opened.
  - `--out`, `--most` and `--wait` are flags of Concierge and no arguments of a script, so they go as ever.
  - A `may` that cannot be read, or holds another name than these two, lets that computer ask nothing. So does an entry of a computer with a key other than `ssh`, `command`, `profiles`, `may` and `there`. The log of `serve` and `status` on both computers say why.
  - While `config.json` cannot be read, nothing that another computer asks is done. A file that is just being saved gets a second look after a moment.
  - A `serve` that was started before `may` came does not hand it over, so nothing it starts is done while `config.json` holds a `may`.
  - Without `may` everything is as before: the profiles, reading alone, scripts by name.
  - `status` on the asking computer says which commands, sites and scripts it may use.
- **The computer with the browser connects.** `concierge serve` runs there as a service and holds one SSH connection to each computer it knows. The asking computer has no key to it, and nothing listens on the network. A connection that breaks or falls silent is made again. A `serve` that starts first ends the commands that an earlier one left running.
- **One asking computer has one computer with a browser at a time,** the one that connected last. The other one says so once in its log, finishes what it was asked, and comes back after ten minutes.
- **No program comes from another computer.** `run` takes only the name of a script that lies in that profile's folder on the computer with the browser, never a path.
- **From another computer it only reads.** `--reads` ends with 2. An API that reads by POST needs a script, and that is written on the computer with the browser. An address of that computer itself, such as `localhost`, or of a private network, such as a router at home, is refused too, also when a page leads there. Tabs of the person in the same browser are not held to this, and neither is a worker that a site shares with such a tab.
- **These limits stop mistakes.** They are no wall against somebody who means harm: a script on the computer with the browser may do anything, and a page can find ways past them. So a profile is given only to a computer that the person trusts with what its pages show.
- **What comes back** is what an agent on the computer with the browser would get: the page as the person sees it, its files, what a script saved. The profile itself, with its cookies and tokens, never travels. So a computer is given only the profiles whose pages it may see.
- **When nobody answers,** because the laptop sleeps or `serve` does not run, the command says so and waits. An hour, or `--wait`, is the time for everything: for the line and for the turn at the browser. Then it ends with 75. Ctrl-C ends it here and there. `--wait 0` still gives the other computer five seconds to answer. A connection that breaks in the middle ends the command with 1 on the asking computer, and what had come is kept and named as not whole. On the computer with the browser the command is stopped, and killed when it has not ended within five seconds. Nothing is asked a second time by itself. A fault in one command ends that command with 1 and one sentence; `serve` goes on.
- What a command says names no folder of the other computer: `written:` names the one here, `scripts` says on which computer they lie, and a path in a failure reads `a path on laptop`.
- `status` on the asking computer tells three things apart. Connected: the other computer answers, and these are the profiles it may use. Not connected now: it was, and since when; it may sleep. No connection recorded yet: what the computer with the browser needs in its settings.
- Both computers need at least 0.2.0. When the two do not understand each other, the message, or the log of `serve`, says which side to update.
- A file whose name is not a plain name is left out and named under `missing`.

In the skill: an agent elsewhere that found something worth keeping hands over the text of an `About.md`: the page, the addresses, what the answers look like, the traps. An agent on the computer with the browser writes the script from it, reads it, and puts it into the folder.

## Later, one line each
- A site that refused is remembered, so that no other command asks it again at once. `(not built yet)`
