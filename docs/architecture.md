# Concierge: the architecture

One property decides the shape: the whole of `concierge` runs in one process with nothing real behind it. Then one simulator serves the tests and an agent that explores. The shape is the one of the skill `proving-ground`, and `.lawcheck/law.yaml` holds it as a law.

TypeScript that Node 24 runs as it stands, without a build, and one package, `playwright-core`. `tsc --noEmit` checks the types. Only the browser stays running, and `serve` where other computers ask.

## Where things lie on the computer

`~/.oma/concierge/`; `CONCIERGE_HOME` moves it.

| Folder | Holds |
|---|---|
| `config/config.json` | `scripts`, the folder of scripts; `profiles.<name>.scripts`, one for a profile alone; `profiles.<name>.window`; `language` |
| `data/results/` | the results of runs that named no folder |
| `data/local/profiles/`, `data/local/turns/` | the profiles, mode 700, and their queues. `data/local` stays on this computer and is marked so for backup programs; whoever syncs or tidies `~/.oma` leaves it out. The queue is no cache: emptying it would let two in at once |
| `program/browsers/` | Concierge's own Chromium. Another Playwright on the computer never cleans it away, and it never cleans away theirs |

## The areas

| Area | Holds |
|---|---|
| `src/browser/` | profiles, the area of a folder, the turns, sign-in, a tab in the profile's turn, `call`, the pace towards a site, what a command for another computer may not do, what an answer of a page means (signed out, refused) |
| `src/pages/` | `look`, `requests`, `check`, `ask` |
| `src/scripts/` | `run`, `scripts`, and what a script gets |
| `src/schedules/` | when a learned script is due, what is a fault, the one alarm, `schedules` |
| `src/shared/` | the clock, the results, the programs that are started, and the secrets that are taken out |

`pages` and `scripts` use `browser`, never each other; `schedules` uses `shared` alone; all use `shared`. In each area `domain/` is pure, `use-cases/` holds one thing a person or an agent can do, `ports/` says what is needed from outside, `adapters/<port>/` is its real side. `src/app.ts` puts the application together from the ports it is given, `src/doors/cli.ts` reads the command line and prints, `src/main.ts` is the program that ships; `bin/concierge.mjs` starts it.

## The ports

| Port | Speaks of | Real side |
|---|---|---|
| `shared/clock` | the moment; `wait(condition, until)`, where the condition may be asked of something outside: the only waiting of our own. Adapters get it handed in. Limits that Playwright keeps itself stay in its adapter | the system |
| `shared/results` | a folder of results, a plain file in it: written, listed, read, removed | the disk |
| `browser/areas` | given a folder, the names of the areas whose cards fit it best, and the cards that cannot be read. What fits is decided in `browser/domain/`, for both sides alike | the cards and git's files on the disk |
| `browser/profiles` | the profiles there are, a new one, its folder's marks, whether it keeps a window, whether it is quiet, its own scripts folder; marks and rights set again when a profile is used; the language of the configuration; whether a sign-in ever ended there; what keeps the settings from being read or a folder from being written; set one aside, list what is set aside, erase it, take its line out of the configuration; keep the whole reason of a failure, the last twenty | the disk |
| `browser/queue` | join, who is first, hold, leave, who has tabs open, whether a certain command still lives; delete a profile's queue; the dead are gone | the disk and the processes |
| `browser/browser` | the browser of a profile: running or not, start (it fetches Chromium when there is none), end; whether it runs and answers, asked without touching it; whether Chromium is there; the window: how many tabs it has, whether the person closed it. A tab: open an address and hear what came back (where it ended, the status, what kind of refusal its headers show); settled; address, title, text with frames, picture, HTML; whether it asks for a password; links to files, a file; what an answer says in `Retry-After`; click, scroll; the requests of its page, its workers and the windows it opens, each with its answer; ask from inside the page, or by the browser itself where there is no page to ask from, and both look at each step of a redirect before the headers go along; leave a page at once and close its tab; hold back what is not a GET; say when it is gone; close. A picture has no limit of its own: the use case gives it one. A tab that closes takes the windows it opened, also one that is not yet reported. Each tab knows the command it belongs to, and those of a dead command can be closed. A guard on a tab keeps whatever it, its frames, windows and workers would ask from addresses that are not allowed, redirects and files included; it can also hold the tab and its windows themselves to some addresses, and a question to them step by step. Which addresses a name leads to, and which are this computer's own | Chromium through `playwright-core` |
| `scripts/library` | the learned scripts of a profile, from its own folder or else the general one: their list, their `About.md`, one of them to run, its `write.mjs`; when asked, only what lies in the folder itself, no link leading out | the disk |
| `far/wire` | a line that carries messages both ways and says why it is over: to another computer, its other end there, the desk at which the commands of a computer reach it (the newest takes it over, and the one before can tell), and a call to that desk | `ssh`, the standard streams and a socket |
| `scripts/memory` | what a script keeps between two runs: its memory and the headers of a page | the disk |
| `scripts/plans` | a plan of a change, and the mark that it is used | the disk |
| `schedules/memory` | what is known of each schedule: its last run, its open fault | the disk |
| `shared/program` | `concierge` as it serves another computer: `config.json` as it is now, one `serve` at a time, a folder of results for one ask, a command started with its words, heard line by line, stopped or killed, the ones that an earlier `serve` left, the note of which computers are connected, and when the computer with the browser was last heard; a command of the person that lives on by itself, and how it ends | the shipped program, the disk and the processes |

