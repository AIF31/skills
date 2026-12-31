import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const tool = (name) => fileURLToPath(new URL(`../adapter/tools/${name}`, import.meta.url));
const run = (name, args, env = {}) => spawnSync(process.execPath, [tool(name), ...args], { encoding: "utf8", env: { ...process.env, ...env } });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "pstack-scope-"));
  const git = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  const commit = (changes) => {
    for (const [path, body] of Object.entries(changes)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), body);
    }
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", "step");
    return git("rev-parse", "HEAD");
  };
  return { dir, git, commit, base: commit({ "src/a.ts": "a\n", "README.md": "r\n" }) };
}
const scope = (r, head, ...args) => run("scope-check.mjs", ["--repo", r.dir, "--base", r.base, "--head", head, ...args]);

test("scope check passes assigned files and blocks the rest by name", () => {
  const r = repo();
  const head = r.commit({ "src/a.ts": "b\n", "src/deep/b.ts": "b\n", "README.md": "changed\n" });
  assert.equal(scope(r, head, "--allow", "src/**", "--allow", "README.md").status, 0);
  const blocked = scope(r, head, "--allow", "src/**");
  assert.equal(blocked.status, 1);
  assert.match(blocked.stdout, /OUTSIDE: 1 of 3[\s\S]*README\.md/);
  assert.equal(scope(r, head, "--allow", "src/*", "--allow", "README.md").status, 1, "one star stays in its folder");
});

test("scope check sees renames, deletions, spaces, accents, and files added then removed", () => {
  const r = repo();
  r.git("mv", "README.md", "src/moved file é.md");
  const moved = r.commit({});
  const rename = scope(r, moved, "--allow", "src/**");
  assert.equal(rename.status, 1);
  assert.match(rename.stdout, /^README\.md$/m);
  r.commit({ "secret.txt": "x\n" });
  r.git("rm", "-q", "secret.txt");
  const removed = scope(r, r.commit({}), "--allow", "src/**", "--allow", "README.md");
  assert.equal(removed.status, 1);
  assert.match(removed.stdout, /^secret\.txt$/m);
});

test("scope check blocks any change from a report-only task", () => {
  const r = repo();
  assert.equal(scope(r, r.base, "--read-only").status, 0);
  assert.equal(scope(r, r.commit({ "src/a.ts": "c\n" }), "--read-only").status, 1);
});

test("scope check with a worktree also sees uncommitted and untracked files", () => {
  const r = repo();
  writeFileSync(join(r.dir, "src/a.ts"), "edited\n");
  writeFileSync(join(r.dir, "left behind.txt"), "x\n");
  assert.equal(scope(r, r.base, "--read-only").status, 0, "commits alone look clean");
  const dirty = scope(r, r.base, "--read-only", "--worktree", r.dir);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stdout, /^left behind\.txt$/m);
  assert.match(dirty.stdout, /^src\/a\.ts$/m);
  assert.equal(scope(r, r.base, "--allow", "**", "--worktree", join(r.dir, "missing")).status, 2);
});

test("scope check never passes when it cannot run", () => {
  const r = repo();
  assert.equal(scope(r, "nope", "--allow", "**").status, 2);
  assert.equal(scope(r, r.base).status, 2, "no rule");
  assert.equal(scope(r, r.base, "--allow", "src/**", "--read-only").status, 2);
  const head = r.commit({ "src/a.ts": "c\n" });
  const reversed = run("scope-check.mjs", ["--repo", r.dir, "--base", head, "--head", r.base, "--allow", "**"]);
  assert.equal(reversed.status, 2);
  assert.match(reversed.stderr, /not an ancestor/);
});

test("scope check with --end-state looks at the difference only, and still at the worktree", () => {
  const r = repo();
  r.commit({ "passing.txt": "x\n" });
  r.git("rm", "-q", "passing.txt");
  const head = r.commit({ "src/a.ts": "b\n" });
  assert.equal(scope(r, head, "--allow", "src/**").status, 1);
  assert.equal(scope(r, head, "--allow", "src/**", "--end-state").status, 0);
  writeFileSync(join(r.dir, "left behind.txt"), "x\n");
  assert.equal(scope(r, head, "--allow", "src/**", "--end-state", "--worktree", r.dir).status, 1);
});

const PART = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const TASK = { partId: PART, project: "Maestría", provider: "mistral_vibe", model: "deepseek-v4-1-flash-1017", effort: "high", lead: "claude", type: "test", result: "accepted", firstTry: true, tries: 1, takeover: false, reviewIssues: 0, outsideEdits: 0, minutes: 2 };

function log() {
  const env = { PSTACK_TASK_LOG: join(mkdtempSync(join(tmpdir(), "pstack-log-")), "log.jsonl") };
  return { env, add: (changes = {}) => run("task-log.mjs", ["add", JSON.stringify({ ...TASK, ...changes })], env) };
}

