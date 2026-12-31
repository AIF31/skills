# Personal T3 configuration

Approved in the design interview, including the final high-effort changes. The live model rule is `~/.agents/pstack-models.md`; read it for the current assignments.

## Agreed

- Configure models and fix generated T3 instructions through the generator/templates. Preserve upstream source for updates.
- General preset: medium budget (high reasoning). Explicit role efforts override the preset.
- Delegated work defaults to `gpt` at high effort, the newest Codex Sol. Follow the thread model when the user explicitly requests it. The main conversation retains its selected model.
- Models have short names (`gpt`, `gpt-docs`, `claude`, `gemini`, `mistral`), defined once at the top of the profile and used everywhere else, so moving to a new model is a one-line change (2026-12-23). Codex and Claude names follow the newest version by themselves. Google's names carry no order, so `gemini` is an exact ID.
- Independent reviews of GPT work use `claude` at high effort; reviews of Claude work use `gpt` at high effort.
- When a configured model is unavailable, `gemini`, through Antigravity, runs instead (`unavailable backup`, approved 2026-12-23). It takes the effort of the entry it replaces, one level lower when that model is marked `(smaller)`. The saved choice stays and is tried first again in the next thread. Each switch is announced.
- Reviews of Gemini work use `claude` at high effort, because the backup can now write code.
- Documentation uses `gpt-docs`, the newest Terra, at medium effort.
- Adapt effort to task difficulty, up to high without asking. Ask before exceeding high.

## Team routing, approved 2026-12-02

- The lead is whichever session the user starts. It splits jobs with two or more separate parts, or one long task that is minor or only reading, and keeps other one-part jobs, also under `$pstack-poteto-mode`. "Solo" turns this off; a quick fix never starts it.
- Reading parts go to `gpt` at low, after DeepSeek got both trial reading tasks wrong on its first try.
- Minor, non-risky tests and small changes go to `mistral` at high; everything else to `gpt` at high. `mistral` gets two tries, then `gpt`.
- At most 5 Codex workers and reviewers at once. Mistral has no fixed limit.
- Workers run on Auto in their own checkout. The lead checks every result; unassigned edits block the merge until accepted with a reason.
- Risky means a plausible mistake could do serious harm; `adapter/team.md` lists the kinds. It covers coding and agent work in general, not one project.
- Every risky delegated change gets one review, from a different model family than its author. Work the lead does itself needs none.
- Usage-limit backups start only after a usage-limit error, follow the table in `adapter/team.md` and then `unavailable backup`, and never use paid credits. They continue from the stopped worker's last commit, and the lead cancels the stopped task once it knows the backup can run.
- When no backup can run, the lead finishes the rest, reports the reset times in plain text, and ends its turn, so the worker T3 Code restarts can wake it. An open question card would block that. Approved 2026-12-25.
- For a job with a risky part, four or more parts, or a choice that is hard to undo, the lead mentions `$pstack-discuss` in one line and carries on without it unless the user asks for it. Seats live in `discuss seats`; more models can join after testing. At most two comment rounds; the user settles what is left and approves the plan.
- `$pstack-orchestrate`, approved 2026-12-29, runs a large job as one top-level T3 session per milestone. Two sessions at once, three when asked, spread over the available Claude logins. Built by `claude` at medium, or high when the lead finds a milestone risky or unusually hard. The lead starts every review before the merge: `gpt`, then `gemini`, then a fresh `claude` at the milestone's effort, marked as same family. GPT Luna is not good enough for these reviews. One review for each milestone, and one joined review at the end or after every sixth merge; the lead reads the fixes itself. A session runs only the tests it touches, and the whole suite runs once, at the merge. Work stops for the user after the first milestone only. The lead merges into the working branch; the main branch, pushing, and publishing always ask.
- Each task is recorded in `~/.agents/pstack-task-log.jsonl`, on this computer only, without code, prompts, or personal data.

## Approved role mapping

All named models were reported available by T3 capabilities during this interview. Provider routing and effort must still be validated before each configured delegation. Preserve the requested choice; while it is unavailable, `unavailable backup` runs and the switch is announced.

| Role | Starting model and effort |
| --- | --- |
| unavailable backup | gemini match |
| reader | gpt low |
| minor worker | mistral high |
| feature, refactoring | gpt high |
| bug-fix | gpt high |
| perf-issue | gpt high |
| hillclimb | gpt high |
| judgment and prose | gpt high; documentation override below |
| hardest tasks | gpt high |
| how explorer | gpt low |
| how explainer | gpt-docs medium |
| why investigators | gpt high |
| why synthesizer | gpt high |
| reflect tooling | gpt high |
| reflect judgment, divergent, synthesizer | gpt high |
| arena runners | gpt high, claude high |
| arena cross-judge pool | claude high, gpt high |
| swarm workers | gpt high |
| architect runners | gpt high, claude high |
| discuss seats | claude high, gpt high |
| milestone builder | claude medium |
| milestone finder | haiku medium |
| milestone research | claude low |
| interrogate reviewers | gpt high, claude high |

Documentation override: `gpt-docs` medium for writing/editing docs and explanations, including work otherwise routed to a broader prose role. The generated role schema and model rule include a dedicated `documentation` role.

Independent review override: choose the reviewer from a different model family than the one that produced the artifact, whatever the current conversation's family. GPT and Gemini work go to `claude` high; Claude work goes to `gpt` high; Mistral work goes to the one of those two that is not leading. Work by more than one family goes to the first available of `claude`, `gpt`, and `unavailable backup` whose family wrote none of it, without asking; `mistral` is a fourth choice for work that is not risky. A new agent performs the review. Ordinary reviews use one reviewer; panel skills use their configured panel.

Arena selects one judge from a different family than the coordinator, in pool order, as required by its judging method. It assesses candidates that can themselves span families. The pool does not request two judges. Swarm worker counts remain task-dependent and governed by the invoked skill.

## Implementation

- Two seats for arena, architect, interrogate, and discuss; one reviewer for ordinary reviews.
- Team routing (`adapter/team.md`) and its two tools (`adapter/tools/`) are generated with the adapter.
- Generator-owned T3 setup/help templates and routing instructions preserve these choices across rebuilds.
- Upstream Cursor source remains unchanged. Operational model instructions are adapted; legacy mechanics and background guide pages are interpreted through the T3 adapter.
