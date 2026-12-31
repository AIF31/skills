import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as lib from "../adapter/tools/lead-lib.mjs";
import { FULL_PLAN, HOME, OUTLINE, building, discussion, job, milestoneText, passes, put, run, tool } from "./lead-fixtures.mjs";
import { tempDir } from "./temp.mjs";

// The installed tree, as the hook finds it: ~/.agents/pstack-t3 with the tools and the skill.
const PSTACK = join(HOME, ".agents/pstack-t3");
const SKILL = put(join(PSTACK, "skills/orchestrate/SKILL.md"), "---\nname: orchestrate\n---\n\n# Orchestrate\n\nYou are the lead.\n");
const LEAD = join(PSTACK, "tools/lead.mjs");
symlinkSync(tool("."), join(PSTACK, "tools"));
mkdirSync(join(HOME, "skills"));
symlinkSync(join(PSTACK, "skills/orchestrate"), join(HOME, "skills/pstack-lead"));
const ERRORS = join(lib.leadsFolder(), "errors.log");
const errors = () => (existsSync(ERRORS) ? readFileSync(ERRORS, "utf8").trim().split("\n") : []);

// Sends one event through lead-hook.sh, as the settings of Claude Code and Codex do.
function send(event, env = {}, script = tool("lead-hook.sh")) {
  return new Promise((resolve, reject) => {
    const child = spawn("sh", [script], { env: { ...process.env, ...env } });
    const result = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"]) child[name].setEncoding("utf8").on("data", (text) => (result[name] += text));
    child.stdin.on("error", () => {});
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, ...result }));
    child.stdin.end(typeof event === "string" ? event : JSON.stringify(event));
  });
}

// The hook of one lead. Each call gives the reason of a refusal, the added context, or "" when the hook said nothing.
function hookOf(j, { session = "session-1", env = { T3CODE_THREAD_ID: j.thread }, codex = false } = {}) {
  const prefix = codex ? "mcp__t3_code__" : "mcp__t3-code__";
  const event = async (name, more) => {
    const { status, stdout, stderr } = await send({ session_id: session, cwd: j.project, hook_event_name: name, ...more }, env);
    assert.equal(status, 0);
    assert.equal(stderr, "");
    if (!stdout) return "";
    const { hookSpecificOutput: output } = JSON.parse(stdout);
    assert.equal(output.hookEventName, name);
    if (output.permissionDecision === undefined) return output.additionalContext;
    assert.equal(output.permissionDecision, "deny");
    assert.match(output.permissionDecisionReason, /^pstack lead: .* Misread\? node ~\/\.agents\/pstack-t3\/tools\/lead\.mjs allow \w+ --reason "<why>"$/s);
    return output.permissionDecisionReason;
  };
  const before = (tool_name, tool_input, more) => event("PreToolUse", { tool_name, tool_input, ...more });
  const after = (tool_name, tool_input, tool_response, more) => event("PostToolUse", { tool_name, tool_input, tool_response, ...more });
  return {
    event, before, after,
    starts: (source) => event("SessionStart", { source }),
    bash: (command, more) => before("Bash", { command }, more),
    ran: (command, response = { stdout: "", stderr: "", interrupted: false }) => after("Bash", { command }, response),
    read: (file_path) => before("Read", { file_path }),
    didRead: (file_path) => after("Read", { file_path }, { type: "text", file: { filePath: file_path, content: readFileSync(file_path, "utf8") } }),
    edit: (file_path) => before("Edit", { file_path, old_string: "a", new_string: "b" }),
    t3: (name, input) => before(`${prefix}${name}`, input),
    didT3: (name, input, response) => after(`${prefix}${name}`, input, response),
    other: (session) => hookOf(j, { session, env, codex }),
  };
}

const all = async (calls, check) => (await Promise.all(calls.map(async ([call, name]) => [await call, name]))).forEach(([said, name]) => check(said, name));
const pass = (said, name) => assert.equal(said, "", name);
const refusedBy = (gate) => (said, name) => assert.match(said, new RegExp(`allow ${gate} --reason`), name);
const seatTask = (dir) => `You are the neon seat in a planning discussion. Do it yourself and start no subagents.\nFrom ${dir}, read only: brief.md.`;
const RESEARCHED = "# Brief\n\n## Research\n- research-1-api.md\n";

// What the text of a refusal names, run as the lead would run it.
function follow(j, said, blanks = {}) {
  const [, command] = /run node ~\/\.agents\/pstack-t3\/tools\/lead\.mjs (.*?")\. /i.exec(said) ?? assert.fail(said);
  const args = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]);
  return passes(j.lead(...args.map((arg) => blanks[arg] ?? arg)));
}

