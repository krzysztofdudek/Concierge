/** What the first step of a write saved: the words of the yes, and all it takes to make them again. */
export type Plan = {
  profile: string; script: string; args: Record<string, unknown>;
  /** The folder the first step ran in: a file named by a relative path is seen from there. */
  from: string;
  most?: number;
  what: string[]; before: unknown; files: { path: string; sha256: string }[];
};

export function planned(text: string): Plan | null {
  let plan: Plan;
  try { plan = JSON.parse(text) as Plan; } catch {
    return null; // somebody else's file, or half of one
  }
  const fits = typeof plan?.profile === 'string' && typeof plan.script === 'string' && typeof plan.from === 'string'
    && typeof plan.args === 'object' && Array.isArray(plan.what) && Array.isArray(plan.files);
  return fits ? plan : null;
}

/** One spelling of a value: the order of the names in an answer of a site says nothing. */
const spelled = (value: unknown): string => JSON.stringify(value, (_name, one: unknown) => (one && typeof one === 'object' && !Array.isArray(one)
  ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one));

export function differences(then: Pick<Plan, 'what' | 'before'>, now: Pick<Plan, 'what' | 'before'>): string[] {
  const gone = then.what.filter((one) => !now.what.includes(one)).map((one) => `planned: ${one}`);
  const come = now.what.filter((one) => !then.what.includes(one)).map((one) => `now:     ${one}`);
  const order = !gone.length && !come.length && spelled(then.what) !== spelled(now.what) ? ['the sentences of "what" stand in another order or number'] : [];
  return [...gone, ...come, ...order, ...(spelled(then.before) === spelled(now.before) ? [] : ['what stands there now differs from before.json: see before-now.json'])];
}
