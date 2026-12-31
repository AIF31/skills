---
name: discuss
description: "Plan a big or risky job with several models before any work starts: each writes a plan, they comment and reply, you approve. Use for $pstack-discuss."
disable-model-invocation: true
---

# Discuss

Several models plan one job, argue it out, and hand the user one plan to approve. Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md), [Team routing](~/.agents/pstack-t3/docs/harness/t3-team.md), and `~/.agents/pstack-models.md` first.

Until the user approves the plan, the only writes are yours, in the plan folder. The project stays untouched and no building is delegated. Research is delegated: see step 1.

## 1. Frame

Make `~/.agents/plans/<YYYY-MM-DD>-<slug>/` with mode 700. It stays on this computer, out of commits and pull requests.

Write `brief.md` there: the goal, the user's words verbatim, decisions already made, limits, what counts as done, paths to read, the project path, and its HEAD. Word each limit so a model can check it and read it only one way: "one line per task" must say whether it means the file or the count. Leave out what Team routing keeps out of tasks, even from the user's words, and mark where you did. Ask the user first when the goal or done is unclear.

In an orchestrate job, register the folder with `node ~/.agents/pstack-t3/tools/lead.mjs discuss <dir> --seats <a,b>`, and `--light "<why>"` for the light discussion in step 4. The seat names are the ones in `plan-<seat>.md`. Run it again when step 2 changes who holds a seat.

Record `git status --porcelain` and HEAD of the project. Compare them after every step below. If either changed, stop and tell the user.

**Research before the plans.** Planning is where this job spends its thinking and tokens. A thin plan costs more later. List the questions the plans rest on: what the code does today, what a library or service allows, what each part involves. Send them out in groups, as many read-only `delegate_task` children at once as there are groups, with `isolation: "shared"`, the role the calling skill names, otherwise `reader`, and the brief below. Read yourself only to write those briefs, to recheck a claim that a decision rests on, and to judge something with your own eyes.

```
You answer questions for a plan. Do it yourself and start no subagents. Read-only: change nothing.
Questions: <numbered>.
Start from: <paths, URLs>.
For each: the answer, the evidence as file:line or URL, and FACT (you saw it) or JUDGEMENT.
Then what a plan must not miss, and what you did not check.
End with: DONE or BLOCKED.
```

Save each report word for word as `research-<n>-<topic>.md`, and list them in `brief.md` under `## Research` with the claims you rechecked. When nothing needs research, write `none: <why>` there, with a reason of 40 characters or more.

## 2. Seats

