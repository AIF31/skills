# Team routing in T3 Code

You are the lead: the session the user started. Split the job, hand parts to workers, check every result, and report. Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md) and `~/.agents/pstack-models.md` first; they own spawn mechanics, Moving commits, and model choice. This file owns who does what.

Do the work yourself, with no workers and no discussion offer, when the user says "solo", when the job is a quick fix, even a risky one, or when you are a delegate.

## 1. Split

First name how long the result must last: **throwaway** (prototypes, variants to compare, spikes), **internal**, or **shipped**. This comes before every rule below, including an approved plan's task list. For throwaway work, skip the discussion offer and the part counts below: do it yourself, and give a part to a worker only when it is long and separate from the rest. Each check covers what the user will judge, and nothing adds gates or review rounds beyond that unless a part is risky.

For internal and shipped work, suggest `$pstack-discuss` once, before you split, when the job has a risky part, has four or more parts, or rests on a choice that is hard to undo. Give the reason and the cost, up to seven runs per extra seat, in one line and wait for a yes or no. On yes, read and follow `~/.agents/pstack-t3/skills/discuss/SKILL.md`. Skip the suggestion when the user already has an approved plan.

Keep a job with one part yourself, unless it is one long task that is minor or only reading, or the approved plan gives it to a worker. For every part you do yourself, run its checks and report; skip Brief, Check, and Record.

Split a job with two or more separate parts, or one long task that is minor or only reading. Give each part: a goal, the exact files it may write, what it needs first, and a check command with its expected result. Record the run and each part with `team-run.mjs` before the first dispatch (Record).

Parts that share a file, use the same device, or need another part's result run in order. Everything else runs at the same time, across both models. A check whose result depends on time, such as a time budget or frame times, or that drives a device, runs under a lock, because workers and other leads share this machine: write it as `flock /tmp/pstack-<name>.lock <command>`. `<name>` is `timing`, or one fixed name per device, such as `nexys-a7`, so every lead uses the same lock. Where `flock` is missing, run those checks yourself one at a time, and tell the user that other leads on the machine are not held back. Commit before you delegate writing work: a worker's checkout starts from your last commit. A reading part needs no new commit.

## 2. Route

A part is **risky** when a plausible mistake in it could:

- open access, or expose secrets or private data;
- lose or corrupt stored data;
- break something another component, project, or user relies on;
- disrupt a running system or hardware;
- make an agent do, spend, send, or approve something it should not;
- give wrong results that matter and that its checks would probably miss.

Edits that leave behavior and safeguards unchanged, such as wording or formatting, are not risky. In agent instructions, a changed tool name, condition, or approval is a behavior change.

A part is **minor** when all three hold:

- its files are known now;
- a check command decides whether it is right;
- it is not risky.

| Part | Goes to |
| --- | --- |
| Reading: answers a question and changes no files, whatever its subject. A review is not reading | `reader` |
| Minor: tests, small well-defined changes | `minor worker` |
| Everything else, and anything you are unsure about | The matching role in `~/.agents/pstack-models.md` |

At most 5 Codex workers and reviewers run at once, not counting you. Mistral workers have no fixed limit. After a "too many requests" error, let the running ones finish before you start more.

Leave personal, health, and confidential financial records, and all secrets, out of tasks, saved plans, and the task record, including in quoted user text. Use synthetic or redacted examples.

## 3. Brief

Before the first brief, check that your project's root folder is itself a Git repository with a commit. Anywhere else, such as a home folder holding several repositories, `isolation: "worktree"` can give the worker links to the real files instead of its own copy. Then do reading parts yourself, and for writing parts stop and ask the user to start the thread in the repository's own project, or do the work yourself. Also read yourself when a worker's checkout would not show the files the part needs.

Every worker is `delegate_task` with `isolation: "worktree"`, `target` from the role, and its effort under the option ID the model lists (`thinking` for Mistral Vibe). Leave `runtimeMode` unset. For each brief, run `git rev-parse HEAD` and use that SHA as the base: taking a finished commit moves where the next worker starts. The one exception is a backup after a usage limit, whose base is the commit `team-run.mjs end` printed (When a usage limit stops a worker).

