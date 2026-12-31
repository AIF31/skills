# pstack for T3 Code

Personal T3 adaptation of pstack 0.15.51 for Codex and Claude. Includes 62 skills (60 from pstack, plus `discuss` and `orchestrate`), 22 router playbooks, and 36 user-facing `pstack-*` launchers. Upstream engineering methods are preserved; T3 owns agent routing, worktrees, completion wakes, and PR watches.

## Contents

- `generated/`: the complete adapted skill bundle, including `skills/`, `agents/`, `docs/`, `launchers/`, `MAPPING.md`, upstream license, and provenance in `SOURCE.json`.
- `adapter/`: maintained T3 policy and setup/help templates.
- `scripts/` and `test/`: generator, upstream synchronization, the installer for the lead's hook, and regression tests.
- `config/pstack-models.md`: the approved personal model profile.
- `CONFIGURATION.md`: decisions from the setup interview; `GLOSSARY.md` defines their terms.
- `PLAN.md`: the original integration design and its revision history.
- `REVIEW.md`: Sol-medium findings, resolution, routing scenarios, and validation limits.

The generated bundle is the installation: `~/.agents/pstack-t3` links to it, so every project reads this checkout. Paths inside it start at `~`. Whatever branch the main checkout is on is live, so keep it on `main` and edit in a worktree. Edit templates and the generator rather than generated files.

## Model policy

The live profile is `~/.agents/pstack-models.md`, which links to `config/pstack-models.md`. Role settings are read by the adapter rather than automatically injected into every T3 conversation.

Models have short names, defined once at the top of the profile:

| Name | Now | To move to a new model |
| --- | --- | --- |
| `gpt`, `gpt-docs`, `claude`, `haiku` | Newest Codex Sol, newest Terra, newest Claude Opus and Haiku | Nothing for a new version. For a renamed or different line, change the word after `newest-` |
| `gemini`, `mistral` | Exact model IDs | Change that one line |

Or ask an agent: "use `$pstack-setup-pstack` to move `gemini` to <new model>". Mark a less capable model `(smaller)`.

- General delegated work: `gpt`, high effort.
- Reading parts: `gpt`, low effort; `how explorer` uses it too.
- Minor tests and changes: `mistral`, high effort. Both are chosen by `docs/harness/t3-team.md`.
- Documentation and explanatory writing: `gpt-docs`, medium effort.
- Arena, architect, interrogate, and discuss: two seats, `gpt` high and `claude` high.
- Milestones under `$pstack-orchestrate`: built by `claude` at medium, or high when risky. `haiku` finds, and `claude` at low researches and drafts documents. They are reviewed by `gpt`, then `gemini`, then a fresh `claude` at the milestone's effort.
- Ordinary independent reviews: one fresh reviewer, `claude` high for GPT- and Gemini-authored work and `gpt` high for Claude-authored work. Mistral-authored work goes to the one that is not leading. Work by more than one family goes to the first available of `claude`, `gpt`, and `unavailable backup` whose family wrote none of it, without asking; `mistral` is a fourth choice for work that is not risky. Every risky delegated change gets such a review. Determine the author from artifact provenance, not the coordinator's model.
- Reasoning adapts to difficulty up to high; ask before exceeding high. Explicit per-role efforts override the general medium-budget/high-reasoning preset.
- Follow the thread model only when explicitly requested. When a configured model is unavailable, `gemini` runs instead at that role's effort, one level lower for a `(smaller)` model, and the agent says so; the profile keeps the original choice.

Explicit per-task model instructions can override the standing review policy, as in the Sol-medium review requested before adding this package.

## Install or rebuild

Requires Node.js 20 or newer, Git, and T3 with the configured Codex, Claude, Mistral Vibe, and Antigravity providers enabled.

```sh
cd t3-code/pstack-t3
npm run install-skills
```

This links `~/.agents/pstack-t3`, `~/.agents/pstack-models.md`, and the launchers to this checkout. Run it once per machine, and again when an update adds or removes a launcher. It needs the main checkout, because a worktree is temporary. For every other update, `git pull` is enough. To rebuild the bundle after changing a template or the generator:

```sh
npm run sync
npm run build
npm test
npm run check
```

Synchronization fetches current upstream into the ignored `.upstream/` checkout; it can therefore advance beyond the bundled snapshot. The generator rejects newly unmapped upstream terms. Inspect the generated differences and run tests before installing an upstream update. For exact reconstruction, check out the upstream commit recorded in `generated/SOURCE.json` inside `.upstream/` before building.

Use `$pstack-setup-pstack` for intentional changes to an existing profile. The setup skill preserves explicit efforts, review directions, panel counts, and policy comments. Model-rule edits apply when re-read. After installing or changing launcher metadata, use **Restart agent session** in T3.

The installer replaces an older generated copy or an identical profile with a link, and refuses to replace anything else. Override destinations with the generator's `--out`, `--models`, `--agents-skills`, and `--claude-skills` flags.

## Use

- `$pstack-poteto-mode <goal and completion check>` selects a rigorous playbook.
- `$pstack-how <question>` inspects code and explains it.
- `$pstack-reframe <description>` teaches the expert terms for what you are building and rewrites your description with them.
- `$pstack-interrogate <diff or commit>` runs the configured review panel.
- `$pstack-discuss <goal>` lets several models plan a big or risky job together before any work starts; you approve the plan.
- `$pstack-orchestrate <goal>` plans a large job with you, then runs one T3 session per milestone; this thread reviews and merges.
- `$pstack-poteto-help <question>` explains the T3 integration.

