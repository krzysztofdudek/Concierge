# Concierge: the architecture

One property decides the shape: the whole of `concierge` runs in one process with nothing real behind it. Then one simulator serves the tests and an agent that explores. The shape is the one of the skill `proving-ground`, and `.lawcheck/law.yaml` holds it as a law.

TypeScript that Node 24 runs as it stands, without a build, and one package, `playwright-core`. `tsc --noEmit` checks the types. There is no service: only the browser stays running.

## Where things lie on the computer

`~/.oma/concierge/`; `CONCIERGE_HOME` moves it.

| Folder | Holds |
|---|---|
| `config/config.json` | `scripts`, the folder of scripts; `profiles.<name>.window` |
| `data/results/` | the results of runs that named no folder |
| `data/local/profiles/`, `data/local/turns/` | the profiles, mode 700, and their queues. `data/local` stays on this computer and is marked so for backup programs; whoever syncs or tidies `~/.oma` leaves it out. The queue is no cache: emptying it would let two in at once |
| `program/browsers/` | Concierge's own Chromium. Another Playwright on the computer never cleans it away, and it never cleans away theirs |

## The areas

| Area | Holds |
|---|---|
| `src/browser/` | profiles, the turns, sign-in, a tab in the profile's turn, what an answer of a page means (signed out, refused) |
| `src/pages/` | `look`, `requests`, `check` |
| `src/scripts/` | `run`, `scripts`, and what a script gets |
| `src/shared/` | the clock, the results, and the secrets that are taken out |

`pages` and `scripts` use `browser`, never each other, and all use `shared`. In each area `domain/` is pure, `use-cases/` holds one thing a person or an agent can do, `ports/` says what is needed from outside, `adapters/<port>/` is its real side. `src/app.ts` puts the application together from the ports it is given, `src/doors/cli.ts` reads the command line and prints, `src/main.ts` is the program that ships; `bin/concierge.mjs` starts it.

## The ports

| Port | Speaks of | Real side |
|---|---|---|
| `shared/clock` | the moment; `wait(condition, until)`, where the condition may be asked of something outside: the only waiting of our own. Adapters get it handed in. Limits that Playwright keeps itself stay in its adapter | the system |
| `shared/results` | a folder of results, a plain file in it | the disk |
| `browser/profiles` | the profiles there are, a new one, its folder's marks, whether it keeps a window; marks and rights set again when a profile is used | the disk |
| `browser/queue` | join, who is first, hold, leave, who has tabs open, whether a certain command still lives; the dead are gone | the disk and the processes |
| `browser/browser` | the browser of a profile: running or not, start (it fetches Chromium when there is none), end; the window: how many tabs it has, whether the person closed it. A tab: open an address and hear what came back (where it ended, the status, what kind of refusal its headers show); settled; address, title, text with frames, picture, HTML; whether it asks for a password; links to files, a file; click, scroll; the requests of its page, its workers and the windows it opens, each with its answer; ask from inside the page; hold back what is not a GET; close. Each tab knows the command it belongs to, and those of a dead command can be closed | Chromium through `playwright-core` |
| `scripts/library` | the learned scripts: their list, their `About.md`, one of them to run | the disk |

A port speaks the language of the product. `playwright-core` is imported in `src/browser/adapters/browser/` and nowhere else. A script of the person gets the real page of Playwright, handed through the port as `unknown`. In the simulator it gets a page that knows `goto`, `url`, `title`, `getByText(...).click()`, `locator(...).innerText()` and `waitForLoadState`, and whose `goto` is heard like the real one. Anything else, `evaluate` above all, it refuses by name.

## What always holds

