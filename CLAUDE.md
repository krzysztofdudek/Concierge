# Working on Concierge

- Before you write code for a feature or a change, open the skill `drawing-board`. Say so in every order that hands such work on. Design: `docs/design.md`. Architecture: `docs/architecture.md`. Law: `.lawcheck/`. Whoever writes code does not touch the law, new types included.
- Before you write, speed up, mend, move or take away a test, or touch a simulator, open the skill `proving-ground`. Say so in every order that hands such work on.
- One thing of both skills is left out here: nobody plants faults or mistakes on purpose, not in the code, the tests or the design. Everything else in them holds.
- To run Concierge with nothing real behind it: `node sim/main.ts demo`.
- After the tests, try the change live on a real computer.
- This repository is public: no name, address, path or system of a real person, computer or company in it.
- On a computer that a person works on, no test, contract, demo or agent opens a window or takes the focus. What needs a visible window runs on a Linux machine with a virtual screen, or once, at a time the person agreed to.
- The tests of the real browser run on Linux. On a computer that a person works on, no test and no try by hand starts a browser; what only a Mac can show is looked at once, headless, and the browser is ended at once.
- A release changes the version in `package.json`, `src/shared/domain/version.ts` and the plugin manifests together.