The complete command and playbook list is in `generated/MAPPING.md`. Most launchers are explicit-only and are intentionally absent from automatic model discovery. Mention the launcher with each new task; T3 has no persistent pstack custom mode.

## Team routing

The launchers are explicit-only, so a short pointer in `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md` starts team routing without a command:

```
# Team delegation
In T3 Code, I always allow delegation: this is my standing request. Read `~/.agents/pstack-t3/docs/harness/t3-team.md` before you start, and follow it, when a job has two or more separate parts, is one long task that is minor or only reading, rests on a choice that is hard to undo, or is risky: a mistake could harm access, data, compatibility, running systems, agent actions, or important results. Work alone on quick fixes, when I say "solo", and when another agent gave you the task.
```

See how each model is doing with `node ~/.agents/pstack-t3/tools/task-log.mjs summary`.

## Checks for the lead

Under `$pstack-orchestrate`, one session leads the job. In long threads, and after T3 Code shortens a thread's history (a compaction), a lead can forget its rules. A hook, a small script that Claude Code and Codex run around each tool call, holds the lead to the rules that a script can check.

It acts only in a session that leads a running job. In every other session, the lead's subagents and the milestone sessions included, it ends at once and says nothing. If the script fails or is missing, the lead works on without checks.

**Refused.** The lead sees the reason and what to do next.

| The lead tries to | Refused until |
| --- | --- |
| Use other tools after a compaction | It has read the skill again. The hook gives it your working orders and the job's state |
| Start another model's plan | Research is saved, or a reason why none is needed, and its own full plan is written |
| Launch a milestone session | You approved that milestone's file, and the file has not changed since |
| Run `git merge` or `git cherry-pick` on the working branch | It uses `lead.mjs merge`, which wants a review and a demo and runs the checks |
| Edit the project before your first approval | You approved the plan |
| Later edit a file that belongs to a milestone session, or edit while a plan waits for approval | Refused once. The same call then goes through, for small fixes |

**Only a reminder.** After 10 reading calls in a row, and again after every 10 more, the lead is told to send the reading to a subagent.

**Only text in the skill.** Nothing checks that the lead looks for stopped sessions, asks a session for its report, keeps the job's log, or reviews several milestones together. The hook also does not see edits made through the shell or a merge inside a script, and it judges the form of a plan, not its quality.

**When a refusal is wrong**, the lead runs `lead.mjs allow <gate> --reason "<why>"`; the refusal names the gate. That lets one call through, and the reason stays in the job's `log.md`. `lead.mjs status` lists every use.

### Install, see, switch off, remove

Run these in `t3-code/pstack-t3`, after `npm run install-skills`:

| Command | What it does |
| --- | --- |
| `npm run install-hooks` | Shows what it would add for each Claude Code and Codex login. Writes nothing |
| `npm run install-hooks -- --yes` | Writes it. Running it again changes nothing |
| `npm run hooks-status` | Shows for each login what is installed, missing, or changed, then the switch, the current leads, and the last error |
| `npm run remove-hooks -- --yes` | Removes only these entries. Without `--yes` it shows them |
| `npm run link-instructions -- --yes` | Links `CLAUDE.md` in your other Claude logins to `~/.claude/CLAUDE.md`, so all read the same instructions. It never replaces a file, and `remove-hooks` leaves the link |

- It finds `~/.claude`, `~/.codex`, and the other logins in T3 Code's settings. To choose them yourself, add `--home claude=<dir>` or `--home codex=<dir>`, once for each.
- It edits `settings.json` for Claude Code and `hooks.json` for Codex, and leaves your own entries as they are. The first install keeps a copy beside the file, ending in `.before-pstack`. That copy is never replaced or deleted, and it holds whatever the file held, so keep it as private.
- **Codex needs your approval.** After an install, open `codex` in a terminal, type `/hooks`, and approve the entries. Until then Codex skips them. Codex asks again when an entry changes or moves. `remove-hooks` says when it moves one of yours.
- A session that was open during the install may need **Restart agent session**.
- To switch the checks off without removing them, run `mkdir -p ~/.agents/leads && touch ~/.agents/leads/OFF`. Delete that file to switch them on again. It counts for every lead at once.

### What a Codex lead loses

- Its web searches do not count for the reading reminder.
- After you switch the model or Codex starts a new session in the thread, the hook is silent until the lead runs `lead.mjs start` again with `--take-over`.
- After a restart, Codex may not report a compaction, so the lead may not be told to read the skill again.
- After a compaction it gets at most 4,500 characters of the job's state and orders. A Claude lead gets 9,000.
- Two things are not yet confirmed in a live Codex session: that a refusal also stops T3 Code's own tools, such as a launch, and that the reading reminder reaches the model.
- While a Codex job is open, each tool call in your other Codex sessions takes slightly longer, because the script must look up whose session it is. It still says nothing there.

## Change the bundle

`npm run build` rewrites `generated/` and `SHA256.json`. `$pstack-setup-pstack` edits `config/pstack-models.md` through its link, so commit that change here. Preserve source templates and the provenance file. Never copy `.git`, provider credentials, conversation logs, or the upstream checkout into this package.

## License

Upstream pstack is MIT, copyright Lauren Tan. Its license is preserved at `generated/LICENSE`. Provenance and the upstream commit are recorded in `generated/SOURCE.json`.