Chromium is started by a `/bin/sh` in a session of its own that puts it into the background and ends at once, so its parent is no longer `concierge` from its first moment. An agent program ends what it saw below its own processes while a command ran, also long after, and a child of `concierge` is seen there.

The real browser is started as a process with an environment made by `shared/domain/environment.ts`, which the adapters of `ssh` and of the commands of `serve` use too, and with these arguments, and no more:

| Argument | Why |
|---|---|
| `--user-data-dir`, `--remote-debugging-port=0` | the profile's own folder, and a free port by which each command attaches |
| `--no-first-run`, `--no-default-browser-check`, `--window-size=1440,900` | no questions of a first start, a window of a usual size |
| `--disable-blink-features=AutomationControlled` | it starts as an ordinary browser does; `--enable-automation` is never given |
| `--user-agent`, without a window only | the one of an ordinary desktop Chrome of the version at hand on this system, where Chromium would say that it has no window |
| `--accept-lang`, and `LANGUAGE` on Linux | only with `"language"` in `config.json` |
| `--restore-last-session`, `--disable-features=DestroyProfileOnBrowserClose` | the browser outlives its command, and a sign-in of the session outlives the browser |
| the same `--disable-features`: `OmniboxEverywhere` | it puts a magnifier into the menu bar of a Mac, without a window too, and has a hotkey of the whole system and a setting to start with the computer |
| `Glic` | the assistant of Chrome: a second icon in the menu bar, and a hotkey of the whole system |
| `Dictation` | a hotkey of the whole system, held to speak |
| `MemoryBanks` | a hotkey that opens a search of its own |
| `HardwareMediaKeyHandling` | a page that plays sound would take the media keys of the computer and show itself among what is playing |
| `Translate` | a bubble that offers to translate a page, by itself |
| `--use-mock-keychain` on a Mac, `--password-store=basic` else | no keyring of the computer is asked |
| `--headless`, `--no-startup-window`, or `about:blank` | without a window, or with one |
| `--keep-alive-for-test`, with a window outside a Mac | the process stays when the last window is closed |

Outside a Mac the preference `session.restore_on_startup` is set and the saved tabs are removed before a start: without the first, Chromium drops session cookies with its last tab, and the second keeps the old tabs away.

