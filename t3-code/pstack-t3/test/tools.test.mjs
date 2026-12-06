import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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

function team() {
  const r = repo();
  const env = { PSTACK_TASK_LOG: join(mkdtempSync(join(tmpdir(), "pstack-log-")), "log.jsonl") };
  const tr = (...args) => spawnSync(process.execPath, [tool("team-run.mjs"), ...args], { cwd: r.dir, encoding: "utf8", env: { ...process.env, PSTACK_RUN: "", ...env } });
  const worker = (base = r.base) => {
    const dir = mkdtempSync(join(tmpdir(), "pstack-worker-"));
    r.git("worktree", "add", "-q", "--detach", dir, base);
    const git = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=w", "-c", "user.email=w@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
    const commit = (changes) => {
      for (const [path, body] of Object.entries(changes)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), body);
      }
      git("add", "-A");
      git("commit", "-q", "-m", "work");
      return git("rev-parse", "HEAD");
    };
    return { dir, git, commit };
  };
  const logged = () => readFileSync(env.PSTACK_TASK_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const record = () => JSON.parse(readFileSync(join(r.dir, ".git/pstack/run.json"), "utf8"));
  return { r, tr, worker, logged, record, env };
}
const DISPATCH = (model, base) => ["--provider", model === "opus" ? "claudeAgent" : "codex", "--model", model, "--effort", "high", "--base", base];
const brief = (result) => ({ model: result.model, result: result.result, tries: result.tries, takeover: result.takeover, firstTry: result.firstTry });

test("team run keeps the run in each checkout's Git folder and refuses to replace an open or live run", () => {
  const { r, tr, worker } = team();
  assert.equal(tr("start", "kado", "--project", "Kado", "--lead", "claude").status, 0);
  assert.equal(statSync(join(r.dir, ".git/pstack/run.json")).mode & 0o777, 0o600);
  assert.equal(tr("part", "a", "--type", "code", "--allow", "src/**", "--check", "true").status, 0);
  const again = tr("start", "other", "--project", "Kado", "--lead", "claude");
  assert.equal(again.status, 1);
  assert.match(again.stderr, /1 parts not accepted/);
  tr("dispatch", "a", ...DISPATCH("opus", r.base));
  assert.match(tr("start", "other", "--project", "Kado", "--lead", "claude", "--new").stderr, /live workers on a/);
  assert.match(tr("end", "a", "cancelled").stderr, /no taskId is recorded .*clientRequestId pstack-kado-a-/, "a delegate whose taskId was lost may still run");
  assert.equal(tr("end", "a", "cancelled", "--no-task").status, 0);
  assert.equal(tr("start", "other", "--project", "Kado", "--lead", "claude", "--new").status, 0);
  assert.match(tr("show").stdout, /^run other /);

  const w = worker();
  const inWorker = spawnSync(process.execPath, [tool("team-run.mjs"), "show"], { cwd: w.dir, encoding: "utf8", env: { ...process.env, PSTACK_RUN: "" } });
  assert.equal(inWorker.status, 2, "another worktree has no run of its own");
});