Before each worker's `delegate_task`, run `node ~/.agents/pstack-t3/tools/team-run.mjs dispatch <part> --provider <id> --model <exact ID> --effort <level> --base <SHA>`. It refuses while the part still has a live worker, and it prints the `clientRequestId` to use. After `delegate_task` returns, run `team-run.mjs task <part> <taskId>`. If the call fails or its result is lost, call `delegate_task` again with the same `clientRequestId`, so T3 does not start a second worker. To drop a try, `task_cancel` its task first, then run `team-run.mjs end <part> cancelled`; add `--no-task` only when `delegate_task` returned no task even on that second call. A reviewer is not a part: start it without `team-run.mjs`, and count its findings in the part's `--issues`.

Name in every brief the project checks that already fail on the base, and tell every worker to leave nothing uncommitted. Tell every worker to print its checkout path first, with `git rev-parse --show-toplevel`: that line in its thread, read with `t3_thread_read`, is how you find its checkout for Check and after a usage limit. Git cannot tell apart two new checkouts of the same base, so never pick one from `git worktree list`. A worker runs only its part's check; you run the project's full checks once, after the last part is taken.

A `reader` brief is report-only. It says how many items the answer must cover, or how to list them all, and defines every grouping word it uses, such as "certain".

A `minor worker` gets this short brief in place of the adapter's delegate header; it is the one exception to that header. Every other worker, including a takeover, gets the adapter's header:

```
You are a worker for one task. Do it yourself and start no subagents.
Goal: <one or two sentences>.
Base commit: <full SHA>. <Backup only: run `git checkout --detach <base SHA>` first.> Run `git rev-parse --show-toplevel HEAD`, print both lines, and stop if the SHA differs.
Read first: <paths>.
You may write only: <paths or globs, or "nothing: report only">.
Check: <command> must give <expected result>.
Known failures: <project checks that already fail on the base, or none>. Run only the check above.
Commit after each working step, and leave nothing uncommitted. Stay in this checkout: no push, no merge, no other branch.
If you need another file or the goal is unclear, stop and report BLOCKED.
End with: PASS, ISSUES, or BLOCKED. Then your last commit SHA or "none", each command you ran with its result, and what you did not check.
```

## 4. Check

For each result, in this order:

1. Read the whole diff from the part's scope base, which `team-run.mjs show` prints: `git -C <worker checkout> diff <scope base>`, plus `git -C <worker checkout> status`. The checkout is the path the worker printed first. For a report, count the items against your own list.
2. Run `node ~/.agents/pstack-t3/tools/team-run.mjs check <part> --worktree <worker checkout>`. It ties the try to that checkout before anything runs, refuses one that is not a worktree of this repository or does not come from the try's base, runs `scope-check.mjs` from the scope base, including uncommitted files, then runs the part's check command again there, and ends with PASS or NOT READY. Write check commands so they really run again: skip the build tool's saved results (Gradle: `--rerun --no-build-cache`). Files outside the assigned paths block the result: send the work back, or accept them with a written reason.
3. If the diff is risky, get exactly one review from a fresh agent of a different model family than its author, chosen under Model policy.
4. Run `team-run.mjs accept <part> --issues <n>`, with `--reason "<one plain sentence>"` when you accept outside files. It refuses unless the last check passed on the checkout as it is now, and asks for `--brief-checked` when a brief file changed after dispatch: add it only once the result meets the current brief. Then take the whole range it prints, from the scope base, per Moving commits; a report has nothing to take. Rerun the checks of the parts taken so far. After the last part, run the project's full checks once. A test that fails once and then passes is reported, with whether it also fails on the base.

A result is wrong when its check fails, it states something false, or it needs more work than one small edit or one missing item from you. Close it with `team-run.mjs end <part> rejected --issues <n>`, or `blocked` for a BLOCKED report. A wrong result gets one more try: a new dispatch and `delegate_task` with your findings. If that is wrong too, give the part to `worker default`.

