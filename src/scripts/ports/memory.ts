/** What a script keeps between two runs, for each profile and script by itself. It stays on this computer, closed to others. */
export type Memory = {
  read(profile: string, script: string, part: 'memory' | 'headers'): Promise<string | null>;
  write(profile: string, script: string, part: 'memory' | 'headers', text: string): Promise<void>;
  /** The headers of pages that the scripts of a profile kept. */
  forgetHeaders(profile: string): Promise<void>;
  /** All that the scripts of a profile kept. */
  drop(profile: string): Promise<void>;
};
