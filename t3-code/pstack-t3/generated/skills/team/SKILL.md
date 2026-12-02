---
name: team
description: "Split one job across models: workers do the parts, you check each result. Use for $pstack-team."
disable-model-invocation: true
---

# Team

The user calls this skill to allow delegation for the job in this message. The permission ends with that job.

Read [the T3 adapter](~/.agents/pstack-t3/docs/harness/t3-code.md), its Model policy, and `~/.agents/pstack-models.md`. Then follow [Team routing](~/.agents/pstack-t3/docs/harness/t3-team.md) from the start. It decides which parts you keep.

With no job in the message, ask for one.
