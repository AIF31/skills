#!/bin/sh
# Claude Code and Codex call this on their hook events. A session that leads no job ends here, before Node starts.
# Codex does not pass the T3 thread id, so there the marker of an open Codex job is the test, and lead-hook.mjs looks for the session.
d="$HOME/.agents/leads"
h="$HOME/.agents/pstack-t3/tools/lead-hook.mjs"
if [ -n "$T3CODE_THREAD_ID" ]; then r="$d/$T3CODE_THREAD_ID.json"; else r="$d/codex.active"; fi
[ -f "$r" ] && [ ! -f "$d/OFF" ] && [ -f "$h" ] || exit 0
node "$h" 2>/dev/null || { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) lead-hook.mjs could not run" >>"$d/errors.log"; } 2>/dev/null
exit 0
