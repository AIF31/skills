# pstack model configuration for T3 Code. Overrides upstream model defaults.
# budget: medium (high)
# Explicit role efforts below override the preset; preserve them on setup re-runs.
# effort adaptation: adapt to task difficulty while preserving the configured model.
# effort ceiling: high; ask the user before exceeding high.
# speed: standard; priority/fast only for an authorized urgent run and supported options.
# thread override: follow the thread model and options only when the user explicitly requests it.
# documentation override: documentation and explanatory writing use the documentation role.
# independent reviews: fresh reviewer opposite the artifact author's family, not the coordinator's.
# GPT authors include Sol and Terra; Claude authors include Opus; Mistral authors include DeepSeek through Vibe. Record author provenance in briefs.
# newest-sol: highest-numbered Sol that Codex lists; Mistral stays on the pinned model.
# at most 5 Codex workers and reviewers at once, not counting the lead; Mistral has no fixed limit.
# ordinary reviews: one reviewer. Panel skills use their exact configured lists.
# unavailable choices: report and ask for a replacement; never silently substitute or drop a seat.
# usage-limit backups: only those in docs/harness/t3-team.md, after a real limit error, announced each time; paid credits never.
# auto / inherit-parent: inherit the parent provider, model, and options.
worker default: codex/newest-sol high
reader: codex/newest-sol low
minor worker: mistral_vibe/deepseek-v4-1-flash-1017 high
feature, refactoring: codex/newest-sol high
bug-fix: codex/newest-sol high
perf-issue: codex/newest-sol high
hillclimb: codex/newest-sol high
judgment and prose: codex/newest-sol high
hardest tasks: codex/newest-sol high
documentation: codex/gpt-6.1-terra medium
how explorer: codex/newest-sol low
how explainer: codex/gpt-6.1-terra medium
why investigators: codex/newest-sol high
why synthesizer: codex/newest-sol high
reflect tooling: codex/newest-sol high
reflect judgment, divergent, synthesizer: codex/newest-sol high
arena runners: codex/newest-sol high, claudeAgent/claude-opus-5-5 high
arena cross-judge pool: claudeAgent/claude-opus-5-5 high, codex/newest-sol high
swarm workers: codex/newest-sol high
architect runners: codex/newest-sol high, claudeAgent/claude-opus-5-5 high
discuss seats: claudeAgent/claude-opus-5-5 high, codex/newest-sol high
interrogate reviewers: codex/newest-sol high, claudeAgent/claude-opus-5-5 high
review of GPT work: claudeAgent/claude-opus-5-5 high
review of Claude work: codex/newest-sol high
review of Mistral work: claudeAgent/claude-opus-5-5 high, codex/newest-sol high
