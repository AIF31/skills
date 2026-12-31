import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { tempDir } from "./temp.mjs";

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const put = (file, content) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  return file;
};
const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const mode = (file) => statSync(file).mode & 0o777;

// A temporary home with ~/.claude, a second Claude home and ~/.codex, as T3 Code's settings name them.
function world() {
  const home = tempDir("pstack-hooks-");
  const env = { PATH: process.env.PATH, HOME: home };
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [path("scripts/hooks.mjs"), ...args], { encoding: "utf8", env });
    return { status, out: stdout + stderr };
  };
  const passes = (...args) => {
    const { status, out } = run(...args);
    assert.equal(status, 0, out);
    return out;
  };
  const refuses = (why, ...args) => {
    const { status, out } = run(...args);
    assert.equal(status, 1, out);
    assert.match(out, why);
    return out;
  };
  for (const folder of [".claude", ".claude_two", ".codex"]) mkdirSync(join(home, folder));
  const w = { home, env, passes, refuses, claude: join(home, ".claude/settings.json"), two: join(home, ".claude_two/settings.json"), codex: join(home, ".codex/hooks.json"), t3: join(home, ".t3/userdata/settings.json") };
  put(w.t3, { apiKey: "PRIVATE", providerInstances: { claudeAgent: { driver: "claudeAgent" }, claudeAgent_2: { driver: "claudeAgent", config: { homePath: "~/.claude_two", token: "PRIVATE" } } } });
  return w;
}

// Every file under a folder with its content, links as where they lead.
const snapshot = (folder) => Object.fromEntries(readdirSync(folder, { recursive: true }).sort().map((name) => {
  const file = join(folder, name);
  const stat = lstatSync(file);
  return [name, stat.isSymbolicLink() ? `-> ${readlinkSync(file)}` : stat.isDirectory() ? "folder" : read(file)];
}));

const OURS = "pstack-t3/tools/lead-hook.sh";
const EVENTS = ["SessionStart", "PreToolUse", "PostToolUse"];
const AFTER = { claude: "Read|Bash|mcp__t3-code__t3_thread_launch|mcp__t3-code__create_threads", codex: "Bash|mcp__t3_code__t3_thread_launch|mcp__t3_code__create_threads" };

function assertInstalled(file, program) {
  const { hooks } = json(file);
  for (const event of EVENTS) {
    const entry = hooks[event].at(-1);
    assert.equal(hooks[event].filter((group) => JSON.stringify(group).includes(OURS)).length, 1);
    assert.equal(entry.matcher, event === "PostToolUse" ? AFTER[program] : undefined);
    assert.equal(entry.hooks.length, 1);
    assert.equal(entry.hooks[0].type, "command");
    assert.equal(entry.hooks[0].timeout, 10);
    assert.ok(entry.hooks[0].command.includes(OURS));
    assert.doesNotMatch(entry.hooks[0].command, /^\w+=/, "fish and csh cannot read that");
  }
}

// Texts that JSON.parse and JSON.stringify would not give back as they were.
const FILLED = {
  "two spaces, lists on one line, an odd number and an escape": `{
  "model": "opus", "ratio": 1.0,
  "permissions": { "allow": ["Bash(ls:*)", "Read"], "deny": [] },
  "name": "caf\\u00e9 \\"[{,\\"",
  "hooks": {
    "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }],
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "guard" }
        ]
      }
    ]
  },
  "last": true
}
`,
  "tabs and Windows line ends, no line end at the end": '{\r\n\t"hooks": {\r\n\t\t"SessionStart": [\r\n\t\t\t{"hooks": [{"type": "command", "command": "hello"}]}\r\n\t\t]\r\n\t},\r\n\t"x": 1e3\r\n}',
  "one line": '{"model":"opus","hooks":{"PostToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"lint"}]}]}}',
  "hooks after a list on one line": '{\n    "a": [1, 2],\n    "hooks": {"PreToolUse": [{"hooks": [{"type": "command", "command": "guard"}]}]}\n}\n',
  "no hooks": '{\n  "model": "opus"\n}\n',
  "empty containers of the user": '{\n  "hooks": {\n    "PreToolUse": [],\n    "Stop": []\n  }\n}\n',
  "nothing": "{}\n",
};