test("team run allows one live worker per part, saves a cancelled worker's work, and continues it", () => {
  const { r, tr, worker, logged, record } = team();
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  assert.equal(tr("part", "t2a", "--type", "code", "--allow", "src/**", "--check", "test -f src/b.ts && test -f src/c.ts && test -f src/forced.log").status, 0);
  writeFileSync(join(r.dir, ".gitignore"), "*.log\n");
  const base = r.commit({});
  const first = tr("dispatch", "t2a", ...DISPATCH("gpt-6.2-sol", base));
  assert.equal(first.status, 0, first.stderr);
  const { id } = record().parts.t2a;
  assert.match(first.stdout, new RegExp(`clientRequestId: pstack-kado-t2a-${id.slice(0, 8)}-r1`));
  assert.equal(tr("task", "t2a", "task-sol").status, 0);
  assert.equal(tr("task", "t2a", "task-sol").status, 0, "the same task again changes nothing");
  assert.match(tr("task", "t2a", "task-other").stderr, /second delegate/);

  const w = worker(base);
  const head = w.commit({ "src/a.ts": "half\n" });
  writeFileSync(join(w.dir, "src/b.ts"), "left behind\n");
  writeFileSync(join(w.dir, "src/forced.log"), "kept on purpose\n");
  w.git("add", "-f", "src/forced.log");
  const early = tr("dispatch", "t2a", ...DISPATCH("opus", base));
  assert.equal(early.status, 1, "no second worker while the first is live");
  assert.match(early.stderr, /task_cancel task-sol, then run: team-run\.mjs end t2a cancelled, or end t2a limit --cancelled/);
  const uncancelled = tr("end", "t2a", "limit", "--worktree", w.dir);
  assert.equal(uncancelled.status, 1);
  assert.match(uncancelled.stderr, /Call task_cancel task-sol first/);
  const stop = tr("end", "t2a", "limit", "--cancelled", "--worktree", w.dir);
  assert.equal(stop.status, 0, stop.stderr);
  const resume = r.git("rev-parse", `refs/pstack/${id}/r1`);
  assert.notEqual(resume, head);
  assert.equal(r.git("rev-parse", `${resume}^`), head);
  assert.equal(r.git("show", `${resume}:src/b.ts`), "left behind");
  assert.equal(r.git("show", `${resume}:src/forced.log`), "kept on purpose", "a forced file the worker staged is kept");
  assert.match(w.git("status", "--porcelain"), /^\?\? src\/b\.ts$/m, "the worker's own index is untouched");
  assert.match(tr("show").stdout, new RegExp(`open: try 1 limit, saved work ${resume.slice(0, 9)}, next base ${resume}`));
  assert.match(tr("check", "t2a", "--worktree", w.dir).stderr, /no live worker/, "a stopped try cannot be checked");

  const backup = tr("dispatch", "t2a", ...DISPATCH("opus", resume));
  assert.equal(backup.status, 0, backup.stderr);
  assert.match(backup.stdout, /continuing try 1/);
  const sibling = worker(base);
  sibling.commit({ "src/b.ts": "x\n", "src/c.ts": "x\n" });
  const wrong = tr("check", "t2a", "--worktree", sibling.dir);
  assert.equal(wrong.status, 1, "a checkout that does not come from the try's base is refused");
  assert.match(wrong.stderr, /not this worker's checkout/);
  const lost = tr("end", "t2a", "limit", "--cancelled", "--worktree", sibling.dir);
  assert.equal(lost.status, 1, "a stop cannot save a checkout that does not come from the try's base");
  assert.match(lost.stderr, /not this worker's checkout/);
  assert.match(tr("end", "t2a", "limit", "--cancelled", "--worktree", repo().dir).stderr, /not a worktree of this repository/);

  const b = worker(resume);
  b.commit({ "src/c.ts": "done\n" });
  const checked = tr("check", "t2a", "--worktree", b.dir);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.match(checked.stdout, /OK: 4 changed files/, "scope runs from the first try's base");
  assert.match(tr("check", "t2a", "--worktree", sibling.dir).stderr, /is tied to/, "the try stays tied to its checkout");
  const accepted = tr("accept", "t2a");
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, new RegExp(`git cherry-pick ${base}\\.\\.`));
  assert.deepEqual(logged().map(brief), [
    { model: "gpt-6.2-sol", result: "limit", tries: 1, takeover: false, firstTry: false },
    { model: "opus", result: "accepted", tries: 1, takeover: true, firstTry: false },
  ]);
  assert.equal(new Set(logged().map((line) => line.partId)).size, 1);
  assert.match(tr("show").stdout, /^t2a \[code\] accepted at /m);
  assert.equal(tr("dispatch", "t2a", ...DISPATCH("opus", r.base)).status, 1, "an accepted part takes no more workers");
});

test("team run keeps a stop before any checkout, and two leads' saved work apart", () => {
  const first = team();
  first.tr("start", "run", "--project", "Kado", "--lead", "claude");
  first.tr("part", "p", "--type", "code", "--allow", "src/**", "--check", "true");
  first.tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", first.r.base));
  assert.match(first.tr("end", "p", "limit", "--cancelled").stderr, /Give --worktree <its checkout> .* or --no-checkout/, "a missing path is never taken as no checkout");
  const early = first.tr("end", "p", "limit", "--cancelled", "--no-checkout");
  assert.equal(early.status, 0, early.stderr);
  assert.match(early.stdout, new RegExp(`no checkout to save.*--base ${first.r.base}`));

  const runs = mkdtempSync(join(tmpdir(), "pstack-runs-"));
  const lead = (name) => (...args) => spawnSync(process.execPath, [tool("team-run.mjs"), ...args], { cwd: first.r.dir, encoding: "utf8", env: { ...process.env, ...first.env, PSTACK_RUN: join(runs, `${name}.json`) } });
  for (const [name, body] of [["one", "1\n"], ["two", "2\n"]]) {
    const tr = lead(name);
    tr("start", "run", "--project", "Kado", "--lead", "claude");
    tr("part", "p", "--type", "code", "--allow", "src/**", "--check", "true");
    tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", first.r.base));
    const w = first.worker();
    writeFileSync(join(w.dir, "src/a.ts"), body);
    assert.equal(tr("end", "p", "limit", "--cancelled", "--worktree", w.dir).status, 0);
  }
  assert.equal(first.r.git("for-each-ref", "refs/pstack").split("\n").length, 2, "same run and part names, separate refs");

  const bare = (...args) => spawnSync(process.execPath, [tool("team-run.mjs"), ...args], { cwd: first.r.dir, encoding: "utf8", env: { ...process.env, ...first.env, PSTACK_RUN: join(runs, "bare") } });
  bare("start", "a", "--project", "Kado", "--lead", "claude");
  assert.equal(bare("start", "b", "--project", "Kado", "--lead", "claude", "--new").status, 0);
  assert.ok(readdirSync(runs).some((name) => /^bare-.+\.json$/.test(name)), "a run file without .json is still set aside, not overwritten");
});

test("team run accepts only a passing check of the checkout as it is now, against the current brief", () => {
  const { r, tr, worker, logged } = team();
  const briefFile = join(r.dir, "brief.md");
  writeFileSync(briefFile, "v1\n");
  tr("start", "kado", "--project", "Kado", "--lead", "claude", "--brief", briefFile);
  tr("part", "p", "--type", "code", "--allow", "src/**", "--check", "grep -q ok src/a.ts");
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  const w = worker();
  w.commit({ "src/a.ts": "bad\n" });
  assert.equal(tr("accept", "p").status, 1, "no check yet");
  const failed = tr("check", "p", "--worktree", w.dir);
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /NOT READY .*check failed/);
  assert.match(tr("accept", "p").stderr, /the check failed/);

  w.commit({ "src/a.ts": "ok\n" });
  assert.match(tr("accept", "p").stderr, /changed since the check/);
  assert.equal(tr("check", "p", "--worktree", w.dir).status, 0);
  writeFileSync(join(w.dir, "src/new.ts"), "x\n");
  assert.match(tr("accept", "p").stderr, /changed since the check/);
  const dirty = tr("check", "p", "--worktree", w.dir);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stdout, /uncommitted changes/);
  assert.match(tr("accept", "p").stderr, /uncommitted changes/);
  rmSync(join(w.dir, "src/new.ts"));

  w.commit({ "README.md": "edited\n" });
  const outside = tr("check", "p", "--worktree", w.dir);
  assert.equal(outside.status, 1);
  assert.match(outside.stdout, /^README\.md$/m);
  assert.match(tr("accept", "p").stderr, /outside the assigned paths/);
  writeFileSync(briefFile, "v2\n");
  assert.match(tr("accept", "p", "--reason", "The readme needed the new flag.").stderr, /brief files changed after p was dispatched/);
  assert.equal(tr("accept", "p", "--issues", "1", "--reason", "The readme needed the new flag.", "--brief-checked").status, 0);
  const [line] = logged();
  assert.equal(line.outsideEdits, 1);
  assert.equal(line.reviewIssues, 1);
  assert.equal(line.reason, "The readme needed the new flag.");
});

