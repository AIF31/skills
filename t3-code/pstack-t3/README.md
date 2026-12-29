# pstack for T3 Code

## Summary

Adapt pstack 0.15.51 to T3 Code with a configured worker default, documentation model, reasoning budget, and independent review policy.

```text
pstack-t3/
├── adapter/                 # T3 model policy, team routing, worker tools, setup/help templates
├── scripts/                 # generator, installer, and upstream sync
├── test/                    # generator and tool tests
├── generated/               # 62 skills (60 from pstack), 22 playbooks, 36 launchers
├── config/pstack-models.md  # approved personal model profile
├── CONFIGURATION.md         # setup decisions
├── REVIEW.md                # Sol-medium findings and resolution
└── USAGE.md                 # installation, commands, updates, and license
```

Models have short names, defined once at the top of `config/pstack-models.md`; [USAGE.md](USAGE.md#model-policy) says how to move one to a new model. The worker default is `gpt` at high. Reading goes to `gpt` at low, and minor tests and changes to `mistral`, under the rules in `adapter/team.md`. Documentation uses `gpt-docs` medium. Independent reviews use `claude` high for GPT- and Gemini-authored work and `gpt` high for Claude-authored work. When a configured model is unavailable, `gemini` runs in its place at a matching effort. Reasoning adapts up to high; higher effort requires approval. `$pstack-orchestrate` runs a large job as one visible T3 session per milestone, planned with `$pstack-discuss` and merged by the thread you started.

See [installation and usage](USAGE.md), the [complete skill mapping](generated/MAPPING.md), and the [approved configuration](CONFIGURATION.md). `npm run install-skills` links the generated bundle into place, so `git pull` updates every project.

## Evidence

- **Before:** setup and help retained Cursor instructions, no personal T3 model rule was saved, and Arena's mapping note allowed silently skipping the cross-judge.
  **After:** T3 setup/help templates and model policy are generated directly; the approved profile records 21 roles; Arena reports a missing eligible judge and asks for a choice.
- **Before:** regression checks exposed missing T3 model-path substitution and operational Cursor model defaults.
  **After:** all 12 generator tests pass, including generation from real upstream inputs. The bundled files match the verified installation; all 32 launcher metadata files and 64 managed links validated.
- **Before:** pstack 0.15.48 reworded `how` and `arena`, and the generator's exact-text rewrites silently missed them, leaving Cursor model slugs and no T3 model policy.
  **After:** the generator replaces any Cursor model slug and fails the build when a skill that starts agents lacks the T3 Model policy. All 14 tests pass against 0.15.48; the installation and 66 managed links check clean.
- **Before:** the snapshot held pstack 0.15.48, without Lean 4 support in `statechart`.
  **After:** it holds 0.15.50. Only `statechart` changed upstream, no generator change was needed, and all 14 tests pass.
- **Before:** the snapshot held pstack 0.15.50.
  **After:** it holds 0.15.51, which adds `no-prose` and tightens the Eval playbook. No generator change was needed, and all 31 tests pass.
- **Before:** the integration had no completed review at the requested Sol-medium setting.
  **After:** [Sol 6.1 medium review](REVIEW.md) checked the frozen core snapshot and routing scenarios. Its one stale Arena note was corrected and the generator tests rerun. The review did not execute every playbook or application workflow.
