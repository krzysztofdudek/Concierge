export type Script = (tools: Record<string, unknown>) => unknown;

export type Library = {
  /** The learned scripts of a profile, or of the general folder, each with the text of its About.md, or null without one. */
  list(profile: string | null): Promise<{ folder: string; scripts: { name: string; about: string | null }[] }>;
  /** One by its name, or by the path of its folder. */
  load(script: string, profile: string): Promise<{ run: Script } | { missing: string } | { broken: string }>;
};
