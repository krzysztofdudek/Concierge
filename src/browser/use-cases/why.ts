import { firstLine, hush, kindOf, type Refusal } from '../../shared/domain/refusal.ts';
import { safe, safeText, type Safe } from '../../shared/domain/secrets.ts';
import type { Command } from './command.ts';

/**
 * Keeps the whole reason of a failure of a quiet profile. `here` is what this computer says of it, `there` what another
 * one hears, which names no folder of this one.
 */
export async function keepReason(command: Command, reason: Safe, said: Safe): Promise<{ here: Safe; there: Safe }> {
  const name = command.profile;
  if (name === undefined) return { here: said, there: said };
  // Its own full stop would stand before the semicolon.
  const first = safe`${said.replace(/\.$/, '')}`;
  try {
    const file = await command.profiles.keepWhy(name, command.clock.now(), reason);
    return { here: safe`${first}; the whole reason is in ${file}`, there: safe`${first}; the whole reason is kept on ‹computer›, in data/local/why/${name}/` };
  } catch (e) {
    // Any reason, such as a full disk: the command still ends with its own sentence.
    const lost = safe`${first}; the whole reason could not be written (${(e as NodeJS.ErrnoException).code ?? 'unknown'})`;
    return { here: lost, there: lost };
  }
}

async function keptWhy(command: Command, reason: Safe, said: Safe): Promise<Safe> {
  const { here, there } = await keepReason(command, reason, said);
  return command.fence ? there : here;
}

/** A refusal as the command says it: for a quiet profile its kind, and the file that holds the whole reason. */
export async function quietly(command: Command, refusal: Refusal): Promise<Refusal> {
  if (!command.quiet || refusal.kept) return refusal;
  const hushed = hush(refusal);
  const why = await keptWhy(command, refusal.why, hushed.why);
  return { ...hushed, why, hushed: why, kept: true };
}

/** What was thrown, as the command says it. A quiet profile keeps its reason once, however far up it is caught. */
export async function thrownBy(command: Command, e: unknown): Promise<Safe> {
  const reason = safeText(firstLine(e));
  if (!command.quiet || reason === command.thrown) return reason;
  return (command.thrown = await keptWhy(command, reason, kindOf(e)));
}