Resolve provider, model, effort, and unavailable choices through [T3 Model policy](~/.agents/pstack-t3/docs/harness/t3-code.md#model-policy) and the `discuss seats` line of `~/.agents/pstack-models.md`, one seat per entry. You take the seat whose family is yours and say so when your model or effort differs from it. Every other seat is a delegate. When no seat is your family, you only run the discussion.

When a seat is unavailable or hits a usage limit, Model policy's backup takes it. When the backup cannot, continue without the seat and tell the user; an orchestrate job names it to `lead.mjs approve --without`. When that leaves one seat, follow "When no backup can run" in Team routing if a usage limit stopped the other; otherwise stop and ask.

Every seat step is a new `delegate_task` with `isolation: "shared"` and this header:

```
You are the <model> seat in a planning discussion. Do it yourself and start no subagents.
From <plan folder>, read only: brief.md, <files for this step>.
The project is <path>. Read it freely. Your work is read-only, in the project and everywhere else.
Use synthetic or redacted records, and no secrets, in your reply.
Reply with the full text of each file for this step, under "## <file name>".
End with: DONE or BLOCKED.
```

Save each text word for word, except what Team routing keeps out of tasks: redact that before you save, and mark where. Check that the saved file starts and ends as the reply does. When the wake cuts the reply off, read it in full with `t3_thread_read`. A seat that returns no text gets one new try, then counts as unavailable.

## 3. Plans

Write your own plan first and run the check below on it. Then start every delegate seat at once. Their files for this step are the `research-*.md`, never your plan. When you hold no seat, start them all at once.

Yours is a full plan, held to the same list and the same check. An outline is not a plan, and neither is one that leaves the detail to the other seat. There is no page limit: a plan is done when a builder who never saw this discussion could build from it without asking.

Each seat's file is `plan-<seat>.md`. Each part is `### Part <id>: <name>` with the lines `Goal:`, `Files:`, `Needs:`, `Detail:` (behaviour, data, edge cases, exact wording that matters), `Check:` (a command in backticks and its expected result), and `Risk:` (by Route in Team routing). Around the parts:

- the approach, and why it beats the next best one;
- risks, and how the plan catches each;
- claims about the code, each with `file:line`, and anything not checked;
- questions only the user can answer, each with a recommendation.

Run `node ~/.agents/pstack-t3/tools/lead.mjs check <plan files> --project <path> --own <your seat>` on every seat's plan, without `--own` when you hold none. Complete yours until it passes. Send a seat's plan back once, with the list, when it does not. When a seat answers with a pointer to a file in place of the text, ask once for the text.

## 4. Comments and replies

**Light discussion.** For a follow-up inside a running job that has no risky part, one comment step is enough, and step 5's checker is skipped. Say why when you register it, and tell the user. Full plans, and comments from every seat, are never skipped.

Two rounds at most. A round has two steps, and each seat does both, you included:

1. **Comment.** Read every other plan and its replies so far. Write `round-<n>-comments-<seat>.md`: either `SATISFIED` alone on a line, or numbered comments. A comment names the plan, the problem, what to do instead, and the evidence. It is worth raising only if it changes what gets built, checked, or risked.
2. **Reply.** Read the comments on your plan. Write `round-<n>-replies-<seat>.md`: answer every number with `AGREE` and the change, or `DISAGREE` and the reason. Then update `plan-<seat>.md`. Agree only when the evidence holds.

Skip the replies and go to step 5 when every seat is `SATISFIED`. A comment still answered `DISAGREE` after round 2 is a disagreement.

Keep the scope: a comment that adds work the goal does not need is answered `DISAGREE: out of scope`.

## 5. Combine

Write `plan.md`: limits, approach, decisions with the seat each came from, disagreements with each side's reason, open questions, task list, and risks. Start from the fullest final plan and add from the others. It is complete when every decision, limit, check, and risk in every final plan is in `plan.md`. Keep the detail: every part in `plan.md` or its milestone file has its files, `file:line` evidence, edge cases, and checks written out, never a summary of a seat's plan or a pointer to it.

Where the final plans differ, or one is silent on what the other decides after arguing it, that is a disagreement. The user settles it: leave it open, give each side's reason, and mark your recommendation as the lead's. Names and wording are yours to pick.

Each task follows Team routing's Split and Route: part, goal, files, needs first, check command, and who does it.

Then a fresh delegate on a seat of another family checks it, with this brief. If a usage limit stopped that seat and no backup can run, follow "When no backup can run" in Team routing. With no such seat for any other reason, ask the user.

```
Check <plan folder>/plan.md against every other file in that folder and against Route in ~/.agents/pstack-t3/docs/harness/t3-team.md. Do it yourself and start no subagents. Your work is read-only.
List what changes what gets built, checked, or decided: a point missing or changed in meaning, a decision credited to the wrong seat, a task routed wrongly, a disagreement dropped or settled for the user, a detail a builder needs that a seat's plan has and plan.md and the milestone files lack. Give the file and the text for each. The lead may recommend while the choice stays open.
Reply with the word FAITHFUL alone on a line, or the list. End with DONE or BLOCKED on a line of its own.
```

Save each checker's reply word for word as `check-<n>.md`. The file starts with plain lines of your own, with no heading or bold: `Task:`, `Model:`, `Family:`, and `Fallback: <reason>` when it is your own family.

Fix what it finds, then have one new delegate check again. Fix the rest and tell the user what the last check found; anything disputed joins the disagreements.

## 6. Ask

Show the user the approach in a few lines, the comparison table that `lead.mjs check` printed, a table of disagreements with each side's reason, the open questions, the task list with models, any seat that was missing, and the path to `plan.md`. Then ask for a yes, changes, or no.

Change the plan as asked. A change to the approach or the parts goes through the check in step 5 again before you ask again.

## 7. After the yes

Add the approval date and the user's answers to `plan.md`. If HEAD moved since the brief, say what changed; when a file or rule the plan uses changed, ask whether the plan still holds. Then work through the task list, each task after the ones it needs. Do the tasks the plan gives you, and follow Team routing from Brief for the ones it gives to workers. When the work shows an approved decision is wrong, stop and ask before departing from it.
