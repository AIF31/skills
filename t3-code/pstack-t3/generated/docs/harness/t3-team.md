# Team routing in T3 Code

You are the lead: the session the user started. Split the job, hand parts to workers, check every result, and report. Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md) and `~/.agents/pstack-models.md` first; they own spawn mechanics, Moving commits, and model choice. This file owns who does what.

Do the work yourself, with no workers and no discussion offer, when the user says "solo", when an approved discuss plan's execution mode is `solo`, when the job is a quick fix, even a risky one, or when you are a delegate.

## 1. Split

Suggest `$pstack-discuss` once, before you split, when the job has a risky part, has four or more parts, or rests on a choice that is hard to undo. Give the reason and the cost, up to seven runs per extra seat, in one line and wait for a yes or no. On yes, read and follow `~/.agents/pstack-t3/skills/discuss/SKILL.md`. Skip the suggestion when the user already has an approved plan.

Keep a job with one part yourself, unless it is one long task that is minor or only reading, or the approved plan gives it to a worker. For every part you do yourself, run its checks and report; skip Brief, Check, and Record.

Split a job with two or more separate parts, or one long task that is minor or only reading. Give each part: a goal, the exact files it may write, what it needs first, and a check command with its expected result.

Parts that share a file or need another part's result run in order. Everything else runs at the same time, across both models. Commit before you delegate writing work: a worker's checkout starts from your last commit. A reading part needs no new commit.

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

Every worker is `delegate_task` with `isolation: "worktree"`, `target` from the role, and its effort under the option ID the model lists (`thinking` for Mistral Vibe). Leave `runtimeMode` unset. Run `git rev-parse HEAD` for every brief and use that SHA as the base: taking a finished commit moves where the next worker starts.

A `reader` brief is report-only. It says how many items the answer must cover, or how to list them all, and defines every grouping word it uses, such as "certain".

A `minor worker` gets this brief in place of the adapter's delegate header. Every other worker, including a takeover, gets the adapter's header:

```
You are a worker for one task. Do it yourself and start no subagents.
Goal: <one or two sentences>.
Base commit: <full SHA>. Run `git rev-parse HEAD` first and stop if it differs. <Backup only: run `git checkout --detach <base SHA>` before that.>
Read first: <paths>.
You may write only: <paths or globs, or "nothing: report only">.
Limits: <every limit the plan sets for this part, counts included, such as "one config file", or "none">.
Check: <command> must give <expected result>. <Full verify: "also run <command> once before you report", or "the lead runs it on the combined result">.
Known failures on the base commit: <check and its measured result, or "none">. Report them as known; fix one only when the goal names it.
Commit after each working step. Stay in this checkout: no push, no merge, no other branch.
If you need another file or the goal is unclear, stop and report BLOCKED.
End with: PASS, ISSUES, or BLOCKED. Then your last commit SHA or "none", each command you ran with a one-line result, and what you did not check.
```

Every worker brief, including retries and takeovers, carries the Limits, Check, Full verify, and Known failures lines: a minor worker's in the brief above, every other worker's after the adapter's header. Fill the Full verify line from the project's own rules, such as its `AGENTS.md`. When they leave the choice open, the lead runs the full verify once, on the final combined result.

## 4. Check

For each result, in this order:

1. Run `node ~/.agents/pstack-t3/tools/scope-check.mjs --base <sha> --head <sha> --worktree <worker checkout> --allow <glob> ...`, or `--read-only` for a report-only task, with the checkout's HEAD as `--head` when the worker made no commit. `git worktree list` shows the checkout; `--worktree` also checks files the worker left uncommitted. Exit 1 blocks the merge. Either send the work back or accept the extra files with a written reason. Exit 2 means the check itself failed: correct its arguments and run it again. The scope check reads paths only.
2. Read the whole diff, and check it against the brief's Limits line, counts included. Run the check command yourself so that it really runs again: skip the build tool's saved results (Gradle: `--rerun --no-build-cache`). For a report, count the items against your own list.
3. If the diff is risky, get exactly one review from a fresh agent of a different model family than its author, chosen under Model policy. A fix to reviewed work gets its review on the fix diff and the findings it answers.
4. Take the commit, if there is one, per Moving commits, then run the checks the brief schedules for this point. The full verify runs where the brief's Full verify line puts it. A test that fails once and then passes is reported, with whether it also fails on the base.

A result is wrong when its check fails, it states something false, or it needs more work than one small edit or one missing item from you. A wrong result gets one more try: a new `delegate_task` whose brief repeats every limit of the first brief and adds your findings. If that is wrong too, give the part to `worker default`, or take it over yourself when `worker default` is the model and settings that just failed.

## 5. Record

Give each part an ID before its first dispatch with `node -p 'require("node:crypto").randomUUID()'`, and keep it beside the part in your work list. Retries and takeovers of that part reuse it.

Log each model's outcome on a part once it is known, including failures. A retry adds a line with the same ID, one more in `tries`, and the totals so far for `reviewIssues` and `minutes`. The summary counts a part once per model, by the line with the most tries; a line with fewer tries is refused. When you fix something in a result yourself, count it in `reviewIssues` and set `firstTry` to false.

```
node ~/.agents/pstack-t3/tools/task-log.mjs add '{"partId":"<the part ID>","project":"<name>","provider":"mistral_vibe","model":"<exact ID>","effort":"high","lead":"claude","type":"test","result":"rejected","firstTry":false,"tries":1,"takeover":false,"reviewIssues":1,"outsideEdits":0,"minutes":4}'
# its accepted retry
node ~/.agents/pstack-t3/tools/task-log.mjs add '{"partId":"<the same part ID>","project":"<name>","provider":"mistral_vibe","model":"<exact ID>","effort":"high","lead":"claude","type":"test","result":"accepted","firstTry":false,"tries":2,"takeover":false,"reviewIssues":1,"outsideEdits":0,"minutes":7}'
```

Add `"reason"` when you accept outside edits: one plain sentence with no code, prompts, or personal data. `task-log.mjs --help` lists the values. `task-log.mjs summary` answers how each model is doing.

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

Cancel the stopped worker with `task_cancel` before anything else; the adapter says why. Then check its last commit and start the backup from it: name that SHA as the base and add the backup line to the brief. Any uncommitted work it left is optional input: inspect its staged, unstaged, and untracked changes against the original brief, save the in-scope parts as a patch outside both checkouts, redacted per Route, and name the patch in the backup's brief. Check the backup's result from the original task's base, so the stopped worker's commits are checked too. When two families wrote the result and the table names no reviewer, use the one the approved plan names for that case; with none named, ask the user. Log the stopped task with `"result":"limit"`.

These backups are the only switches the user approved, and they cover subscriptions only. Any other unavailable provider, or anything that would spend paid credits, stops and asks.

## Report

Say which parts went to which model, what you checked, any backup or takeover, and what is left.