A port speaks the language of the product. `playwright-core` is imported in `src/browser/adapters/browser/` and nowhere else. A script of the person gets the real page of Playwright, handed through the port as `unknown`. In the simulator it gets a page that knows `goto`, `url`, `title`, `getByText(...).click()`, `locator(...).innerText()` and `waitForLoadState`, and whose `goto` is heard like the real one. Anything else, `evaluate` above all, it refuses by name.

## What always holds

- `look` gives a picture three minutes, by the clock. A run ends once its tab is gone, whatever its script waits for.
- The browser is started, ended and restarted only in the turn of its profile. So two commands at once start one browser. Whatever ends a browser first waits until no script has a tab open.
- What was settled before a wait is checked again after it: whether the browser still runs, whether the window is still open, who holds the turn.
- The browser is written down as soon as its process exists, so one whose start was cut can still be found and ended.
- A process is ended only when its command line names this very profile folder, whole and not only its beginning. A place in the queue holds the time its process started too. A process id may belong to another program by now.
- What came from a page or the command line never makes a path by itself: a profile's name is small letters, digits and dashes, and a file's name is taken without its folders.
- **Secrets stay in the profile.** What is printed or saved has the type `Safe`, and only `src/shared/domain/secrets.ts` makes one: by taking the secrets out, or, for the text and the picture of `look`, the files it fetched and what a script saves itself, by saying that it stays as it is. It works on the names in JSON and in addresses, so an ordinary sentence with the word "password" stays as it is.
- Headers copied from the page go only to the origin that the page sent them to and to what the script names with `to`, also along a redirect. A question from the open page is stopped before each step, by the page's own debugging session, with a service worker passed by; one without a page follows its redirects step by step itself. Those of a `page` are kept in `data/local/` under a name that tells nothing of an address.
- A page that is opened for its headers has a tab of its own beside the script's, and is left by `about:blank` and closed at the first request that fits: Chromium keeps a page it left, with what it waits for, until its tab is gone.
- A quiet profile's addresses, argument values and titles stay out of what Concierge writes and says. `shared/domain/secrets.ts` cuts an address to its site, a refusal carries the sentence a quiet profile says, and `src/app.ts` hushes how a command ends and keeps the whole reason on this computer.
- A use case returns a result or a named refusal: a wrong ask, signed out, the page refused, busy, or failed, with its sentence (nothing to click, a click held back, a page or Chromium that does not come, a script that threw). An exception is a fault, and only the door catches it. One thing is thrown on purpose: `stop(refusal)`, which ends a script of the person from inside `call`, `step` or `save`. `run` catches it and returns the refusal, also when the script swallowed it.
- `makeApp(ports, say)` makes the application of one command. `say` takes a `Safe` and is the only way for a line that comes while it works: whom it waits for, that Chromium is fetched, that the window is open, what a script logs. Every port is made for that one command, so the queue and the browser know whose tabs and place are whose.
- The application has `stop()`: it closes the tabs of its command and leaves the queue. The door calls it on Ctrl-C (ends with 130) and on a request to end (143).
- `src/main.ts` alone reads the environment, `CONCIERGE_HOME`, `CONCIERGE_BROWSERS` (a folder with Chromium to borrow), and hands the values in, and the whole environment to the adapters that start a process, which pass on only what `shared/domain/environment.ts` keeps. No other variable changes what the program does.

## The far side

A fourth area, `src/far/`, carries a command to the computer with the browser and its results back. It uses `shared` alone.

