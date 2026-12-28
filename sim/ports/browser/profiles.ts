import { keepsWindow, languageOf } from '../../../src/browser/domain/profile.ts';
import type { Profiles } from '../../../src/browser/ports/profiles.ts';
import { ownScripts, quietProfile, withoutProfile } from '../../../src/shared/domain/config.ts';
import type { Computer } from '../computer.ts';

export const simulatedProfiles = (computer: Computer, pid: number): Profiles => {
  const wrote = (what: string, profile: string) => {
    computer.writes.push({ pid, what, profile });
    computer.touch();
  };
  return {
    async list() {
      await computer.gate(pid);
      return [...computer.profiles.keys()].sort();
    },
    async add(name) {
      await computer.gate(pid, 'add');
      if (!computer.profiles.has(name)) {
        computer.profiles.set(name, { cookies: new Map(), state: null, unsigned: true });
        wrote('add', name);
      }
      return null;
    },
    async mend(name) {
      await computer.gate(pid);
      computer.writes.push({ pid, what: 'mend', profile: name });
      return null;
    },
    async has(name) {
      await computer.gate(pid);
      return computer.profiles.has(name);
    },
    async keepsWindow(name) {
      await computer.gate(pid);
      return keepsWindow(computer.config, name);
    },
    async quiet(name) {
      await computer.gate(pid);
      return quietProfile(computer.config, name);
    },
    async language() {
      await computer.gate(pid);
      return languageOf(computer.config);
    },
    async ownScripts(name) {
      await computer.gate(pid);
      return ownScripts(computer.config, name);
    },
    async signedIn(name) {
      await computer.gate(pid);
      return computer.profiles.get(name)?.unsigned !== true;
    },
    async noteSignIn(name) {
      await computer.gate(pid);
      const profile = computer.profiles.get(name);
      if (!profile) return;
      delete profile.unsigned;
      wrote('signed in', name);
    },
    async trouble() {
      await computer.gate(pid);
      return computer.trouble;
    },
    async setAside(name) {
      await computer.gate(pid, 'set aside');
      const profile = computer.profiles.get(name)!;
      computer.profiles.delete(name);
      computer.aside.push({ name, profile });
      computer.why.delete(name);
      wrote('set aside', name);
      return profile.link ?? null;
    },
    async keepWhy(name, _at, reason) {
      await computer.gate(pid, 'why');
      computer.why.set(name, [...(computer.why.get(name) ?? []), String(reason)].slice(-20));
      return `${computer.home}/.oma/concierge/data/local/why/${name}/${computer.why.get(name)!.length}.txt`;
    },
    async leftovers() {
      await computer.gate(pid);
      return [...new Set(computer.aside.map((one) => one.name))].sort();
    },
    async erase(name) {
      await computer.gate(pid, 'erase');
      if (computer.stuck) return computer.stuck;
      computer.aside = computer.aside.filter((one) => one.name !== name);
      wrote('erase', name);
      return null;
    },
    async dropSettings(name) {
      await computer.gate(pid, 'drop settings');
      if (!keepsName(computer.config, name)) return;
      computer.config = JSON.parse(withoutProfile(JSON.stringify(computer.config), name));
      wrote('drop settings', name);
    },
  };
};

const keepsName = (config: unknown, name: string) => Object.hasOwn((config as { profiles?: object } | null)?.profiles ?? {}, name);
