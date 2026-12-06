# Personal T3 configuration

Approved in the design interview, including the final high-effort changes. The live model rule is `~/.agents/pstack-models.md`; read it for the current assignments.

## Agreed

- Configure models and fix generated T3 instructions through the generator/templates. Preserve upstream source for updates.
- General preset: medium budget (high reasoning). Explicit role efforts override the preset.
- Delegated work defaults to the newest Codex Sol at high effort (`newest-sol`). Follow the thread model when the user explicitly requests it. The main conversation retains its selected model.
- Independent reviews of Sol work use Claude Opus 5.5 at high effort; reviews of Opus work use Sol at high effort.
- Documentation uses GPT-6.1 Terra at medium effort.
- Adapt effort to task difficulty, up to high without asking. Ask before exceeding high.

## Team routing, approved 2026-12-02

- The lead is whichever session the user starts. It splits jobs with two or more separate parts, or one long task that is minor or only reading, and keeps other one-part jobs, also under `$pstack-poteto-mode`. "Solo" turns this off; a quick fix never starts it.
- Reading parts go to the newest Sol at low, after DeepSeek got both trial reading tasks wrong on its first try.
- Minor, non-risky tests and small changes go to DeepSeek through Mistral Vibe at high; everything else to the newest Sol at high. DeepSeek gets two tries, then Sol.
- At most 5 Codex workers and reviewers at once. Mistral has no fixed limit.
- Workers run on Auto in their own checkout. The lead checks every result; unassigned edits block the merge until accepted with a reason.
- Risky means a plausible mistake could do serious harm; `adapter/team.md` lists the kinds. It covers coding and agent work in general, not one project.
- Every risky delegated change gets one review, from a different model family than its author. Work the lead does itself needs none.
- Backups start only after a usage-limit error, follow the table in `adapter/team.md`, and never use paid credits. They continue from the stopped worker's last commit.
- For a job with a risky part, four or more parts, or a choice that is hard to undo, the lead suggests `$pstack-discuss` and waits for a yes or no. Seats live in `discuss seats`; more models can join after testing. At most two comment rounds; the user settles what is left and approves the plan.
- Each task is recorded in `~/.agents/pstack-task-log.jsonl`, on this computer only, without code, prompts, or personal data.
- The lead records each split job in its checkout's Git folder with `team-run.mjs`: one live worker per part, a usage-limited worker cancelled before its backup, and acceptance only after its own passing check. Checks that depend on time or drive a device run under `flock`.
- Throwaway work, such as prototypes and variants to compare, gets light checks and no discussion.

## Approved role mapping

All named models were reported available by T3 capabilities during this interview. Provider routing and effort must still be validated before each configured delegation. Preserve the requested choice and report an unavailable model instead of silently switching.

| Role | Starting model and effort |
| --- | --- |
| reader | codex/newest-sol low |
| minor worker | mistral_vibe/deepseek-v4-1-flash-1017 high |
| feature, refactoring | codex/newest-sol high |
| bug-fix | codex/newest-sol high |
| perf-issue | codex/newest-sol high |
| hillclimb | codex/newest-sol high |
| judgment and prose | codex/newest-sol high; documentation override below |
| hardest tasks | codex/newest-sol high |
| how explorer | codex/newest-sol low |
| how explainer | codex/gpt-6.1-terra medium |
| why investigators | codex/newest-sol high |
| why synthesizer | codex/newest-sol high |
| reflect tooling | codex/newest-sol high |
| reflect judgment, divergent, synthesizer | codex/newest-sol high |
| arena runners | codex/newest-sol high, claudeAgent/claude-opus-5-5 high |
| arena cross-judge pool | claudeAgent/claude-opus-5-5 high, codex/newest-sol high |
| swarm workers | codex/newest-sol high |
| architect runners | codex/newest-sol high, claudeAgent/claude-opus-5-5 high |
| discuss seats | claudeAgent/claude-opus-5-5 high, codex/newest-sol high |
| interrogate reviewers | codex/newest-sol high, claudeAgent/claude-opus-5-5 high |

Documentation override: Terra medium for writing/editing docs and explanations, including work otherwise routed to a broader prose role. The generated role schema and model rule include a dedicated `documentation` role.

Independent review override: choose the reviewer from a different model family than the one that produced the artifact, whatever the current conversation's family. Sol/GPT and Terra/GPT work go to Opus high; Opus/Claude work goes to Sol high; Mistral work goes to the one of those two that is not leading. A new agent performs the review. Ordinary reviews use one reviewer; panel skills use their configured panel.

Arena selects one judge from a different family than the coordinator, in pool order, as required by its judging method. It assesses candidates that can themselves span families. The pool does not request two judges. Swarm worker counts remain task-dependent and governed by the invoked skill.

## Implementation

- Two seats for arena, architect, interrogate, and discuss; one reviewer for ordinary reviews.
- Team routing (`adapter/team.md`) and its three tools (`adapter/tools/`) are generated with the adapter.
- Generator-owned T3 setup/help templates and routing instructions preserve these choices across rebuilds.
- Upstream Cursor source remains unchanged. Operational model instructions are adapted; legacy mechanics and background guide pages are interpreted through the T3 adapter.