- **The door decides, on the asking computer,** whether a command goes far, after it has read the command line and found the profile. What goes is the command in parts, not a line of words: its name, the profile, the addresses, the flags it knows. `--out` stays here.
- **On the computer with the browser `serve` starts the shipped program for each ask,** with the parts as single arguments and with `--asked-from-far <profiles>`, which the asker cannot send: the two flags of `serve` count only right after the command, and anywhere else they end it with 2, also behind a `serve` that is older and hands such a word on; a script may have a `--for` of its own. With `--asked-from-far` the program itself holds every limit in one place: only these profiles, only names of scripts, no `--reads`, no address of this computer, redirects included. So a turn, a kill and a stop are the ones of any command. Each flag goes as one word, `--name=value`, and `--out` always, so that no word of the asker is read as a flag. A `may` of that computer goes beside it as `--asked-from-far-may=<JSON>`, `null` without one, which `partsOf` takes from no asker. `refusedFor` in `browser/domain/limits.ts` holds it before anything is started: the addresses, the script and the names of its arguments. The fence holds the rest while it works: with `sites`, the tab of the command and the windows it opens go nowhere else, nor do the steps of `ask` and the files of `look`, nor a frame that a click leads away; `run` has no `sites`. The browser adapter writes down who opened each window as it is made, because Chromium and Playwright forget it once the opener has closed. Its form, and what counts as broken, is `shared/domain/may.ts`, which `far` reads too. `serve` reads `config.json` again for each ask, and a second time after half a second when it cannot be read; then the ask is refused. A program that gets `--asked-from-far` without the second flag does nothing while `config.json` holds a `may`: its `serve` is older. `serve` answers `status` from its own settings. The folder of results lies in `data/local/far/` and goes at every end; what an earlier `serve` left there goes when it starts, after the commands it left running have ended. Each running command has a file in `data/local/started/` with its process id and start time, as the queue knows a process, and only a process of that start is ended. Each line has its own list of asks. A command that is told to stop and has not ended five seconds later is killed. A new `serve` waits ten seconds at most for what was left running, and then connects all the same. What one ask throws ends that ask with 1.
- **The wire.** `serve` runs `ssh` with one word as the host, without a terminal, a forwarded port or a forwarded agent, never asking for a password, with a limit for connecting. There it starts `concierge listen`. `listen` gives the commands of its computer a socket in `data/local/` that only the person can open; the newest `listen` takes it over. The one before tells its `serve`, finishes what was asked of it and ends; that `serve` connects again after ten minutes. Whatever the shell prints before the first line of ours is passed over. The first line says the version of the wire and the name of the computer.
- **A command is greeted,** within five seconds whatever `--wait` says, only once `serve` has said that it is there: a laptop that has just fallen asleep was heard a moment ago, and what is sent to it would be lost.
- **Two notes, for `status`.** `serve` writes `data/local/far/serve.json` whenever the connected computers change, with its process id and start time, so that the note of a `serve` that is gone counts for nothing. `listen` writes `data/local/heard.json`, the name of the computer with the browser and when it was last heard, at most every 10 seconds and when it ends.
- **One line of JSON for each message,** and each carries the number of its ask, so that many agents ask at once: an ask, a stop; what was printed, on which stream; a piece of a file; the end, with its code. Both sides send a sign of life every 10 seconds, and a line that is silent for 30 counts as broken. An asker that sees no end marks what it has as not whole.
- **Two ports:** `far/wire`, a line with both its ends, and `shared/program`, which starts a command and hears it. The real contract of the wire runs with a program of the test in place of `ssh`, and the real socket. The simulator joins two made-up computers in one process; its moves are a line that breaks or falls silent, a laptop that sleeps, a stop, and two agents at once.
- A name that comes from the other computer is checked as one from the command line, on both sides. A file whose name is not a plain name is left out and named under `missing`, so the asker writes `result.json` last.
- The fence of such a command holds what its own tabs, frames, windows and workers ask. What another tab asks goes on, its frames of other sites included. A service or shared worker serves every tab of its site, so it is held only while no other tab shows that site.


## Writing and schedules

