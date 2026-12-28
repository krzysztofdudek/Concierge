export function parseAbout(text: string): { does: string; page: string } {
  const field = (label: string) => new RegExp(`^[*_#\\s-]*${label}[*_\\s]*:[*_\\s]*(.+?)\\s*$`, 'im').exec(text)?.[1];
  const first = text.split('\n').map((line) => line.trim()).find((line) => line && !line.startsWith('#'));
  return { does: field('does') ?? first ?? '', page: field('page') ?? /https?:\/\/[^\s)>,]+/.exec(text)?.[0] ?? '' };
}
