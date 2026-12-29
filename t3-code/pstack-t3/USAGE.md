# pstack for T3 Code

Personal T3 adaptation of pstack 0.15.51 for Codex and Claude. Includes 62 skills (60 from pstack, plus `discuss` and `orchestrate`), 22 router playbooks, and 36 user-facing `pstack-*` launchers. Upstream engineering methods are preserved; T3 owns agent routing, worktrees, completion wakes, and PR watches.

## Contents

- `generated/`: the complete adapted skill bundle, including `skills/`, `agents/`, `docs/`, `launchers/`, `MAPPING.md`, upstream license, and provenance in `SOURCE.json`.
- `adapter/`: maintained T3 policy and setup/help templates.
- `scripts/` and `test/`: generator, upstream synchronization, and regression tests.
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
| `gpt`, `gpt-docs`, `claude`, `sonnet`, `haiku` | Newest Codex Sol, newest Terra, newest Claude Opus, Sonnet, and Haiku | Nothing for a new version. For a renamed or different line, change the word after `newest-` |
| `gemini`, `mistral` | Exact model IDs | Change that one line |

Or ask an agent: "use `$pstack-setup-pstack` to move `gemini` to <new model>". Mark a less capable model `(smaller)`.

- General delegated work: `gpt`, high effort.
- Reading parts: `gpt`, low effort; `how explorer` uses it too.
- Minor tests and changes: `mistral`, high effort. Both are chosen by `docs/harness/t3-team.md`.
- Documentation and explanatory writing: `gpt-docs`, medium effort.
- Arena, architect, interrogate, and discuss: two seats, `gpt` high and `claude` high.
- Milestones under `$pstack-orchestrate`: built by `claude` at medium, or high when risky. `haiku` finds and `sonnet` researches and writes documents. They are reviewed by `gpt`, then `gemini`, then a fresh `claude` at the milestone's effort.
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

## Change the bundle

`npm run build` rewrites `generated/` and `SHA256.json`. `$pstack-setup-pstack` edits `config/pstack-models.md` through its link, so commit that change here. Preserve source templates and the provenance file. Never copy `.git`, provider credentials, conversation logs, or the upstream checkout into this package.

## License

Upstream pstack is MIT, copyright Lauren Tan. Its license is preserved at `generated/LICENSE`. Provenance and the upstream commit are recorded in `generated/SOURCE.json`.
