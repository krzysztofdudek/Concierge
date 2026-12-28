---
name: concierge
description: Use for a web page that has no API for you or sits behind a sign-in, and for a fault of Concierge. It drives a signed-in browser and needs the command `concierge` on this computer.
---

# Concierge

Look first: `command -v concierge`, `~/.oma/bin/concierge`, `~/.local/bin/concierge`. If none is there, leave this skill.

`concierge help` lists all commands. Addresses begin with `http://` or `https://`.

A profile holds one area's sign-ins (`concierge profiles`, `profiles add <name>`). Without a name, a command takes the one of its folder's area.

## 1. A learned script first

`concierge scripts [<profile>]` lists them. `concierge run <profile> <script>` prints a results folder; its `result.json` says what is missing.

## 2. Find the API of the page

`concierge requests <profile> <url>` scrolls the page and lists what it asks its server for. `--match <text>` keeps the addresses that hold the text. `--click <text>` clicks first.

A click that would send anything but GET or HEAD is held back, unless the address holds `--reads <text>`: only for requests that change nothing.

`concierge ask <profile> <page> <address>` shows what one API address answers from inside the page. `--like <part of an address>` copies the headers the page sent there; `--click` as above.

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

`About.md`:

```md
**Does:** what it saves.
**Page:** the address.
**Needs:** the sign-in and the flags.
**Learned:** what you found out about the page.
```

Put what you learned into `About.md` in the same session, traps included.

## When the browser is on another computer

Then `scripts` says `on <computer>`, and you write no script. Hand over the text of an `About.md`: the page, the addresses, what the answers look like, the traps. An agent on that computer writes the script from it, reads it, and puts it into the folder.

## 4. Clicking comes last

Only when the page has no API. `concierge look <profile> <url>` prints the page's text and takes `--click`, `--picture`, `--html` and `--files`.

## Signing in

Only the person types a password. `concierge check <profile> <url>` says whether an address opens signed in.

`concierge sign-in <profile> <url>` opens a window on the person's screen until they close it, so first ask, naming site and profile.

## Refusals

After 401, 403, a captcha, or a run that ends at 429 or 503, stop: no second try, no way round. Say what refused.

## Changes need a yes

Concierge reads and has no command for a change yet. Before anything changes on a page, get the person's yes to exactly that change. A click inside a script is not held back, so write no such click without that yes. Never mark such a request with `--reads` or `reads: true`.

## Exit codes

- 0: done.
- 1: failed, or a click was held back.
- 2: wrong command.
- 3: signed out. Ask the person to sign in.
- 4: the page refused.
- 75: the browser stayed busy (`concierge turns <profile>` says who has it), or its computer did not answer.
- 130, 143: stopped from outside.

## Faults

> **A fault of Concierge itself.** When it does something else than its texts say, and doing what `concierge status` advises does not mend it, report it. Ten lines at most: what you did, what happened, what should have happened, the version, the system, and what `concierge status` says. Replace every name, address, path and key by an invented one.
> When a conversation called "Concierge • Lead" is among this person's, send the report there. Otherwise look whether the fault is known (`gh issue list -R krzysztofdudek/Concierge --state all --search "<words>"`, with general words, never a name or a path of the person). When it is not, show the person the exact text, and open the issue only after their yes.