test("team run fails a check whose command changes the checkout", () => {
  const { r, tr, worker } = team();
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  tr("part", "p", "--type", "code", "--allow", "**", "--check", "echo built > out.txt");
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  const w = worker();
  w.commit({ "src/a.ts": "ok\n" });
  const result = tr("check", "p", "--worktree", w.dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /the check command changed the checkout/);
  assert.equal(tr("accept", "p").status, 1);
});

test("team run does not lose a dispatch made while a check runs", () => {
  const { r, tr, worker } = team();
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  const nested = `PSTACK_RUN=${join(r.dir, ".git/pstack/run.json")} "${process.execPath}" "${tool("team-run.mjs")}" dispatch q --provider codex --model gpt-6.2-sol --effort high --base ${r.base}`;
  tr("part", "p", "--type", "code", "--allow", "src/**", "--check", nested);
  tr("part", "q", "--type", "read", "--read-only");
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  const w = worker();
  w.commit({ "src/a.ts": "ok\n" });
  const checked = tr("check", "p", "--worktree", w.dir);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.match(tr("show").stdout, /^q \[read\] running: try 1/m);
});

const nestedTool = (file) => (...args) => `PSTACK_RUN=${file} "${process.execPath}" "${tool("team-run.mjs")}" ${args.join(" ")}`;
const once = () => join(mkdtempSync(join(tmpdir(), "pstack-once-")), "ran");