test("installs into an empty and a filled settings.json, twice, and removes only its own", () => {
  for (const [name, text] of [["no file", undefined], ...Object.entries(FILLED)]) {
    const w = world();
    for (const file of [w.claude, w.codex]) if (text !== undefined) chmodSync(put(file, text), 0o640);
    const before = snapshot(w.home);
    assert.match(w.passes("install", "--yes"), /written/);
    const files = { claude: w.claude, codex: w.codex };
    for (const [program, file] of Object.entries(files)) {
      assertInstalled(file, program);
      assert.equal(mode(file), text === undefined ? 0o600 : 0o640, name);
      if (text === undefined) continue;
      const now = json(file);
      const old = JSON.parse(text);
      assert.deepEqual({ ...now, hooks: null }, { ...old, hooks: null });
      for (const [event, groups] of Object.entries(old.hooks ?? {})) assert.deepEqual(now.hooks[event].slice(0, groups.length), groups);
      assert.equal(read(file).includes("\n"), text.trim().includes("\n") || text === "{}\n", name);
      if (text.includes("\r")) assert.doesNotMatch(read(file), /[^\r]\n/);
      assert.equal(read(join(dirname(file), `${program === "claude" ? "settings" : "hooks"}.json.before-pstack`)), text);
    }
    assert.equal(mode(w.two), 0o600);
    assertInstalled(w.two, "claude");

    const installed = snapshot(w.home);
    assert.match(w.passes("install", "--yes"), /already installed/);
    assert.deepEqual(snapshot(w.home), installed);

    w.passes("remove", "--yes");
    const after = snapshot(w.home);
    for (const file of Object.keys(after)) if (file.endsWith(".before-pstack")) delete after[file];
    assert.deepEqual(after, before, name);
    assert.match(w.passes("remove", "--yes"), /nothing of ours/);
  }
});

test("a user's own Codex entry stays first and unchanged, and the user is told when a removal moves one", () => {
  const w = world();
  const own = { matcher: "startup", hooks: [{ type: "command", command: "own-hook", statusMessage: "Loading" }] };
  const text = `{\n  "hooks": {\n    "SessionStart": [\n      ${JSON.stringify(own)}\n    ]\n  }\n}\n`;
  put(w.codex, text);
  const out = w.passes("install", "--yes");
  assert.match(out, /open `codex` in a terminal, type \/hooks, and approve/);
  assert.deepEqual(json(w.codex).hooks.SessionStart[0], own);
  assert.ok(read(w.codex).startsWith(text.slice(0, text.indexOf(JSON.stringify(own)) + JSON.stringify(own).length)));
  assert.doesNotMatch(w.passes("remove"), /moves your own/);

  const later = json(w.codex);
  later.hooks.PreToolUse.push({ hooks: [{ type: "command", command: "later-hook" }] });
  put(w.codex, later);
  for (const args of [["remove"], ["remove", "--yes"]]) {
    const said = w.passes(...args);
    assert.match(said, /moves your own entries under PreToolUse, so Codex asks/);
    assert.match(said, /type \/hooks/);
  }
  assert.deepEqual(json(w.codex).hooks, { SessionStart: [own], PreToolUse: [{ hooks: [{ type: "command", command: "later-hook" }] }] });
});

