# Use case: exam prep

Several lectures studied for one written or oral exam. Everything in [use-lecture.md](use-lecture.md) applies (precedence, prior guides, Guide shape per concept, rerun numbers); this file adds what an exam needs.

**The assessment's rules are facts, not preferences.** Get them from the syllabus, the course page or the instructor's announcement, or ask one focused question: written or oral, length, open or closed book, whether a sheet is allowed and its limits (sides, paper, handwritten only), calculators. They decide the Cheat Sheet's kind and page count.

## Guide shape for a quiz

The Guide is a quick-reference lookup, with the equations carrying it ([writing-style.md](writing-style.md)): the topic to question map first, then one short section per topic: the formulas with their conditions, a worked number, the traps, the Likely questions. A derivation is included when a question asks for one, as a chain of equations.

## Guide additions

- **Topic to question map**: a table of each topic, the past or practice questions that test it, and the Guide section. Built from past exams, problem sets and practice sets in the sources.
- **What to do first in the exam**: a short list (read every question, start with the pattern you are fastest at, the checks to run on an answer).
- Order sections by how often and how heavily the exam tests them, not by lecture order.

## Cards

A mixed, timed **Practice** group in `qa-extra.md`: past and practice questions, each a `compute` or `predict` card with a hidden worked solution (indented answer lines). Interleave topics. The page's default mode for an exam pack is Mixed.

## Cheat Sheet

- **Exam-eligible** (`kind: exam`) when a sheet is allowed: `pages` is the assessment's limit, and the content follows the exam's problem steps (box titles name the step or question, like "Q2 matched filter"), with each formula's conditions and the traps.
- **Study-only** (`kind: study`) when no sheet is allowed: a review sheet, labelled on every page, with the page count from the approved plan.
- **Copy by hand** when only handwritten sheets are allowed: a study-only sheet laid out to be rewritten: `type_size: 10` or `11`, fewer boxes, the assessment's sides as `pages`, `sparse: true` in the plan.
