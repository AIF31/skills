#!/usr/bin/env node
// The lead's record of one team run: who owns each part, what it started from, and what was accepted.
// Only the lead writes it. It lives in this checkout's Git folder, so each lead's worktree has its own.
// Exit 0: done. Exit 1: refused or not ready, with the reason. Exit 2: the command could not run.
// Exit 3: done and recorded, but a task log line is still owed. Do not repeat the command.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const LABEL = /^[\p{L}\p{N}_./@ -]{1,80}$/u;
const TYPES = ["read", "test", "code", "review", "docs", "other"];
const ENDINGS = ["rejected", "blocked", "limit", "cancelled"];
const LOGGED = new Set(["accepted", "rejected", "blocked", "limit"]);
const UNFINISHED = { MERGE_HEAD: "merge", CHERRY_PICK_HEAD: "cherry-pick", REVERT_HEAD: "revert", sequencer: "cherry-pick", "rebase-merge": "rebase", "rebase-apply": "rebase" };
const REASON_LIMIT = 160;
// Each helper takes the kernel's lock on the file open as its descriptor 3, without waiting, and exits 1 when another holds it.
const LOCKERS = [
  ["flock", ["-x", "-n", "3"]],
  ["perl", ["-MFcntl=:flock", "-e", "open(my $f, '>&=', 3) or exit 2; exit(flock($f, LOCK_EX | LOCK_NB) ? 0 : 1)"]],
];

const HELP = `team-run.mjs start <run> --project <name> --lead claude|codex [--brief <file>]... [--new]
team-run.mjs part <part> --type ${TYPES.join("|")} (--allow <glob>... | --read-only) [--check "<command>"]
team-run.mjs dispatch <part> --provider <id> --model <id> --effort <level> --base <commit>
team-run.mjs task <part> <taskId>
team-run.mjs check <part> --worktree <worker checkout>
team-run.mjs accept <part> [--issues <n>] [--reason "<one line>"] [--brief-checked]
team-run.mjs end <part> rejected|blocked [--issues <n>]
team-run.mjs end <part> cancelled [--no-task]
team-run.mjs end <part> limit --cancelled (--worktree <worker checkout> | --no-checkout)
team-run.mjs stale
team-run.mjs show

dispatch comes before delegate_task and refuses while the part has a live worker. task records the taskId it returns.
check ties the try to one worktree of this repository, runs scope-check from the part's scope base, then reruns the part's check command there.
accept needs a passing check of the checkout as it is now, and --brief-checked when a brief file changed since dispatch.
end cancelled comes after task_cancel. --no-task says delegate_task returned no task, even when called again with the same clientRequestId.
end limit comes after task_cancel. It saves what the worker left uncommitted as a commit, for the backup's base.
accept and every end except cancelled write the task log line, so do not add it by hand. Minutes run from dispatch to outcome.
Run file: PSTACK_RUN, or <git dir of this checkout>/pstack/run.json. PSTACK_RUN_WAIT_MS sets the lock wait, 60000 by default.`;

class Refusal extends Error {}
class Usage extends Error {}

const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
const now = () => new Date().toISOString();
const short = (sha) => (sha ? sha.slice(0, 9) : "none");
const hash = (path) => (existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null);
const changedBriefs = (attempt) => Object.entries(attempt.briefs).filter(([path, sum]) => hash(path) !== sum).map(([path]) => path);
const owesLog = (attempt) => Boolean(attempt.log && !attempt.logged);
const owes = (run) => Object.values(run.parts).some((part) => part.attempts.some(owesLog));

function runFile() {
  if (process.env.PSTACK_RUN) return resolve(process.env.PSTACK_RUN);
  try {
    return join(git(process.cwd(), "rev-parse", "--path-format=absolute", "--git-dir"), "pstack", "run.json");
  } catch {
    throw new Usage("this folder is not in a Git checkout. Run from the lead's checkout, or set PSTACK_RUN");
  }
}

function load(file) {
  if (!existsSync(file)) throw new Usage(`no run is recorded at ${file}. Start one with: team-run.mjs start <run> --project <name> --lead claude|codex`);
  return JSON.parse(readFileSync(file, "utf8"));
}

