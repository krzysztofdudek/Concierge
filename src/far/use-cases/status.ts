import type { Outcome } from '../../shared/domain/refusal.ts';
import { safe, safeText, type Safe } from '../../shared/domain/secrets.ts';
import { computersOf, needsThere } from '../domain/computers.ts';
import type { Program } from '../../shared/ports/program.ts';

/** Adds to what `status` says on the computer with the browser how it stands with the computers that may use it. */
export async function served(program: Program, base: Outcome, version: string): Promise<Outcome> {
  if (base.ends === 'failed') return base;
  const read = await program.settings();
  if ('broken' in read) return base;
  const { computers, problems } = computersOf(read.config);
  const broken = (why: Safe): Outcome => ({ out: [safe`concierge ${version} is broken: ${why}`], err: [], ends: 'failed' });
  const [problem] = problems;
  if (problem !== undefined) return broken(safeText(problem));
  if (!computers.length) return base;
  const note = await program.noted();
  const names = computers.map((one) => one.name).join(', ');
  if (!note) return broken(safe`"concierge serve" does not run, so ${names} cannot use this browser; start it with "concierge serve", as a service that keeps running`);
  const without = computers.find((one) => note.needsThere.includes(one.name) && !one.there);
  if (without) return broken(safeText(needsThere(without.name)));
  const each = computers.map(({ name }) => (note.off.includes(name) ? `${name} is off` : `${name} ${note.connected.includes(name) ? '' : 'not '}connected`)).join(', ');
  return { ...base, out: [safe`${base.out[0]!}. "concierge serve" runs: ${safeText(each)}`] };
}