- `write` stands in `src/scripts/`, beside `run`, and shares what a script gets. A port of its own, `scripts/plans`, keeps a plan, gives it back, and marks it as used with a file that is made only when it is not there yet, so of two at once one goes on. `what` and `before` are `Safe` as they are, beside the text of `look`.
- A body of bytes goes into the page as bytes.
- A run or a write of a script first takes the queue of that script and profile, then the browser's. It reads `memory` in the second and keeps it before it gives up the first, so `step()` lets no other run of the script in. `scripts/domain/lane.ts` names that queue with a dot, which no profile's name has.
- `plans` takes no second plan into a folder. `results` writes every file aside and renames it.
- `src/schedules/` is an area of its own and uses `shared` alone. It decides when a schedule is due, what is a fault and when an alarm goes out: plain data and the clock, no process. Its port `schedules/memory` keeps what it knows in `data/local/schedules/`, and moves a broken note aside. What cannot be written is held by `serve` and counts until it can be. It starts a script by the port `shared/program`, whose second thing is `tell`: start a command of the person that lives on by itself, and hear how it ends.
- What a script keeps, `memory` and the headers of a page, goes through a port `scripts/memory`, in `data/local/`, mode 700. `forget` takes it away with the profile.
- The world gets a day that goes by, a script that fails for hours, a computer that sleeps, a `serve` that is killed between the alarm and its note, and a file that changes between the plan and the yes. What must hold: no change without a plan, no plan twice, the words of the plan are the words that went out, no two alarms for one fault but after such a kill, no two runs of one schedule at once, nothing saved is lost.

## A computer that is off

The port `shared/presence` answers for one computer: there, not there, or cannot be told. Its real side starts the person's command, and asks `ssh -G` whether the way there starts what is stopped. `far` asks it before each connection and `schedules` before each run that needs a computer. `far/wire` never starts `ssh` before the answer was "there". Nothing in the tests connects to OrbStack or starts it: the real side is tried with commands of the test, and with an `ssh -G` that the test stands in for.

## The law

`.lawcheck/law.yaml` holds the table of the skill's example, without what Concierge has none of: screens, sets of real things, a port with no simulated side, and evals or clickers.

| Type | Holds |
|---|---|
| `domain`, `port`, `use-case` | `src/*/domain/`, `ports/`, `use-cases/`; each uses itself and those before it |
| `adapter` | `src/*/adapters/` but the clock |
| `adapter-of-time-and-chance` | `src/*/adapters/clock/` |
| `composition` | `src/app.ts` |
| `door` | `src/doors/`; also uses `domain`, for `Safe` and the refusals |
| `program` | `src/main.ts` |
| `launcher` | `bin/`; uses `program` |
| `simulated-side` | `sim/ports/`, with the types by which a world is described |
| `world` | `sim/worlds/` |
| `web-server` | `sim/server/`, the world as a small web server; not held to `nothing-from-outside` |
| `pace` | `sim/pace.ts` |
| `simulator` | the other `sim/*.ts`; also uses `door`, so a world sees what is printed and how a command ends |
| `simulator-program` | `sim/main.ts` |
| `behaviour-test`, `contract`, `whole-test` | `test/behaviour/`, `test/contracts/`, `test/smoke/` |
| `driver` | `test/driver/` |
| `saved-world` | `test/saved-worlds/`; `behaviour-test` and `contract` use it |
| `test-tool` | `test/tools/` |

The rules, each with its reason in the law:

- `nothing-from-outside`: the inner rings and the simulator reach no file, network or package.
- `time-and-chance-through-ports`: only the clock's adapter, `sim/pace.ts` and the tests ask the machine for the time.
- `refusals-are-returned`: the domain and the use cases throw only a fault, declared in `src/shared/domain/fault.ts`. The use cases in `src/scripts/use-cases/` may also throw `stop(…)`, declared in `src/shared/domain/stop.ts`.
- `faults-reach-the-door`: no catch swallows everything.
- `port-has-two-sides`: a port has `src/<area>/adapters/<port>/`, `sim/ports/<area>/<port>.ts` and `test/contracts/<area>/<port>.test.ts`, which calls `contract('simulated', …)` and `contract('real', …)`.
- `app-does-not-know-the-simulator`: the application never asks whether it is simulated. It fails on `src/app.ts` while there is no `simulator` file.
- `tests-never-wait`, `tests-start-nothing`, `invented-only`: as the skill says. The simulator and the tests may name the public hosts of sign-in pages that the product knows. `sim/main.ts` may hand its environment on, as `...process.env`, to the program it starts, and read nothing from it.