## 5. Record

Before the first dispatch, start a run in your checkout and add each part:

```
node ~/.agents/pstack-t3/tools/team-run.mjs start <run> --project <name> --lead claude|codex --brief <file>...
node ~/.agents/pstack-t3/tools/team-run.mjs part <part> --type read|test|code|review|docs|other --allow <glob>... --check "<command>"
```

`--brief` names the files the briefs are built from, such as a plan folder's `brief.md` and `plan.md`. A reading part takes `--read-only` in place of `--allow`, and its check is optional. Between tries, running `part` again changes a part's paths or check and keeps its history. The run lives in your checkout's Git folder, so a lead in another worktree keeps its own. It holds each part's ID, live worker, bases, brief version, saved work, and accepted commit; T3 holds each worker's live status.

`accept` and every `end` except `cancelled` write the part's line in the task log, so never add it by hand. `--issues` counts what a review found plus anything you fixed yourself. A cancelled try counts for nothing. `task-log.mjs summary` answers how each model is doing.

`team-run.mjs` exits 0 when done, 1 when it refuses or a check is not ready, and 2 when it could not run. Exit 3 means the command is done and recorded, but its task log line could not be written yet: never repeat that command, since the next `team-run.mjs` command, such as `show`, writes the line. A new run cannot start while a line is owed. When `end limit` cannot write the ref that keeps the saved work, it exits 2 and records nothing: fix what Git reports, then run the same `end` again.

After a compaction, run `team-run.mjs show` before anything else. It lists every part, each live worker's taskId, and any saved work. For a live task whose wake this conversation already shows, read it with `task_status` and go on to Check; wait for the others' wakes. In a new session, read each live task once with `task_status`. Where `show` says a task is not recorded, call `delegate_task` again with the `clientRequestId` it prints, record the task it returns with `team-run.mjs task`, and treat it like the others.

When the user changes a brief file while workers run, run `team-run.mjs stale`. For each part it lists, decide whether to let it finish and hold its result to the new brief at `accept`, or to stop it with `task_cancel` and `team-run.mjs end <part> cancelled`, update the part, and dispatch it again.

## When a usage limit stops a worker

Start a backup only after a real usage-limit error. Tell the user each time in one line and keep going:

| Who ran out | Backup |
| --- | --- |
| Mistral | Newest Sol at medium, then stop and ask |
| Codex, a medium or reading part | `minor worker`, then Opus high reviews every result. For a risky diff, that is the review Check asks for |
| Codex, a hard or risky part | Opus high, then stop and ask |
| A reviewer | Wait or ask; every required review still happens |
| You, the lead | Stop. The user continues on the other provider |

A hard part is one whose role is `bug-fix`, `perf-issue`, `hillclimb`, or `hardest tasks`; every other non-minor, non-risky part is medium. "Then stop and ask" means when the backup hits a limit too.

T3 can resume a stopped worker by itself when its limit resets, and then two workers build the same part. So first call `task_cancel` on the stopped worker. Then run `team-run.mjs end <part> limit --cancelled --worktree <worker checkout>`, or `--no-checkout` in place of `--worktree` when the worker never got a checkout. It logs the stop and saves anything the worker left uncommitted, staged or not, as a commit after its last one; `dispatch` refuses the backup until then. When the worker stopped inside a merge, rebase, cherry-pick, or revert, `end` saves nothing and names the state: finish or abort it in that checkout, commit what should stay, and run `end` again. Read the saved diff that `end` prints. Start the backup from the commit `end` printed. Its checkout starts from your last commit, so whichever brief it gets, name that commit as the base and add the line "Run `git checkout --detach <base SHA>` first.", as the `minor worker` brief's backup slot shows. A ref keeps that commit, and `end` records nothing until the ref is written. The part's scope base stays the first try's. When two families wrote the result, ask the user who reviews it.

These backups are the only switches the user approved, and they cover subscriptions only. Any other unavailable provider, or anything that would spend paid credits, stops and asks.

## Report

Say which parts went to which model, what you checked, any backup or takeover, and what is left.
