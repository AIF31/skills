# Publishing

Build everything in staging, check it there, and only then copy it to its destination. Nothing scratch (logs, probes, renders, the ledger) goes into a repo or a vault.

## A code repository

Default folder `docs/study/` (or the one the student names). Follow the repository's own instructions (AGENTS.md, branch and PR rules, commit only when asked).

| File | From |
|---|---|
| `Study Guide.md` | `guide.md` |
| `Quick QA.md` | `build_qa.py --syntax github` |
| `Cheat Sheet.pdf`, `Cheat Sheet.tex` | `build_sheet.py` |
| `figures/` | dark and `_light` PNGs, clips, and the scene files that drew them |
| `source/` | `pack.yaml`, `facts.yaml`, `qa-extra.md`, `sheet.yaml`, so the pack can be rebuilt |
| `README.md` | an index: what each file is, the numbers that matter most, how to rebuild |

Guide and Q&A PDFs only when asked. The page is published separately (see [page.md](page.md)); link it from the README.

## The Maestría vault

Read the vault's `AGENTS.md`, its Metadata and File Standard, and the `vault-ingest` skill. Publish through vault-ingest's route for **authored material** (its steps 3 to 6: staging, names, properties, publication, validation); this file adds only what is specific to a study pack.

- **Staging**: `~/Maestria-Work/<job-id>/` (`%USERPROFILE%\Maestria-Work\<job-id>\` on Windows).
- **Destination**: `<COURSE>/Study Guides/`.
- **Names** follow the vault pattern `<COURSE> <KEY> <Title>`: `<COURSE> <KEY> Guide.md` and `.pdf`, `<COURSE> <KEY> Quick QA.md` (`--syntax obsidian`) and `.pdf`, `<COURSE> <KEY> Cheat Sheet.md` (`build_sheet.py --md`), `.tex` and `.pdf`. No `&` in names.
- **`<KEY>`**: `LNN` for one lecture (the session number must be evidenced by the course materials or the course history; if it is ambiguous, ask), `Quiz N`, `Midterm` or `Final` for an exam, a short project name for a project. Add `vN` only when the student wants to keep an older copy. Existing Comprehensive and Compact guides stay as they are.
- **Properties**: copy the shape of an accepted `type: study-guide` note in the vault (for example a course's Midterm Cheat Sheet): `schema_version: 1`, a newly minted unique `id`, `title`, `type: study-guide`, `subject`, `status: active`, `created_at` and `updated_at` in local time, `term`, `related_subjects`, `sources` as quoted wikilinks to the checked source notes used, `topics`, `aliases`, `review_status`. `review_status: verified` only after the reviewer's PASS on these exact files; otherwise `unreviewed`.
- **Citations**: course Guides keep their source locators (the standard requires claim-level references).
- **Figures**: `<COURSE>/Study Guides/_assets/<note name>/`, with vault-unique file names.
- **Manifest**: `00-System/Manifests/<COURSE>/<job-id>.json`: source paths and hashes, output paths and hashes, the reviewer's provider, model, effort and verdict, PDF page counts. Write its `complete` state last, after the checks.
- **Audit**: the review record, dispositions, ledger, inventory and hash list in `Archive/<COURSE>/Audits/<date> <topic>/`, with vault-unique file names (`<COURSE> <KEY> Audit Review R1.md`).
- **Validation**: vault-ingest's step 6 (file checks, the vault check script, Base membership). Where the vault's own scripts cannot run (for example no PowerShell on Linux), do what can be done by hand (hashes after the copy, unique ids and file names, `obsidian vault=<name> unresolved verbose` listing none of the new notes) and record it. Native checks that cannot run stay pending in the manifest, with the reason, and a pack whose required review is still open stays in staging.

## Anywhere else

Ask where the files go and in which formats; default to the repository layout above.