test("silent and exit 0 with no thread id, no record, a broken record, an agent_id, an OFF file, or no lead-hook.mjs", async () => {
  const j = job({ thread: "mcp:launch:0a%3A1b" });
  const event = { hook_event_name: "PreToolUse", session_id: "session-1", cwd: j.project, tool_name: "Edit", tool_input: { file_path: join(j.project, "src/a.ts") } };
  const lead = { T3CODE_THREAD_ID: j.thread };
  const silent = (result, name) => assert.deepEqual(result, { status: 0, stdout: "", stderr: "" }, name);
  assert.match((await send(event, lead)).stdout, /"deny"/, "the same event is refused for the lead");
  await all([
    [send(event), "no thread id"],
    [send(event, { T3CODE_THREAD_ID: "" }), "empty thread id"],
    [send(event, { T3CODE_THREAD_ID: "mcp:launch:0a%3A1c" }), "no record"],
    [send({ ...event, agent_id: "a1" }, lead), "a native subagent"],
    [send({ ...event, transcript_path: "/x/session-1/subagents/agent-1.jsonl" }, lead), "a subagent's transcript"],
    [send({ ...event, hook_event_name: "Stop" }, lead), "an event it does not know"],
    [send(event, { ...lead, HOME: tempDir("pstack-hook-empty-") }), "another home"],
  ], silent);
  assert.deepEqual(errors(), []);

  // An ordinary session ends before Node starts: this node would leave a mark.
  const bin = tempDir("pstack-hook-bin-");
  const mark = join(bin, "started");
  writeFileSync(join(bin, "node"), `#!/bin/sh\ntouch "${mark}"\nexit 7\n`, { mode: 0o755 });
  const PATH = `${bin}:${process.env.PATH}`;
  silent(await send(event, { PATH, T3CODE_THREAD_ID: "ordinary" }));
  assert.ok(!existsSync(mark));
  silent(await send(event, { ...lead, PATH }), "a Node that fails");
  assert.ok(existsSync(mark));
  assert.match(errors().at(-1), /^\S+Z lead-hook\.mjs could not run$/);

  put(join(lib.leadsFolder(), "broken.json"), "{");
  silent(await send(event, { T3CODE_THREAD_ID: "broken" }));
  silent(await send(event, { T3CODE_THREAD_ID: "broken" }));
  assert.equal(errors().length, 2, "the same error is written once");
  assert.match(errors().at(-1), /PreToolUse Edit: the record of thread broken cannot be read/);
  silent(await send("{", lead), "an event that is no JSON");
  assert.equal(errors().length, 3);
  silent(await send({ ...event, session_id: undefined }, lead), "no session id");
  rmSync(join(j.folder, "job.json"));
  silent(await send(event, lead), "no job.json");
  assert.match(errors().at(-1), /has no job\.json/);

  put(join(lib.leadsFolder(), "OFF"), "");
  rmSync(mark);
  silent(await send(event, { ...lead, PATH }), "OFF");
  rmSync(join(lib.leadsFolder(), "OFF"));
  const home = tempDir("pstack-hook-home-");
  put(join(home, ".agents/leads", `${j.thread}.json`), "{}");
  silent(await send(event, { ...lead, PATH, HOME: home }), "no lead-hook.mjs");
  assert.ok(!existsSync(mark));
  assert.ok(!existsSync(join(home, ".agents/leads/errors.log")));
});

test("a lock left behind is removed after 5 seconds", async () => {
  const j = job();
  const hook = hookOf(j);
  const lock = join(lib.leadsFolder(), `${j.thread}.json.lock`);
  mkdirSync(lock);
  assert.match(await hook.starts("compact"), /You are the lead/, "a taken lock does not stop the hook");
  assert.deepEqual(lib.owes(lib.readRecord(j.thread), "session-1"), []);
  const past = new Date(Date.now() - 6000);
  utimesSync(lock, past, past);
  await hook.starts("compact");
  assert.deepEqual(lib.owes(lib.readRecord(j.thread), "session-1"), ["skill"]);
  assert.ok(!existsSync(lock));
});

