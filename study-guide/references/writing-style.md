# Writing style

The reader is a student who will be examined: aloud by a TA or professor in a defense, or on paper. Every sentence should help them understand, remember, or answer.

## Rules

- Explain plainly, mechanism first: what happens, then why this design and not the obvious alternative. Short sentences; one idea each.
- Use the source's own vocabulary and the project's or course's glossary terms, spelled as the source spells them. Technical terms stay.
- Final state is the truth. A project Guide describes the delivered build; a course Guide describes the correct result. Internal decision history (ADR numbers, ticket ids, review rounds) and code line numbers stay out.
- Course and vault Guides keep light source locators after the claims they support: `(L04 slide 12)`, `(L04 12:30)`, `(HW02 Q3)`. The vault standard requires them; they also let the student check a claim. Project Guides need none; the claims ledger keeps their evidence.
- Quantitative courses and exams: equations over prose. State a result as a formula with its conditions beside it, not as a paragraph around it; keep words for what the symbols cannot say (when it applies, what goes wrong, which case to pick). Use a table for cases and values. If a sentence only restates the equation next to it, cut it.
- Numbers carry units and, for projects, their status where it matters ("measured on the board", "from the timing report", "estimated").
- Where the instructor's notation differs from the standard result, give both and say which is which.
- No em dashes. Use a comma, a colon, parentheses or a new sentence.
- Likely-question answers are what the student would say: one to three sentences, the key fact first.
- Every figure has a one-sentence text equivalent in the prose next to it.

## Humanizer pass

After writing and before building, run the `humanizer` skill (`/humanizer` in Claude Code, `$humanizer` in Codex) over every piece of prose: Guide, cards, captions, sheet labels, page text. If the skill is not installed on this host, apply its catalogue yourself: no "not X but Y" contrasts, no one-line closers, no staged openers, no forced triads, no inflated or sales language, no stock AI words, no bold labels on running text, no filler.

**Guard.** The humanizer must not change what the text says. Before the pass, `uv run scripts/prose_guard.py snapshot <prose files> --out guard.json` records every number with its unit, `$math$`, `` `code` `` identifier and source locator; after it, `uv run scripts/prose_guard.py compare guard.json` lists what was lost or added. Each difference is either intended (the claims ledger says why) or reverted. The pass is done when every listed difference is accounted for.
