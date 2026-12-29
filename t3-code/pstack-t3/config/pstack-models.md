# pstack model configuration for T3 Code. Overrides upstream model defaults.
# budget: medium (high)
# Explicit role efforts below override the preset; preserve them on setup re-runs.
# effort adaptation: adapt to task difficulty while preserving the configured model.
# effort ceiling: high; ask the user before exceeding high.
# speed: standard; priority/fast only for an authorized urgent run and supported options.
# thread override: follow the thread model and options only when the user explicitly requests it.
# documentation override: documentation and explanatory writing use the documentation role.
# independent reviews: fresh reviewer from a different family than the artifact's author, not the coordinator's.
# GPT authors include Sol and Terra; Claude authors include Opus; Mistral authors include DeepSeek through Vibe; Gemini authors include Gemini models on Antigravity. Record author provenance in briefs.
# at most 5 Codex workers and reviewers at once, not counting the lead; Mistral has no fixed limit.
# ordinary reviews: one reviewer. Panel skills use their exact configured lists.
# unavailable choices: run `unavailable backup` instead, say so in one line, and keep the saved choice; the adapter's Model policy says when to ask.
# match: the backup takes the effort of the entry it replaces, one level lower when that entry's model is marked (smaller).
# milestone builder: high for risky or unusually hard milestones, judged by the lead; the orchestrate skill also sets who reviews them.
# usage-limit backups: the table in docs/harness/t3-team.md first, then `unavailable backup`; after a real limit error, announced each time; paid credits never.
# auto / inherit-parent: inherit the parent provider, model, and options.

# Model names. To move to a new model, change its line here and nothing else; roles below use the names.
# newest-<line>: the highest version of that line the provider lists (gpt-<version>-<line> on Codex, claude-<line>-<version> on Claude), so a new version needs no edit.
# Google's model names carry no order, so gemini is always an exact ID.
gpt = codex/newest-sol
gpt-docs = codex/newest-terra (smaller)
claude = claudeAgent/newest-opus
sonnet = claudeAgent/newest-sonnet (smaller)
haiku = claudeAgent/newest-haiku (smaller)
gemini = antigravity/gemini-4-neon
mistral = mistral_vibe/deepseek-v4-1-flash-1017 (smaller)

# Roles: <name> <effort>
worker default: gpt high
unavailable backup: gemini match
reader: gpt low
minor worker: mistral high
feature, refactoring: gpt high
bug-fix: gpt high
perf-issue: gpt high
hillclimb: gpt high
judgment and prose: gpt high
hardest tasks: gpt high
documentation: gpt-docs medium
how explorer: gpt low
how explainer: gpt-docs medium
why investigators: gpt high
why synthesizer: gpt high
reflect tooling: gpt high
reflect judgment, divergent, synthesizer: gpt high
arena runners: gpt high, claude high
arena cross-judge pool: claude high, gpt high
swarm workers: gpt high
architect runners: gpt high, claude high
discuss seats: claude high, gpt high
milestone builder: claude medium
milestone finder: haiku medium
milestone research: sonnet medium
interrogate reviewers: gpt high, claude high
review of GPT work: claude high
review of Claude work: gpt high
review of Mistral work: claude high, gpt high
review of Gemini work: claude high