- The browser is started, ended and restarted only in the turn of its profile. So two commands at once start one browser. Whatever ends a browser first waits until no script has a tab open.
- What was settled before a wait is checked again after it: whether the browser still runs, whether the window is still open, who holds the turn.
- The browser is written down as soon as its process exists, so one whose start was cut can still be found and ended.
- A process is ended only when its command line names this very profile folder, whole and not only its beginning. A place in the queue holds the time its process started too. A process id may belong to another program by now.
- What came from a page or the command line never makes a path by itself: a profile's name is small letters, digits and dashes, and a file's name is taken without its folders.
- **Secrets stay in the profile.** What is printed or saved has the type `Safe`, and only `src/shared/domain/secrets.ts` makes one: by taking the secrets out, or, for the text and the picture of `look`, the files it fetched and what a script saves itself, by saying that it stays as it is. It works on the names in JSON and in addresses, so an ordinary sentence with the word "password" stays as it is.
- Headers copied from the page live only in memory, and go only to the same origin that the page sent them to.
- A use case returns a result or a named refusal: a wrong ask, signed out, the page refused, busy, or failed, with its sentence (nothing to click, a click held back, a page or Chromium that does not come, a script that threw). An exception is a fault, and only the door catches it. One thing is thrown on purpose: `stop(refusal)`, which ends a script of the person from inside `call`, `step` or `save`. `run` catches it and returns the refusal, also when the script swallowed it.
- `makeApp(ports, say)` makes the application of one command. `say` takes a `Safe` and is the only way for a line that comes while it works: whom it waits for, that Chromium is fetched, that the window is open, what a script logs. Every port is made for that one command, so the queue and the browser know whose tabs and place are whose.
- The application has `stop()`: it closes the tabs of its command and leaves the queue. The door calls it on Ctrl-C (ends with 130) and on a request to end (143).
- `src/main.ts` alone reads the environment, `CONCIERGE_HOME`, `CONCIERGE_BROWSERS` (a folder with Chromium to borrow), and hands the values in. No other variable changes what the program does.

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

- whether `secrets.ts` finds every secret, or whether a sign-in of the person is a secret in a place nobody thought of. Tests show the first; the second is why results stay on this computer;
- whether what is printed or saved is asked to be a `Safe` at all: `console.log` and a port that takes a `string` accept anything. The ports and the door have to say `Safe`;
- a `Safe` that comes without its name in a cast: from `any`, such as `JSON.parse`, or through another name for the type;
- an adapter or the door that reads the environment, which is for `src/main.ts` alone;
- what always holds while it runs: turns, processes, paths, headers. The world and the contracts test these.

Whoever writes code leaves the law as it is.

## The simulator

A made-up website stands behind it, described once as data in `sim/worlds/`: a small tool library of an invented village, with a sign-in of its own address and one shown in place, a list that loads by an API as it is scrolled, a search that reads by POST with a header the page makes, a button that deletes, files (one only for those signed in, one missing), a frame, pages that refuse with 401, 403, 429 and a captcha, and invented accounts. It is shown in two ways:

- **To the simulated browser,** in memory. It knows pages, tabs, cookies of the session, requests and clicks, and no more.
- **To the real Chromium,** as a small web server on this computer, made from the same description. Against it the contract of the browser port runs on both sides, without a window on the real one. What needs a window, a person who signs in and closes it, the simulator alone shows; on the real side it is tried live, and an agent explores by hand.

The moves of a world: a command starts, the person signs in or closes the window, an answer or an operation is held and released, a command or the browser is killed, the site signs everybody out. What a version saved lies in `test/saved-worlds/`: `config.json`, the state file of a profile and a ticket of the queue. A file there is never edited after its release.

A command that is killed loses its ports at once and its process counts as dead; nothing of it is cleaned up. After every move this must hold: one browser at most for a profile; one holder of its turn; no tab of a command that ended; nothing but GET and HEAD reached the site unless the agent said that it reads; no secret of the world in what was printed or saved.

`node sim/main.ts demo` serves the website for the shipped `concierge`, with slow answers, in a `CONCIERGE_HOME` of its own that goes when it ends. It signs a profile in by itself, without a window, and prints the address, the accounts and the first lines to try. With `--window` a person signs in instead.

## Tests

As the skill says, by its table "Where a test belongs": behaviour in a world, one contract for both sides of each port, a few whole runs of the shipped program. The clock, the results and the small ports have their contract too. The skill holds but for one thing: nobody plants faults on purpose. So `planted.mjs`, its list and `proved.mjs` are not taken over. Then a change is tried live on a real computer.
