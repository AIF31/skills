# Use case: lecture or topic review

One lecture, or one topic across a few sources, studied to understand it and to answer questions on it later. Sources: official slides and readings, the transcript, the student's notes, problem sets. In a vault, prefer checked source notes (`review_status: verified`) and check unverified extractions against the original page.

**Precedence** when sources disagree: verified technical or mathematical truth > official course material > clear instructor statements in the transcript > student notes > automatic transcript text that is visibly corrupted. Where the instructor's notation or a slide's typo differs from the correct result, give the correct result and note the instructor's form beside it, because the exam may use the instructor's.

Prior generated guides marked `review_status: verified` may seed the structure and examples, but they rank below official material and every claim reused from them is checked again against the original. Unverified prior guides are hints only. Link to them; do not copy their text.

## Guide shape

Sections by importance; per concept:

- the definition, with its assumptions;
- the results, with their conditions and units;
- a short derivation sketch (the steps a student can rebuild, not a proof);
- one worked example per calculation pattern, with checked arithmetic;
- a nearby unsolved example as a `compute` card;
- common traps;
- source locators after each claim, e.g. `(L04 slide 12)`.

Rerun every worked number with Python or MATLAB (the MATLAB MCP server runs `.m` files), and keep the script in staging.

## Cards

Mix `recall` (definitions, conditions), `compute` (worked problems with hidden worked solutions as indented answer lines), `why` and `compare`. Mark as `must` what the lecture itself stresses.

## Cheat Sheet

Usually study-only, unless the course allows a sheet. Formulas with their conditions, a small table of values worth memorising, and the traps, grouped by the problem steps the lecture teaches.
