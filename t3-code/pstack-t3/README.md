# pstack for T3 Code

## Summary

Adapt pstack 0.15.50 to T3 Code with a configured worker default, documentation model, reasoning budget, and independent review policy.

```text
pstack-t3/
├── adapter/                 # T3 model policy, team routing, worker tools, setup/help templates
├── scripts/                 # generator, installer, and upstream sync
├── test/                    # generator and tool tests
├── generated/               # 60 skills (59 from pstack), 22 playbooks, 34 launchers
├── config/pstack-models.md  # approved personal model profile
├── CONFIGURATION.md         # setup decisions
├── REVIEW.md                # Sol-medium findings and resolution
└── USAGE.md                 # installation, commands, updates, and license
```

The worker default is the newest Sol at high. Reading goes to Sol at low, and minor tests and changes to DeepSeek through Mistral Vibe, under the rules in `adapter/team.md`. Documentation uses Terra medium. Independent reviews use Opus high for GPT-authored work and Sol high for Claude-authored work. Reasoning adapts up to high; higher effort requires approval.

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
- **Before:** in a four-part landing-page job, a Codex worker resumed by itself after its usage limit and built a part a second time beside its backup, a worker reported PASS on a run that failed 3 of 3 times, prototypes kept running on a brief the user had changed, and the lead's context was compacted 3 times with the run's state only in its head.
  **After:** `team-run.mjs` records each split job in the lead's checkout. It refuses a second live worker on a part until the first is cancelled, saves a cancelled worker's uncommitted work as a commit for its backup, ties each try to its own checkout, accepts only after its own passing check of that checkout as it is and against the current brief, writes the task log itself after saving the outcome, and serializes its writes under the kernel's file lock, which a crashed command cannot leave held. Checks that depend on time or drive a device run under `flock`, and throwaway work skips the discussion and the part counts. A Sol 6.2 high review found 3 blocking and 9 should-fix problems in the first version, and a second found 3 blocking and 5 should-fix in the fixes: a lock that a race or crash could defeat, a check recorded for a replaced try, and a usage-limit save that could drop work. Each is fixed and has a test. A third found 10 more, mostly races between commands a lead runs one at a time; the ones a single lead can hit are fixed and tested, and the rest are documented. A final review confirmed those fixes, ruled the rest not worth fixing for one lead running commands in order, and found one stale doc line, now fixed. All 45 tests pass, and mutating each of 22 guards fails a test.
- **Before:** the integration had no completed review at the requested Sol-medium setting.
  **After:** [Sol 6.1 medium review](REVIEW.md) checked the frozen core snapshot and routing scenarios. Its one stale Arena note was corrected and the generator tests rerun. The review did not execute every playbook or application workflow.