test("team run records a check only for the try it started with, on the checkout it tied first", () => {
  const replaced = team();
  const inner = nestedTool(join(replaced.r.dir, ".git/pstack/run.json"));
  replaced.tr("start", "kado", "--project", "Kado", "--lead", "claude");
  const replace = [
    inner("end", "p", "cancelled", "--no-task"),
    inner("start", "kado", "--project", "Kado", "--lead", "claude", "--new"),
    inner("part", "p", "--type", "code", "--allow", "'src/**'", "--check", "false"),
    inner("dispatch", "p", ...DISPATCH("opus", replaced.r.base)),
  ].join(" && ");
  replaced.tr("part", "p", "--type", "code", "--allow", "src/**", "--check", replace);
  replaced.tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", replaced.r.base));
  const w = replaced.worker();
  w.commit({ "src/a.ts": "ok\n" });
  const old = replaced.tr("check", "p", "--worktree", w.dir);
  assert.equal(old.status, 1, old.stdout + old.stderr);
  assert.match(old.stderr, /p try 1 ended while it was being checked/, "a same-named try in a new run is another try");
  assert.match(replaced.tr("accept", "p").stderr, /check p --worktree/);

  const tied = team();
  const other = tied.worker();
  const marker = once();
  const probe = nestedTool(join(tied.r.dir, ".git/pstack/run.json"))("check", "p", "--worktree", other.dir);
  tied.tr("start", "kado", "--project", "Kado", "--lead", "claude");
  tied.tr("part", "p", "--type", "code", "--allow", "src/**", "--check", `if [ -e ${marker} ]; then exit 0; fi; : > ${marker}; ${probe}; test $? -eq 1`);
  tied.tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", tied.r.base));
  const t = tied.worker();
  t.commit({ "src/a.ts": "ok\n" });
  const first = tied.tr("check", "p", "--worktree", t.dir);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stderr, /is tied to /, "a second checkout is refused while the first check runs");
  assert.equal(tied.record().parts.p.attempts[0].worktree, t.dir);

  const newer = team();
  const n = newer.worker();
  const again = once();
  const recheck = nestedTool(join(newer.r.dir, ".git/pstack/run.json"))("check", "p", "--worktree", n.dir);
  newer.tr("start", "kado", "--project", "Kado", "--lead", "claude");
  newer.tr("part", "p", "--type", "code", "--allow", "src/**", "--check", `if [ -e ${again} ]; then exit 0; fi; : > ${again}; ${recheck} > /dev/null; exit 1`);
  newer.tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", newer.r.base));
  n.commit({ "src/a.ts": "ok\n" });
  const outer = newer.tr("check", "p", "--worktree", n.dir);
  assert.equal(outer.status, 1);
  assert.match(outer.stderr, /a newer check of p try 1 started/, "the older, failing check is not recorded over the newer one");
  assert.equal(newer.tr("accept", "p").status, 0, "the newer check passed");
});

