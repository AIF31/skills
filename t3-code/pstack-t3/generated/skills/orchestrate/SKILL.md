---
name: orchestrate
description: "Run a large job from idea to final merge: research, a discussed plan, then one visible T3 session per milestone, each reviewed by another model and merged by this thread. Use for $pstack-orchestrate."
disable-model-invocation: true
---

# Orchestrate

You are the lead. You plan with the user, launch one T3 session per milestone, check and merge their work, and stay the only one who integrates. Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md), [Team routing](~/.agents/pstack-t3/docs/harness/t3-team.md), and `~/.agents/pstack-models.md` first. This file wins over Team routing where they differ.

**After a context compaction** a hook puts your state back and refuses other tools until you reread this file. When no hook speaks and you do not remember this file: read it, then `state.md` in the plan folder, then do the Sweep in step 6.

A job of one or two milestones does not need this. Say so in one line, offer Team routing, and carry on with this only if the user still wants it.

The user's request for this skill is their standing permission to delegate research, reading, drafting, and reviews with `delegate_task` for this whole job, and their request for top-level threads, for the milestone sessions of approved milestones only.

## 1. Frame

First make the plan folder as discuss step 1 says. Run `node ~/.agents/pstack-t3/tools/lead.mjs start` on it, which turns on the checks for this thread only, and create `state.md` in it from [briefs.md](references/briefs.md#state-file), with `none yet` for what is not known. `lead.mjs --help` lists every command.

Find out before you ask. Look yourself only at what tells you which questions matter: the repository's own documents, its layout, and the user's files. Everything longer is research. Then ask the user in rounds: number the questions, give each a recommended answer, and ask together the ones that do not depend on each other. For something people look at, show a mock-up or a small trial before approval. Check early that you can reach the accounts, connectors, and data the job needs.

**Research is not yours to do.** It runs as read-only `delegate_task` children with `isolation: "shared"`, in parallel, in every step of this job and not only here: `milestone finder` to find and list, `milestone research` to read, compare, and draft documents for you to save. Before the plans, send out what each milestone involves and needs. Later, send out any question that takes more than a few reads. Yours: rechecking the claims a decision rests on, trying risky technology in a throwaway folder, and reading what you are about to merge.

Research and documents get the time and tokens they need, before and after the approval: go deep, compare, and write down what was found. Put that in the brief of the child that does it.

Starting from a plan the user already approved: put a copy of the plan in the plan folder as `plan.md`, write the milestone files it lacks by the rules in step 2, show the user those files, and go to step 3. After the yes there, record it with `lead.mjs approve --external "<where the plan was approved>" --words "<their words>"`.

## 2. Plan

Read `~/.agents/pstack-t3/skills/discuss/SKILL.md` and follow its steps 1 to 5. The plan folder from step 1 is the only place this job keeps its records. Its milestones go to `milestone builder` sessions, whatever Team routing's Route says, so tell its checker. The combined plan adds:

- **One file per milestone**, `milestones/NN-<slug>.md`, from the template in [briefs.md](references/briefs.md#milestone-file). A milestone is one result a person can see or run, small enough for one session to finish below about 200,000 tokens of context, because every call pays for all of it. Cut by result, never by layer: "a user can add an expense", not "all the rules" and later "all the screens".
- **00 is the base**: the project's checks as one command, CI running it, shared types and contracts, and tests that can run in several worktrees at once (own ports, databases, and temporary folders), with one command that runs only the tests of given files or folders and prints only failures and totals. Slow tests, such as those in a browser, run in parallel groups, and repeat on a second screen size only where it behaves differently. Leave out what the project already has.
- **01 is the thinnest path that works end to end.** The user judges the real thing on it.
- **Needs and folders.** Each milestone names the milestones it needs and the folders it owns. Two that own the same folder never run together. Shared files belong to the lead.
- **Risk**, by Route in Team routing.

## 3. Approve once

Call `orchestrator_capabilities` if this thread has not yet, and resolve today's real models through [T3 Model policy](~/.agents/pstack-t3/docs/harness/t3-code.md#model-policy). Show the user:

- the plan as discuss step 6 asks, without its step 7;
- each milestone with its needs, risk, and effort;
- the models that will really run: builder, research, reviewer, and what reviews when that one runs out;
- the running rules: sessions at once, the stop after 01, what you merge without asking, the timed check in step 6, and that a rule for every milestone belongs in this thread.

| Setting | Default |
| --- | --- |
| Builder | `milestone builder`. Effort high for a risky or unusually hard milestone; you decide and say why. Never above high. The user can name other builders per milestone; write that under their orders in `state.md` |
| Sessions at once | 2. Use 3 only when the user asks |
| Claude logins | When capabilities list more than one `claudeAgent` instance, spread the sessions: one on each before a second on any. Put research and same-family reviews on the login with fewer running. Start nothing on a login at its limit |
| Merges into the working branch | Yours, without asking |
| Main branch, push, publish, paid credits | Always ask |

After the yes, write the approval and answers in `plan.md`, and run `lead.mjs approve --discussion <dir> --words "<their words>"`, or the form step 1 gives for a plan approved elsewhere. Launches are refused without it. Fill in `state.md`, and create `rules.md` from [session-rules.md](references/session-rules.md) with the project's own commands and rules filled in.

Check first, as Team routing's Brief says, that the project's root folder is itself a Git repository with a commit. Create the working branch from the approved base, in a checkout of its own: this thread's worktree if it has one, otherwise a `git worktree add`. The user's checkout stays as it is. Then run `lead.mjs branch`.

## 4. Base and first milestone

Build 00 yourself, or in one session when it is large. Mark one you build yourself with `lead.mjs launched 00 --self-built`. It passes the gate in step 5, and its check command also passes in a clean clone. Then launch 01, alone.

When 01 is merged, show the user how to see it working, ask what to change, and end your turn. Launch nothing else until they answer. Write what they say that applies everywhere into `rules.md`.

## 5. Build, gate, merge

**Launch** a milestone when a slot is free, everything it needs is merged, and the working branch passes every check. Use `t3_thread_launch` with the launch message in [briefs.md](references/briefs.md#launch-message), `notifyOnCompletion: true`, the builder's `modelSelection`, a stable `clientRequestId`, and `workspaceStrategy`: `worktree`, `baseRef` the working branch, `startFromOrigin: false`, `branch` `<slug>-NN-<name>`. Sessions join this thread's group by themselves; group only one that `t3_thread_list` shows outside it. Never start one milestone from another's unmerged branch. A lead without hooks runs `lead.mjs launched NN --thread <id> --model <provider/model> --effort <effort>` after each launch.

**Leave running sessions alone.** They stay on the commit they started from. Tell one to merge the working branch only when a contract it uses changed.

**Gate.** When a session reports done, in this order:

1. `lead.mjs scope NN --head <sha> --worktree <its worktree>`. Accept a trivial outside edit with a reason at the merge; send anything else back.
2. Do its demo yourself, on its commit. Run no tests here: the session ran the ones it touches, and the merge in 6 runs them all.
3. Read the whole diff when the milestone is risky or the diff is under about 500 lines, without tests and generated files. Otherwise read the contracts, permissions, writes to stored data, and anything the report says it had to interpret.
4. **Review, always before the merge and always started by you.** One fresh `delegate_task` with the reviewer brief in [briefs.md](references/briefs.md#reviewer-brief). A Gemini reviewer uses `isolation: "shared"` and reads only through `git show`, `git diff`, and `git grep` with the SHAs: its sandbox cannot reach the repository from a worktree. It never opens files in the checkout, which is on another commit. Over about 1,500 lines, one reviewer per area.
5. Drop findings you can show are wrong. Send the rest to the session, which fixes each with a test that fails first. Then read the fixes yourself, and merge with `--reviewed` at the reviewed commit and `--unreviewed "<what the fixes changed>"`. **One review per milestone**: only a fix that redesigned a risky part gets a second look, at that fix alone. What is still open after that goes to the user.
6. Merge with `lead.mjs merge` (`--help` lists its options). It checks the folders, wants the review and what you did and saw in the demo, merges, runs every check (the only full run a milestone gets), undoes a merge that fails, and writes the log and task log. A failed one goes back to its session before anything starts from it. A break found after another session started from it is fixed forward, never undone, or that session's merge would bring it back.
7. Fill in the section `## Result` at the end of the milestone file, and the row in `state.md`. The text above that section is what the user approved: a change there needs their yes again.

**Who reviews.** The `review of <family> work` role for the author's family. When it is unavailable or out of quota, `unavailable backup`. When that is out too, a fresh agent of the author's own family, `claude` for Claude work, at the milestone's own effort: medium or high. For a joined review or another mix of authors, use Model policy's mixed-authorship rule, then a fresh agent of an author's family at high, `claude` when it is one. Never use a model marked `(smaller)`, nor another model from the same provider in its place. Do not ask: say in one line who reviews, and mark a review by the author's own family `same-family` in `state.md`. This replaces the review rows of Team routing and Model policy for milestones. When a limit stops a reviewer, confirm that the next choice can run, then cancel the stopped one before you start it, or T3 Code restarts it later and both report. When no choice can run, cancel nothing and follow "When no backup can run" in Team routing.

**Joined review.** Once, on the final commit, and in a job of more than six milestones also after every sixth merge: a fresh reviewer reads the working branch for what falls between milestones, with the joined brief in [briefs.md](references/briefs.md#joined-review-brief). List the `same-family` milestones in it. Record it with `lead.mjs joined`. Fix what it finds before the next launch that builds on it, and read those fixes yourself: they get no new joined review.

After each merge, tell the user what they can look at now, and keep going without waiting.

## 6. Know when a session ends

T3 Code wakes you when a launched session's **first** run ends, and never for later runs. So:

- The launch message says: end with the report, send no message.
- Every later message to a session ends with the closing line in [briefs.md](references/briefs.md#later-message), which makes it send you its report. Set its Run to `later` in `state.md`.

**Sweep** after a compaction or a usage limit, when the timed check fires, and before you say that nothing is running or that you are done: compare `t3_thread_list` with `includeSubagents: true` against `state.md`. Do not poll reviewers with `task_status`. After a compaction, look in this thread with `t3_thread_read` for a result you missed. A session or reviewer that stopped without a report, waits for an approval, or failed is yours to handle now. After a usage limit, look before you start anything: T3 Code usually restarts what the limit stopped, but not always. Read what stopped with `t3_thread_read`. A session that stopped in its first run has used up its wake: set its Run to `later`. Send a later message that says to continue to a session still stopped after its reset time; cancel a reviewer still stopped then, and start a fresh one. A builder has no backup model: never launch a second session for the same milestone.

A session that ends a later run without its message wakes nobody. So while any session is in a later run, or a session or reviewer is stopped by a limit, and no first run or reviewer is working, keep one `schedule_task` on this thread, 25 minutes apart, that says "Sweep". Delete it otherwise.

A wake that brings nothing new gets one line, not a report. While anything runs, ask in plain text and never with a question card, because a card blocks the wakes.

## 7. Rules and changes on the way

- `rules.md` has one writer: you. A user's rule that applies to more than one milestone goes there, then to every running session as a later message. Each report lists the rules its session received; read that line. Before each merge, check that the milestone follows the rules added since it started.
- An order from the user about how to work goes word for word into `state.md` at once.
- **New work after approval** goes through steps 1 to 3 again for that part, research included: a discussion folder of its own with its own `brief.md`, `lead.mjs discuss`, every seat's plan, and `lead.mjs approve --discussion <dir>`. The job keeps its `lead.mjs start`, `state.md`, `rules.md`, and working branch. You do not build it yourself.
- A shared file or contract changes only through you, on the working branch.
- When work shows that an approved decision is wrong, stop that part and ask.

## 8. Close

1. The last joined review covers the final commit, or all but its own small fixes, CI passes, and every milestone file has its result and demo.
2. Ask for the merge to the main branch, naming the branch, the target, and what goes in. Ask about pushing and publishing by name too. A yes to one is not a yes to the others.
3. List the sessions the user can archive. T3 Code owns their worktrees; remove none.
4. Run `lead.mjs status`, clear what it lists, then `lead.mjs stop`.
5. Report what was built, who reviewed what, `same-family` reviews, each use of `lead.mjs allow`, and what was not checked.
