# pstack in T3 Code

Language for personal model selection and independent review.

## Language

**Worker default**:
The model and starting reasoning effort used for delegated work unless a more specific role or explicit user instruction takes precedence.

**Reasoning budget**:
A named preset for the starting reasoning effort of roles without an explicit effort preference.
_Avoid_: Model budget

**Independent review**:
An assessment of an artifact by a fresh agent that did not produce it. The chosen reviewer belongs to a different model family from the author.

**Panel**:
A group of agents assigned to generate or assess alternatives within one pstack task.

**Lead**:
The session the user started. It splits a job, hands parts to workers, checks their results, and reports.
_Avoid_: Orchestrator, coordinator

**Reading task**:
A part that answers a question and changes no files.

**Minor task**:
A test or small change whose files are known, whose result a command can check, and that is not risky.

**Risky**:
Able to do serious harm through a plausible mistake. Route in `adapter/team.md` lists the kinds of harm.

**Seat**:
One model's place in a panel or a discussion.

**Discussion**:
Seats that each plan the same job, then comment and reply, before the user approves one plan.
_Avoid_: Council, debate

**Light discussion**:
A discussion of a part that is not risky inside a running job, with full plans and one comment step, without replies or a checker.

**Milestone**:
One result a person can see or run, built in one T3 session on its own branch and merged by the lead.

**Working branch**:
The branch where the lead joins reviewed milestones before the user approves the main branch.
_Avoid_: Integration branch

**Joined review**:
A review of several merged milestones together, for problems between them.

**Backup**:
The approved model that runs when the configured one is unavailable or stopped by a usage limit.
_Avoid_: Fallback