test("task log appends private lines and summarizes them per model", () => {
  const { env, add } = log();
  assert.equal(add().status, 0);
  assert.equal(add({ partId: OTHER, result: "rejected", firstTry: false, tries: 2, takeover: true, reviewIssues: 3, minutes: 4 }).status, 0);
  const lines = readFileSync(env.PSTACK_TASK_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(lines.length, 2);
  assert.ok(lines[0].at);
  assert.equal(statSync(env.PSTACK_TASK_LOG).mode & 0o777, 0o600);
  assert.match(run("task-log.mjs", ["summary"], env).stdout, /\| deepseek-v4-1-flash-1017 high \| test \| 2 \| 1 \| 1 \| 1 \| 0 \| 3 \| 0 \| 3\.0 \|/);
});

test("task log refuses incomplete, contradictory, and unknown fields", () => {
  const { add } = log();
  for (const bad of [{ partId: undefined }, { partId: "task-4" }, { model: undefined }, { tries: 0 }, { tries: 2 }, { result: "limit" }, { result: "fine" }, { prompt: "text" }, { outsideEdits: 1 }, { reason: "two\nlines" }, { reason: "x".repeat(161) }]) {
    assert.equal(add(bad).status, 2, JSON.stringify(bad));
  }
  assert.equal(add({ outsideEdits: 1, reason: "The test needed its fixture file." }).status, 0);
});

const cells = (env) =>
  run("task-log.mjs", ["summary"], env).stdout.split("\n").filter((row) => row.startsWith("| ") && !/^\| (Model|---) /.test(row));
const REJECTED = { type: "read", result: "rejected", firstTry: false, reviewIssues: 2, minutes: 4 };
const RETRIED = { ...REJECTED, result: "accepted", tries: 2, reviewIssues: 3, minutes: 10 };

test("task log counts a retried part once, by the line with the most tries", () => {
  const { env, add } = log();
  assert.equal(add({ ...REJECTED, effort: "medium" }).status, 0);
  assert.equal(add(RETRIED).status, 0);
  const after = ["| deepseek-v4-1-flash-1017 high | read | 1 | 1 | 0 | 0 | 0 | 3 | 0 | 10.0 |"];
  assert.deepEqual(cells(env), after);

  const late = add({ ...REJECTED, effort: "medium" });
  assert.equal(late.status, 2);
  assert.match(late.stderr, /fewer tries/);
  assert.deepEqual(cells(env), after, "a late copy of the first result changes nothing");

  assert.equal(add({ ...RETRIED, partId: OTHER }).status, 0);
  assert.deepEqual(cells(env), ["| deepseek-v4-1-flash-1017 high | read | 2 | 2 | 0 | 0 | 0 | 6 | 0 | 10.0 |"]);
});

test("task log accepts an identical repeat, refuses a conflict, and gives a takeover its own row", () => {
  const { env, add } = log();
  assert.equal(add().status, 0);
  assert.equal(add().status, 0);
  assert.equal(add(Object.fromEntries(Object.entries(TASK).reverse())).status, 0);
  assert.equal(readFileSync(env.PSTACK_TASK_LOG, "utf8").trim().split("\n").length, 1, "a repeat writes nothing");

  const conflict = add({ minutes: 9 });
  assert.equal(conflict.status, 2);
  assert.match(conflict.stderr, /already recorded/);

  assert.equal(add({ model: "gpt-6.2-sol", takeover: true }).status, 0);
  assert.equal(cells(env).length, 2);
});

test("task log keeps counting lines without an ID and takes the later of two tied lines", () => {
  const { env, add } = log();
  const { partId, ...legacy } = { ...TASK, ...REJECTED };
  const tied = (changes) => JSON.stringify({ ...TASK, ...RETRIED, partId: OTHER, ...changes });
  writeFileSync(env.PSTACK_TASK_LOG, [JSON.stringify(legacy), JSON.stringify(legacy), "not json", tied({ minutes: 1 }), tied({ minutes: 7 })].join("\n") + "\n");
  assert.equal(add(RETRIED).status, 0);
  assert.deepEqual(cells(env), ["| deepseek-v4-1-flash-1017 high | read | 4 | 2 | 0 | 0 | 0 | 10 | 0 | 6.3 |"]);
  assert.ok(readFileSync(env.PSTACK_TASK_LOG, "utf8").includes("not json"), "existing lines stay as they are");
  assert.equal(statSync(env.PSTACK_TASK_LOG).mode & 0o777, 0o600);
});

test("task log keeps every line when two leads write at once", async () => {
  const { env } = log();
  const ids = Array.from({ length: 8 }, (_, i) => `${i}3333333-3333-4333-8333-333333333333`);
  const codes = await Promise.all(ids.map((partId) => new Promise((done) => {
    spawn(process.execPath, [tool("task-log.mjs"), "add", JSON.stringify({ ...TASK, partId })], { env: { ...process.env, ...env } }).on("close", done);
  })));
  assert.deepEqual(codes, ids.map(() => 0));
  assert.deepEqual(cells(env), ["| deepseek-v4-1-flash-1017 high | test | 8 | 8 | 8 | 0 | 0 | 0 | 0 | 2.0 |"]);
});
