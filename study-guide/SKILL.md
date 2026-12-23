---
name: study-guide
description: Build a checked study pack (guide, quick Q&A, cheat sheet, figures, phone study page) from a project, lecture or course. Use when asked for a study guide, to prepare a demo, defense or oral, to review a lecture or topic, or to prepare for an exam.
---

# Study guide

A **pack** is everything a student studies from for one assessment: the **Guide** (sections ranked by importance, each with Likely questions), the **Quick Q&A** (cards with hidden answers), the **Cheat Sheet** (one sheet, two sides by default), figures in a 3Blue1Brown style with print copies, optional animations, and a phone **study page**. Every claim in it is checked against its source.

`SKILL_DIR` is the folder holding this file. Run the scripts with `uv run "$SKILL_DIR/scripts/<script>.py" --help` for their arguments; each declares its own dependencies. The pack's files are described in [references/formats.md](references/formats.md).

## 1. Interview, round 1

Before reading any source, ask in the `grilling` format (numbered questions, each with your recommended answer), one round:

- the result wanted, which picks the **use case**: project defense or demo ([use-project.md](references/use-project.md)), lecture or topic review ([use-lecture.md](references/use-lecture.md)), exam prep ([use-exam.md](references/use-exam.md)); read that file now;
- the date and the time available, which picks a preset: Essential (Guide, Q&A, Sheet), Standard (adds figures; the default), Full (adds animations);
- the assessment's format and rules: oral or written, length, open book, whether a sheet is allowed and its limits;
- audience and language (English by default);
- the sources, which one is the source of truth, and for a project the exact build to present;
- where the outputs go: a repository (`docs/study/`), the Maestría vault, or elsewhere.

"Use defaults" settles preferences (language, preset, paper, theme, animation lengths) with your recommendations. Facts (the assessment rules, the build, the destination) still come from the sources or one focused question; work that does not depend on them continues meanwhile.

Done when every item is settled, or is a named pending fact with the work that waits on it.

## 2. Preflight

Run `"$SKILL_DIR/scripts/preflight.sh"` (with `--fetch` the first time on a machine, for the offline fonts and KaTeX). Done when each tool the plan needs is present or its fallback is named: no TeX means the HTML sheet engine; no Chrome means no Guide or Q&A PDFs; no Manim means no figures; no network means a local page; no Artifact tool means a local page; the reviewer and animation routes in [dispatch.md](references/dispatch.md).

## 3. Read the sources

Work in a staging folder (vault: `~/Maestria-Work/<job-id>/`; otherwise a scratch folder) and keep two records there: a **source inventory** (path, version or hash, how to cite a location in it) and the **claims ledger** ([verification.md](references/verification.md)). Use `mineru` for documents not yet converted. Apply the use case's source rules (precedence, the delivered build, prior guides). Done when every source is inventoried and every topic you will propose has at least one source.

## 4. Interview, round 2: the plan

Propose, for approval: the ranked section outline; the figure list; the animation list with a recommended length for each; the Cheat Sheet's kind (exam-eligible or study-only), page count, paper and boxes per side; the number of cards by priority; the preset; the reviewer (always on for course and exam packs; on by default for a defense or demo, with the option to turn it off); the study page (on by default); file names and destination. Done when the student approves or edits the plan; "use defaults" approves your recommendation.

## 5. Write

Write `facts.yaml` first, then `guide.md` (with its cards), `qa-extra.md` and `sheet.yaml`, in the shape the use case gives and the style of [writing-style.md](references/writing-style.md). Repeated numbers and lists come from `facts.yaml`. If the plan has animations, start the animation agent now ([dispatch.md](references/dispatch.md), animation brief); nothing else waits for it. Done when every planned section, card and sheet box exists and every claim in them is a ledger row.

## 6. Humanizer pass

Snapshot with `prose_guard.py snapshot`, run the `humanizer` skill over all prose, then `prose_guard.py compare` ([writing-style.md](references/writing-style.md)). Done when every listed difference is intended (and in the ledger) or reverted.

## 7. Build

- `build_qa.py`: the Quick Q&A, `--syntax github` for a repository, `obsidian` for the vault.
- `build_sheet.py`: the Cheat Sheet with LaTeX (`--engine html` when TeX is missing), plus `--md` for the vault.
- `build_pdf.py guide` and `build_pdf.py qa`: always for the vault, elsewhere when asked.
- Figures with Manim ([figures.md](references/figures.md)).
- `build_page.py --mode hosted` (Claude Code with the Artifact tool) or `--mode local` ([page.md](references/page.md)).

Done when every build exits cleanly.

## 8. Check

Everything in [verification.md](references/verification.md): the claims ledger fully checked; `check_consistency.py` and `check_sheet.py` passing; every PDF page, figure and page tab rendered and looked at; and, when required, the independent reviewer's PASS on the final files, with at most two fix rounds and every check rerun after each fix. Done when all of that holds and the shipped files' hashes are recorded with the verdict.

## 9. Publish and deliver

Copy the checked files to their destination ([publishing.md](references/publishing.md)), publish or hand over the page and run its delivery check ([page.md](references/page.md)). Report the paths and links, what was checked and how, the reviewer's verdict, and anything still pending or unverified.

## Always

- Staging holds every scratch file; a repository or vault receives only finished files.
- A required model that is unavailable goes to the backup in [dispatch.md](references/dispatch.md), announced to the student. With no backup or route left, ask; never substitute silently.
- After changing this skill, run `scripts/smoke_test.sh`.
