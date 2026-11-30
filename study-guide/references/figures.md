# Figures and animations

Draw a figure where a picture explains a mechanism faster than prose: block diagrams with their clocks and links, state machines, timing and frame diagrams, data paths, a formula's geometry. Animate only what changes over time (a state machine walking a path, a pipeline filling, an algorithm's steps), at the length the student chose in the plan.

Use the `manim-animations` skill for Manim itself (runtime, API, rendering, lint). This skill adds the look and the checks.

## Look

- Copy `assets/manim/study_style.py` next to the scene and `from study_style import ...`. It gives the 3Blue1Brown-like palette (black ground, thin white strokes, grey boxes, blue and red-orange accents, Latin Modern text) and helpers: `text`, `block`, `state`, `link`, `curved`, `caption`.
- `STUDY_THEME=light` renders the white-background copy. Every figure ships as `<name>.png` (dark, for the page) and `<name>_light.png` (print and the light theme).
- Project colours (a game's player colours, a course's notation colours) go in the scene file, passed as `color=`.
- `assets/manim/sample_scenes.py` has a state machine (`SampleFSM`, a still plus an example path) and a block diagram (`SampleBlocks`) to start from.
- One idea per figure, a title that states it, a caption line only when it adds something.

## Checks

- Layout lint to 0 issues, then look at the PNG: the lint sees only text, so check labels against shapes, arrows and the frame edge.
- Smallest label at least 1/40 of the frame height (27 px in 1080p); callout targets visibly larger than a dot.
- Rendered with `-s`, the last frame is the still: every state and edge must be visible at the end of an animated scene.
- Every number or name in a figure is in the claims ledger.
- A one-sentence text equivalent sits in the prose next to the figure.
- At phone width the page offers tap-to-zoom; still, keep labels large enough to read at 390 px when possible, and split a dense figure into two.

Render commands (from the scene's folder, with the Manim environment the preflight found):

```bash
uv run --project <manim env> --locked manim render -qh -s scene.py Scene
STUDY_THEME=light uv run --project <manim env> --locked manim render -qh -s scene.py Scene
uv run --project <manim env> --locked manim render -qh scene.py Scene      # the clip
```