Three rules are Concierge's own:

- `areas-apart`: `pages` and `scripts` do not reach into each other, and nothing in `browser` or `shared` reaches into them.
- `safe-made-in-one-place`: only `src/shared/domain/secrets.ts` makes a `Safe`; a cast to it anywhere else is refused. Without it a token could be printed by a line that looks harmless.
- `playwright-in-the-browser-adapter`: only `src/browser/adapters/browser/` imports `playwright-core`, types too. So the port of `scripts` hands the page of a script through as `unknown`.

The law cannot see:

- whether `secrets.ts` finds every secret, or whether a sign-in of the person is a secret in a place nobody thought of. Tests show the first; the second is why results stay on the computers of the person;
- whether what is printed or saved is asked to be a `Safe` at all: `console.log` and a port that takes a `string` accept anything. The ports and the door have to say `Safe`;
- a `Safe` that comes without its name in a cast: from `any`, such as `JSON.parse`, or through another name for the type;
- an adapter or the door that reads the environment, which is for `src/main.ts` alone;
- what always holds while it runs: turns, processes, paths, headers. The world and the contracts test these.

Whoever writes code leaves the law as it is.

## The simulator

A made-up website stands behind it, described once as data in `sim/worlds/`: a small tool library of an invented village, with a sign-in of its own address and one shown in place, a list that loads by an API as it is scrolled, a search that reads by POST with a header the page makes, a button that deletes, files (one only for those signed in, one missing), a frame, pages that refuse with 401, 403, 429 and a captcha, and invented accounts. It is shown in two ways:

- **To the simulated browser,** in memory. It knows pages, tabs, cookies of the session, requests and clicks, and no more.
- **To the real Chromium,** as a small web server on this computer, made from the same description. Against it the contract of the browser port runs on both sides, without a window on the real one. What needs a window, a person who signs in and closes it, the simulator shows; on the real side two runs show it on a virtual screen, and an agent explores by hand.

The moves of a world: a command starts, the person signs in or closes the window, an answer or an operation is held and released, a command or the browser is killed, the site signs everybody out. What a version saved lies in `test/saved-worlds/`: `config.json`, the state file of a profile and a ticket of the queue. A file there is never edited after its release.

A command that is killed loses its ports at once and its process counts as dead; nothing of it is cleaned up. After every move this must hold: one browser at most for a profile; one holder of its turn; no tab of a command that ended; nothing but GET and HEAD reached the site unless the agent said that it reads; no secret of the world in what was printed or saved; no two questions of a command, by `call` or for a file, to one site closer than 0.3 seconds, and none before the time the site asked for. The clock stands until a move changes it, so a world moves it for whoever waits for a site.

`node sim/main.ts demo` serves the website for the shipped `concierge`, with slow answers, in a `CONCIERGE_HOME` of its own that goes when it ends. It signs a profile in by itself, without a window, and prints the address, the accounts and the first lines to try. With `--window` a person signs in instead.

## Tests

As the skill says, by its table "Where a test belongs": behaviour in a world, one contract for both sides of each port, a few whole runs of the shipped program. The clock, the results and the small ports have their contract too. The skill holds but for one thing: nobody plants faults on purpose. So `planted.mjs`, its list and `proved.mjs` are not taken over. Two runs open windows, one in the browser's contract and one of the whole program: only where `CONCIERGE_VIRTUAL_SCREEN` says that the screen is nobody's, else it is printed as skipped. On a Mac a run leaves out, by name, every test of the real browser, the real program, the demo and a killed run, and says so; `--browser-here` runs them. Linux runs them all. Then a change is tried live on a real computer.

A browser lives on when its starter ends, so a test run or a demo that is killed would leave one. Each has a small watcher, `test/tools/leftovers.mjs`, in a session of its own, that holds a pipe to it. When the pipe closes, however that came, it ends every browser whose profile lies below the run's folder, and by process id and time of start what the run wrote down, and removes the folder. The product knows nothing of it.
