---
name: concierge
description: Use for a web page that has no API for you or sits behind a sign-in, and for a fault of Concierge. It drives a signed-in browser and needs the command `concierge` on this computer.
---

# Concierge

Look for the command first: `command -v concierge`, then `~/.oma/bin/concierge` and `~/.local/bin/concierge`. If none is there, stop and leave this skill: Concierge is not on this computer. Outside PATH, call it by its full path.

## When to use it

Use it for a page with no API for you, or behind a sign-in. `concierge help` lists all commands.

A profile holds one area's sign-ins. `concierge profiles` lists them. `concierge profiles add <name>` makes one. Without a name, a command takes the profile of the area of work of its folder.

## 1. A learned script first

`concierge scripts [<profile>]` lists them, their pages and folder. Run one that fits: `concierge run <profile> <script>`. It prints its results folder. `result.json` there says what is missing.

## 2. Find the API of the page

`concierge requests <profile> <url>` scrolls the page and lists what it asks its server for. `--match <text>` keeps the addresses that hold the text. `--click <text>` clicks first.

A click that would send anything but GET or HEAD is held back. `--reads <text>` lets through addresses that hold the text, for requests that change nothing.

## 3. Write the script

Without asking, save it in a new folder in the one `concierge scripts` names. In a repository, commit it with a plain message.

`script.mjs`:

```js
export default async ({ page, call, step, save, log, args }) => {
  await page.goto('https://quotes.toscrape.com/scroll');
  await step();
  const data = (await call('/api/quotes?page=1')).json();
  save('quotes.json', data.quotes);
  log(`${data.quotes.length} quotes`);
  return { missing: data.has_next ? ['pages from 2 on'] : [] };
};
```

`call(url, { like: '<part of an address>' })` copies the headers that the page sent to that address. For an API that reads by POST: `call(url, { method: 'POST', body, reads: true })`. In a long script, `await step()` between steps lets a waiting command in.

`About.md`, for the next agent:

```md
**Does:** what it saves.
**Page:** the address.
**Needs:** the sign-in and the flags.
**Learned:** what you found out about the page.
```

Put what you learned into `About.md` in the same session, a trap or a broken way included. Replace a wrong line.

## 4. Clicking comes last

Click only when the page has no API. `concierge look <profile> <url>` prints the text of the page. It takes `--click`, `--picture`, `--html` and `--files`.

## Signing in

Only the person signs in and types a password. `concierge check <profile> <url>` says whether an address opens signed in.

`concierge sign-in <profile> <url>` opens a window on the person's screen, so ask before you run it. Name the site and the profile. The command ends when they close the window.

## Pace and refusals

Concierge keeps the pace towards a site by itself.

After 401, 403, a captcha, or a run that ends at 429 or 503, stop: no second try, no way round. Say what refused.

## Changes need a yes

Concierge reads. Before anything changes on a page, get the person's yes to exactly that change. It has no command for a change yet. A click inside a script is not held back, so write no such click without that yes. Never mark such a request with `--reads` or `reads: true`.

## Exit codes

- 0: done.
- 1: failed, or a click was held back.
- 2: wrong command.
- 3: signed out. Ask the person to sign in.
- 4: the page refused.
- 75: the browser stayed busy. `concierge turns <profile>` says who has it.
- 130, 143: stopped from outside.

## Faults

> **A fault of Concierge itself.** When it does something else than its texts say, and doing what `concierge status` advises does not mend it, report it. Ten lines at most: what you did, what happened, what should have happened, the version, the system, and what `concierge status` says. Replace every name, address, path and key by an invented one.
> When a conversation called "Concierge • Lead" is among this person's, send the report there. Otherwise look whether the fault is known (`gh issue list -R krzysztofdudek/Concierge --state all --search "<words>"`, with general words, never a name or a path of the person). When it is not, show the person the exact text, and open the issue only after their yes.