test("an entry of ours that was changed is corrected in its place", () => {
  const w = world();
  w.passes("install", "--yes");
  const data = json(w.codex);
  data.hooks.PostToolUse[0].matcher = "shell";
  data.hooks.PreToolUse[0].hooks[0].timeout = 99;
  data.hooks.PreToolUse.push({ hooks: [{ type: "command", command: "own-hook" }] });
  data.hooks.SessionStart.push(data.hooks.SessionStart[0]);
  put(w.codex, data);
  assert.match(w.passes("status"), /SessionStart: changed\n {2}PreToolUse: changed\n {2}PostToolUse: changed/);
  const out = w.passes("install", "--yes");
  assert.doesNotMatch(out, /moves your own/);
  const { hooks } = json(w.codex);
  assert.equal(hooks.PreToolUse[1].hooks[0].command, "own-hook");
  assert.equal(hooks.PreToolUse[0].hooks[0].timeout, 10);
  assert.equal(hooks.PostToolUse[0].matcher, AFTER.codex);
  assert.equal(hooks.SessionStart.length, 1);
  assert.ok(!existsSync(`${w.codex}.before-pstack`), "a file that already holds our entries is no copy from before");
});

test("an entry of the user in the same group as ours is kept", () => {
  const w = world();
  w.passes("install", "--yes");
  const data = json(w.claude);
  data.hooks.PreToolUse[0].hooks.push({ type: "command", command: "own-hook" });
  data.hooks.PreToolUse[0].matcher = "Bash";
  put(w.claude, data);
  w.passes("install", "--yes");
  assert.deepEqual(json(w.claude).hooks.PreToolUse[0], { hooks: [{ type: "command", command: "own-hook" }], matcher: "Bash" });
  assertInstalled(w.claude, "claude");
  w.passes("remove", "--yes");
  assert.deepEqual(json(w.claude), { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "own-hook" }], matcher: "Bash" }] } });
});

test("refuses broken JSON and a foreign CLAUDE.md", () => {
  for (const text of ['{ "key": "PRIVATE", }', "", "[]", '{"hooks": []}', '{"hooks": {"PreToolUse": {}}}', '{ "a": 1 } // PRIVATE']) {
    for (const name of ["two", "codex"]) {
      const w = world();
      put(w.claude, '{ "model": "opus" }');
      put(w[name], text);
      const before = snapshot(w.home);
      const out = w.refuses(/Correct it, then run this again/, "install", "--yes");
      assert.doesNotMatch(out, /PRIVATE/);
      assert.deepEqual(snapshot(w.home), before, text);
    }
  }
  const w = world();
  put(join(w.home, ".claude/CLAUDE.md"), "shared\n");
  const own = put(join(w.home, ".claude_two/CLAUDE.md"), "own\n");
  w.refuses(/exists and is not a link/, "link-instructions", "--yes");
  assert.equal(read(own), "own\n");
  rmSync(own);
  symlinkSync(join(w.home, "gone.md"), own);
  w.refuses(/exists and is not a link/, "link-instructions", "--yes");
  assert.equal(readlinkSync(own), join(w.home, "gone.md"));
});

test("prints and writes nothing without --yes", () => {
  const w = world();
  put(join(w.home, ".claude/CLAUDE.md"), "shared\n");
  put(w.claude, FILLED["no hooks"]);
  const unchanged = (...args) => {
    const before = snapshot(w.home);
    const out = w.passes(...args);
    assert.deepEqual(snapshot(w.home), before);
    assert.doesNotMatch(out, /PRIVATE|"opus"/);
    return out;
  };
  const out = unchanged("install");
  for (const event of EVENTS) assert.equal(out.split(`add     ${event}: {`).length, 4, "once for each of the three homes");
  assert.match(out, /Nothing was written. To write it: npm run install-hooks -- --yes/);
  assert.match(unchanged("link-instructions"), /would link ~\/\.claude_two\/CLAUDE\.md[\s\S]*npm run link-instructions -- --yes/);
  w.passes("install", "--yes");
  assert.match(unchanged("remove"), /remove {2}PostToolUse: [\s\S]*npm run remove-hooks -- --yes/);
  unchanged("status");
});

