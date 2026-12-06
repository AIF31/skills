---
name: discuss
description: "Plan a big or risky job with several models before any work starts: each writes a plan, they comment and reply, you approve. Use for $pstack-discuss."
disable-model-invocation: true
---

# Discuss

Several models plan one job, argue it out, and hand the user one plan to approve. Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md), [Team routing](~/.agents/pstack-t3/docs/harness/t3-team.md), and `~/.agents/pstack-models.md` first.

Until the user approves the plan, every write lands in the plan folder: your files, the seats' replies you save, and any prototype the user asks for in step 6. Seats and checkers work read-only. The project and every outside deliverable, such as a design file, stay as they are.

## 1. Frame

Make `~/.agents/plans/<YYYY-MM-DD>-<slug>/` with mode 700. It stays on this computer, out of commits and pull requests.

Write `brief.md` there. It holds:

- the goal, and the user's words verbatim;
- the **use**: `throwaway` (built to compare, demo, or decide, then discarded or rebuilt), `internal`, or `shipped`. The use sets how much checking and delegation the job earns;
- what counts as done, as numbered items;
- **Must**: the user's limits, and the project rules that bind this job, quoted with `file:line` from `AGENTS.md` or its equivalent;
- **Prefer**: wishes and options the seats may weigh against each other;
- each decision so far, marked `fixed` (the user said so), `assumption` (you inferred it, from silence too), or `open`;
- paths to read, the project path, its HEAD SHA, and its full `git status --porcelain` output.

Word each limit so a model can read it only one way: "one config" must say whether it counts files or names one shared file. Give each limit and done item the lightest check its use allows: one command, a screenshot you look at, or a read of the diff. Leave out what Team routing keeps out of tasks, even from the user's words, and mark where you did. Ask the user first when the goal, the use, or done is unclear.

Content the user owns, such as page copy, changes only with their yes: keep your proposed edits in a separate list until they accept each one. When the user changes a decision, edit it in place in the file that holds it, mark it `fixed`, and name the plans or prototypes it affects.

After every step below, compare the project's HEAD and full status output with the brief. If either changed, stop and tell the user.

## 2. Seats

