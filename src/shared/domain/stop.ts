import type { Refusal } from './refusal.ts';

/** Ends a script of the person from inside `call`, `step` or `save`. Only `run` catches it. */
export const stop = (refusal: Refusal) => Object.assign(new Error(refusal.why), { name: 'Stop', refusal });
