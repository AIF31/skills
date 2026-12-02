# Dispatch: starting the reviewer and the animation agent

## Which model

| Role | Rule | Current id (30 Nov 2026) |
|---|---|---|
| Reviewer, host is Claude Code | newest Codex *sol* model, reasoning effort high | `gpt-6.2-sol` |
| Reviewer, host is Codex | newest Claude Opus, effort high | `claude-opus-5-5` |
| Animation agent (any host) | newest Claude Opus, effort high | `claude-opus-5-5` |

The reviewer comes from the other model family than the writer. Resolve the rule once, at the start of the run (T3: `orchestrator_capabilities`; otherwise the vendor's model list), record the exact id and effort in the run's notes, and use that same model and effort for every re-check in the run. Update the "current id" column when a newer model is adopted.

## Routes, in order

1. **T3 Code** (the host lists `delegate_task`): call `orchestrator_capabilities` once, then `delegate_task` with `target: {providerInstanceId, model, options}` (Codex: `{"reasoningEffort": "high"}`; Claude: `{"effort": "high"}`), `role: "review"` or `"implementation"`, and the brief as `task`. Completion wakes the parent; do not poll.
2. **The other vendor's CLI**, when it is installed (preflight lists it):
   - Codex: `codex exec -m <model> -c model_reasoning_effort="high" -s read-only -C <staging> -o <reply file> "<brief>"` (use `-s workspace-write` for the animation agent, confined to its staging folder).
   - Claude: `claude -p --model <model> --effort high "<brief>"` from the staging folder, with `--permission-mode` set to what the role needs.
3. **Neither works**: stop and ask the student. Never switch to another model or do the review yourself without saying so; keep the job resumable (staging, ledger, hash list).

After it returns, check the reported model identity where the route exposes it, and that the reply ends with the verdict line (reviewer) or lists its outputs (animation agent).

## Reviewer brief

The template is in [verification.md](verification.md). Give it read-only access to the inventoried source snapshots, the assessment rules and every artifact its verdict covers.

## Animation brief

Send the animation agent a checked **storyboard** only after the facts it shows are in the claims ledger:

```text
Render <scene name> with Manim Community through the manim-animations skill, in <staging>/figures/.
Style: import study_style from <skill>/assets/manim/ (copy it next to the scene); dark render, then STUDY_THEME=light.
Storyboard: states or blocks <list>; allowed transitions <list>; the example path to animate <sequence>,
labelled as one example; at each key transition label the trigger and the output that changes;
pause points <times>. Target: <phone page and report>, length about <seconds the student chose>.
Process: layout lint (manim-animations/scripts/layout_check.py) to 0 issues, a low-quality render
and frame check first, then the final render.
Return: the scene file, the dark and light stills (last frame), the clip, the render commands,
the lint output and sampled frames at each section end. Edit nothing outside <staging>/figures/.
```

Start it in parallel once the facts are stable, while you write the prose. The Guide, the Q&A and the sheet never wait for it: the still and its text equivalent ship first, and the clip joins the pack after it passes verification.