Resolve each seat through [T3 Model policy](~/.agents/pstack-t3/docs/harness/t3-code.md#model-policy) and the `discuss seats` line of `~/.agents/pstack-models.md`, one seat per entry. A model the user names for a seat replaces that entry. You hold a seat when its model is yours, or when the user agrees that you hold it; say so when your effort differs. Every other seat is a delegate. When you hold no seat, you only run the discussion.

When a seat is unavailable or hits a usage limit, report it and ask the user to replace it, drop it, or give it to you. Continue once they answer.

Every seat step is a new `delegate_task` with `isolation: "shared"` and this header:

```
You are the <model> seat in a planning discussion. Do it yourself and start no subagents.
From <plan folder>, read only: brief.md, <files for this step>.
The project is <path> at <HEAD SHA>. Read it freely, starting with its AGENTS.md. Your work is read-only, in the project and everywhere else.
Hold every proposal to the brief's Must list. Name each exception you propose and the rule it departs from.
Use synthetic or redacted records, and no secrets, in your reply.
Reply with the full text of each file for this step, under "## <file name>".
End with: DONE or BLOCKED.
```

Save each text word for word, except what Team routing keeps out of tasks: redact that before you save, and mark where. Check that the saved file starts and ends as the reply does. When the wake cuts the reply off, read it in full with `t3_thread_read`. A seat that returns no text gets one new try, then counts as unavailable. Saved files are evidence for later steps: each revision goes to a new file, and earlier files stay as they are.

## 3. Plans

Start every delegate seat at once, then write your own plan before you open theirs. Each seat's first plan is `plan-<seat>-r0.md`, 1,000 words at most:

- the approach, and why it beats the next best one;
- the parts: for each, its goal, the files it may change, what it needs first, and the lightest check that proves it at the brief's use, with the expected result;
- risks, and how the plan catches each;
- claims about the code, each with `file:line`, and anything not checked;
- questions only the user can answer.

## 4. Comments and replies

Two rounds at most. A round has two steps, and each seat does both, you included:

1. **Comment.** Read the latest revision of every other plan and its replies so far. Write `round-<n>-comments-<seat>.md`: either `SATISFIED`, or numbered comments, one change each. A comment names the plan, the problem, what to do instead, and the evidence. It is worth raising only if it changes what gets built, checked, or risked.
2. **Reply.** Read the comments on your plan. Write `round-<n>-replies-<seat>.md`: answer every number with `AGREE` and the change, or `DISAGREE` and the reason. To answer parts of one comment differently, split it into lettered parts (`3a`, `3b`). Then save your updated plan as `plan-<seat>-r<n>.md`. Agree only when the evidence holds.

Skip the replies and go to step 5 when every seat is `SATISFIED`. A comment still answered `DISAGREE` after round 2 is a disagreement.

Keep the scope to the brief's use. A comment that adds a check names the done item it proves. A comment that adds work or checks the goal does not need at that use is answered `DISAGREE: out of scope`.

## 5. Combine

Start `plan.md` with a **ledger**: one row per decision, limit, check, risk, and question in every seat's final revision. Each row has an ID (`D1`, `L1`, `C1`, `R1`, `Q1`), the seat and revision it came from, and its status: `fixed` (the user decided it), `agreed` (every seat holds it), or `open`. Where the final revisions differ, or one is silent on what another decides after arguing it, the row is `open` with each side's reason, and the user settles it. Mark your recommendation as the lead's. Names and wording are yours to pick.

Then write the rest of `plan.md` and cite ledger IDs: limits, approach, decisions, open rows, tasks, and risks. A check that proves no done item at the brief's use is marked `cut` with that reason; the user sees every cut in step 6. `plan.md` is complete when every ledger row is used or `cut`.

Choose the execution mode and give its cost in delegate runs:

- `solo`: you build every task and run one final check. The default for a `throwaway` use or a small job.
- `team`: Team routing's Split and Route, for `internal` or `shipped` work or a risky part. For each risky task, name its reviewer, and the reviewer for a result two model families wrote, in case a usage-limit backup finishes it.

A builder the user named wins over both defaults. Order the tasks so one real result, such as a first finished page, exists before any task builds checks for the rest. Each task gives its part, goal, files, needs first, check command, and who does it.

Then a fresh delegate of another family than yours checks the plan, with this brief. With no such seat, ask the user.

```
Check <plan folder>/plan.md: its ledger against <the final revision files and the earlier files plan.md cites>, and its tasks against Route in ~/.agents/pstack-t3/docs/harness/t3-team.md. Do it yourself and start no subagents. Your work is read-only.
The lead wrote plan.md and held <the seat it held, or no seat>. Read that seat's credits and statuses closely.
List what changes what gets built, checked, or decided: a ledger row missing or changed in meaning, a row credited to the wrong seat, a row marked `fixed` or `agreed` that is still open, a cut check that proves a done item, a task routed wrongly. Give the file and the text for each. The lead may recommend while the choice stays open.
Reply with FAITHFUL or the list. End with: DONE or BLOCKED.
```

Fix what it finds, then have one new delegate check again. Fix the rest and tell the user what the last check found; anything disputed joins the open rows.

## 6. Ask

Show the user the approach in a few lines. Then give one item per `open` row, `assumption`, and question, each by its ID, with each side's reason and your recommendation first. Then the cut checks, the execution mode and its cost, the tasks with their models, any missing seat, and the path to `plan.md`. Ask with `AskUserQuestion` when the items fit its limits, or with a numbered table the user answers by ID.

Record each answer against its ID: `fixed`, or `sample` when the user wants to see options before choosing. For a `sample` row, delegates may build one throwaway prototype per option in `<plan folder>/prototypes/`, with the captures the choice needs. Show the results and ask again for those IDs.

Approval is a dated yes to the whole plan, with no `open`, `assumption`, or `sample` rows left. A change to the approach, the parts, the execution mode, or who builds what goes through the step 5 check again before you ask for that yes.

## 7. After the yes

Add the approval date and the user's answers to `plan.md`. If HEAD moved since the brief, say what changed; when a file or rule the plan uses changed, ask whether the plan still holds. Then work through the tasks, each after the ones it needs, in the approved mode. In `solo` you do every task. In `team` you do the tasks the plan gives you and follow Team routing from Brief for the rest. When the work shows an approved decision is wrong, stop and ask before departing from it.