test("a second install keeps the first backup", () => {
  const w = world();
  const first = '{ "model": "first" }\n';
  chmodSync(put(w.claude, first), 0o600);
  w.passes("install", "--yes");
  assert.equal(mode(`${w.claude}.before-pstack`), 0o600);
  w.passes("remove", "--yes");
  put(w.claude, '{ "model": "second" }\n');
  assert.doesNotMatch(w.passes("install", "--yes"), /copy .*\.claude\//);
  assert.equal(read(`${w.claude}.before-pstack`), first);
});

test("a settings file that is a link stays a link, and its target changes once", () => {
  const w = world();
  const shared = put(join(w.home, "dotfiles/claude.json"), FILLED["no hooks"]);
  for (const link of [w.claude, w.two]) symlinkSync("../dotfiles/claude.json", link);
  symlinkSync("../dotfiles/codex.json", w.codex);
  assert.match(w.passes("install", "--yes"), /\.claude_two \(Claude Code\) uses the same file as ~\/\.claude /);
  assertInstalled(shared, "claude");
  assertInstalled(join(w.home, "dotfiles/codex.json"), "codex");
  w.passes("remove", "--yes");
  assert.equal(read(shared), FILLED["no hooks"]);
  assert.deepEqual(readdirSync(join(w.home, "dotfiles")), ["claude.json", "claude.json.before-pstack"]);
  for (const link of [w.claude, w.two, w.codex]) assert.ok(lstatSync(link).isSymbolicLink());

  // The user's own empty file is kept, also when only the second home that uses it is cleaned.
  const empty = world();
  const file = put(join(empty.home, "dotfiles/claude.json"), "{}\n");
  for (const link of [empty.claude, empty.two]) symlinkSync("../dotfiles/claude.json", link);
  empty.passes("install", "--yes");
  assert.doesNotMatch(empty.passes("remove", "--yes", "--home", "claude=~/.claude_two"), /delete/);
  assert.equal(read(file), "{}\n");
});

test("a file that cannot be written is refused before any home is changed", { skip: process.getuid?.() === 0 && "root can write everything" }, () => {
  const w = world();
  chmodSync(put(w.codex, "{}\n"), 0o400);
  const before = snapshot(w.home);
  w.refuses(/cannot be written/, "install", "--yes");
  assert.deepEqual(snapshot(w.home), before);
});

test("a backup that cannot be made is refused before any home is changed", () => {
  const w = world();
  put(w.claude, "{}\n");
  put(w.codex, "{}\n");
  symlinkSync("gone", `${w.codex}.before-pstack`);
  const before = snapshot(w.home);
  w.refuses(/hooks\.json\.before-pstack is a link to a file that does not exist/, "install", "--yes");
  assert.deepEqual(snapshot(w.home), before);
});

test("of a key written twice the last one counts, and an edit that would bring back an earlier one is refused", () => {
  const group = (command) => `[{"hooks": [{"type": "command", "command": "${command}"}]}]`;
  const w = world();
  put(w.claude, `{"hooks": {"Stop": ${group("old")}}, "hooks": {"Stop": ${group("new")}}}`);
  w.passes("install", "--yes");
  assertInstalled(w.claude, "claude");
  assert.equal(json(w.claude).hooks.Stop[0].hooks[0].command, "new");

  for (const [first, why] of [["own-hook", /cannot be changed without touching/], [`sh ~/.agents/${OURS}`, /written twice/]]) {
    const twice = world();
    put(twice.claude, `{"hooks": {"PreToolUse": ${group(first)}, "PreToolUse": ${group(`sh ~/.agents/${OURS}`)}}}`);
    const before = snapshot(twice.home);
    twice.refuses(why, "remove", "--yes");
    assert.deepEqual(snapshot(twice.home), before);
  }
});

test("bytes that are not UTF-8 are refused, and so is a file that changes during the install", () => {
  const w = world();
  writeFileSync(w.claude, Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]));
  w.refuses(/not valid JSON/, "install", "--yes");
  assert.equal(readFileSync(w.claude)[6], 0xff);

  const busy = world();
  put(busy.claude, "{}\n");
  const other = put(join(busy.home, "other.mjs"), `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const real = fs.accessSync; fs.accessSync = (path, mode) => { real(path, mode); if (path === ${JSON.stringify(busy.claude)}) fs.writeFileSync(path, '{"new": 1}'); }; syncBuiltinESMExports();`);
  busy.env.NODE_OPTIONS = `--import=${other}`;
  busy.refuses(/was changed by another program just now/, "install", "--yes");
  assert.equal(read(busy.claude), '{"new": 1}');
});