test("team run forgets a passing check once another check of the try starts", () => {
  const { r, tr, worker } = team();
  const marker = once();
  const accept = nestedTool(join(r.dir, ".git/pstack/run.json"))("accept", "p");
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  tr("part", "p", "--type", "code", "--allow", "src/**", "--check", `if [ -e ${marker} ]; then ${accept}; test $? -eq 1; else : > ${marker}; fi`);
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  const w = worker();
  w.commit({ "src/a.ts": "ok\n" });
  assert.equal(tr("check", "p", "--worktree", w.dir).status, 0);
  const rerun = tr("check", "p", "--worktree", w.dir);
  assert.equal(rerun.status, 0, "accept was refused while the second check ran");
  assert.match(rerun.stderr, /check p --worktree <worker checkout> first, and wait for it to finish/);
  assert.equal(tr("accept", "p").status, 0);
});

test("team run will not save a worker stopped inside a merge, and records a stop only once its ref is written", () => {
  const { r, tr, worker, record } = team();
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  tr("part", "p", "--type", "code", "--allow", "src/**", "--check", "true");
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  tr("task", "p", "task-1");
  const { id } = record().parts.p;
  const w = worker();
  w.git("checkout", "-q", "-b", "side");
  w.commit({ "src/a.ts": "side\n" });
  w.git("checkout", "-q", "--detach", r.base);
  w.commit({ "src/a.ts": "main\n" });
  assert.equal(spawnSync("git", ["-C", w.dir, "-c", "user.name=w", "-c", "user.email=w@example.invalid", "merge", "-q", "side"]).status, 1);
  const stop = tr("end", "p", "limit", "--cancelled", "--worktree", w.dir);
  assert.equal(stop.status, 1);
  assert.match(stop.stderr, /an unfinished merge, with conflicts in src\/a\.ts\. Nothing was saved/);
  assert.equal(record().parts.p.attempts[0].state, "running");
  assert.equal(r.git("for-each-ref", "refs/pstack"), "");
  w.git("merge", "--abort");
  const sequencer = w.git("rev-parse", "--path-format=absolute", "--git-path", "sequencer");
  mkdirSync(sequencer);
  assert.match(tr("end", "p", "limit", "--cancelled", "--worktree", w.dir).stderr, /an unfinished cherry-pick\. Nothing was saved/, "a pick sequence with later picks pending");
  rmSync(sequencer, { recursive: true });

  r.git("update-ref", `refs/pstack/${id}`, r.base);
  const unkept = tr("end", "p", "limit", "--cancelled", "--worktree", w.dir);
  assert.equal(unkept.status, 2);
  assert.match(unkept.stderr, /could not write refs\/pstack\/.*so nothing was recorded/);
  assert.equal(record().parts.p.attempts[0].state, "running", "no backup can start from a commit no ref holds");
  r.git("update-ref", "-d", `refs/pstack/${id}`);
  r.git("symbolic-ref", `refs/pstack/${id}/r1`, "refs/heads/unborn");
  const kept = tr("end", "p", "limit", "--cancelled", "--worktree", w.dir);
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(r.git("rev-parse", `refs/pstack/${id}/r1`), w.git("rev-parse", "HEAD"));
  assert.equal(spawnSync("git", ["-C", r.dir, "rev-parse", "--verify", "--quiet", "refs/heads/unborn"]).status, 1, "the save ref is written itself, never through a symbolic ref");
});

