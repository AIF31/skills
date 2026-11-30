# Use case: project defense or demo

The student presents a built project (hardware, software, a design) and answers a TA's or professor's questions, usually aloud and with a time limit. The source of truth is the **delivered build**: the exact commit, bitstream or release they will show, recorded in the source inventory. Code, tests, build reports and board or run observations tied to that build outrank plans, design notes and earlier prototypes; history matters only where it explains a number the examiner may ask about.

## Guide shape

1. **The defense in N minutes** (section 1): the run of show table (`Time | Stop | Do | Predict | Explain | Show`, see [formats.md](formats.md)). Each stop has a time, a board or screen action, a question the student answers before revealing, what to say, and the figure or section to point at. Below it: the must-answer questions, and a fallback if the hardware or the demo fails (simulation, video, screenshots).
2. **Rubric map**, when a rubric or handout exists: a table of rubric item, the stop that shows it, and the evidence. A stop that covers no rubric item is a candidate to cut.
3. Then sections by importance: what it does, the major blocks, then each mechanism. Per section: how it works, why this design and not the obvious alternative, Likely questions (cards) including the "why X and not Y" follow-ups, and a **Who** line for team projects.
4. Numbers carry their status: measured on the board, from the build report, simulated, estimated.

**Who lines** come from git history (`git log --follow`, `git shortlog -sn -- <path>`), PR records and the team's written agreements: who wrote a block, who changed it and why, who accepted a decision. Keep each to one or two sentences and stay factual.

## Cards

Most cards are `why`, `compare`, `predict` and `explain-aloud`: the examiner asks follow-ups, not definitions. Mark the 5 to 12 questions the student must answer as `must`. Add `predict` cards from the run of show ("press up just after a Step: when does the Bike turn?").

## Cheat Sheet

A speaker's crib sheet for the demo. Side 1: the numbers to say first, the block diagram or state machine as a figure box, the run of show in one box. Side 2: the mechanisms behind likely follow-ups, the timing or resource summary, and the traps.

## Reviewer

On by default for a defense or demo (numbers said aloud in front of examiners need the same check as exam numbers); the student can turn it off at plan approval. Give the reviewer the build's reports and the code, not just the Guide.
