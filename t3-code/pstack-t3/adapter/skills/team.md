---
name: team
description: "Use Team routing for one job: the lead decides which parts go to workers and checks each result. Use for $pstack-team."
disable-model-invocation: true
---

# Team

This call allows Team routing for the job given with it. With no job in the message, ask for one; the permission then covers only the job in the direct reply. It ends with that job.

Read [the T3 adapter]({{PSTACK}}/docs/harness/t3-code.md), its [T3 Model policy]({{PSTACK}}/docs/harness/t3-code.md#model-policy), and `{{MODELS}}`. Then follow [Team routing]({{PSTACK}}/docs/harness/t3-team.md) from the start. It decides which parts you keep.
