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
