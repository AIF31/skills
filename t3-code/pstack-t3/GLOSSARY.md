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

**Use**:
What a discussed job's result is for: `throwaway` (built to compare, demo, or decide, then discarded or rebuilt), `internal`, or `shipped`. It sets how much checking and delegation the job earns.

**Ledger**:
The table at the top of a discussed plan: one row per decision, limit, check, risk, and question from every seat's final plan, each with an ID, its source, and its status.

**Execution mode**:
How an approved discussed plan is built: `solo`, where the lead does every task, or `team`, where Team routing splits it.

**Backup**:
The approved model that continues a part after a usage-limit error stopped its worker.
_Avoid_: Fallback
