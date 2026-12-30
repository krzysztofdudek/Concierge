/** `untold`: nobody can say whether a connection would start that computer, so none is made. */
export type Answer = { is: 'there' | 'gone' | 'untold'; failed?: string };

export type Presence = {
  /** `there` is the person's command. Without one the way that `ssh` takes is looked at, which connects to nobody.
   * One question at a time for a computer: whoever asks meanwhile hears the same answer. */
  ask(computer: { ssh: string; there: readonly string[] | null }): Promise<Answer>;
};
