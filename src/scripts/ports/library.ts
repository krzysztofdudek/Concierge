export type Script = (tools: Record<string, unknown>) => unknown;

export type Library = {
  /** The learned scripts, each with the text of its About.md, or null without one. */
  list(): Promise<{ folder: string; scripts: { name: string; about: string | null }[] }>;
  /** One by its name, or by the path of its folder. */
  load(script: string): Promise<{ run: Script } | { missing: string } | { broken: string }>;
};
