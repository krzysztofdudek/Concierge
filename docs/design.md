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
- `sign-in` opens an ordinary window with a tab for each address, and ends when the person closes the window. Meanwhile other commands work in the same window, each in its own tab. Nobody but the person types a password.
- Cookies, tokens and sign-in links stay in the profile. No command prints or saves them. The folder that holds them is marked for backup programs to leave out: with `CACHEDIR.TAG`, and on a Mac also for Time Machine.
- `forget <profile>` deletes a profile. Without `--yes` it only says what goes: the sign-ins, which cannot come back. Learned scripts and results stay. `(not built yet)`

## The browser

- It is a process of its own that outlives every command. Commands attach to it, open their own tabs and close only those. No command owns it, so none closes it on another.
- It runs in the background. It has a window during `sign-in`, or always when the profile says `"window": true`.
- Only `close` ends it, or a `sign-in` that needs a window where there is none, or the next command after the person closed the window. Each waits until no script has a tab open.
- Sign-ins that a browser drops when it ends are kept, because it goes on with its last session. The tabs of that session are closed at the start.
- It says what it is. Nothing hides that it is automated.
- It is a copy of Chromium of Concierge's own, fetched once, apart from every other browser on the computer.

## Turns

- One command at a time has the browser of a profile. The oldest goes first. Two profiles do not wait for each other.
- A command that waits says for whom: `waits for the browser: run quotes (process 4711) since 14:05:10 has it`. After an hour, or `--wait <minutes>`, it ends with 75.
- A script calls `step()` between its steps; there a waiting command goes in between, and the script goes on where it was.
- A command that died leaves nothing behind that holds up the next one, and the next one closes the tabs it left.

## Looking at a page

`look <profile> <url>` prints and saves the text of the page exactly as a person sees it, frames in the page included, with nothing hidden or changed.

- `--picture` saves a picture of the whole page, `--html` its HTML. In the HTML the values of hidden fields and the inside of scripts are left out, because tokens stand there and nobody sees them.
- `--files` saves the files that the page links to: links marked as a download, or with a common ending of a file, each under its name, with a GET from the signed-in browser. A file that does not come is named under `missing` with the reason.
- `--click <text>` clicks what shows that text first; it may be given several times. A click that would send anything but GET or HEAD is held back: the request does not leave, and the command ends with 1 and names it. `--reads <text>` lets those through whose address holds that text: with it the agent says that they only read.
- `check` says of each address whether it opens signed in. An address that leads to a sign-in page, or a page that shows a field for a password, is not.
- A `look` that failed also leaves `result.json`, with what is missing.

## Finding the API of a page

`requests <profile> <url>` lists what the page asks its server for: the method, the address, the status, the type and the start of the answer. Of a request that is not a GET it shows the body too, and of each the names of its headers. Values of cookies and headers are never shown, and a secret in an address, a body or an answer is replaced by `REDACTED`.

Many pages ask only when somebody scrolls or clicks. So `requests` scrolls through the page, and takes `--click` and `--reads` as `look` does. A request that was held back is listed as `held back`, and the command goes on: this is how an agent sees what a button does without doing it.

## Learned scripts

A script is a folder in the person's own scripts folder, best a private repository: `script.mjs`, and `About.md` with what it does, which page, what it needs and what was learned about the page.

- `call(url, { like })` asks the page's API from inside the page. `like` copies the headers that the page itself sent, and only to the site it sent them to.
- `call(url, { method: 'POST', body, reads: true })` is for an API that reads by POST. With `reads` the author of the script says that nothing changes on the page.
- `save(name, data)` writes into the folder of results, `log(text)` tells how it goes.
- Every run leaves `result.json`: what was asked, what was got, and what is missing. A run that failed leaves it too.
- `scripts` lists the learned scripts, each with its page and what it does, from `About.md`. So the next agent finds them before it learns a page anew.

## Reading, writing, refusals

- **It reads.** `call`, `look` and `requests` send GET and HEAD, and anything else only when the agent says that it reads. What a page sends by itself while it loads or is scrolled goes out as in any browser. This guards against a mistake of an agent, not against somebody who wants to get round it: a script can click in its page, a click there is not held back, and its author answers for it.
- **A write** goes through a word of its own, `write`, which names exactly the thing, needs the person's yes to exactly that, works once, and saves what was there before. `(not built yet)`
- **A refusal ends the run.** After 401, 403, 429 or a captcha, on the page itself, after a click or in a `call`, there is no second try. A 429 to a request that the page itself sends to its own site ends the run too; a 401 or 403 there is named under `missing`, for many pages live with one. The message says what refused. Where the browser had no window, it says that the profile can keep one; when that is refused too, Concierge stops and says so.

## What a command ends with

0 done · 1 failed · 2 wrong command · 3 signed out · 4 the page refused · 75 the browser is busy · 130 and 143 stopped from outside, with its tabs closed. An error is one sentence that says what to do.

`status` ends with 0 when Concierge works, and else says in one sentence what does not. `(not built yet)`

## Later, one line each

- An agent learns of Concierge from its plugin, which is silent where Concierge does not stand. `(not built yet)`
- A site that refused is remembered, so that no other command asks it again at once. `(not built yet)`
- A script runs on a schedule; when it fails, one agent looks for the cause and no second one starts. `(not built yet)`
- An agent on another computer asks for something and gets the result with what is missing. `(not built yet)`
