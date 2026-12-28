# Concierge

A signed-in browser for coding agents. You sign in once in an ordinary window. After that an agent can read pages that have no API for it, and it keeps what it learned about each page as a script.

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
| `run` | runs a learned script |
| `scripts` | lists the learned scripts and what each one does |
| `check` | says which addresses open signed in |
| `turns` | says who has the browser and who waits |
| `close` | ends the browser |

`concierge help` has the rest. Your scripts lie in a folder of yours. I keep mine in a private repository.

## What it will not do

- **It reads.** A click that would send something to the site is held back, unless the agent says that the request only reads. This stops a mistake. It does not stop an agent that wants to get round it.
- **It stops when a page says no.** After a refusal, a "too many requests" or a captcha the command ends. It does not try again, and it does not hide that it is an automated browser. Some sites will refuse it for that.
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

I have tried it on a Mac. I have not tried it on Linux yet, and it does not support Windows.

## How it is built

The [design](docs/design.md) says what each command does and what is not built yet. The [architecture](docs/architecture.md) says how the code is laid out. The tests run the whole program in memory, against a website that I made up.

## License

[MIT](LICENSE)
