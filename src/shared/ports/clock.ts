export type Clock = {
  now(): number;
  /** Until the condition holds, which may ask something outside; false when `until` passed first. */
  wait(condition: () => boolean | Promise<boolean>, until: number): Promise<boolean>;
};