test("an entry of ours that the user changed is never printed", () => {
  const w = world();
  put(w.claude, { model: "opus", hooks: { Stop: [{ hooks: [{ type: "command", command: `API_KEY=PRIVATE sh ~/.agents/${OURS}` }] }] } });
  assert.match(w.passes("status"), /SessionStart: missing/);
  const out = w.passes("remove", "--yes");
  assert.match(out, /remove {2}Stop: our entry, which was changed/);
  assert.doesNotMatch(out, /PRIVATE/);
  assert.deepEqual(json(w.claude), { model: "opus" });
});

test("homes come from T3 Code's settings, each folder once, or from --home", () => {
  const w = world();
  const more = join(w.home, "codex two");
  mkdirSync(more);
  symlinkSync(join(w.home, ".claude_two"), join(w.home, "alias"));
  put(w.t3, { providerInstances: {
    a: { driver: "claudeAgent", config: { homePath: "~/.claude_two" } },
    b: { driver: "claudeAgent", config: { homePath: join(w.home, "alias") } },
    c: { driver: "codex", config: { homePath: more } },
    d: { driver: "antigravity", config: { homePath: "~/.gemini" } },
    e: { driver: "claudeAgent", config: { homePath: "~/.gone" } },
    f: { driver: "claudeAgent", config: { homePath: "" } },
    g: null,
  } });
  const out = w.passes("install", "--yes");
  assert.equal(out.match(/written/g).length, 4);
  assert.match(out, /~\/\.gone does not exist\. Skipped/);
  assert.ok(out.includes(`CODEX_HOME="${more}" codex`));
  assertInstalled(join(more, "hooks.json"), "codex");

  const by = world();
  put(by.t3, '{"key": "PRIVATE"');
  assert.doesNotMatch(by.refuses(/Name the homes by hand with --home claude=<dir>/, "install"), /PRIVATE/);
  put(by.t3, { providerInstances: ["PRIVATE"] });
  assert.doesNotMatch(by.refuses(/another shape/, "install"), /PRIVATE/);
  by.passes("install", "--home", "claude=~/.claude_two", "--home", `codex=${join(by.home, ".codex")}`, "--yes");
  assert.ok(!existsSync(by.claude));
  assertInstalled(by.two, "claude");
  assertInstalled(by.codex, "codex");
  by.refuses(/which program/, "install", "--home", "~/.claude_two");
  by.refuses(/full path/, "install", "--home", "claude=.claude_two");
  by.refuses(/does not exist/, "install", "--home", "claude=~/.gone");
  by.refuses(/Unknown argument --force/, "install", "--force");

  const plain = world();
  rmSync(join(plain.home, ".t3"), { recursive: true });
  rmSync(join(plain.home, ".codex"), { recursive: true });
  assert.match(plain.passes("install", "--yes"), /Name others with --home/);
  assertInstalled(plain.claude, "claude");
  assert.ok(!existsSync(join(plain.home, ".codex")));
});

test("link-instructions is safe to run twice", () => {
  const w = world();
  w.refuses(/nothing to link to/, "link-instructions", "--yes");
  const source = put(join(w.home, ".claude/CLAUDE.md"), "shared\n");
  const link = join(w.home, ".claude_two/CLAUDE.md");
  assert.match(w.passes("link-instructions", "--yes"), /linked ~\/\.claude_two\/CLAUDE\.md to ~\/\.claude\/CLAUDE\.md/);
  const once = snapshot(w.home);
  assert.match(w.passes("link-instructions", "--yes"), /already linked/);
  assert.deepEqual(snapshot(w.home), once);
  assert.equal(readlinkSync(link), source);
  assert.ok(lstatSync(source).isFile());
  assert.ok(!existsSync(join(w.home, ".codex/CLAUDE.md")));
  if (process.getuid?.() !== 0) {
    rmSync(link);
    const locked = join(w.home, ".claude_locked");
    mkdirSync(locked, { mode: 0o500 });
    w.refuses(/\.claude_locked cannot be written/, "link-instructions", "--yes", "--home", "claude=~/.claude_two", "--home", "claude=~/.claude_locked");
    assert.ok(!existsSync(link));
    w.passes("link-instructions", "--yes");
  }
  w.passes("install", "--yes");
  w.passes("remove", "--yes");
  assert.equal(readlinkSync(link), source);
});

