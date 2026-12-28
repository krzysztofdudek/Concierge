// The exceptions of the law. Each one lets something through, so each is a decision of the person who owns the project.

/** Packages without any contact with the outside that the inner rings may import, such as a library for decimals. */
export const PURE_PACKAGES = [];

/** What a test of behaviour may import from outside the repository. */
export const TEST_PACKAGES = ['node:test', 'node:assert', 'node:assert/strict'];

/**
 * Ports with no simulated side, as '<area>/<port>': 'why its real side does no harm in a simulator'. The simulator
 * takes the real one; the law then needs a type for the simulator file that does.
 */
export const REAL_ONLY = {};

/**
 * What the domain and the use cases may throw, with the end of the path of the file that declares it: a fault, which
 * only a defect can cause. An application that throws one named kind of refusal, and answers it at one door, adds it.
 */
export const THROWN = { fault: 'domain/fault.ts', stop: 'shared/domain/stop.ts' };

/** Those of THROWN that only the files of one folder may throw. `stop` ends a script of the person from inside `call`, `step` or `save`. */
export const THROWN_ONLY_IN = { stop: 'src/scripts/use-cases/' };

/** Words of the simulator's kind that mean something in the product, as 'demo': 'the visit where a tool is shown'. */
export const OWN_WORDS = {};

/** Real addresses the product knows by name, as 'host': 'why a world or a test has to name it'. */
const SIGN_IN = (whose) => `the product knows ${whose} sign-in page by this host, and a test of that has to name it`;
export const KNOWN_PLACES = {
  'login.microsoftonline.com': SIGN_IN("Microsoft's work"),
  'login.microsoft.com': SIGN_IN("Microsoft's"),
  'login.live.com': SIGN_IN("Microsoft's personal"),
  'accounts.google.com': SIGN_IN("Google's"),
  'appleid.apple.com': SIGN_IN("Apple's"),
  'idmsa.apple.com': SIGN_IN("Apple's second"),
};
