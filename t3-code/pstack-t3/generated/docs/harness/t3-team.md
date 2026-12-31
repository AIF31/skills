# Team routing in T3 Code

You are the lead: the session the user started. Split the job, hand parts to workers, check every result, and report. Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md) and `~/.agents/pstack-models.md` first; they own spawn mechanics, Moving commits, and model choice. This file owns who does what.

Do the work yourself, with no workers and no discussion offer, when the user says "solo", when the job is a quick fix, even a risky one, or when you are a delegate.

## 1. Split

Mention `$pstack-discuss` once, before you split, when the job has a risky part, has four or more parts, or rests on a choice that is hard to undo. Give the reason and the cost, up to seven runs per extra seat, in one line of ordinary text. Then carry on without it: open no question card and do not wait. If the user asks for it, read and follow `~/.agents/pstack-t3/skills/discuss/SKILL.md`. Skip the mention when the user already has an approved plan. This settles only whether to hold a discussion: a hard-to-undo choice that is the user's to make still needs their answer.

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
Check: <command for only the tests this part touches> must give <expected result>. Finish the change first, then run it in one call that prints only failures. Do not run the whole suite: I run it once on the combined result.
Commit after each working step. Stay in this checkout: no push, no merge, no other branch.
If you need another file or the goal is unclear, stop and report BLOCKED.
End with: PASS, ISSUES, or BLOCKED. Then your last commit SHA or "none", each command you ran with its result, and what you did not check.
```

## 4. Check

For each result, in this order:

1. Run `node ~/.agents/pstack-t3/tools/scope-check.mjs --base <sha> --head <sha> --worktree <worker checkout> --allow <glob> ...`, or `--read-only` for a report-only task, with the checkout's HEAD as `--head` when the worker made no commit. `git worktree list` shows the checkout; `--worktree` also checks files the worker left uncommitted. Exit 1 blocks the merge. Either send the work back or accept the extra files with a written reason.
2. Read the whole diff. Do not repeat the check here, because step 4 runs it with everything else. For a report, count the items against your own list.
3. If the diff is risky, get exactly one review from a fresh agent of a different model family than its author, chosen under Model policy. Read the fixes to its findings yourself. Only a fix that redesigned a risky part gets a second look, at that fix alone.
4. Take the commit, if there is one, per Moving commits. When every part that is ready has been taken, run the project's checks **once** on the combined result, so that they really run: skip the build tool's saved results (Gradle: `--rerun --no-build-cache`). When it fails, find the part at fault with its own check command. After a small fix, run only the tests it touches, and the whole suite again only before a push or a merge to the main branch. A test that fails once and then passes is reported, with whether it also fails on the base.

A result is wrong when its check fails, it states something false, or it needs more work than one small edit or one missing item from you. A wrong result gets one more try: a new `delegate_task` with your findings. If that is wrong too, give the part to `worker default`.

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
| Mistral | `gpt` at medium, then `unavailable backup` |
| Codex, a medium or reading part | `minor worker`, with `claude` at high reviewing every result (for a risky diff, that is the review Check asks for), then `unavailable backup` |
| Codex, a hard or risky part | `claude` at high, then `unavailable backup` |
| A reviewer | `unavailable backup`; every required review still happens |
| Any other worker | `unavailable backup`; if that is what ran out, follow "When no backup can run" below |
| You, the lead | Stop. The user continues on the other provider |

A hard part is one whose role is `bug-fix`, `perf-issue`, `hillclimb`, or `hardest tasks`; every other non-minor, non-risky part is medium. `gpt`, `claude`, and `unavailable backup` are defined in `~/.agents/pstack-models.md`. "Then" means when the first backup hits a limit or is unavailable too. When `unavailable backup` cannot run either, follow "When no backup can run" below.

T3 Code restarts a worker stopped by a limit once that limit resets. So, in this order:

1. Confirm that the backup can run: it is available, not known to be at its limit, allowed for this part, and spends no paid credits. If none can, leave the stopped task alone and follow "When no backup can run".
2. Note the stopped worker's last commit.
3. Cancel the stopped task with `task_cancel`, or both will do the part.
4. Start the backup from that commit: name its SHA as the base and add the backup line to the brief.

When a review is required and more than one family wrote the result, pick the reviewer by the mixed-authorship rule under Model policy. Log the stopped task with `"result":"limit"`.

A model that is unavailable for any other reason follows Unavailable models under Model policy. These are the only switches the user approved, besides the reviewer order for milestones in the `orchestrate` skill, and they cover subscriptions only. Anything that would spend paid credits stops and asks.

**When no backup can run.** Do not open a question card about how to continue: while a card is open, a worker's result cannot wake you.

1. Do not cancel the last stopped worker, so T3 Code can restart it.
2. Finish every part that does not need it.
3. Say in plain text what is done, what waits, and when each limit resets, if the error gave a time. Then end your turn. The restarted worker's result wakes you.

If nothing is left for T3 Code to restart, say that too and name the message the user can send to continue.

## Report

Say which parts went to which model, what you checked, any backup or takeover, and what is left.
