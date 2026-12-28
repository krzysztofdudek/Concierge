// An agent program ends every process that carries the marks of its session in the environment, and tokens stand there.
// So what Concierge starts gets only what it needs.
const NEEDED = ['HOME', 'USER', 'LOGNAME', 'PATH', 'SHELL', 'TMPDIR', 'TZ', 'LANG'];
// Not every `LC_` name is of a locale: some carry a session's mark over ssh.
const LOCALE = /^LC_(ALL|ADDRESS|COLLATE|CTYPE|IDENTIFICATION|MEASUREMENT|MESSAGES|MONETARY|NAME|NUMERIC|PAPER|TELEPHONE|TIME)$/;
const ON_LINUX = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS',
  'XMODIFIERS', 'GTK_IM_MODULE', 'QT_IM_MODULE', 'PULSE_SERVER', 'LD_LIBRARY_PATH'];
const PROXY = /^(https?|ftp|all|no)_proxy$/i;

export function carried(env: Readonly<Record<string, string | undefined>>, linux: boolean, more: readonly string[] = []): Record<string, string> {
  const kept = (name: string) => NEEDED.includes(name) || LOCALE.test(name) || PROXY.test(name) || more.includes(name)
    || (linux && (ON_LINUX.includes(name) || name.startsWith('XDG_') || name.startsWith('FONTCONFIG_')));
  return Object.fromEntries(Object.entries(env).filter((one): one is [string, string] => one[1] !== undefined && kept(one[0])));
}

// What a session of an agent leaves in the environment. A program of the person is not to be taken for a part of it.
const MARK = /^(AI_AGENT$|AGENT_|LC_AGENT_|CLAUDECODE$|CLAUDE_(PID$|EFFORT$|AGENT_|CODE_(ENTRYPOINT|EXECPATH|SESSION|CHILD|MESSAGING|SSE_PORT|TASK_LIST))|CODEX_(SANDBOX|THREAD)|COPILOT_(CLI$|AGENT_)|CURSOR_AGENT$|GEMINI_CLI$|T3CODE_)|(?<!^XDG)_(SESSION|THREAD)_ID$/;

/** The person's own environment, for a program that is theirs. */
export const unmarked = (env: Readonly<Record<string, string | undefined>>): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter((one): one is [string, string] => one[1] !== undefined && !MARK.test(one[0])));