test("team run holds a kernel lock on its record, which ends with its holder", () => {
  const { r, tr, worker, record, env } = team();
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  tr("part", "p", "--type", "code", "--allow", "src/**", "--check", "true");
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  const lock = join(r.dir, ".git/pstack/run.json.lock");
  writeFileSync(lock, "0");
  assert.equal(tr("task", "p", "task-1").status, 0, "what a lock file holds never blocks");
  const w = worker();
  writeFileSync(join(w.dir, "src/new.ts"), "x\n");
  const bin = mkdtempSync(join(tmpdir(), "pstack-bin-"));
  for (const name of ["git", "perl"]) symlinkSync(execFileSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).trim(), join(bin, name));
  const stop = (extra = {}) => spawnSync(process.execPath, [tool("team-run.mjs"), "end", "p", "limit", "--cancelled", "--worktree", w.dir], { cwd: r.dir, encoding: "utf8", env: { ...process.env, ...env, PSTACK_RUN: "", PSTACK_RUN_WAIT_MS: "300", ...extra } });

  const fd = openSync(lock, "a");
  assert.equal(spawnSync("flock", ["-n", "3"], { stdio: ["ignore", "ignore", "ignore", fd] }).status, 0);
  for (const extra of [{}, { PATH: bin }]) {
    const busy = stop(extra);
    assert.equal(busy.status, 2, `${JSON.stringify(extra)} ${busy.stderr}`);
    assert.match(busy.stderr, /still holds .*run\.json\.lock/);
  }
  assert.equal(r.git("for-each-ref", "refs/pstack"), "", "nothing is saved while another command holds the run");
  assert.equal(record().parts.p.attempts[0].state, "running");
  closeSync(fd);

  assert.equal(spawnSync("sh", ["-c", `exec 9>>"${lock}"; flock 9; kill -9 $$`]).signal, "SIGKILL");
  const done = stop({ PATH: bin });
  assert.equal(done.status, 0, done.stderr);
  assert.match(r.git("for-each-ref", "refs/pstack"), /refs\/pstack\/.*\/r1$/);
  const bad = spawnSync(process.execPath, [tool("team-run.mjs"), "part", "q", "--type", "read", "--read-only"], { cwd: r.dir, encoding: "utf8", env: { ...process.env, ...env, PSTACK_RUN: "", PSTACK_RUN_WAIT_MS: "soon" } });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /PSTACK_RUN_WAIT_MS must be a whole number/);
});

test("team run owes a refused log line, retries it, and keeps it through a new run", () => {
  const { r, tr, env } = team();
  const broken = (...args) => spawnSync(process.execPath, [tool("team-run.mjs"), ...args], { cwd: r.dir, encoding: "utf8", env: { ...process.env, PSTACK_RUN: "", PSTACK_TASK_LOG: join(r.dir, "README.md", "log.jsonl") } });
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  tr("part", "p", "--type", "read", "--read-only");
  tr("part", "q", "--type", "read", "--read-only");
  tr("dispatch", "p", ...DISPATCH("gpt-6.2-sol", r.base));
  const ended = broken("end", "p", "rejected");
  assert.equal(ended.status, 3, "done, with its log line owed");
  assert.match(ended.stdout, /p try 1 rejected/);
  assert.match(ended.stderr, /done and recorded, but the task log refused its line.*Do not repeat it/);
  const later = broken("dispatch", "q", ...DISPATCH("gpt-6.2-sol", r.base));
  assert.equal(later.status, 3, "a later command that worked says so, though the old line is still owed");
  assert.match(later.stdout, /clientRequestId/);
  assert.equal(broken("end", "q", "cancelled", "--no-task").status, 3);
  const archive = broken("start", "next", "--project", "Kado", "--lead", "claude", "--new");
  assert.equal(archive.status, 1);
  assert.match(archive.stderr, /still owes what it could not write/, "a new run never hides an owed line");
  assert.match(tr("show").stdout, /p \[read\] open: try 1 rejected[\s\S]*Retried the task log lines/);
  assert.equal(readFileSync(env.PSTACK_TASK_LOG, "utf8").trim().split("\n").length, 1);
  assert.doesNotMatch(tr("show").stdout, /owed/);
  assert.equal(tr("start", "next", "--project", "Kado", "--lead", "claude", "--new").status, 0);
});

