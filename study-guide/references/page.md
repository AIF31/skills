# The study page

`scripts/build_page.py` turns the pack into a phone-first page with three tabs: **Guide** (sections, figures, Likely questions), **Practice** (cards) and **Sheet** (the Cheat Sheet, with its PDF). The template is `assets/page/template.html`; keep its look and change content only.

## What it does

- **Predict, then reveal.** Every question asks for an answer first ("Work it out, then reveal."), then shows it, then asks "I knew it" or "I missed it".
- **Marking margin.** Each card and each Likely question keeps an examiner's tick (blue) or cross (red-orange) in its left margin, so scrolling the Guide shows what is still weak.
- **Practice modes.** Must first; Mixed (topics interleaved, the default for exams); Missed again. Three Leitner boxes: a tick moves a card up a box, a cross sends it back to box 1, and the oldest cards in the lowest box come first.
- **Rehearse** (project packs with a run of show; the default there): the talk as a timeline at true proportions with numbered stops. At each stop: what to do, a question to answer aloud, then what to explain and the figure to show.
- **Figures**: dark and light variants follow the same theme selectors as the colours (system setting or the host's `data-theme`); tap a figure to open it full screen.
- **Progress** is keyed by the pack `id` and each card `id`, in browser storage, and in a hosted page also in the viewer's private `data/users/<id>/<pack id>` document (synced after marking, merged on load, newest mark wins).

## Look (decided; keep it)

Two themes. Dark: the figures' own black `#000000` plate, chalk `#ECECEC`, graphite `#9A9A9A`, rule `#3A3A3A`, blue `#58C4DD`, red-orange `#FC6255`. Light: `#FFFFFF`, `#1A1A1A`, `#6B6B6B`, `#C8C8C8`, `#1C7EA6`, `#D9462E`. Source Serif 4 is the only text family (17 px, 1.6, at most 68 characters a line); monospace only for real code; KaTeX for math. Sentence case, left aligned, no uppercase labels, no middle-dot titles, no card chrome; section numbers stay because sections are ranked.

## Host branches

- **Claude Code with the Artifact tool**: `--mode hosted`. Load the `artifact-design` and `artifact-capabilities` skills before the first publish if the host asks for them. Publish `<out>/index.html` as the page, every other file in `<out>` as `files` at its relative path (figures, clips, `cheat-sheet.pdf`, and `vendor/katex/`: artifacts block stylesheets from CDNs, so the page serves KaTeX's CSS and fonts itself), with `capabilities: {db: {}, user: {}}` and a one-word icon such as `book`. It is private by default; the student shares it from its Share menu. If the Artifact tool cannot read the staging folder, copy `<out>` into its scratchpad and publish from there.
- **Codex, offline, or no Artifact tool**: `--mode local`. Hand over `<out>/<pack id>.html`: one self-contained file (fonts, KaTeX and figures inside) that the student sends to the phone (AirDrop, Taildrop, email to themselves, a drive) and opens in its browser.

## Acceptance

- `build_page.py` succeeds (it fails over 16 MB) and the smoke test's page probe passes on the real pack: copy the probe step from `scripts/smoke_test.sh`, point it at the built page, run it offline.
- Phone-width screenshots (390 px) of each tab in both themes; the Guide's tables scroll inside themselves, never the whole page.
- **Delivery check on the intended phone.** Hosted: confirm that a request without sign-in gets neither the page nor its files (`curl -sL <url>` shows a sign-in page, not the pack's title), and the student confirms the page opens on the phone while signed in. Local: the student confirms the single file opens on the phone with networking off. If the hosted page fails either check, hand over the local file instead. Report which route was delivered and that both checks passed.
