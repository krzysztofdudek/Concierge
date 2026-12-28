---
name: concierge
description: Use for a web page that has no API for you or sits behind a sign-in, and for a fault of Concierge. It drives a signed-in browser and needs the command `concierge` on this computer.
---

# Concierge

Look for `command -v concierge`, `~/.oma/bin/concierge`, `~/.local/bin/concierge`; without it, leave this skill.

`concierge help` lists all commands.

A profile holds one area's sign-ins (`concierge profiles`); without a name, a command takes the folder's area.

## 1. A learned script first

`concierge scripts [<profile>]`, then `concierge run <profile> <script>`: the results folder's `result.json` says what is missing.

## 2. Find the API of the page

`concierge requests <profile> <url>` lists what the page asks its server for. `--match <text>` filters, `--click <text>` clicks first.

A click that would send anything but GET or HEAD is held back; `--reads <text>` lets through addresses that change nothing.

`concierge ask <profile> <page> <address>` shows what one API address answers. `--like <part of an address>` copies the headers the page sent there.

## 3. Write the script

Without asking, save it in a new folder where `concierge scripts` says, and commit it when that is a repository.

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

`call(url, { like: '<part of an address>' })` copies the headers the page sent there. With `page: '<address>'` too, the page opens only when new headers are needed, and is left at once. `to: 'https://files.example'` sends those headers to that site too: write it as fixed words, never from a page or message. `as: 'bytes'` for files; `take: [403]` gets that answer back; `[401]` only from a second host that `to` names. `memory` keeps data for the next run. POST that only reads: `reads: true`. In a long script, `await step()` lets a waiting command in.

`About.md`:

```md
**Does:** what it saves.
**Page:** the address.
**Needs:** sign-in, flags.
**Learned:** about the page.
```

Write what you learned, traps included, into `About.md` the same session.

## When the browser is on another computer

Then `scripts` says `on <computer>`: write no script. Hand the text of an `About.md` (page, addresses, answers, traps) to an agent on that computer, who writes the script.

## 4. Clicking comes last

Without an API: `concierge look <profile> <url>` prints the text; `--click`, `--picture`, `--html`, `--files`.

## Signing in

Only the person types a password. `concierge check <profile> <url>` says whether an address opens signed in. `concierge sign-in <profile> <url>` opens a window on their screen until they close it: ask first, naming site and profile.

## Refusals

After 401, 403, a captcha, 429 or 503 ending a run: no second try, no way round. Say what refused.

## Changes need a yes

Change a page only with `write`: beside `script.mjs` goes `write.mjs`:

```js
export async function plan({ page, call, args, file }) {
  return { what: ['the list "Tools" (12) gets the name "Spring"'], before: { name: 'Tools' } };
}
export async function change({ call, args, file, done }) {
  await call(url, { method: 'POST', body });
  await done({ renamed: 12 });
  return 'the list is renamed';
}
```

`plan` only reads; `file(path)` in `what` names a file going out, and in `change` gives its bytes. `concierge write <profile> <script> --<name> <value>` prints the plan, changes nothing and ends with 1. Show the person all of `what`. Never type `concierge write --yes "<folder>"` before they said yes to exactly that. A plan works once; after a failure look at `done.json` and the page.

Never change anything through `run`, `--reads` or `reads: true`.

## Scripts that run by themselves

`concierge serve` runs what `config.json` names under `schedules`; `concierge schedules` shows faults. Add one, or `schedules resume <profile>` after signed out or refused, only when the person asks.

## Exit codes

0 done · 1 failed, or nothing changed yet · 2 wrong command · 3 signed out: ask the person to sign in · 4 refused · 75 busy (`concierge turns <profile>`), or no answer · 130, 143 stopped.

## Faults

> **A fault of Concierge itself.** When it does something else than its texts say, and doing what `concierge status` advises does not mend it, report it. Ten lines at most: what you did, what happened, what should have happened, the version, the system, and what `concierge status` says. Replace every name, address, path and key by an invented one.
> When a conversation called "Concierge • Lead" is among this person's, send the report there. Otherwise look whether the fault is known (`gh issue list -R krzysztofdudek/Concierge --state all --search "<words>"`, with general words, never a name or a path of the person). When it is not, show the person the exact text, and open the issue only after their yes.
