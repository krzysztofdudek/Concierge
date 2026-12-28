import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// A plugin whose script is gone must not fail the session of the program that loads it.
for (const file of ['hooks.json', 'hooks/hooks.json', 'hooks/cursor-hooks.json']) {
  test(`the hook of ${file} runs its script only where it is`, () => {
    const commands = [...readFileSync(file, 'utf8').matchAll(/"command": ("(?:[^"\\]|\\.)*")/g)].map((found) => JSON.parse(found[1]!) as string);
    assert.equal(commands.length, 1);
    assert.match(commands[0]!, /^f=\S+; if \[ -f "\$f" \]; then sh "\$f" \w+; fi$/);
  });
}
