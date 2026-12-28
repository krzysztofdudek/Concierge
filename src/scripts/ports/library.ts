export type Script = (tools: Record<string, unknown>) => unknown;

/** The two halves of `write.mjs`. */
export type Writer = { plan: Script; change: Script };

export type Library = {
  /** The learned scripts of a profile, or of the general folder, each with the text of its About.md, or null without one. */
  /** `within` leaves out what a link takes out of the folder. */
  list(profile: string | null, within?: boolean): Promise<{ folder: string; scripts: { name: string; about: string | null; writes: boolean }[] }>;
  /** The `write.mjs` of one, by its name or the path of its folder. */
  writer(script: string, profile: string): Promise<{ writer: Writer; folder: string } | { missing: string } | { broken: string }>;
  /** One by its name, or by the path of its folder. */
  load(script: string, profile: string, within?: boolean): Promise<{ run: Script; folder: string } | { missing: string } | { broken: string } | { outside: string }>;
};