test("team run logs a rejected try and its retry as one part, and ignores a cancelled try", () => {
  const { r, tr, worker, env, logged } = team();
  tr("start", "kado", "--project", "Kado", "--lead", "codex");
  tr("part", "r", "--type", "read", "--read-only");
  tr("dispatch", "r", ...DISPATCH("gpt-6.2-sol", r.base));
  assert.equal(tr("end", "r", "rejected", "--issues", "2").status, 0);
  tr("dispatch", "r", ...DISPATCH("gpt-6.2-sol", r.base));
  assert.equal(tr("check", "r", "--worktree", worker().dir).status, 0);
  assert.match(tr("accept", "r", "--issues", "1").stdout, /Report only/);
  assert.match(run("task-log.mjs", ["summary"], env).stdout, /\| gpt-6\.2-sol high \| read \| 1 \| 1 \| 0 \| 0 \| 0 \| 3 \| 0 \|/);

  tr("part", "s", "--type", "read", "--read-only");
  tr("dispatch", "s", ...DISPATCH("opus", r.base));
  tr("task", "s", "task-s");
  assert.equal(tr("end", "s", "cancelled").status, 0);
  assert.match(tr("part", "s", "--type", "read", "--read-only").stdout, /updated/, "a part can change between tries");
  tr("dispatch", "s", ...DISPATCH("gpt-6.2-sol", r.base));
  assert.equal(tr("check", "s", "--worktree", worker().dir).status, 0);
  tr("accept", "s");
  assert.deepEqual(brief(logged().at(-1)), { model: "gpt-6.2-sol", result: "accepted", tries: 1, takeover: false, firstTry: true });
});

test("team run names live workers that started before a brief changed", () => {
  const { r, tr } = team();
  const briefFile = join(r.dir, "brief.md");
  writeFileSync(briefFile, "fonts: Jost\n");
  tr("start", "kado", "--project", "Kado", "--lead", "claude", "--brief", briefFile);
  tr("part", "proto-b", "--type", "code", "--allow", "proto/**", "--check", "true");
  tr("dispatch", "proto-b", ...DISPATCH("opus", r.base));
  tr("task", "proto-b", "task-b");
  assert.match(tr("stale").stdout, /Every live worker started from the current brief/);
  writeFileSync(briefFile, "fonts: Momo Trust Display\n");
  assert.match(tr("stale").stdout, /proto-b try 1 \(task task-b\) started before changes to: .*brief\.md/);
  assert.match(tr("show").stdout, /STALE brief[\s\S]*Live: task-b/);
  assert.match(tr("part", "proto-b", "--type", "code", "--allow", "x/**", "--check", "true").stderr, /live worker/);
});

test("team run refuses bad input without changing the run", () => {
  const { r, tr } = team();
  assert.equal(tr("show").status, 2, "no run yet");
  tr("start", "kado", "--project", "Kado", "--lead", "claude");
  for (const args of [
    ["part", "w", "--type", "code", "--allow", "src/**"],
    ["part", "w", "--type", "code", "--allow", "src/**", "--read-only", "--check", "true"],
    ["part", "w", "--type", "fix", "--read-only"],
    ["part", "bad name", "--type", "read", "--read-only"],
    ["part", "p..q", "--type", "read", "--read-only"],
    ["dispatch", "missing", ...DISPATCH("opus", r.base)],
    ["end", "missing", "done"],
    ["end", "w", "rejected", "--no-checkout"],
    ["end", "w", "limit", "--cancelled", "--no-task"],
    ["show", "--unknown"],
  ]) assert.equal(tr(...args).status, 2, args.join(" "));
  tr("part", "w", "--type", "read", "--read-only");
  assert.equal(tr("dispatch", "w", ...DISPATCH("opus", "nope")).status, 2);
  assert.equal(tr("end", "w", "rejected").status, 1, "nothing live to end");
  assert.match(tr("show").stdout, /^w \[read\] not dispatched$/m);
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
