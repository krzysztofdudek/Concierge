# Concierge

A signed-in browser for coding agents. You sign in once in an ordinary window. After that an agent can read pages that have no API for it, change them after your yes, and keep what it learned about each page as a script.

## Why

A lot of what I need for my work sits behind a sign-in, on pages that give me no API. I let agents fetch it through one browser that I had signed in to, and I hit the same three problems:

- **The browser closed under me.** Some sites sign you out when the browser closes. One script finished, closed the browser, and I had to sign in again.
- **Agents got in each other's way.** Two of them wanted the same browser at the same moment.
- **Clicking is slow.** Counting the files in a folder took minutes by clicking. The page itself asked its server the same question and got the answer in a fraction of a second.

Concierge keeps one browser running and lets agents take turns at it. It also shows an agent what the page asks its server for, so the agent can ask the same.

## What it looks like

[Quotes to Scrape](https://quotes.toscrape.com) is a public site made for practising this. Any name and password work there.

```
concierge profiles add trial
concierge sign-in trial https://quotes.toscrape.com/login
```

A window opens. You sign in and close it. From here on the browser works without a window.

```
concierge requests trial https://quotes.toscrape.com/scroll
```

This lists what the page asks its server for. One line is `/api/quotes?page=1`, and that is the API of this page. The agent writes a short script from it. The one for this site is in `examples/quotes`:

```
concierge run trial ./examples/quotes
```

It saves all 100 quotes, and the next time nobody has to look at the page again.

## What an agent can do with it

| Command | What it does |
|---|---|
| `look` | gives the text of a page as you see it, with a picture, the HTML or the linked files if asked |
| `requests` | lists what the page asks its server for |
| `ask` | asks one address of the page's API and prints the answer |
| `run` | runs a learned script |
| `scripts` | lists the learned scripts and what each one does |
| `write` | plans a change of a page, and does it after your yes |
| `schedules` | lists the scripts that run by themselves, and lets resting ones go on |
| `serve` | runs scripts at their times, and serves your other computers |
| `check` | says which addresses open signed in |
| `turns` | says who has the browser and who waits |
| `close` | ends the browser |
| `forget` | deletes a profile with all its sign-ins |
| `status` | says whether Concierge works |

`concierge help` has the rest. Your scripts lie in a folder of yours. I keep mine in a private repository.

## Changing something on a page

```
concierge write <profile> <script> --name "Spring"
concierge write --yes "<the folder it printed>"
```

The first command prints what would change and changes nothing. The agent shows you those sentences. The second one does it, once, and only if the page still says the same. Concierge cannot know who typed `--yes`, so this stops a mistake and nothing more.

## Scripts that run by themselves

Name a script and how often in `config.json`, and keep `concierge serve` running. When a script fails, your command is called once for that fault, and not again at the runs that fail after it. A run that works ends the fault. After a sign-out or a refusal the schedule rests until `concierge schedules resume <profile>` or a sign-in. `concierge help` shows the settings.

## From another computer

The browser stays on the computer where you sign in, for example your laptop. Your agents can work on another one, a server or a virtual machine, and type the same commands there. Both need Concierge 0.2.0 or newer.

On the other computer, `~/.oma/concierge/config/config.json` says:

```json
{ "browser": "elsewhere" }
```

On the laptop it names who may ask, and for which profiles:

```json
{ "computers": { "attic": { "ssh": "attic", "profiles": ["garden"] } } }
```

`ssh` is the word you type after `ssh`. Signing in there has to work with a key, without a password prompt. Then run `concierge serve` on the laptop and keep it running. The laptop connects out. The other computer gets no key to it, and nothing listens on the network.

`look`, `requests`, `check`, `ask`, `run` and `scripts` work from there. The results are written there. Cookies and tokens stay on the laptop. From there Concierge only reads: it takes no `--reads`, runs only scripts that already lie on the laptop, and refuses addresses of the laptop itself and of private networks. These limits stop mistakes. They are no wall against somebody who means harm, so give a profile only to a computer that you trust with what its pages show.

`may` in the entry of a computer narrows what it can ask: which sites `look`, `requests`, `check` and `ask` open, redirects and clicks included, and which scripts `run` starts, with which arguments.

```json
{ "computers": { "attic": { "ssh": "attic", "profiles": ["garden"],
    "may": { "sites": ["https://garden.example", "https://*.files.example"],
             "scripts": { "new-tools": ["days"], "read-list": [] } } } } }
```

The sites do not hold for a script, which opens what you or your agent wrote into it, nor for what a page loads for itself.

A connection can start a computer that you switched off, as it does with a virtual machine in OrbStack. Give such a computer `there` in its entry, a command that ends with 0 while it runs and does not start it, such as `"there": ["/home/you/bin/attic-runs"]`, and `concierge serve` asks it before it connects. A schedule with `"needs": "attic"` is left out while the attic is off and runs once when it is back.

## What it will not do

- **It reads unless you said yes.** A change goes through `write`. Elsewhere a click that would send something to the site is held back, unless the agent says that the request only reads. This stops a mistake. It does not stop an agent that wants to get round it.
- **It stops when a page says no.** After a refusal or a captcha the command ends. It does not try again. When a site says "too many requests" or "not now", a script asks again three times at most, and waits up to five minutes when the site asks for it. Between two requests that a script sends to one site it pauses, and so does `look` between two files, so that your account does not get blocked.
- **Your sign-ins stay on your computer.** Passwords, cookies and tokens are left out of what the commands print. A picture or the text of a page shows what you would see there, so treat the results as you treat the page.
- **It brings no scripts for mail, chat or any company's system.** You or your agent write those for the pages you use.

## Install

You need [Node.js](https://nodejs.org) 24 and git.

```
git clone https://github.com/krzysztofdudek/Concierge
cd Concierge
npm ci
npm link
```

The first command that needs the browser downloads a Chromium of its own. Everything Concierge keeps lies in `~/.oma/concierge`.

On Linux, Chromium also needs system libraries that a plain Debian does not have. Run this once in the folder of Concierge:

```
sudo npx playwright-core install-deps chromium
```

Chromium's sandbox needs user namespaces. Where your system keeps them from it, as some Ubuntu versions do, the first command says what allows them.

Concierge also needs `ps`, which very small images leave out (the package is `procps`).

I have tried it on a Mac. On Linux I have run it only in Debian 12 and Ubuntu 24.04 containers. It does not support Windows.

### The plugin for your agent

The plugin teaches your agent to use the command you installed above.

**Claude Code**

```
claude plugin marketplace add krzysztofdudek/Concierge
claude plugin install concierge@concierge-marketplace
```

**GitHub Copilot CLI**

```
copilot plugin marketplace add krzysztofdudek/Concierge
copilot plugin install concierge@concierge-marketplace
```

**OpenAI Codex**

```
codex plugin marketplace add krzysztofdudek/Concierge
codex plugin add concierge@concierge-marketplace
```

**Cursor**

```
git clone https://github.com/krzysztofdudek/Concierge ~/.cursor/plugins/local/concierge
```

Then run **Developer: Reload Window**.

**Google Antigravity**

```
agy plugin install https://github.com/krzysztofdudek/Concierge
```

## How it is built

The [design](docs/design.md) says what each command does and what is not built yet. The [architecture](docs/architecture.md) says how the code is laid out. Most tests run the whole program in memory, against a website that I made up.

## License

[MIT](LICENSE)
