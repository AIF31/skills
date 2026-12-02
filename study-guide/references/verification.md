# Verification

A pack is checked when four things hold: every claim in the ledger is checked, the scripts pass, every rendered page and figure has been looked at, and (when required) the independent reviewer's verdict is PASS on the versions that ship.

## Claims ledger

Kept in staging as `ledger.md`, one row per claim that a student could be asked about: every number, formula, count, definition, design reason and "who did what".

| Claim | Where | Source and locator | Status | Checked |
|---|---|---|---|---|
| period 10 ns | Guide §4, sheet side 2 | 1 / 100 MHz (board manual p. 12) | derived | yes: recomputed |

Status is `measured`, `simulated`, `estimated`, `stated` or `derived`, as in `facts.yaml`. "Checked" means opened at the locator and compared, or recomputed (Python, or MATLAB through its MCP server). A claim with no source either gets one or leaves the pack.

## Scripts (all must pass)

- `check_consistency.py --facts facts.yaml guide.md qa-extra.md "Quick QA.md" sheet.yaml`: unknown numbers, lost or added minus signs, wrong counts, incomplete lists. It skips `$math$`, so the ledger covers the numbers there.
- `check_sheet.py "Cheat Sheet.pdf" --sheet sheet.yaml --facts facts.yaml --log <latex log>`: page count for the sheet's kind, paper, overfull boxes, fill (85 % per side unless the plan approved `sparse`), smallest type, units kept with numbers, boxes present, side order, the study-only label.
- `prose_guard.py compare guard.json` after any humanizer pass.
- After changing the skill itself: `smoke_test.sh`.

## Render and look

- Every PDF page: `pdftoppm -r 80 -png`, then look for clipping, overlaps, missing glyphs, literal TeX, broken tables and figures that are too small to read.
- Every figure at print size (the `_light` copy at the width it prints) and at phone width (the dark copy in a 390 px wide page screenshot). The layout lint sees only text boxes, so look for labels crossing shapes, arrows or edges.
- Every animation: sample a frame at the end of each section (`ffmpeg -ss <seconds> -i clip.mp4 -frames:v 1 frame.png`) and look at it.
- The study page: phone-width screenshots of each tab in both themes, offline for a local package; see [page.md](page.md) for its acceptance checks.

## Independent reviewer

Required for course and exam packs; on by default for a project defense or demo, off only if the student turned it off at plan approval. Dispatch it as [dispatch.md](dispatch.md) says, with this brief filled in:

```text
You are an independent reviewer of a study pack for <course/project>, <use case>, assessed <date and format>.
Read-only: do not edit, move or delete anything except your review file <path>.
Sources (inventoried snapshots): <paths>. Assessment rules: <path or text>.
Artifacts covered by your verdict (sha256 in <hash list path>): <Guide, Quick QA, Cheat Sheet PDF, figures, page>.
1. Recompute every number and formula from the sources; list each one you could not confirm.
2. Check omissions: what a <use case> examiner is likely to ask that the pack does not cover, and anything included that the sources do not support.
3. Inspect the rendered PDFs and figures: anything unreadable, clipped or misleading.
Write findings as must / should, each with the file, the location and the evidence. End with exactly one line: VERDICT: PASS or VERDICT: FAIL.
```

**Fix loop.** For every finding, check it against the primary sources and record its disposition (fixed, rejected with the reason, deferred with the reason). After any material fix, rerun the affected builds and every script above and look at the changed pages again, then send the **same reviewer** (same model and effort) the corrected artifacts with the diff for a re-check. At most two fix rounds; after that, stop and ask the student how to proceed. An animation that finishes after the review goes through the same check before it joins the pack.

**Binding.** The PASS covers the hashes it names: write `sha256sum` of every shipped file to the hash list and record the reviewer's provider, model, effort, verdict, findings and dispositions. In the vault that record is the audit, and a note gets `review_status: verified` only after the PASS; otherwise it stays `unreviewed` (or `needs-review` while a review is open).
