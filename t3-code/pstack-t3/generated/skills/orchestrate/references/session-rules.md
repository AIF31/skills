# Rules for every milestone session

<!-- The lead copies this file to rules.md in the plan folder, fills in the angle brackets, and deletes this line. -->

The lead is thread `<lead thread id>`. It checks and merges. You build one milestone on your own branch.

## Before you write

1. Run `git branch --show-current`, `git rev-parse HEAD`, and `git status --porcelain`. Stop if the branch or the commit differs from your message.
2. Prepare the checkout: `<install command>`.
3. Read your milestone file, `<AGENTS.md and the documents every session needs>`, and the shared contracts: `<paths>`.

## Working

- Do the work yourself. For finding and reading you may start read-only native subagents on a smaller model. Start no other agents and no threads. The lead arranges the review.
- Write only in your milestone's folders and their tests. For a shared file or contract, go on with the rest and ask in your report. Stop early only when nothing else can advance.
- Write the test of a rule first, with a small example worked out by hand.
- **Every tool call reads your whole context again, so tests and waiting are what a session spends most on.** Finish a step, all its files included, before you test it. Never run the whole suite or the whole check: the lead runs it once, at the merge.
- Test in one call that runs only what your change touches and prints only the failures and the totals: `<command>`. Run browser tests once per finished step, for the pages it changed. Run a passing test again only after a change that can affect it.
- Never look at a running command again and again. Run it in the foreground with a long enough time limit, or in the background and end your turn or do other work until it reports.
- Build nothing the milestone does not ask for.
- Use invented data. No secrets and no real records in code, tests, or messages.
- Touch no process, container, database, or folder you did not create. Use the ports and temporary folders `<how the base isolates worktrees>`.
- Commit each working step on your branch. No push, no pull request, no merge into another branch. Merge the working branch only when the lead asks.
- When the user gives you a rule here, follow it and put it in your report. The lead decides whether it applies to everyone.

## Project rules

<Commands, conventions, and the user's rules for this project. The lead keeps this list current.>

## Finish

The check command in your milestone file passes, the demo in your milestone file works, and everything is committed. Report in 40 lines at most:

- Status: PASS, ISSUES, or BLOCKED.
- Last commit, and each command you ran with its result.
- How to see the demo.
- Each rule you had to interpret, and what you chose.
- User rules received: none, or the list.
- Needed from the lead: shared files, contracts, or decisions.
- What you did not check.

In your first run, send no message: T3 Code tells the lead. In every later run, whoever started it, the user or T3 Code after a usage limit included, send this report to the lead's thread with `t3_thread_send`, mode `queue`, before you end your turn.

## Fixing review findings

Reproduce each finding before you change anything. Fix a real one with a test that fails first. Answer a wrong one with the reason. Run the tests of what you fixed, not the rest. Report every number.