test("status names a missing event and the OFF file", () => {
  const w = world();
  w.passes("install", "--yes");
  put(join(w.home, ".claude/CLAUDE.md"), "shared\n");
  const data = json(w.two);
  delete data.hooks.PreToolUse;
  data.disableAllHooks = true;
  put(w.two, data);
  put(w.codex, "{ broken");
  const first = w.passes("status");
  assert.match(first, /\.claude_two \(Claude Code\)\n {2}SessionStart: installed\n {2}PreToolUse: missing\n {2}PostToolUse: installed\n {2}disableAllHooks is on in this file, so no hook runs\n {2}CLAUDE\.md: missing/);
  assert.match(first, /\.codex\/hooks\.json is not valid JSON/);
  assert.match(first, /Script: missing/);
  assert.match(first, /Switch: on\nLeads now: none\nLast error: none/);
  put(join(w.home, ".agents", OURS), "");
  put(join(w.home, ".agents/leads/OFF"), "");
  put(join(w.home, ".agents/leads/thread-1.json"), { threadId: "thread-1", jobFolder: join(w.home, "plans/job") });
  put(join(w.home, ".agents/leads/errors.log"), "first\nlast one\n");
  w.passes("link-instructions", "--yes");
  const second = w.passes("status");
  assert.match(second, /CLAUDE\.md: linked to/);
  assert.match(second, /Script: found\nSwitch: OFF\. .*\nLeads now:\n {2}thread-1, ~\/plans\/job\nLast error: last one/);
});

test("the installed command is silent in an ordinary session and without the script, and reaches the hook of a lead", () => {
  const w = world();
  w.passes("install", "--yes");
  const send = (file, event, env = {}) => {
    const { status, stdout, stderr } = spawnSync("sh", ["-c", json(file).hooks[event].at(-1).hooks[0].command], { encoding: "utf8", env: { ...w.env, ...env }, input: JSON.stringify({ hook_event_name: event, source: "compact", session_id: "s", cwd: w.home, tool_name: "Bash", tool_input: { command: "ls" } }) });
    return { status, said: stdout + stderr };
  };
  const quiet = { status: 0, said: "" };
  const everywhere = () => {
    for (const file of [w.claude, w.codex]) for (const event of EVENTS) for (const env of [{}, { T3CODE_THREAD_ID: "ordinary" }]) assert.deepEqual(send(file, event, env), quiet);
  };
  everywhere();
  mkdirSync(join(w.home, ".agents/pstack-t3"), { recursive: true });
  symlinkSync(path("adapter/tools"), join(w.home, ".agents/pstack-t3/tools"));
  everywhere();

  const project = join(w.home, "project");
  const plan = join(w.home, "plan");
  mkdirSync(project);
  mkdirSync(plan);
  const env = { ...w.env, T3CODE_THREAD_ID: "lead", CLAUDE_CODE_SESSION_ID: "s" };
  const lead = (...args) => spawnSync(process.execPath, [path("adapter/tools/lead.mjs"), ...args], { encoding: "utf8", env });
  assert.equal(lead("start", plan, "--project", project, "--seat", "none", "--lead", "claude").status, 0);
  assert.match(send(w.claude, "SessionStart", env).said, /You are the lead of/);
  assert.match(lead("status").stdout, /Hooks: installed in/);
  everywhere();
});
