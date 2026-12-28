/** The name of the queue of one script of one profile. A profile's name has no dot, so it is never a profile's. */
export function laneOf(profile: string, folder: string): string {
  let hash = 2166136261;
  for (const sign of folder) hash = Math.imul(hash ^ sign.codePointAt(0)!, 16777619) >>> 0;
  const name = folder.split('/').pop()!.replace(/[^\w-]+/g, '-').slice(0, 40);
  return `${profile}.${name}.${hash.toString(16)}`;
}
