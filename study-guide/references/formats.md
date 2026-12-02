# Pack files

A **pack** is one study job's sources of truth plus what the scripts build from them. Work on them in staging; publish the built files (see [publishing.md](publishing.md)). The synthetic `assets/sample-pack/` has one of each, and `scripts/smoke_test.sh` builds it.

| File | Written by | Holds |
|---|---|---|
| `pack.yaml` | you | `id` (stable, used to key the page's saved progress), `title` (2 to 4 words), `subtitle`, `use_case` (`project`, `lecture`, `exam`), `date`, `minutes` (talk length for a defense) |
| `facts.yaml` | you | every number and list that appears in more than one deliverable |
| `guide.md` | you | the Guide, with the Likely questions as cards |
| `qa-extra.md` | you | cards that are not in the Guide (practice, worked problems) |
| `sheet.yaml` | you | the Cheat Sheet |
| `figures/` | Manim | `<name>.png` (dark) and `<name>_light.png` (print), clips `<name>.mp4` |
| `Quick QA.md` | `build_qa.py` | generated from the cards; never edit it by hand |

## facts.yaml

```yaml
facts:
  - {key: clk_period, value: "10 ns", also: ["10.0 ns"], status: derived, source: "1 / 100 MHz"}
lists:
  - key: light_states
    noun: states                       # the word a count sits before: "six states"
    names: ["light FSM", "state machine"]   # passages naming the list are checked
    items: [{id: NS_GREEN, also: ["north-south green"]}, ...]
whitelist: ["4 s", "50 MHz"]          # numbers allowed without being facts
```

`status` is one of `measured`, `simulated`, `estimated`, `stated` (by an instructor or a datasheet), `derived`; `source` names where it came from. Write a number with a space before its unit (`10 ns`, `8.68 µs`); the checker reads numbers that way. Signs count: for a fact of `−1.59 dB`, a passage that says `1.59 dB` fails. Add the unsigned form to `also` only if the prose really says "1.59 dB below". Sheet text and rows refer to a fact as `{{key}}`. Guide and Q&A prose stay plain text: `check_consistency.py` reads every number with a unit and every count claim in them.

## Cards

A card is one list item, in `guide.md` under a `Likely questions:` line, or in `qa-extra.md` under a `##` group heading:

```markdown
- *Why two flip-flops on the button?* The first can go metastable; the second samples it settled. <!-- id=two-ff priority=must kind=why -->
- *A 50 MHz board: how many tick bits?* <!-- id=bits-50 priority=likely kind=compute -->
  Indented lines continue the answer: a worked solution, with $math$.
```

- `id`: stable and unique; the page keys progress on it. Changing it resets that card's progress.
- `priority`: `must` (the ones the student must be able to answer; aim for 5 to 12), `likely`, `if-asked`.
- `kind`: `recall`, `why`, `compute`, `predict`, `compare`, `explain-aloud`, `draw`. The page's prompt follows it ("Work it out, then reveal.").

The card's group is its section (Guide) or its `##` heading (extras). `build_qa.py` writes the Quick Q&A in `github` syntax (`<details>` blocks) or `obsidian` syntax (folded `> [!question]-` callouts, a star on must cards) and checks that it reads back.

## guide.md

- `# Title`, then `## N. Section` headings in order of importance. The number is the rank and the page's section id (`#s3`).
- A project Guide opens with `## 1. The defense in N minutes`: one table with the columns `Time | Stop | Do | Predict | Explain | Show`. `Time` is `m:ss`; `Show` is a figure file name or `section N`. The page turns this table into the rehearsal timeline.
- Figures: `![[name.png]]` (Obsidian) or `![Alt](figures/name.png)`. Use the dark file name; the builders pick `_light` for print and for the light theme. Spaces in file names are fine.
- Math: `$...$` and `$$...$$`. Callouts: `> [!tip]- Title`. Wikilinks `[[Note|text]]` print as their text.

## sheet.yaml

```yaml
title: "..."
paper: a4-landscape            # a4-portrait, letter-landscape, letter-portrait
kind: exam                     # exam: exam-eligible; study: study-only, labelled on every page
pages: 2                       # exam: the assessment's limit; study: the count in the approved plan
type_size: 9                   # body type in pt: 9 (default), 10, 11 or 12 for a sheet to copy by hand
sparse: false                  # true only if the approved plan says the sheet is sparse on purpose
macros: {'\fclk': 'f_{\mathrm{clk}}'}
sides:
  - subtitle: "side 1: ..."    # must be unique per side: the checker uses it for page order
    banner: 'one line, $math$ allowed'
    columns:
      - - box: "Box title"     # name the exam step or the lookup, e.g. "Q2 matched filter"
          tag: "Q2a, Q3b"
          label_width: "2.6cm"
          rows:
            - ["Label", "text with $math$, `code`, **bold**, {{fact_key}}"]
            - {label: "Formula", math: 'P = \alpha C V^2 f'}      # set in display style
          table: {head: [...], align: "lrr", rows: [[...]]}
          figure: {src: "figures/name_light.png", width: 0.9, caption: "..."}
          note: "small print under the box"
```

Put TeX in single-quoted YAML strings. In double quotes `\a`, `\b`, `\f`, `\t` become control codes; the scripts refuse such files, and report a bad escape such as `\m` with its line.
