# Templates for the lead

Paths are absolute in every message, because a session works in its own checkout. Leave out what Team routing keeps out of tasks and saved plans.

## Milestone file

```
# NN <name>

Result: <one sentence: what a person can see or run when it is done>
Contents: <what it includes>
Needs: <milestones that must be merged first, or none>
Owns: <folder globs, tests included>
Contracts: <shared types or interfaces it uses or provides>
Files today: <file:line of what it builds on, or none>
Rules: <exact rules, formulas, and limits, or none>
Decide first: <what must be settled before it starts, or none>
Risk and effort: <normal: medium | risky: high, and why>
Demo: <steps, and what is seen>
Check: <command for only the tests this milestone touches> gives <expected result>
Out of scope: <what looks related and is not>

## Result
<The lead fills this in at the merge: commit, reviewer, demo seen, what is left.>
```

## State file

`state.md` is rewritten in place and stays under 60 lines. History goes to `log.md`, one line per decision, merge, accepted outside edit, or model switch. Read `log.md` only to answer a question about the past.

```
# State: <job>

You are the lead of $pstack-orchestrate. Read ~/.agents/pstack-t3/skills/orchestrate/SKILL.md, then this file, then sweep.
Project: <path>. Working branch: <name> in <checkout>, at <sha>. Main branch: <name>.
Sessions at once: <n>. Logins: <instances>. Builder: <model>. Reviewer: <model>, then <model>, then <same family>.
Merges since the last joined review: <n>. Timed check: <id or none>.
Waiting on the user: <nothing, or the question>.
Next: <the next action>

How the user wants this done (their words, newest last, at most 10 lines):
- <order>

| NN | Thread | Login | Effort | Branch | State | Commit | Run | Review |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
```

State is one of: waits, ready, building, checking, in review, fixing, merged, blocked. Run is `first` or `later`. Review is the task id, then the reviewer's model and round, with `same-family` when it applies.

## Launch message

```
You build milestone <NN> (<name>) of <job>: <result in one sentence>.
Start commit: <full SHA> on branch <branch>.
Read <job folder>/rules.md and follow it, then <full path of the approved milestone file>.
You may write only: <globs>.
<Anything this milestone needs that neither file says.>
End your turn with the report from rules.md. Send no message to another thread in this run.
```

## Later message

For findings, changes, new rules, a requested merge, and "continue" after a limit. Mode `auto`.

```
<What to do, with commits and numbered findings.>
When you finish or are blocked, send your report to thread <lead thread id> with t3_thread_send, mode queue. Do it before you end your turn: nothing else tells the lead that you stopped.
```

## Reviewer brief

`delegate_task`, `role: "review"`, async, with `isolation: "worktree"`, or `"shared"` for a Gemini reviewer.

```
You are the independent reviewer of one milestone. Do it yourself and start no subagents.
Author: <model>. Run `git checkout --detach <head SHA>` first and stop if it fails. The work is <base SHA>..<head SHA>.
You only read files and run git. Do not edit, install, build, run tests, or start services: a request for permission would stop you, and nobody would see it.
Read: <full path of the milestone file>, <job folder>/rules.md, <contracts>.
The lead already ran these checks: <commands and results>.
<Second look only, for a fix that redesigned a risky part: the finding, the answer, and the commits that fix it. Check that fix and what it touches, nothing else.>
Report only problems that give a wrong result, lose or expose data, break something else, or miss the milestone's result. For each: severity, file and line, a concrete example that fails, and the smallest fix. No style, no extra features.
End with: PASS, ISSUES, or BLOCKED, and what you did not check.
```

For `shared`, the second and third line are instead:

```
Author: <model>. The work is <base SHA>..<head SHA>. The checkout you start in is on another commit: open no project file from disk and run no `git checkout`. Read only with `git diff <base SHA>..<head SHA>`, `git show <head SHA>:<path>`, and `git grep <pattern> <head SHA>`. The milestone file and rules.md you read from disk.
You only run those Git commands and read those files. Do not edit, install, build, run tests, or start services: a request for permission would stop you, and nobody would see it.
```

When your own checkout is a Git worktree, a Gemini reviewer cannot run Git in it either: paste the output of `git diff <base SHA>..<head SHA>` into the brief.

## Joined review brief

The reviewer brief, with these changes: the work is <SHA of the last joined review>..<working branch SHA>, it reads every milestone file merged so far, and it looks for what a review of one milestone cannot see:

```
- the same figure or rule calculated in two places;
- a write that can happen twice, or that one milestone does and another undoes;
- contracts, test data, or names that two milestones understand differently;
- a path a person follows across milestones that breaks in the middle;
- milestones <list>, which only a model of the author's own family has reviewed: read those in full, by their merge commits when they are older than this range.
```