test("every gate the hook uses is one that allow accepts", () => {
  const source = readFileSync(tool("lead-hook.mjs"), "utf8");
  const used = [...source.matchAll(/gate: "(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(used)].sort(), [...lib.GATES].sort());
});

test("a compaction injects orders and state and is cut at the limit; a resume with the same session id injects nothing", async () => {
  const j = job();
  const hook = hookOf(j);
  const state = (rows) => `# State: import\n\nNext: launch 02.\n\nHow the user wants this done (their words, newest last, at most 10 lines):\n- never touch the old reader\n- newest order\n\nMiddle.\n${rows}| 09 | last row |\n`;
  put(join(j.folder, "state.md"), state(""));
  pass(await hook.starts("resume"));
  pass(await hook.starts("startup"));
  const said = await hook.starts("compact");
  assert.ok(said.startsWith(`You are the lead of $pstack-orchestrate, and your context was just compacted or replaced. Read ${SKILL} now;`));
  assert.ok(said.endsWith(state("")));
  assert.equal(await hook.starts("resume"), said, "it still owes the reread");

  put(join(j.folder, "state.md"), state("| 01 | a row of the table |\n".repeat(900)));
  const long = await hook.starts("compact");
  assert.ok(long.length <= 9000 && long.length > 8900, String(long.length));
  assert.match(long, /- newest order\n\n\[The middle of state\.md is cut here\. Read .*state\.md for the rest\.\]/);
  assert.ok(long.endsWith("| 09 | last row |\n"));
  put(join(j.folder, "state.md"), "x".repeat(20000));
  assert.ok((await hook.starts("compact")).length <= 9000);
  rmSync(join(j.folder, "state.md"));
  assert.match(await hook.starts("compact"), /There is no state\.md yet/);
  await hook.didRead(SKILL);
  pass(await hook.starts("resume"));
});

test("a session id seen first in PreToolUse owes SKILL.md and state.md, and is free after both, in either order; the first session after start owes nothing", async () => {
  const j = job();
  const state = put(join(j.folder, "state.md"), "# State\n");
  const first = hookOf(j);
  pass(await first.bash("npm test"));
  for (const [session, files] of [["one", [SKILL, state]], ["two", [state, SKILL]]]) {
    const hook = first.other(session);
    const said = await hook.bash("npm test");
    assert.ok(said.includes(`Read ${SKILL} and ${state} first.`), said);
    pass(await hook.didRead(files[0]));
    assert.ok((await hook.bash("npm test")).includes(`Read ${files[1]} first.`));
    pass(await hook.didRead(files[1]));
    pass(await hook.bash("npm test"));
  }
  rmSync(state);
  const third = first.other("three");
  assert.ok((await third.bash("npm test")).includes(`Read ${SKILL} first.`));
  await third.didRead(join(HOME, "skills/pstack-lead/SKILL.md"));
  pass(await third.bash("npm test"), "a read through a link counts");
});

test("after a compaction only the reread and lead.mjs pass; a Read that failed or an ls of the path does not open the rest", async () => {
  const j = job();
  const hook = hookOf(j);
  const state = put(join(j.folder, "state.md"), "# State\n");
  await hook.starts("compact");
  const heredoc = `cat <<EOF > src/a.ts\nx\nEOF`;
  await all([
    ...["npm test", "ls", `ls ${SKILL}`, `cat ${SKILL} /etc/hosts`, `cat ${SKILL}; npm test`, `cat ${SKILL} | sh`, `cat ${SKILL} > src/a.ts`, `cat ${SKILL}\nnpm test`, `cat ${SKILL} & npm test`, `cat "$X"`, `cat ~/.agents/*/SKILL.md`, `sed -n '1w src/a.ts' ${SKILL}`, `sed -n 1p -i ${SKILL}`, `sed -i 1p ${SKILL}`, `X=1 cat ${SKILL}`, `cat '${SKILL}`, heredoc, "", `cat ${SKILL} << /dev/null\n$(rm x)\n/dev/null`, `node ${LEAD} status << /dev/null\nx\n/dev/null`,
      `node ${LEAD} status && rm x`, `node ${LEAD} status; rm x`, `node ${LEAD} status | tee x`, `node ${LEAD} status\nrm x`, `node ${LEAD} status & rm x`, `node ${LEAD} status > src/a.ts`, `node ${LEAD} status >& x`, `node ${LEAD} status $(rm x)`, `node ${LEAD} status "\`rm x\`"`, `node ${LEAD} status <(rm x)`, `node -r ./x.js ${LEAD} status`, `./node ${LEAD} status`, `node ./lead.mjs status`, `node lead.mjs status`, `cd /tmp && rm x`, `cd $(rm x)`, "cd() { rm x; }; cd"].map((command) => [hook.bash(command), command]),
    [hook.before("WebSearch", { query: "x" }), "WebSearch"],
    [hook.edit(state), "an edit in the plan folder"],
    [hook.t3("t3_thread_list", {}), "a T3 tool"],
  ], refusedBy("reread"));
  await all([
    ...[`cat ${SKILL}`, "cat ~/.agents/pstack-t3/skills/orchestrate/SKILL.md", 'cat "$HOME/.agents/pstack-t3/skills/orchestrate/SKILL.md" 2>/dev/null', `cd ${j.folder} && cat state.md`, `sed -n '1,200p' ${SKILL} && sed -n 1,80p ${state}`, `head -n 300 ${SKILL} | tail -n +20`,
      `node ${LEAD} status`, "node ~/.agents/pstack-t3/tools/lead.mjs status 2>&1", `cd ${j.project} && node ${LEAD} status`, `cd ${PSTACK}/tools; node lead.mjs allow merge --reason "it said 'git merge'; and more > less"`, "cd /tmp", "lead.mjs --help"].map((command) => [hook.bash(command), command]),
    [hook.read(SKILL), "Read"],
    [hook.before("ToolSearch", { query: "x" }), "ToolSearch"],
  ], pass);

  await hook.after("Read", { file_path: SKILL }, "<tool_use_error>File does not exist.</tool_use_error>");
  await hook.ran(`ls ${SKILL}`);
  await hook.ran(`cat ${SKILL} >/dev/null`);
  await hook.ran(`cat ${SKILL}`, `cat: ${SKILL}: Permission denied`);
  await hook.ran(`cat ${SKILL}`, { output: "", exit_code: 1 });
  refusedBy("reread")(await hook.bash("npm test"));
  await hook.ran(`cat ${SKILL}`);
  pass(await hook.bash("npm test"));

  await hook.starts("compact");
  await hook.ran(`tail -n 5 ${SKILL}`, { stdout: "Error handling: as the user said\n", stderr: "", interrupted: false });
  pass(await hook.bash("npm test"), "a file whose text starts with Error");
  await hook.starts("compact");
  await hook.ran(`tail -n 5 ${SKILL}`, "Error handling: as the user said\n");
  pass(await hook.bash("npm test"), "the same as a plain text");
  await hook.starts("compact");
  await hook.after("Read", { file_path: "~/.agents/pstack-t3/skills/orchestrate/SKILL.md" }, { type: "text", file: {} });
  pass(await hook.bash("npm test"), "a path with ~");
});

test("a discarded background session does not lock the live one, and an adopted one gets its state", async () => {
  const j = job();
  put(join(j.folder, "state.md"), "# State: the live one\n");
  const live = hookOf(j);
  const copy = live.other("copy");
  assert.match(await copy.starts("compact"), /State: the live one/);
  pass(await live.bash("npm test"));
  assert.match(await copy.starts("resume"), /State: the live one/);
  refusedBy("reread")(await copy.bash("npm test"));
  await copy.didRead(SKILL);
  pass(await copy.bash("npm test"));
});

test("lead.mjs status && git merge x is refused", async () => {
  const b = building();
  const hook = hookOf(b);
  for (const start of ["lead.mjs", `node ${LEAD}`]) refusedBy("merge")(await hook.bash(`${start} status && git merge x`));
});

test("git merge and cherry-pick on the working branch are refused, also through -C and cd; merge --abort, merge-base, another branch, a commit message with 'git merge' in it, and lead.mjs are not", async () => {
  const b = building();
  const hook = hookOf(b);
  b.git("branch", "other");
  b.git("tag", "work");
  const side = join(b.root, "side");
  b.git("worktree", "add", "-q", side, "other");
  const elsewhere = { cwd: b.root };
  await all([
    ...["git merge x", "git cherry-pick abc", "git merge --no-ff x", "npm test && git merge x", "echo a; git merge x", "true\ngit merge x", "(cd src && git merge x)", "if git merge x; then echo a; fi", "echo $(git merge x)", "echo `git merge x`", "git -c user.name=t merge x", '"git" merge "$SHA" -m "$(cat <<\'EOF\'\nit\'s here\nEOF\n)"', "cat <<'EOF'\nit's text\nEOF\ngit merge x", "git merge x # --abort", "git checkout src/a.ts && git merge x", "git switch --detach nosuch; git merge x", "git checkout -d src/a.ts; git merge x", "git switch -c other; git merge x", "git checkout other src/a.ts && git merge x", "cat <<EOF\n$(git merge x)\nEOF", "cat <<EOF\n$((1+2))\nEOF\ngit merge x", "cat <<EOF\n${A:-$(date)}\nEOF\ngit merge x", "cat <<EOF\n$(broken\nEOF\ngit merge x", 'cat <<EOF\n{"a": \\"$(git merge x)\\"}\nEOF', 'cat <<EOF\n$(git -c user.name="a b" merge x)\nEOF', "cat <<-EOF\n\tsay \"`git merge x`\"\n\tEOF", "git -C . merge x", `cd ${side} && cd ${b.project} && git merge x`, "GIT_EDITOR=true git merge x"].map((command) => [hook.bash(command), command]),
    ...[`git -C ${b.project} merge x`, `cd ${b.project} && git merge x`, `cd ${b.project}\ngit cherry-pick x`, `cd "${b.root}/project"; git merge x`, `git -C ${b.root} -C project merge x`].map((command) => [hook.bash(command, elsewhere), command]),
    [hook.bash(`git -C ${b.project} merge x`, { cwd: side }), "from a worktree"],
  ], refusedBy("merge"));
  await all([
    ...["git merge --abort", "git merge --continue", "git cherry-pick --quit", "git merge-base a b", "git mergetool", "git log --merges", 'git commit -m "then git merge x"', "git commit -m 'a; git merge x'", "git commit -F - <<EOF\ngit merge x\nEOF", "cat <<'EOF'\n$(git merge x)\nEOF", 'cat <<EOF\n$(echo "a; git merge x")\nEOF', 'cat <<EOF\n$(git log --grep="a\ngit merge x")\nEOF', "git switch --create new && git merge x", "git switch --create=new && git merge x", "git switch -C other && git merge x", "git checkout -qb new && git merge x", "git switch --detach && git merge x", "git switch --detach HEAD && git merge x", "git checkout --orphan zz && git merge x", "git checkout other -- && git merge x", "cat <<EOF\n\\$(git merge x) \\`git merge x\\`\nEOF", 'echo "a\ngit merge x"', "echo git merge x", "# git merge x", `git -C ${side} merge work`, `cd ${side} && git merge work`, "git checkout other && git merge work", "git switch -c new && git merge x", `node ${LEAD} merge 01 --head x`, 'cd "$DIR" && git merge x', "git merge x && echo 'open", "f() { git merge x; }", `git -C ${tmpdir()} merge x`].map((command) => [hook.bash(command), command]),
    [hook.bash("git merge work", { cwd: side }), "another branch"],
  ], pass);

  // The way out: the merge command itself passes the hook and merges.
  b.git("tag", "-d", "work");
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  b.launched("01");
  assert.match(await hook.bash("git merge one"), /merge into work with node ~\/\.agents\/pstack-t3\/tools\/lead\.mjs merge <NN>/);
  pass(await hook.bash(`node ${LEAD} merge 01 --head ${head} --demo "saw it; then git merge"`));
  passes(b.merge("01", head));
});

test("a seat is refused without research and allowed with a file or a reason", async () => {
  const j = job();
  const hook = hookOf(j);
  discussion(j.folder);
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  const seat = () => hook.t3("delegate_task", { task: seatTask(j.folder) });
  const brief = (text) => put(join(j.folder, "brief.md"), text);
  pass(await seat(), "a reason");
  brief("# Brief\n");
  assert.match(await seat(), /brief\.md has no research .*allow research/s);
  brief(RESEARCHED);
  refusedBy("research")(await seat());
  pass(await hook.t3("delegate_task", { task: "Read src/a.ts and say what it does." }), "no seat");
  put(join(j.folder, "research-1-api.md"), "The report.\n");
  pass(await seat(), "a file");
});

test("a seat is refused while the lead's plan is an outline, and in a folder that is not registered", async () => {
  const j = job();
  const hook = hookOf(j);
  const second = discussion(join(j.root, "second"));
  const seat = () => hook.t3("delegate_task", { task: seatTask(second) });
  const unknown = await seat();
  assert.match(unknown, /names no registered discussion folder/);
  passes(j.lead("discuss", second, "--seats", "claude,neon"));
  pass(await seat());
  put(join(second, "plan-claude.md"), OUTLINE);
  const said = await seat();
  assert.match(said, /plan-claude\.md in .*second is missing or not a full plan\. Missing: Part 1: missing or empty: Needs, Detail, Check, Risk/);
  refusedBy("plan")(said);
  rmSync(join(second, "plan-claude.md"));
  refusedBy("plan")(await seat());
  put(join(second, "plan-claude.md"), FULL_PLAN);
  pass(await seat());
  rmSync(join(second, "plan-claude.md"));
  j.setJob((content) => (content.leadSeat = "none"));
  pass(await seat(), "a lead that holds no seat");
});

const LAUNCHED = JSON.stringify({ threadId: "mcp:launch:77", link: "x" });
const launchOf = (path, more) => ({ title: "x", message: `You build milestone 01.\nRead rules.md, then ${path}.`, modelSelection: { instanceId: "claudeAgent", model: "opus", options: { effort: "high" } }, ...more });

test("a launch is refused when any of its threads names no approved milestone; a launch that worked is recorded with its model", async () => {
  const j = job();
  const hook = hookOf(j);
  discussion(j.folder, { milestones: { "01": {}, "02": {} } });
  const [one, two] = ["01", "02"].map((number) => join(j.folder, `milestones/${number}-import.md`));
  const launch = (path) => hook.t3("t3_thread_launch", launchOf(path));
  const threads = (...paths) => ({ threads: paths.map((path) => ({ prompt: `Read ${path}`, target: { providerInstanceId: "codex", model: "sol", options: { reasoningEffort: "medium" } } })) });

  // Not discussed: the text names --external. Discussed: it names the discussion.
  const external = await launch(one);
  assert.match(external, /milestone 01 has no approval/);
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  const said = await launch(one);
  assert.doesNotMatch(said, /--external/);
  follow(j, said, { "<their words>": "yes" });
  pass(await launch(one));
  assert.match(await launch("01-import.md"), /names no milestone file of this job/);
  assert.match(await launch(join(j.folder, "milestones/07-x.md")), /07-x\.md does not exist/);
  refusedBy("launch")(await hook.t3("t3_thread_launch", { title: "idle" }));
  refusedBy("launch")(await hook.t3("create_threads", threads(one, two)));
  refusedBy("launch")(await hook.t3("create_threads", threads(one, "nothing")));
  put(one, milestoneText("01", { Contents: "more" }));
  const changed = await launch(one);
  assert.match(changed, /milestone 01 changed after its approval/);
  follow(j, changed, { "<their words>": "yes, more" });
  pass(await launch(one));
  passes(j.lead("approve", "--discussion", j.folder, "--milestone", "02", "--words", "yes"));
  pass(await hook.t3("create_threads", threads(one, two)));

  await hook.didT3("t3_thread_launch", launchOf(one), LAUNCHED);
  const { partId, launchedAt, ...launched } = j.job().milestones["01"];
  assert.ok(partId && launchedAt);
  assert.deepEqual(launched, { provider: "claudeAgent", model: "opus", effort: "high", threadId: "mcp:launch:77", selfBuilt: false });
  await hook.didT3("create_threads", threads(one, two), JSON.stringify({ threads: [{ threadId: "t-1" }, { threadId: "t-2" }] }));
  assert.deepEqual(Object.values(j.job().milestones).map(({ provider, model, effort, threadId }) => [provider, model, effort, threadId]), [["codex", "sol", "medium", "t-1"], ["codex", "sol", "medium", "t-2"]]);
  assert.equal(j.job().milestones["01"].partId, partId);

  const plain = job();
  discussion(plain.folder);
  follow(plain, await hookOf(plain).t3("t3_thread_launch", launchOf(join(plain.folder, "milestones/01-import.md"))), { "<their words>": "yes", "<where they approved it>": "in another thread" });
});

test("a failed launch records nothing", async () => {
  const b = building();
  const hook = hookOf(b);
  const path = join(b.folder, "milestones/01-import.md");
  const before = errors().length;
  for (const response of ['{"code":"project_not_found","message":"no"}', "Error: no", { isError: true, content: [{ type: "text", text: "no" }] }, { isError: true, content: [{ type: "text", text: '{"error":"duplicate","threadId":"mcp:launch:1"}' }] }, undefined, "{}"]) await hook.didT3("t3_thread_launch", launchOf(path), response);
  await hook.didT3("create_threads", { threads: [{ prompt: path }] }, '{"code":"failed"}');
  await hook.didT3("t3_thread_launch", launchOf("no milestone"), LAUNCHED);
  assert.deepEqual(b.job().milestones, {});
  assert.equal(errors().length, before);
});

test("before the first approval a project edit is refused each time; later one in an open discussion or another's milestone is refused once and then passes, in the project and in the working branch's checkout", async () => {
  const early = job();
  const first = hookOf(early);
  symlinkSync(early.project, join(HOME, "early"));
  for (let i = 0; i < 2; i++) assert.match(await first.edit(join(early.project, "src/a.ts")), /nothing in the project changes before the user approves the plan/);
  await all([
    [first.before("Write", { file_path: "src/new/b.ts", content: "" }), "a relative path"],
    [first.before("NotebookEdit", { notebook_path: join(early.project, "n.ipynb") }), "a notebook"],
    [first.before("Edit", { file_path: "~/early/src/a.ts" }, { cwd: early.root }), "a path with ~"],
    [first.before("MultiEdit", { file_path: join(early.project, "src/a.ts") }), "MultiEdit"],
  ], refusedBy("edit"));
  await all([[first.edit(join(early.folder, "plan.md")), "the plan folder"], [first.edit(join(early.root, "throwaway/x.ts")), "a throwaway folder"], [first.edit(`${early.project}-2/x.ts`), "a neighbour"]], pass);

  const b = building({ "00": { Owns: "base/**" }, "01": {}, "02": { Owns: "src/two/**" } });
  const hook = hookOf(b);
  const main = join(b.root, "main");
  b.setJob((content) => (content.project = main));
  put(join(main, "src/one/x.ts"), "x\n");
  passes(b.lead("launched", "00", "--self-built"));
  passes(b.lead("launched", "02", "--thread", "t-2"));
  await all([[hook.edit(join(b.project, "README.md")), "a shared file"], [hook.edit(join(b.project, "base/x.ts")), "a self-built milestone"]], pass);
  assert.match(await hook.edit(join(main, "src/one/x.ts")), /this file belongs to milestone 01, which a session you have not launched yet builds\. If you meant that work, stop/);
  pass(await hook.edit(join(b.project, "src/one/y.ts")), "the repeated call");
  assert.match(await hook.edit(join(b.project, "src/two/y.ts")), /milestone 02, which thread t-2 builds/);
  pass(await hook.edit(join(b.project, "src/two/y.ts")));

  const later = discussion(join(b.root, "later"), { milestones: { "03": {} } });
  passes(b.lead("discuss", later, "--seats", "claude,neon"));
  assert.match(await hook.edit(join(b.project, "README.md")), /the discussion in .*later is not approved yet/);
  pass(await hook.edit(join(b.project, "README.md")));
  const copy = hook.other("session-2");
  await copy.starts("compact");
  await copy.didRead(SKILL);
  refusedBy("edit")(await copy.edit(join(b.project, "README.md")));
});

test("the reading reminder comes at 10 and 20 in a row, any other tool resets it, and plan files and images do not count", async () => {
  const j = job();
  const hook = hookOf(j);
  const source = join(j.project, "src/a.ts");
  put(join(j.folder, "research-1-x.md"), "x\n");
  const kinds = [() => hook.read(source), () => hook.before("Grep", { pattern: "x", path: j.project }), () => hook.before("WebSearch", { query: "x" }), () => hook.bash(`cd ${j.project} && git log --oneline | head -5; sed -n 1,5p src/a.ts 2>/dev/null`), () => hook.before("Glob", { pattern: "**" })];
  const reads = async (count) => {
    const said = [];
    for (let i = 0; i < count; i++) said.push(await kinds[i % kinds.length]());
    return said;
  };
  const nine = await reads(9);
  assert.deepEqual(nine, Array(9).fill(""));
  for (const call of [hook.read(join(j.folder, "plan.md")), hook.bash(`cat ${j.folder}/research-1-x.md`), hook.read(join(j.project, "shot.PNG"))]) pass(await call);
  assert.match(await hook.read(source), /^pstack lead: 10 reading calls in a row\./);
  const next = await reads(10);
  assert.deepEqual(next.slice(0, 9), Array(9).fill(""));
  assert.match(next[9], /20 reading calls in a row/);
  for (const other of [() => hook.bash("npm test"), () => hook.bash("cat src/a.ts > copy.ts"), () => hook.t3("t3_thread_list", {})]) {
    await reads(2);
    pass(await other());
    assert.equal(lib.readRecord(j.thread).sessions["session-1"].reads, 0);
  }
});

test("allow passes one call of one gate, once, and leaves a line in log.md", async () => {
  const b = building();
  const path = join(b.folder, "milestones/01-import.md");
  const second = discussion(join(b.root, "second"), { milestones: { "02": {} } });
  passes(b.lead("discuss", second, "--seats", "claude,neon"));
  rmSync(join(second, "brief.md"));
  const third = discussion(join(b.root, "third"), { milestones: { "03": {} } });
  passes(b.lead("discuss", third, "--seats", "claude,neon"));
  rmSync(join(third, "plan-claude.md"));
  put(path, milestoneText("01", { Contents: "more" }));
  const early = job();
  const [hook, first, owing] = [hookOf(b), hookOf(early), job()];
  await hookOf(owing).starts("compact");
  const calls = {
    reread: [owing, () => hookOf(owing).bash("npm test")],
    research: [b, () => hook.t3("delegate_task", { task: seatTask(second) })],
    plan: [b, () => hook.t3("delegate_task", { task: seatTask(third) })],
    launch: [b, () => hook.t3("t3_thread_launch", launchOf(path))],
    merge: [b, () => hook.bash("git merge x")],
    edit: [early, () => first.edit(join(early.project, "src/a.ts"))],
  };
  assert.deepEqual(Object.keys(calls), lib.GATES);
  for (const [gate, [j, call]] of Object.entries(calls)) {
    const said = await call();
    refusedBy(gate)(said);
    const [, args] = /Misread\? node ~\S+lead\.mjs (.*)$/.exec(said);
    pass(await hookOf(j).bash(`node ~/.agents/pstack-t3/tools/lead.mjs ${args}`), "the way out passes the hook");
    passes(j.lead(...args.split(" ").slice(0, 3), `it misread ${gate}`));
    pass(await call(), gate);
    refusedBy(gate)(await call());
    assert.match(j.log(), new RegExp(`allow ${gate}: it misread ${gate}`));
  }

  // A call that meets two gates needs both passes, and the first is not used up by a refusal at the second.
  rmSync(join(second, "plan-claude.md"));
  passes(b.lead("allow", "research", "--reason", "x"));
  refusedBy("plan")(await calls.research[1]());
  passes(b.lead("allow", "plan", "--reason", "x"));
  pass(await calls.research[1]());
});

test("a Codex event with its own tool names is matched by session id", async () => {
  const j = job({ lead: "codex", seat: "none", thread: "mcp:codex%3A1" });
  const hook = hookOf(j, { session: "codex-1", env: {}, codex: true });
  const state = put(join(j.folder, "state.md"), `# State\n\n${"| 01 | row |\n".repeat(2000)}`);
  pass(await hook.other("another").bash("git merge x"), "another Codex session");
  pass(await hook.other("another").starts("startup"), "another Codex session");

  const said = await hook.starts("compact");
  assert.ok(said.length <= 4500 && said.length > 4400, String(said.length));
  refusedBy("reread")(await hook.bash("npm test"));
  pass(await hook.bash(`sed -n '1,240p' ${SKILL}`));
  await hook.ran(`sed -n '1,240p' ${SKILL}`, `sed: can't read ${SKILL}: Permission denied`);
  refusedBy("reread")(await hook.bash("npm test"));
  await hook.ran(`sed -n '1,240p' ${SKILL} && cat ${state}`, "---\nname: orchestrate\n---\n");
  pass(await hook.bash("npm test"));

  const patch = (...lines) => hook.before("apply_patch", { command: `*** Begin Patch\n${lines.join("\n")}\n*** End Patch\n` });
  await all([
    [patch("*** Update File: src/a.ts", "@@", "-one", "+two"), "update"],
    [patch(`*** Add File: ${j.project}/src/b.ts`, "+x"), "add"],
    [patch("*** Delete File: src/a.ts"), "delete"],
    [patch(`*** Update File: ${j.folder}/plan.md`, "*** Move to: src/plan.md"), "move"],
  ], refusedBy("edit"));
  pass(await patch(`*** Add File: ${j.folder}/plan.md`, "+*** Update File: src/a.ts"));

  discussion(j.folder);
  const path = join(j.folder, "milestones/01-import.md");
  const launch = { title: "x", message: `Read ${path}`, modelSelection: { instanceId: "codex", model: "sol", options: { reasoningEffort: "medium" } } };
  refusedBy("launch")(await hook.t3("t3_thread_launch", launch));
  refusedBy("research")(await hook.t3("delegate_task", { task: seatTask(j.root) }));
  passes(j.lead("approve", "--external", "in another thread", "--words", "yes"));
  pass(await hook.t3("t3_thread_launch", launch));
  await hook.didT3("t3_thread_launch", launch, { content: [{ type: "text", text: '{"threadId":"mcp:launch:9"}' }] });
  const { provider, model, effort, threadId } = j.job().milestones["01"];
  assert.deepEqual([provider, model, effort, threadId], ["codex", "sol", "medium", "mcp:launch:9"]);

  // Two Codex leads at once, and a Claude record that knows the same session.
  const second = job({ lead: "codex", seat: "none", thread: "mcp:codex%3A2" });
  lib.updateSession(second.thread, "codex-2", () => {});
  const both = hookOf(second, { session: "codex-2", env: {}, codex: true });
  assert.ok((await both.starts("compact")).includes(second.folder));
  refusedBy("reread")(await both.bash("npm test"));
  pass(await hook.bash("npm test"), "the first lead goes on");
  const claude = job({ thread: "a-claude-lead" });
  lib.updateSession(claude.thread, "codex-2", () => {});
  refusedBy("reread")(await both.bash("npm test"));

  // A Claude lead's session is never matched without its thread id, because lead.mjs could not run there.
  job({ thread: "claude-lead" });
  pass(await hook.other("session-1").edit(join(j.project, "src/a.ts")));
});