function save(file, run) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
  chmodSync(file, 0o600);
}

function waitMs() {
  const value = process.env.PSTACK_RUN_WAIT_MS || "60000";
  if (!/^\d{1,7}$/.test(value)) throw new Usage("PSTACK_RUN_WAIT_MS must be a whole number of milliseconds below 10000000");
  return Number(value);
}

// The helper locks the open file it shares with this process and exits. The lock stays with this process's
// descriptor until it is closed or the process ends, even by a crash, so a dead holder never blocks anyone.
function grab(fd) {
  for (const [command, args] of LOCKERS) {
    const result = spawnSync(command, args, { stdio: ["ignore", "ignore", "pipe", fd], encoding: "utf8" });
    if (result.error?.code === "ENOENT") continue;
    if (result.status === 0) return true;
    if (result.status === 1) return false;
    throw new Usage(`${command} could not lock the run: ${(result.stderr || result.error?.message || `exit ${result.status}`).trim()}`);
  }
  throw new Usage("team-run.mjs needs flock or perl to lock its record");
}

// One writer at a time: every change reloads the run inside the lock, so a long check never overwrites a newer dispatch.
// The lock file stays in place; the kernel holds the lock, and the file only names the last holder.
function locked(file, change) {
  mkdirSync(dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const fd = openSync(lock, "a", 0o600);
  try {
    const deadline = Date.now() + waitMs();
    while (!grab(fd)) {
      if (Date.now() >= deadline) {
        const holder = readFileSync(lock, "utf8").trim();
        throw new Usage(`another team-run command${/^\d+$/.test(holder) ? ` (process ${holder})` : ""} still holds ${lock}. Its lock ends when that command does`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
    ftruncateSync(fd);
    writeSync(fd, String(process.pid));
    return change();
  } finally {
    closeSync(fd);
  }
}

function update(file, change) {
  return locked(file, () => {
    const run = load(file);
    const message = change(run);
    save(file, run);
    const failed = publish(run);
    save(file, run);
    if (failed.length > 0) {
      console.error(`warning: this command is done and recorded, but ${failed.join("; ")}. Do not repeat it: the next team-run command tries again.`);
      process.exitCode = 3;
    }
    return message;
  });
}

// Outcomes are saved before their log line is written, and a refused line is retried by the next command.
function publish(run) {
  const failed = [];
  for (const part of Object.values(run.parts)) {
    for (const attempt of part.attempts) {
      if (owesLog(attempt)) {
        const result = spawnSync(process.execPath, [join(HERE, "task-log.mjs"), "add", JSON.stringify(attempt.log)], { encoding: "utf8" });
        if (result.status === 0) attempt.logged = true;
        else failed.push(`the task log refused its line: ${(result.stderr || result.stdout || `exit ${result.status}`).trim()}`);
      }
    }
  }
  return failed;
}

// The ref keeps the saved work from Git's garbage collection. It is written under the lock before the stop is recorded,
// so a backup only ever starts from a commit a ref holds. Once the try has ended, nothing writes the ref again.
function keepRef(ref, sha) {
  try {
    git(process.cwd(), "update-ref", "--no-deref", ref, sha);
  } catch (error) {
    throw new Usage(`could not write ${ref}, so nothing was recorded: ${String(error.stderr || error.message).trim()}`);
  }
}

const FLAGS = { "--project": "project", "--lead": "lead", "--type": "type", "--check": "check", "--provider": "provider", "--model": "model", "--effort": "effort", "--base": "base", "--worktree": "worktree", "--issues": "issues", "--reason": "reason" };
const LISTS = { "--brief": "brief", "--allow": "allow" };
const SWITCHES = { "--read-only": "readOnly", "--new": "fresh", "--cancelled": "cancelled", "--brief-checked": "briefChecked", "--no-checkout": "noCheckout", "--no-task": "noTask" };

function parse(argv) {
  const options = { positional: [], brief: [], allow: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg in SWITCHES) options[SWITCHES[arg]] = true;
    else if (arg in FLAGS || arg in LISTS) {
      const value = argv[++i];
      if (value === undefined) throw new Usage(`${arg} needs a value`);
      if (arg in LISTS) options[LISTS[arg]].push(value);
      else if (options[FLAGS[arg]] !== undefined) throw new Usage(`${arg} was given twice`);
      else options[FLAGS[arg]] = value;
    } else if (arg.startsWith("--")) throw new Usage(`unknown option ${arg}`);
    else options.positional.push(arg);
  }
  return options;
}

function need(value, rule, what) {
  if (typeof value !== "string" || !rule.test(value)) throw new Usage(`missing or invalid ${what}`);
  return value;
}

function count(value) {
  if (value === undefined) return 0;
  if (!/^\d{1,4}$/.test(value)) throw new Usage("--issues must be a whole number");
  return Number(value);
}

function reasonOf(value) {
  if (value === undefined) return undefined;
  if (!value.trim() || value.length > REASON_LIMIT || /[\r\n]/.test(value)) throw new Usage(`--reason must be one line of 1 to ${REASON_LIMIT} characters`);
  return value;
}

function partOf(run, name) {
  const part = run.parts[need(name, ID, "part name")];
  if (!part) throw new Usage(`no part named ${name}. Add it with: team-run.mjs part ${name} ...`);
  return part;
}

const live = (part) => part.attempts.find((attempt) => attempt.state === "running");

function liveOf(part, name) {
  const attempt = live(part);
  if (!attempt) throw new Refusal(`${name} has no live worker. Record one with: team-run.mjs dispatch ${name} ...`);
  return attempt;
}

// Work done outside the lock counts only if the same try of the same run is still live when it is recorded.
function stillLive(run, name, attempt, when) {
  const part = run.parts[name];
  const current = part && live(part);
  if (!current || current.id !== attempt.id) throw new Refusal(`${name} try ${attempt.try} ended ${when}. Nothing was recorded.`);
  return { part, current };
}

function checkout(dir) {
  try {
    return { head: git(dir, "rev-parse", "HEAD"), dirty: git(dir, "--no-optional-locks", "status", "--porcelain", "--untracked-files=all") !== "" };
  } catch {
    return null;
  }
}

// The worker's checkout: a worktree of this repository whose HEAD comes from the try's base. A try keeps the first one it is tied to.
function workerCheckout(name, attempt, path) {
  const worktree = resolve(path);
  if (attempt.worktree && attempt.worktree !== worktree) throw new Refusal(`${name} try ${attempt.try} is tied to ${attempt.worktree}, not ${worktree}`);
  const state = checkout(worktree);
  if (!state) throw new Usage(`${worktree} is not a Git checkout`);
  const common = (dir) => git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir");
  if (common(worktree) !== common(process.cwd())) throw new Refusal(`${worktree} is not a worktree of this repository`);
  try {
    git(worktree, "merge-base", "--is-ancestor", attempt.base, state.head);
  } catch {
    throw new Refusal(`${worktree} is at ${short(state.head)}, which does not come from this try's base ${short(attempt.base)}. It is not this worker's checkout.`);
  }
  return { worktree, state };
}

function minutes(attempt) {
  return Math.round((Date.parse(attempt.ended) - Date.parse(attempt.started)) / 6000) / 10;
}

// A cancelled try never counts: it neither spoils a first try nor makes the next model a takeover.
function logLine(run, part, attempt) {
  const counted = part.attempts.filter((other) => LOGGED.has(other.result));
  const same = counted.filter((other) => other.model === attempt.model);
  const issues = same.reduce((total, other) => total + (other.issues ?? 0), 0);
  const entry = {
    partId: part.id,
    project: run.project,
    provider: attempt.provider,
    model: attempt.model,
    effort: attempt.effort,
    lead: run.lead,
    type: part.type,
    result: attempt.result,
    firstTry: attempt.result === "accepted" && counted[0] === attempt && issues === 0,
    tries: same.length,
    takeover: counted.some((other) => other.try < attempt.try && other.model !== attempt.model),
    reviewIssues: issues,
    outsideEdits: attempt.result === "accepted" ? attempt.checked.outside : 0,
    minutes: Math.round(same.reduce((total, other) => total + minutes(other), 0) * 10) / 10,
  };
  if (attempt.reason !== undefined) entry.reason = attempt.reason;
  return entry;
}

// A commit holding everything the worker left: its staged files, including forced ones, then its working tree on top.
// The worker's own index is untouched. Where a file is staged and then changed again, the working-tree version wins.
// A checkout stopped inside a merge, rebase, cherry-pick, or revert is refused: a plain commit would hide that state.
function saveWork(worktree, expected) {
  const gitPath = (name) => git(worktree, "rev-parse", "--path-format=absolute", "--git-path", name);
  const unfinished = [...new Set(Object.keys(UNFINISHED).filter((name) => existsSync(gitPath(name))).map((name) => UNFINISHED[name]))];
  const conflicts = [...new Set(git(worktree, "ls-files", "--unmerged").split("\n").filter(Boolean).map((line) => line.split("\t")[1]))];
  if (unfinished.length > 0 || conflicts.length > 0) {
    const state = unfinished.length > 0 ? `an unfinished ${unfinished.join(" and ")}` : "unresolved conflicts";
    const files = conflicts.length > 0 ? `, with conflicts in ${conflicts.join(", ")}` : "";
    const operation = unfinished[0] ?? "merge";
    throw new Refusal(`${worktree} has ${state}${files}. Nothing was saved, and the checkout is as the worker left it. Finish it there with git -C ${worktree} ${operation} --continue, or drop it with ${operation} --abort; commit what should stay, then run this command again.`);
  }
  const head = git(worktree, "rev-parse", "HEAD");
  if (head !== expected) throw new Refusal(`${worktree} moved to ${short(head)} while it was being saved, so its worker may still be running. Call task_cancel on it, then run this command again.`);
  const scratch = mkdtempSync(join(tmpdir(), "pstack-run-"));
  try {
    const index = join(scratch, "index");
    const own = gitPath("index");
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const inScratch = (...args) => execFileSync("git", ["-C", worktree, ...args], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
    if (existsSync(own)) copyFileSync(own, index);
    else inScratch("read-tree", "HEAD");
    inScratch("add", "-A");
    const tree = inScratch("write-tree");
    if (tree === git(worktree, "rev-parse", "HEAD^{tree}")) return { head, resume: head };
    let identity = [];
    try {
      git(worktree, "config", "user.email");
    } catch {
      identity = ["-c", "user.name=pstack", "-c", "user.email=pstack@localhost"];
    }
    const resume = execFileSync("git", ["-C", worktree, ...identity, "commit-tree", tree, "-p", head, "-m", "pstack: uncommitted work left at a usage limit"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    return { head, resume };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// Runs the scope check and the part's check command, then records the result only for the check that reserved the try.
function finishCheck(file, name, part, attempt, worktree, before, token) {
  const rules = part.readOnly ? ["--read-only"] : part.allow.flatMap((glob) => ["--allow", glob]);
  const scope = spawnSync(process.execPath, [join(HERE, "scope-check.mjs"), "--repo", worktree, "--base", attempt.scopeBase, "--head", before.head, "--worktree", worktree, ...rules], { encoding: "utf8" });
  if (scope.status === 2 || scope.status === null) throw new Usage(`scope check could not run: ${(scope.stderr || scope.stdout).trim()}`);
  process.stdout.write(scope.stdout);
  const outside = scope.status === 1 ? Number(/OUTSIDE: (\d+)/.exec(scope.stdout)?.[1] ?? 1) : 0;
  let passed = true;
  let ran = "no check command";
  if (part.check) {
    console.log(`$ ${part.check}`);
    const result = spawnSync("sh", ["-c", part.check], { cwd: worktree, stdio: "inherit" });
    passed = result.status === 0;
    ran = passed ? "check passed" : `check failed with exit ${result.status ?? result.signal}`;
  }
  const after = checkout(worktree);
  const moved = !after || after.head !== before.head || after.dirty !== before.dirty;
  const notes = [ran, outside > 0 ? `${outside} files outside the assigned paths` : "all files assigned"];
  if (before.dirty) notes.push("uncommitted changes left in the checkout, which a commit would not take");
  if (moved) notes.push("the check command changed the checkout, so its result does not describe the worker's commit");
  const ready = passed && outside === 0 && !before.dirty && !moved;
  const message = update(file, (run) => {
    const { current } = stillLive(run, name, attempt, "while it was being checked");
    if (current.checking !== token) throw new Refusal(`a newer check of ${name} try ${attempt.try} started while this one ran, so only that one counts. Nothing was recorded.`);
    delete current.checking;
    current.checked = { head: before.head, dirty: before.dirty, outside, passed: passed && !moved, at: now() };
    return `${ready ? "PASS" : "NOT READY"} ${name} try ${attempt.try} at ${short(before.head)}: ${notes.join("; ")}. Diff: git -C ${worktree} diff ${attempt.scopeBase}`;
  });
  if (!ready) process.exitCode = 1;
  return message;
}

function takeCommand(part, attempt, head) {
  if (part.readOnly) return "Report only: there is no commit to take.";
  if (head === attempt.scopeBase) return "The worker made no commit, so there is nothing to take.";
  return `Take the whole range: git cherry-pick ${attempt.scopeBase}..${head} (or git merge --ff-only ${head} while your branch is still at ${short(attempt.scopeBase)}). Then rerun the checks of the parts taken so far; the project's full checks run once, after the last part.`;
}

const commands = {
  start(options, file) {
    const [name] = options.positional;
    need(name, ID, "run name");
    need(options.project, LABEL, "--project");
    if (!["claude", "codex"].includes(options.lead)) throw new Usage("--lead must be claude or codex");
    const briefs = options.brief.map((path) => resolve(path));
    for (const path of briefs) if (!existsSync(path)) throw new Usage(`no brief file at ${path}`);
    return locked(file, () => {
      if (existsSync(file)) {
        const old = load(file);
        const running = Object.entries(old.parts).filter(([, part]) => live(part)).map(([part]) => part);
        if (running.length > 0) throw new Refusal(`run ${old.name} still has live workers on ${running.join(", ")}. Cancel or finish them first.`);
        if (!options.fresh) {
          const open = Object.values(old.parts).filter((part) => !part.accepted).length;
          throw new Refusal(`run ${old.name} is already recorded here, with ${open} parts not accepted. Add --new to set it aside.`);
        }
        if (owes(old)) {
          const failed = publish(old);
          save(file, old);
          if (failed.length > 0) throw new Refusal(`run ${old.name} still owes what it could not write: ${failed.join("; ")}. Fix that, then start again.`);
        }
        const archive = `${file.replace(/\.json$/, "")}-${old.started.replace(/[:.]/g, "-")}.json`;
        if (existsSync(archive)) throw new Usage(`${archive} already exists, so run ${old.name} cannot be set aside there`);
        renameSync(file, archive);
      }
      save(file, { name, project: options.project, lead: options.lead, briefs, started: now(), parts: {} });
      return `started run ${name} in ${file}`;
    });
  },

  part(options, file) {
    const [name] = options.positional;
    need(name, ID, "part name");
    if (!TYPES.includes(options.type)) throw new Usage(`--type must be one of ${TYPES.join(", ")}`);
    if (Boolean(options.readOnly) === options.allow.length > 0) throw new Usage("give either --allow <glob>... or --read-only");
    if (!options.readOnly && !options.check) throw new Usage("a part that writes files needs --check");
    return update(file, (run) => {
      const old = run.parts[name];
      if (old && live(old)) throw new Refusal(`${name} has a live worker, so its definition stays until that try ends.`);
      if (old?.accepted) throw new Refusal(`${name} was accepted. Add a new part for more work.`);
      run.parts[name] = { id: old?.id ?? randomUUID(), type: options.type, allow: options.allow, readOnly: Boolean(options.readOnly), check: options.check ?? null, attempts: old?.attempts ?? [], accepted: null };
      return old ? `part ${name} updated; its earlier tries keep their history` : `part ${name} recorded`;
    });
  },

  dispatch(options, file) {
    const [name] = options.positional;
    for (const key of ["provider", "model", "effort"]) need(options[key], LABEL, `--${key}`);
    let base;
    try {
      base = git(process.cwd(), "rev-parse", "--verify", "--end-of-options", `${need(options.base, /^\S+$/, "--base")}^{commit}`);
    } catch {
      throw new Usage(`--base ${options.base} is not a commit in this repository`);
    }
    return update(file, (run) => {
      const part = partOf(run, name);
      if (part.accepted) throw new Refusal(`${name} was accepted at ${short(part.accepted)}. Add a new part for more work.`);
      const current = live(part);
      if (current) {
        const how = current.task ? `Call task_cancel ${current.task}` : "Cancel its delegate with task_cancel";
        throw new Refusal(`${name} still has a live worker (try ${current.try}, ${current.model}). ${how}, then run: team-run.mjs end ${name} cancelled, or end ${name} limit --cancelled --worktree <its checkout> after a usage limit`);
      }
      const continued = part.attempts.find((attempt) => attempt.resume === base);
      const attempt = {
        id: randomUUID(),
        try: part.attempts.length + 1,
        provider: options.provider,
        model: options.model,
        effort: options.effort,
        base,
        scopeBase: continued ? continued.scopeBase : base,
        briefs: Object.fromEntries(run.briefs.map((path) => [path, hash(path)])),
        request: `pstack-${run.name}-${name}-${part.id.slice(0, 8)}-r${part.attempts.length + 1}`,
        task: null,
        worktree: null,
        started: now(),
        state: "running",
      };
      part.attempts.push(attempt);
      const from = continued ? `, continuing try ${continued.try}; its scope base is ${short(attempt.scopeBase)}` : "";
      return [
        `try ${attempt.try} of ${name} recorded from ${short(base)}${from}.`,
        `clientRequestId: ${attempt.request}`,
        `After delegate_task returns, run: team-run.mjs task ${name} <taskId>. If the call fails or its result is lost, call delegate_task again with the same clientRequestId, so T3 does not start a second worker.`,
        `To drop the try, first task_cancel the task that returns, then run: team-run.mjs end ${name} cancelled`,
      ].join("\n");
    });
  },

  task(options, file) {
    const [name, taskId] = options.positional;
    need(taskId, /^\S{1,200}$/, "taskId");
    return update(file, (run) => {
      const attempt = liveOf(partOf(run, name), name);
      if (attempt.task === taskId) return `${name} try ${attempt.try} is already task ${taskId}`;
      if (attempt.task) throw new Refusal(`${name} try ${attempt.try} is task ${attempt.task}. A second delegate for one try means two workers: cancel one, and end this try before dispatching again.`);
      attempt.task = taskId;
      return `${name} try ${attempt.try} is task ${taskId}`;
    });
  },

  // The try is tied to the checkout before the check command runs, and only the newest check of that try is recorded.
  check(options, file) {
    const [name] = options.positional;
    if (!options.worktree) throw new Usage("--worktree <worker checkout> is required");
    const part = partOf(load(file), name);
    const attempt = liveOf(part, name);
    const { worktree, state: before } = workerCheckout(name, attempt, options.worktree);
    const token = randomUUID();
    locked(file, () => {
      const run = load(file);
      const { current } = stillLive(run, name, attempt, "before its check started");
      if (current.worktree && current.worktree !== worktree) throw new Refusal(`${name} try ${current.try} is tied to ${current.worktree}, not ${worktree}`);
      Object.assign(current, { worktree, checking: token });
      delete current.checked;
      save(file, run);
    });
    try {
      return finishCheck(file, name, part, attempt, worktree, before, token);
    } catch (error) {
      locked(file, () => {
        const run = load(file);
        const current = run.parts[name] && live(run.parts[name]);
        if (current?.checking !== token) return;
        delete current.checking;
        save(file, run);
      });
      throw error;
    }
  },

  accept(options, file) {
    const [name] = options.positional;
    const issues = count(options.issues);
    const reason = reasonOf(options.reason);
    return update(file, (run) => {
      const part = partOf(run, name);
      const attempt = liveOf(part, name);
      const { checked } = attempt;
      if (!checked) throw new Refusal(`run team-run.mjs check ${name} --worktree <worker checkout> first, and wait for it to finish`);
      const current = checkout(attempt.worktree);
      if (!current) throw new Refusal(`${attempt.worktree} is gone, so the check cannot be confirmed`);
      if (current.head !== checked.head || current.dirty !== checked.dirty) throw new Refusal(`the worker's checkout changed since the check. Run team-run.mjs check ${name} again`);
      if (!checked.passed) throw new Refusal(`the check failed. Send it back with: team-run.mjs end ${name} rejected`);
      if (checked.dirty) throw new Refusal("the worker left uncommitted changes. Have it commit them or send it back, then check again");
      if (checked.outside > 0 && reason === undefined) throw new Refusal(`${checked.outside} files are outside the assigned paths. Send it back, or accept them with --reason`);
      const stale = changedBriefs(attempt);
      if (stale.length > 0 && !options.briefChecked) throw new Refusal(`these brief files changed after ${name} was dispatched: ${stale.join(", ")}. Check the result against the current brief and its check command, then accept with --brief-checked, or send it back.`);
      Object.assign(attempt, { state: "ended", result: "accepted", ended: now(), issues, reason });
      attempt.log = logLine(run, part, attempt);
      part.accepted = checked.head;
      return `accepted ${name} at ${checked.head}. ${takeCommand(part, attempt, checked.head)}`;
    });
  },

  end(options, file) {
    const [name, ending] = options.positional;
    if (!ENDINGS.includes(ending)) throw new Usage(`the ending must be one of ${ENDINGS.join(", ")}`);
    const issues = count(options.issues);
    if (ending !== "limit" && (options.worktree || options.noCheckout)) throw new Usage("--worktree and --no-checkout go with limit only");
    if (ending !== "cancelled" && options.noTask) throw new Usage("--no-task goes with cancelled only");
    if (options.worktree && options.noCheckout) throw new Usage("give --worktree or --no-checkout, not both");
    const attempt = liveOf(partOf(load(file), name), name);
    let saved = null;
    let worktree = null;
    if (ending === "limit") {
      if (!options.cancelled) throw new Refusal(`T3 can resume a worker stopped by a usage limit, and then two workers build ${name}. Call task_cancel ${attempt.task ?? "on its delegate"} first, then repeat this command with --cancelled.`);
      if (options.noCheckout) {
        if (attempt.worktree && checkout(attempt.worktree)) throw new Refusal(`${name} try ${attempt.try} has a checkout at ${attempt.worktree}. Leave out --no-checkout so its work is saved.`);
      } else if (!options.worktree && !attempt.worktree) {
        throw new Refusal(`no checkout is recorded for ${name} try ${attempt.try}. Give --worktree <its checkout> so its work is saved, or --no-checkout if the worker never got one.`);
      } else {
        const found = workerCheckout(name, attempt, options.worktree ?? attempt.worktree);
        worktree = found.worktree;
        try {
          saved = saveWork(worktree, found.state.head);
        } catch (error) {
          if (error instanceof Refusal) throw error;
          throw new Usage(`could not save the work in ${worktree}: ${String(error.stderr || error.message).trim()}`);
        }
      }
    }
    return update(file, (run) => {
      const { part, current } = stillLive(run, name, attempt, "while this command ran");
      if (current.worktree && current.worktree !== (worktree ?? attempt.worktree)) throw new Refusal(`${name} try ${current.try} was tied to ${current.worktree} while this command ran. Nothing was recorded.`);
      if (ending === "cancelled") {
        if (!current.task && !options.noTask) throw new Refusal(`no taskId is recorded for ${name} try ${current.try}, so its delegate may still be running. Call delegate_task again with clientRequestId ${current.request}, record what it returns with team-run.mjs task ${name} <taskId>, call task_cancel on it, then repeat this command. If that call returns no task, add --no-task.`);
        Object.assign(current, { state: "ended", result: "cancelled", ended: now() });
        return `${name} try ${current.try} closed without a log line. Dispatch the next try with: team-run.mjs dispatch ${name} ...`;
      }
      if (saved) {
        const ref = `refs/pstack/${part.id}/r${current.try}`;
        keepRef(ref, saved.resume);
        Object.assign(current, { worktree, resume: saved.resume, ref });
      }
      Object.assign(current, { state: "ended", result: ending, ended: now(), issues });
      current.log = logLine(run, part, current);
      if (ending !== "limit") return `${name} try ${current.try} ${ending}.`;
      if (!saved) return `${name} try ${current.try} stopped at a usage limit with no checkout to save. Start the backup from the try's base: team-run.mjs dispatch ${name} --base ${current.base} ...`;
      const kept = saved.resume === saved.head ? "nothing was uncommitted" : `its uncommitted work is saved as ${short(saved.resume)}`;
      return [
        `${name} try ${current.try} stopped at a usage limit. Last commit ${short(saved.head)}; ${kept}. ${current.ref} keeps it.`,
        `Read it before the backup: git diff ${current.scopeBase} ${saved.resume}`,
        `Then start the backup from it: team-run.mjs dispatch ${name} --base ${saved.resume} ...`,
      ].join("\n");
    });
  },

  stale(options, file) {
    const run = load(file);
    if (run.briefs.length === 0) return "No brief files are recorded. Start the run with --brief to track them.";
    const lines = [];
    for (const [name, part] of Object.entries(run.parts)) {
      const attempt = live(part);
      const changed = attempt ? changedBriefs(attempt) : [];
      if (changed.length > 0) lines.push(`${name} try ${attempt.try} (task ${attempt.task ?? "not recorded"}) started before changes to: ${changed.join(", ")}`);
    }
    return lines.length > 0 ? lines.join("\n") : "Every live worker started from the current brief.";
  },

  show(options, file) {
    let run = load(file);
    let retried = "";
    if (owes(run)) {
      retried = update(file, () => "Retried the task log lines still owed.");
      run = load(file);
    }
    const lines = [`run ${run.name} | ${run.project} | lead ${run.lead} | ${file}`];
    const waiting = [];
    for (const [name, part] of Object.entries(run.parts)) {
      const attempt = live(part);
      const last = part.attempts.at(-1);
      let status;
      if (part.accepted) status = `accepted at ${short(part.accepted)}, scope base ${short(last.scopeBase)}`;
      else if (attempt) {
        status = `running: try ${attempt.try}, ${attempt.model} ${attempt.effort}, task ${attempt.task ?? `not recorded (call delegate_task again with clientRequestId ${attempt.request})`}, base ${short(attempt.base)}, scope base ${short(attempt.scopeBase)}`;
        if (attempt.worktree) status += `, checkout ${attempt.worktree}`;
        if (attempt.checked) status += `, checked at ${short(attempt.checked.head)}`;
        if (changedBriefs(attempt).length > 0) status += ", STALE brief";
        waiting.push(attempt.task ?? `${name} (task not recorded)`);
      } else if (last) {
        status = `open: try ${last.try} ${last.result}`;
        if (last.resume && last.resume !== last.base) status += `, saved work ${short(last.resume)}, next base ${last.resume}`;
      } else status = "not dispatched";
      if (part.attempts.some(owesLog)) status += ", task log line owed";
      lines.push(`${name} [${part.type}] ${status}`);
    }
    if (Object.keys(run.parts).length === 0) lines.push("No parts yet.");
    if (waiting.length > 0) lines.push(`Live: ${waiting.join(", ")}. If this conversation already shows a task's wake, read it with task_status and go on to Check. Otherwise wait for its wake; in a new session, read each once with task_status.`);
    if (retried) lines.push(retried);
    return lines.join("\n");
  },
};

try {
  const [command, ...rest] = process.argv.slice(2);
  if (!(command in commands)) {
    console.log(HELP);
    if (command !== "--help") process.exitCode = 2;
  } else console.log(commands[command](parse(rest), runFile()));
} catch (error) {
  console.error(`${error instanceof Refusal ? "refused" : "error"}: ${error.message}`);
  process.exitCode = error instanceof Refusal ? 1 : 2;
}
