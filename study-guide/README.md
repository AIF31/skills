# study-guide

An agent skill that builds a checked study pack (Guide, Quick Q&A, Cheat Sheet, Manim figures and
animations, phone study page) for a project defense or demo, a lecture or topic, or exam prep. It
works in Claude Code and Codex. The agent reads [SKILL.md](SKILL.md); this file is for people.

## Install

Link it for both agents, like the other skills in this repository:

```bash
ln -s ~/.t3/projects/skills/study-guide ~/.agents/skills/study-guide
ln -s ../../.agents/skills/study-guide ~/.claude/skills/study-guide
scripts/preflight.sh --fetch      # once per machine: offline fonts and KaTeX
scripts/smoke_test.sh             # builds and checks the synthetic sample pack
```

It uses these skills when present: `grilling` (interviews), `humanizer` (prose pass; install it for
Codex too, or the skill applies its rules by hand), `manim-animations` (figures), `mineru` (documents),
`vault-ingest` (publishing to the Maestría vault), and on claude.ai `artifact-design` and
`artifact-capabilities` (the hosted page). Tools: `uv`, TeX Live with `latexmk`, poppler-utils, Chrome
or Chromium, and a Manim Community environment (`~/manimations` by default).

## Layout

- `SKILL.md`: the nine steps and their completion checks.
- `references/`: use cases, file formats, writing style, verification, dispatch, figures, page, publishing.
- `scripts/`: preflight, builders (`build_qa`, `build_sheet`, `build_pdf`, `build_page`), checkers
  (`check_consistency`, `check_sheet`, `prose_guard`) and `smoke_test.sh`.
- `assets/`: the page template, the sheet preamble and styles, the print styles, the Manim style
  module with sample scenes, and `sample-pack/` (synthetic traffic-light controller, numbers made up).

## Replacing the vault's `verified-lecture-study-guide`

Piloted once, from Claude Code, on a course quiz (1 December 2026): sources to vault, figures, reviewer
PASS, exports. Still missing for a full pilot: a run from Codex, and the vault's own checks (they need
PowerShell and a Windows MathJax path). After those:

1. Move `references/recording-and-transcription.md` from the old skill to `vault-ingest` (or the audio
   skill) and update the link in `vault-ingest/SKILL.md` that points into the old skill.
2. Keep the old skill's session-number rule (now in `references/publishing.md`, under `<KEY>`).
3. Update the Metadata and File Standard's paragraph about the old skill.
4. Keep earlier audits and manifests; move the old skill to the vault's `Archive/`.
