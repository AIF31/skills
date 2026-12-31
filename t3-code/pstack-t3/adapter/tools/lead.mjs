#!/usr/bin/env node
// The lead of a large job registers itself, checks plans, records approvals, and merges with this tool.
// Exit 0: done. Exit 1: refused, with the reason. Exit 2: it could not run.

import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GATES, allRecords, approvalsOf, checkPlan, leadsFolder, milestoneFiles, pause, planFolders, readJob, readMilestone, readRecord, removeRecord, researchProblem, updateJob, updateRecord, writeRecord } from "./lead-lib.mjs";

const TOOL = "lead.mjs";
const HOOK = "pstack-t3/tools/lead-hook.sh";
const FAMILY = { claude: "claude", codex: "gpt" };
const SESSION = { claude: "CLAUDE_CODE_SESSION_ID", codex: "CODEX_THREAD_ID" };
const JOINED_EVERY = 3;
const STALE_DAYS = 30;
const MERGE_LOCK = /^merge-(\d+)\.lock$/;

class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(message);
};
const refuseAll = (problems) => problems.length > 0 && refuse(problems.join("\n  "));
const blanks = (options, ...names) => names.filter((name) => options[name] !== undefined && !options[name].trim()).map((name) => `${name} is empty`);
const now = () => new Date().toISOString();
const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const short = (sha) => sha.slice(0, 9);
const folderAt = (path, what) => (statSync(path, { throwIfNoEntry: false })?.isDirectory() ? resolve(path) : refuse(`${what} ${path} is not a folder that exists`));
const contentsOf = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const log = (folder, text) => {
  const path = join(folder, "log.md");
  appendFileSync(path, `${/[^\n]$/.test(contentsOf(path)) ? "\n" : ""}- ${now().slice(0, 16)}Z ${oneLine(text)}\n`, { mode: 0o600 });
};
const tool = (name, args) => spawnSync(process.execPath, [fileURLToPath(new URL(name, import.meta.url)), ...args], { encoding: "utf8", maxBuffer: 1 << 28 });

// ---- This thread and its job ----

function threadId() {
  const id = process.env.T3CODE_THREAD_ID;
  if (!id) refuse("T3CODE_THREAD_ID is not set, so this is no T3 Code thread. Work from the text of the skill, without this tool");
  if (id.includes("/") || id.length > 200) refuse(`the thread id ${id.slice(0, 40)}... cannot be a file name: it has a "/" or more than 200 characters`);
  return id;
}

function myJob() {
  const record = readRecord(threadId());
  if (!record) throw new Error(`this thread leads no job. Run ${TOOL} start <job folder> first`);
  const job = readJob(record.jobFolder);
  if (!job) throw new Error(`${record.jobFolder} has no job.json. Run ${TOOL} stop, then ${TOOL} start`);
  return { folder: record.jobFolder, job };
}

// Codex hooks do not get the thread id, so this file tells them that some Codex lead is at work.
function syncCodexMarker() {
  const marker = join(leadsFolder(), "codex.active");
  const active = () => allRecords().some((record) => record.lead === "codex");
  if (!active()) rmSync(marker, { force: true });
  if (active()) writeFileSync(marker, "", { mode: 0o600 });
}

function milestoneNumber(value) {
  return /^\d\d$/.test(value ?? "") ? value : refuse(`give the milestone as two digits, such as 03, not "${value ?? ""}"`);
}

function countOf(value, option) {
  return /^\d+$/.test(value) ? Number(value) : refuse(`${option} is a whole number, not "${value}"`);
}

function modelOf(value) {
  const [, provider, model] = /^([^/\s]+)\/(\S+)$/.exec(value) ?? refuse(`--model is <provider>/<model>, not "${value}"`);
  return { provider, model };
}

// ---- Git, in the checkout that holds the working branch ----

function gitOf(job) {
  if (!job.workingBranch) refuse(`the job has no working branch yet. Run ${TOOL} branch --name <branch> --checkout <dir> --check "<command>"`);
  if (!existsSync(job.checkout)) throw new Error(`the checkout ${job.checkout} is gone. Run ${TOOL} branch again with the new one`);
  return gitAt(job.checkout);
}

function gitAt(dir) {
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
  const works = (...args) => spawnSync("git", ["-C", dir, ...args], { stdio: "ignore" }).status === 0;
  return Object.assign(git, {
    works,
    commit: (ref) => (works("rev-parse", "-q", "--verify", "--end-of-options", `${ref}^{commit}`) ? git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`) : refuse(`there is no commit ${ref} in ${dir}`)),
    branch: () => (works("symbolic-ref", "-q", "HEAD") ? git("symbolic-ref", "--short", "HEAD") : "a detached commit"),
    isAncestor: (older, newer) => works("merge-base", "--is-ancestor", older, newer),
    lines: (...args) => git(...args).split("\n").filter(Boolean),
  });
}

// Merges the lead's branch got itself, each as [merge, parent on the branch, merged heads...]. A merge inside a session's branch is not one.
const mergesOnBranch = (git, job) => git.lines("rev-list", "--first-parent", "--merges", "--parents", `${job.baseCommit}..refs/heads/${job.workingBranch}`).map((line) => line.split(" "));

// Where a milestone's work starts, and the merge that already brought it in, if any.
function placeOf(git, job, milestone, head) {
  const earlier = (base, merge) => {
    const other = job.merges.find((entry) => entry.merge === merge && entry.milestone !== milestone);
    return other ? refuse(`${short(head)} is already recorded as milestone ${other.milestone}. Give the head of ${milestone}'s own work`) : { base, merge };
  };
  const tip = git.commit(`refs/heads/${job.workingBranch}`);
  if (!git.isAncestor(head, tip)) return { base: git("merge-base", tip, head) };
  const merged = mergesOnBranch(git, job).find(([, , ...heads]) => heads.includes(head));
  if (merged) return earlier(git("merge-base", merged[1], head), merged[0]);
  if (job.milestones[milestone]?.selfBuilt) return earlier(job.baseCommit, head);
  return refuse(`${short(head)} is already on ${job.workingBranch} without a merge of its own. If you built ${milestone} yourself, run ${TOOL} launched ${milestone} --self-built first`);
}

function scopeOf(git, job, milestone, head, worktree) {
  const approval = approvalsOf(job).get(milestone) ?? refuse(`milestone ${milestone} has no approval, so nobody agreed on the folders it owns`);
  const { base, merge } = placeOf(git, job, milestone, head);
  if (git.isAncestor(head, base)) refuse(`there is no work between ${short(base)} and ${short(head)}. If ${milestone} was on the branch before you ran ${TOOL} branch, run that again with --base <the commit before it>`);
  const rules = approval.owns.length > 0 ? approval.owns.flatMap((glob) => ["--allow", glob]) : ["--read-only"];
  const merges = git.lines("rev-list", "--merges", `${base}..${head}`).length > 0;
  const result = tool("scope-check.mjs", ["--repo", job.checkout, "--base", base, "--head", head, ...rules, ...(merges ? ["--end-state"] : []), ...(worktree ? ["--worktree", worktree] : [])]);
  if (result.status !== 0 && result.status !== 1) throw new Error(`the scope check could not run: ${oneLine(result.stderr)}`);
  return { base, merge, report: result.stdout.trim(), outside: Number(/^OUTSIDE: (\d+)/.exec(result.stdout)?.[1] ?? 0) };
}

const commitsWithoutReview = (git, job) => git.lines("log", "--first-parent", "--format=%h %s", `${job.joined?.commit ?? job.baseCommit}..refs/heads/${job.workingBranch}`);

// What still has to be done before the job can close.
function leftToDo(job) {
  const left = [];
  if (job.workingBranch) {
    const git = gitOf(job);
    const recorded = new Set(job.merges.map(({ merge }) => merge));
    for (const [merge] of mergesOnBranch(git, job)) if (!recorded.has(merge)) left.push(`merge with no record: ${git("log", "-1", "--format=%h %s", merge)}. Run ${TOOL} merge for that milestone; it keeps the merge and records it`);
    const commits = commitsWithoutReview(git, job);
    if (commits.length > 0) left.push(`${commits.length} commits since the last joined review:\n${commits.slice(0, 20).map((line) => `      ${line}`).join("\n")}`);
  }
  const merged = new Set(job.merges.map(({ milestone }) => milestone));
  for (const milestone of Object.keys(job.milestones).sort()) if (!merged.has(milestone)) left.push(`milestone ${milestone} was launched and is not merged`);
  for (const milestone of [...merged].sort()) {
    const path = approvalsOf(job).get(milestone)?.path;
    if (path && existsSync(path) && !readMilestone(path).hasResult) left.push(`milestone ${milestone} has no Result yet: ${path}`);
  }
  return left;
}

// ---- Approval ----

const hasLine = (word, text) => new RegExp(`^\\W*${word}\\W*$`, "m").test(text);

function checkerProblem(path, lead) {
  const lines = {};
  const says = (text) => /[\p{L}\p{N}]/u.test(text.replace(/<[^<>]*>/g, ""));
  const [header, reply] = /^((?:\s*(?:Task|Model|Family|Fallback):.*(?:\r?\n|$))*)([\s\S]*)$/.exec(contentsOf(path)).slice(1);
  for (const [, label, value] of header.matchAll(/^\s*(\w+):(.*)$/gm)) if (says(value)) lines[label] = value.trim();
  const name = basename(path);
  if (!existsSync(path)) return `${name} is missing: have a fresh delegate of another family check plan.md, and save its reply word for word`;
  const missing = ["Task", "Model", "Family"].filter((label) => !lines[label]);
  if (missing.length > 0) return `${name} must start with the lines Task:, Model:, Family:. Missing: ${missing.join(", ")}`;
  if (!says(reply)) return `${name} has no reply under its header lines. Save the checker's reply there, word for word`;
  const word = /[a-z]+/.exec(lines.Family.toLowerCase())?.[0];
  if ((FAMILY[word] ?? word) === FAMILY[lead] && !lines.Fallback) return `${name} is from your own family. Use another one, or add a line "Fallback: <reason>" when no other can run`;
  return undefined;
}

function discussionProblems(discussion, job, without) {
  const { dir, light } = discussion;
  const seats = discussion.seats.filter((seat) => !without.has(seat));
  const problems = [];
  const comments = Object.fromEntries(seats.map((seat) => [seat, contentsOf(join(dir, `round-1-comments-${seat}.md`))]));
  for (const seat of seats) {
    const { missing } = checkPlan(join(dir, `plan-${seat}.md`), job);
    if (missing.length > 0) problems.push(`plan-${seat}.md: ${missing.join("; ")}`);
    if (!comments[seat].trim()) problems.push(`round-1-comments-${seat}.md is missing or empty`);
    const open = seats.some((other) => other !== seat && !hasLine("SATISFIED", comments[other]));
    if (!light && open && !contentsOf(join(dir, `round-1-replies-${seat}.md`)).trim()) problems.push(`round-1-replies-${seat}.md is missing, and another seat is not SATISFIED`);
  }
  if (!light) {
    const first = join(dir, "check-1.md");
    problems.push(checkerProblem(first, job.lead));
    if (existsSync(first) && !hasLine("FAITHFUL", contentsOf(first))) problems.push(checkerProblem(join(dir, "check-2.md"), job.lead));
  }
  problems.push(researchProblem(dir));
  return problems.filter(Boolean);
}

function approve(options) {
  const { folder, job } = myJob();
  const words = options["--words"].trim() || refuse("--words is empty. Give the user's own words");
  const wanted = (options["--milestone"] ?? []).map(([value]) => milestoneNumber(value));
  const external = options["--external"]?.trim();
  if (external === "") refuse("--external needs to say where the user approved this plan");
  const dir = options["--discussion"] ? folderAt(options["--discussion"], "the discussion folder") : external ? folder : undefined;
  const without = new Map((options["--without"] ?? []).map(([seat, why]) => [seat, why.trim()]));
  const problems = [];
  let discussion = job.discussions.find((entry) => entry.dir === dir);
  let files;

  if (dir) {
    if (!external) {
      if (!discussion) refuse(`${dir} is not a registered discussion. Run ${TOOL} discuss ${dir} --seats <a,b> first`);
      for (const [seat, why] of without) {
        if (!discussion.seats.includes(seat)) problems.push(`--without ${seat}: the discussion has no such seat, only ${discussion.seats.join(", ")}`);
        if (seat === job.leadSeat) problems.push(`--without ${seat}: that seat is yours. Write its plan and comments`);
        if (!why) problems.push(`--without ${seat} needs the reason`);
      }
      if (discussion.seats.every((seat) => without.has(seat))) problems.push("--without covers every seat, so no plan was written");
      problems.push(...discussionProblems(discussion, job, without));
    }
    problems.push(...checkPlan(join(dir, "plan.md"), job).missing.map((text) => `plan.md: ${text}`));
    files = milestoneFiles(dir).map(readMilestone);
    if (files.length === 0) problems.push(`${dir}/milestones holds no milestone file`);
    const numbers = files.map(({ milestone }) => milestone).filter(Boolean);
    for (const twice of new Set(numbers.filter((value, i) => numbers.indexOf(value) !== i))) problems.push(`two files are milestone ${twice}`);
    for (const milestone of wanted) if (!numbers.includes(milestone)) problems.push(`${dir}/milestones has no milestone ${milestone}`);
    if (wanted.length > 0) files = files.filter(({ milestone }) => wanted.includes(milestone));
  } else {
    if (wanted.length === 0) refuse("give --discussion <dir> for a discussed plan, --milestone <NN> for a correction to an approved one, or --external \"<where>\" for a plan approved elsewhere");
    files = wanted.map((milestone) => {
      const before = approvalsOf(job).get(milestone) ?? refuse(`milestone ${milestone} was never approved. Use --discussion <its folder> --milestone ${milestone}`);
      if (!existsSync(before.path)) refuse(`${before.path} is gone. Put the milestone file back first`);
      const file = readMilestone(before.path);
      problems.push(...file.missing.map((text) => `${basename(file.path)}: ${text}`));
      if (file.milestone !== milestone) problems.push(`${file.path} now calls itself milestone ${file.milestone ?? "?"}`);
      return { ...file, discussion: before.discussion };
    });
  }
  for (const { milestone, path, risky, discussion: from = dir } of files) {
    const before = approvalsOf(job).get(milestone);
    if (before && dirname(before.path) !== dirname(path)) problems.push(`milestone ${milestone} is already approved from ${before.path}. Give the new one a free number`);
    const source = job.discussions.find((entry) => entry.dir === from);
    if (risky && !external && source?.light) problems.push(`milestone ${milestone} is risky, and a light discussion does not cover that. ${source.approvedAt ? "Discuss it in full in a new folder, under a free number" : `Run ${TOOL} discuss ${from} --seats <a,b> without --light, then finish its replies and checker`}`);
  }
  refuseAll(problems);

  updateJob(folder, (current) => {
    for (const { milestone, path, sha256, owns, risky, discussion: from = dir } of files) {
      current.approvals.push({ milestone, path, sha256, owns, risky, discussion: from, words, ...(external && { external }), ...(without.size > 0 && { without: Object.fromEntries(without) }), at: now() });
    }
    discussion = current.discussions.find((entry) => entry.dir === dir);
    if (discussion) discussion.approvedAt = now();
  });
  console.log(`approved: ${files.map(({ milestone }) => milestone).join(", ")}. ${job.workingBranch ? "They can be launched" : `Next: make the working branch and run ${TOOL} branch`}`);
}

// ---- The merge gate ----

function isRunning(pid) {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

// One merge at a time in a job, for as long as its check takes. Each run puts down a file named after its own process, then looks for others.
// So of two runs at least one sees the other, and a file left by a dead process can be removed by anyone: no live run ever owns it.
// Runs that start together may all step back; they try again after a random pause.
function withMergeLock(folder, work) {
  const mine = join(folder, `merge-${process.pid}.lock`);
  const others = () => readdirSync(folder).map((name) => MERGE_LOCK.exec(name)?.[1]).filter((pid) => pid && Number(pid) !== process.pid);
  try {
    for (const end = Date.now() + 200; ; ) {
      writeFileSync(mine, "", { mode: 0o600 });
      const running = others().find((pid) => isRunning(Number(pid)) || rmSync(join(folder, `merge-${pid}.lock`), { force: true }));
      if (!running) return work();
      rmSync(mine, { force: true });
      if (Date.now() >= end) refuse(`another merge of this job is running (process ${running}). Wait until it ends, then run this again. If that process is no ${TOOL}, delete ${join(folder, `merge-${running}.lock`)} first`);
      pause(5 + Math.random() * 40);
    }
  } finally {
    rmSync(mine, { force: true });
  }
}

function runCheck(job) {
  const dir = mkdtempSync(join(tmpdir(), "pstack-lead-"));
  const path = join(dir, "output");
  const output = openSync(path, "w", 0o600);
  try {
    const { status } = spawnSync(job.check, { cwd: job.checkout, shell: true, stdio: ["ignore", output, output] });
    return { passed: status === 0, tail: readFileSync(path, "utf8").trimEnd().split("\n").slice(-40).join("\n") };
  } finally {
    closeSync(output);
    rmSync(dir, { recursive: true, force: true });
  }
}

function mergeHead(git, job, milestone, name, head) {
  const before = git.commit("HEAD");
  const result = spawnSync("git", ["-C", job.checkout, "merge", "--no-ff", "--no-edit", "-m", `Merge ${milestone} ${name}`, head], { encoding: "utf8" });
  if (result.status === 0) return { before, merge: git.commit("HEAD") };
  const conflicts = git.lines("diff", "--name-only", "--diff-filter=U");
  if (git.works("rev-parse", "-q", "--verify", "MERGE_HEAD")) git("merge", "--abort");
  const why = conflicts.length > 0 ? `conflicts in ${conflicts.join(", ")}. Tell the session to merge ${job.workingBranch} into its branch, then gate its new commit` : oneLine(`${result.stdout} ${result.stderr}`);
  return refuse(`the merge failed and was taken back, ${job.workingBranch} is at ${short(git.commit("HEAD"))}: ${why}`);
}

function undoMerge(git, job, before, merge) {
  if (!before) return "Nothing was undone, because this run did not make that commit. Fix it forward";
  if (git.commit("HEAD") !== merge || git.branch() !== job.workingBranch) return `The merge ${short(merge)} was NOT undone, because the checkout has moved on since. Look at it now`;
  git("reset", "-q", "--hard", before);
  return `The merge was undone: ${job.workingBranch} is back at ${short(before)}. Send the work back`;
}

function logTask(job, milestone, options, launch, outside, rounds, issues) {
  const entry = {
    partId: launch.partId,
    project: job.projectName,
    provider: launch.provider,
    model: launch.model,
    effort: launch.effort,
    lead: job.lead,
    type: "code",
    result: "accepted",
    firstTry: rounds === 0 && issues === 0,
    tries: rounds + 1,
    takeover: false,
    reviewIssues: issues,
    outsideEdits: outside,
    minutes: options["--minutes"] !== undefined ? Number(options["--minutes"]) : launch.launchedAt ? Math.max(0, Math.round((Date.now() - Date.parse(launch.launchedAt)) / 60000)) : 0,
    ...(outside > 0 && { reason: oneLine(options["--accept-outside"]).slice(0, 160) }),
  };
  const result = tool("task-log.mjs", ["add", JSON.stringify(entry)]);
  if (result.status !== 0) console.log(`The merge stands, but the task log refused its entry for ${milestone}: ${oneLine(result.stderr)}`);
}

// Runs under the merge lock, so job.json and Git stay as they are read here.
function merge(options, [value]) {
  const { folder, job } = myJob();
  const milestone = milestoneNumber(value);
  const git = gitOf(job);
  const head = git.commit(options["--head"]);
  const known = job.merges.find((entry) => entry.milestone === milestone && entry.head === head);
  if (known && git.isAncestor(known.merge, `refs/heads/${job.workingBranch}`)) return console.log(`already merged: ${milestone} at ${short(known.merge)}`);

  const demo = oneLine(options["--demo"]);
  const rounds = countOf(options["--rounds"], "--rounds");
  const issues = countOf(options["--issues"], "--issues");
  const minutes = options["--minutes"];
  const approval = approvalsOf(job).get(milestone);
  const launch = { ...job.milestones[milestone], ...(options["--model"] && modelOf(options["--model"])), ...(options["--effort"] && { effort: options["--effort"] }) };
  const problems = blanks(options, "--review", "--reviewer", "--effort");
  if (demo.length < 15) problems.push("--demo must say what you did and what you saw, in 15 characters or more");
  if (minutes !== undefined && !/^\d+(\.\d+)?$/.test(minutes)) problems.push(`--minutes is a number, not "${minutes}"`);
  if (git.branch() !== job.workingBranch) problems.push(`${job.checkout} is on ${git.branch()}, not on ${job.workingBranch}`);
  if (git.works("rev-parse", "-q", "--verify", "MERGE_HEAD")) problems.push(`${job.checkout} is in the middle of another merge. Finish or abort that first`);
  else if (git("status", "--porcelain")) problems.push(`${job.checkout} has uncommitted or untracked files. Commit or move them first`);
  if (!approval) problems.push(`milestone ${milestone} has no approval`);
  else if (!existsSync(approval.path)) problems.push(`${approval.path} is gone`);
  else if (readMilestone(approval.path).sha256 !== approval.sha256) problems.push(`milestone ${milestone} changed after its approval. Show it to the user, then run ${TOOL} approve --milestone ${milestone} --words "<their words>"`);
  if (!launch.selfBuilt && !(launch.model && launch.effort)) problems.push(`no launch record says which model built ${milestone}. Add --model <provider>/<model> --effort <effort>`);
  refuseAll(problems);

  const { base, merge: earlier, report, outside } = scopeOf(git, job, milestone, head, options["--worktree"]);
  const accepted = options["--accept-outside"]?.trim();
  if (outside > 0 && !accepted) refuse(`${report}\nSend this back, or accept it with --accept-outside "<reason>"`);

  const reviewed = git.commit(options["--reviewed"]);
  const unreviewed = options["--unreviewed"]?.trim();
  if (git.isAncestor(reviewed, base)) refuse(`--reviewed ${short(reviewed)} is the base or older, so nothing of this work was reviewed`);
  if (reviewed !== head && !git.isAncestor(reviewed, head)) refuse(`--reviewed ${short(reviewed)} is not part of ${short(head)}. Review ${short(head)}`);
  if (reviewed !== head && !unreviewed) refuse(`${short(head)} has commits after the reviewed ${short(reviewed)}. Get them reviewed, or for a small fix say what changed with --unreviewed "<what>"`);

  const { name } = readMilestone(approval.path);
  const made = earlier ? { merge: earlier } : mergeHead(git, job, milestone, name, head);
  const check = runCheck(job);
  if (!check.passed) refuse(`the project's checks fail after the merge: ${job.check}\n${check.tail}\n${undoMerge(git, job, made.before, made.merge)}`);

  const sameFamily = Boolean(options["--same-family"]);
  const after = updateJob(folder, (current) => {
    launch.partId ??= randomUUID();
    current.milestones[milestone] = { ...current.milestones[milestone], ...launch };
    current.reviews.push({ milestone, commit: reviewed, task: options["--review"], model: options["--reviewer"], sameFamily, issues, at: now() });
    current.merges.push({ milestone, head, merge: made.merge, reviewed, demo, ...(unreviewed && { unreviewed }), ...(outside > 0 && { acceptedOutside: accepted }), at: now() });
  });
  log(folder, `merged ${milestone} ${name} at ${short(made.merge)}, reviewed by ${options["--reviewer"]}${sameFamily ? " (same-family)" : ""} at ${short(reviewed)}. Demo: ${demo}${unreviewed ? `. After the review: ${unreviewed}` : ""}${outside > 0 ? `. ${outside} outside files accepted: ${accepted}` : ""}`);
  if (!launch.selfBuilt) logTask(job, milestone, options, launch, outside, rounds, issues);

  const waiting = after.merges.filter((entry) => !after.joined || !git.isAncestor(entry.merge, after.joined.commit)).length;
  console.log(`merged ${milestone} ${name} at ${short(made.merge)}, and the checks pass. Left for you: ## Result in ${approval.path}, and its row in state.md${waiting >= JOINED_EVERY ? `. Joined review due: ${waiting} merges since the last` : ""}`);
}

// ---- Status ----

function hooksState(job) {
  const path = job.lead === "codex" ? join(process.env.CODEX_HOME || join(homedir(), ".codex"), "hooks.json") : join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json");
  if (!contentsOf(path).includes(HOOK)) return `not installed in ${path}. Follow the skill's text, and run ${TOOL} launched after each launch`;
  const off = join(leadsFolder(), "OFF");
  return existsSync(off) ? `installed in ${path}, but switched off by ${off}` : `installed in ${path}`;
}

function status() {
  const { folder, job } = myJob();
  const print = (title, lines) => console.log([`${title}:${lines.length === 0 ? " none" : ""}`, ...lines.map((line) => `  - ${line}`)].join("\n"));
  console.log(`Job: ${folder}\nProject: ${job.project}. Lead: ${job.lead}, seat ${job.leadSeat}`);
  console.log(job.workingBranch ? `Working branch: ${job.workingBranch} in ${job.checkout}, from ${short(job.baseCommit)}. Check: ${job.check}` : "Working branch: none yet");
  print("Open discussions", job.discussions.filter((entry) => !entry.approvedAt).map((entry) => `${entry.dir}, seats ${entry.seats.join(", ")}${entry.light ? `, light: ${entry.light}` : ""}`));

  const approvals = approvalsOf(job);
  const files = planFolders(folder, job).flatMap(milestoneFiles).map(readMilestone);
  const rows = new Map(files.filter(({ path }) => ![...approvals.values()].some((entry) => entry.path === path)).map((file) => [file.path, `${file.milestone ?? "?"}: not approved, ${file.path}`]));
  for (const [milestone, approval] of approvals) {
    const file = files.find(({ path }) => path === approval.path);
    const launch = job.milestones[milestone];
    const done = job.merges.findLast((entry) => entry.milestone === milestone);
    rows.set(approval.path, [
      `${milestone}: ${!file ? `approved, but ${approval.path} is gone` : file.sha256 === approval.sha256 ? "approved" : "CHANGED since its approval"}`,
      approval.external && `outside a discussion (${approval.external})`,
      approval.risky && "risky",
      launch && (launch.selfBuilt ? "built by the lead" : `launched${launch.model ? ` on ${launch.model} ${launch.effort ?? ""}`.trimEnd() : ""}`),
      done && `merged at ${short(done.merge)}`,
    ].filter(Boolean).join(", "));
  }
  print("Milestones", [...rows.values()].sort());
  print("Left to do before stop", leftToDo(job));
  print("Uses of allow", contentsOf(join(folder, "log.md")).split("\n").filter((line) => / allow \w+: /.test(line)).map((line) => line.replace(/^- /, "")));
  console.log(`Hooks: ${hooksState(job)}`);
  console.log(`Last hook error: ${contentsOf(join(leadsFolder(), "errors.log")).trim().split("\n").at(-1) || "none"}`);
}

// ---- Commands ----

// needs and may: option to its values. "" is a flag, and "..." at the end means it can be repeated.
const COMMANDS = {
  start: {
    args: "<job folder>",
    needs: { "--project": "<dir>", "--seat": "<name|none>", "--lead": "<claude|codex>" },
    may: { "--name": "<project name>", "--take-over": "" },
    about: "Registers this thread as the lead, right after you read the skill. --take-over: a job continued in a new thread, or in a new Codex session of this one; it keeps job.json",
    run(options, [path]) {
      const id = threadId();
      const folder = folderAt(path, "the job folder");
      const project = folderAt(options["--project"], "the project");
      const [lead, seat] = [options["--lead"], options["--seat"]];
      if (!SESSION[lead]) refuse(`--lead is claude or codex, not "${lead}"`);
      if (!/^[\w.-]+$/.test(seat)) refuse(`--seat is one word, as in plan-<seat>.md, or none, not "${seat}"`);
      const projectName = options["--name"] ?? (basename(project).replace(/[^\p{L}\p{N}_./@ -]/gu, "-").slice(0, 80) || "project");
      if (!/^[\p{L}\p{N}_./@ -]{1,80}$/u.test(projectName)) refuse("--name is at most 80 letters, digits, spaces, and _ . / @ -");
      const mine = readRecord(id);
      const others = allRecords().filter((record) => record.jobFolder === folder && record.threadId !== id);
      if (mine && mine.jobFolder !== folder) refuse(`this thread already leads ${mine.jobFolder}. Run ${TOOL} stop there first`);
      if (others.length > 0 && !options["--take-over"]) refuse(`thread ${others[0].threadId} already leads ${folder}. If the user moved the job to this thread, add --take-over`);
      if (mine && !options["--take-over"]) return console.log(`already the lead of ${folder}: nothing changed`);

      updateJob(folder, (job) => {
        if (!job) return { version: 1, lead, project, projectName, leadSeat: seat, workingBranch: null, checkout: null, baseCommit: null, check: null, discussions: [], approvals: [], milestones: {}, reviews: [], merges: [], joined: null };
        if (job.project !== project) refuse(`job.json in ${folder} is for the project ${job.project}, not ${project}`);
        Object.assign(job, { lead, leadSeat: seat }, options["--name"] && { projectName });
      });
      const session = process.env[SESSION[lead]];
      const sessions = session ? { [session]: { owesSkill: false, owesState: false, reads: 0, warned: [] } } : {};
      if (!writeRecord({ version: 1, threadId: id, jobFolder: folder, project, lead, sessions, allow: {} })) throw new Error("the registry is in use. Try again");
      for (const other of others) removeRecord(other.threadId);
      syncCodexMarker();
      console.log(`you are the lead of ${folder}${others.length > 0 ? `, taken over from ${others.map((record) => record.threadId).join(", ")}` : ""}.${session ? "" : ` ${SESSION[lead]} is not set, so the hook cannot know this session yet.`} Next: ${TOOL} discuss <dir> --seats <a,b>, or ${TOOL} status`);
    },
  },
  discuss: {
    args: "<dir>",
    needs: { "--seats": "<a,b>" },
    may: { "--light": '"<why>"' },
    about: "Registers a planning discussion. The first is usually the job folder; each later one has a folder of its own. --light: a follow-up without a risky part, with no replies and no checker",
    run(options, [path]) {
      const { folder, job } = myJob();
      const dir = folderAt(path, "the discussion folder");
      const seats = [...new Set(options["--seats"].split(",").map((seat) => seat.trim()).filter(Boolean))];
      const light = options["--light"]?.trim();
      if (seats.length === 0 || !seats.every((seat) => /^[\w.-]+$/.test(seat))) refuse("--seats is a list such as claude,sol, with the names used in plan-<seat>.md");
      if (job.leadSeat !== "none" && !seats.includes(job.leadSeat)) refuse(`your own seat ${job.leadSeat} is not in --seats`);
      if (light === "") refuse("--light needs the reason");
      const known = job.discussions.find((entry) => entry.dir === dir);
      if (known?.approvedAt) refuse(`${dir} was approved on ${known.approvedAt.slice(0, 10)}. Make a new folder for a new discussion`);
      updateJob(folder, (current) => {
        const entry = { dir, seats, light: light ?? null, openedAt: known?.openedAt ?? now(), approvedAt: null };
        current.discussions = [...current.discussions.filter((other) => other.dir !== dir), entry];
      });
      console.log(`${light ? "light " : ""}discussion registered: ${dir}, seats ${seats.join(", ")}. Next: research, then your own full plan, then the other seats`);
    },
  },
  check: {
    args: "<plan file>...",
    needs: {},
    may: { "--project": "<dir>", "--own": "<seat>" },
    about: "Checks the form of plans and milestone files, opens their path:line references, and prints a table to compare the seats. Your plan and plan.md are held to the full form, another seat's plan to a loose one",
    run(options, files) {
      const record = process.env.T3CODE_THREAD_ID ? readRecord(process.env.T3CODE_THREAD_ID) : null;
      const job = record && readJob(record.jobFolder);
      const project = options["--project"] ? folderAt(options["--project"], "the project") : (job?.project ?? refuse("give --project <dir>"));
      const leadSeat = options["--own"] ?? job?.leadSeat;
      const reports = files.map((file) => checkPlan(resolve(file), { project, checkout: job?.checkout, leadSeat }));
      reports.forEach((report, i) => {
        console.log(report.missing.length === 0 ? `OK: ${files[i]}` : `NOT COMPLETE: ${files[i]}\n${report.missing.map((text) => `  - ${text}`).join("\n")}`);
        if (report.unresolved.length > 0) console.log(`  warning, these references do not open: ${report.unresolved.join(", ")}`);
      });
      if (leadSeat === undefined && reports.some(({ loose }) => loose)) console.log("No --own seat is known, so every plan-<seat>.md was held to the loose form only.");
      console.log("\n| Plan | Bytes | Parts | Parts with a check | References that open | References that do not |\n| --- | --- | --- | --- | --- | --- |");
      for (const { name, bytes, parts, partsWithCheck, resolved, unresolved } of reports) console.log(`| ${name} | ${bytes} | ${parts} | ${partsWithCheck} | ${resolved} | ${unresolved.length} |`);
      if (reports.some(({ missing }) => missing.length > 0)) {
        console.log('\nFull form: "### Part <id>: <name>" or "### NN <name>", then lines that start with Goal:, Files:, Needs:, Detail:, Check:, Risk:. After a label only nothing, ", words" or " (words)" before the colon, and a space after it. Milestone form: the template in briefs.md.');
        process.exitCode = 1;
      }
    },
  },
  approve: {
    args: "",
    needs: { "--words": '"<the user\'s words>"' },
    may: { "--discussion": "<dir>", "--milestone": "<NN>...", "--external": '"<where it was approved>"', "--without": '<seat> "<why>"...' },
    about: "Records the user's yes, after checking that the discussion is complete. --milestone alone: a correction to an approved milestone. --without: a seat that was unavailable. --external: a plan the user approved elsewhere, in the job folder unless --discussion says otherwise",
    run: approve,
  },
  branch: {
    args: "",
    needs: { "--name": "<branch>", "--checkout": "<dir>", "--check": '"<command>"' },
    may: { "--base": "<sha>" },
    about: "Records the working branch, its checkout, and the project's one check command, which runs in the top folder of that checkout. --base: when work is on the branch already",
    run(options) {
      const { folder, job } = myJob();
      const git = gitAt(folderAt(options["--checkout"], "the checkout"));
      const checkout = git("rev-parse", "--show-toplevel");
      const name = options["--name"];
      if (!options["--check"].trim()) refuse("--check is empty");
      if (git.branch() !== name) refuse(`${checkout} is on ${git.branch()}, not on ${name}`);
      const base = options["--base"] ? git.commit(options["--base"]) : job.workingBranch === name ? job.baseCommit : git.commit("HEAD");
      if (!git.isAncestor(base, "HEAD")) refuse(`--base ${short(base)} is not on ${name}`);
      updateJob(folder, (current) => void Object.assign(current, { workingBranch: name, checkout, check: options["--check"], baseCommit: base }));
      console.log(`working branch ${name} in ${checkout}, from ${short(base)}. Every merge runs: ${options["--check"]}`);
    },
  },
  launched: {
    args: "<NN>",
    needs: {},
    may: { "--thread": "<id>", "--model": "<provider/model>", "--effort": "<effort>", "--self-built": "" },
    about: "Records a launched milestone. The hook does it for you; without hooks, run it after each launch. --self-built: a milestone you build yourself, usually 00",
    run(options, [value]) {
      const { folder, job } = myJob();
      const milestone = milestoneNumber(value);
      refuseAll(blanks(options, "--thread", "--effort"));
      if (!approvalsOf(job).has(milestone)) refuse(`milestone ${milestone} has no approval`);
      const launch = { ...(options["--model"] && modelOf(options["--model"])), ...(options["--effort"] && { effort: options["--effort"] }), ...(options["--thread"] && { threadId: options["--thread"] }) };
      updateJob(folder, (current) => {
        current.milestones[milestone] = { partId: randomUUID(), launchedAt: now(), ...current.milestones[milestone], ...launch, selfBuilt: Boolean(options["--self-built"]) };
      });
      console.log(`${milestone} recorded as ${options["--self-built"] ? "built by you" : "launched"}`);
    },
  },
  scope: {
    args: "<NN>",
    needs: { "--head": "<sha>" },
    may: { "--worktree": "<dir>" },
    about: "Lists files the milestone changed outside its Owns. The first item of the gate, before you spend a review. --worktree: also what the session left uncommitted",
    run(options, [value]) {
      const { job } = myJob();
      const git = gitOf(job);
      const { report, outside } = scopeOf(git, job, milestoneNumber(value), git.commit(options["--head"]), options["--worktree"]);
      console.log(report);
      if (outside > 0) process.exitCode = 1;
    },
  },
  merge: {
    args: "<NN>",
    needs: { "--head": "<sha>", "--review": "<task id>", "--reviewer": "<model>", "--reviewed": "<sha>", "--issues": "<n>", "--rounds": "<n>", "--demo": '"<what you did and saw>"' },
    may: { "--worktree": "<dir>", "--same-family": "", "--accept-outside": '"<reason>"', "--unreviewed": '"<what changed after the review>"', "--minutes": "<n>", "--model": "<provider/model>", "--effort": "<effort>" },
    about: "The whole merge gate: scope check, review, merge, the project's checks, undo when they fail, records, log.md, task log. --rounds: how often the work went back. Run it again if it was cut off: it never merges or records twice",
    run: (...given) => withMergeLock(myJob().folder, () => merge(...given)),
  },
  joined: {
    args: "",
    needs: { "--head": "<sha>", "--task": "<id>", "--reviewer": "<model>" },
    may: {},
    about: "Records a joined review of the working branch up to that commit",
    run(options) {
      const { folder, job } = myJob();
      refuseAll(blanks(options, "--task", "--reviewer"));
      const git = gitOf(job);
      const commit = git.commit(options["--head"]);
      if (!git.isAncestor(commit, `refs/heads/${job.workingBranch}`)) refuse(`${short(commit)} is not on ${job.workingBranch}`);
      const after = updateJob(folder, (current) => void (current.joined = { commit, task: options["--task"], model: options["--reviewer"], at: now() }));
      console.log(`joined review recorded up to ${short(commit)}. Commits after it: ${commitsWithoutReview(git, after).length}`);
    },
  },
  allow: {
    args: `<${GATES.join("|")}>`,
    needs: { "--reason": '"<why>"' },
    may: {},
    about: "Lets the next call through one gate of the hook, once, when it misread you. Leaves a line in log.md",
    run(options, [gate]) {
      const { folder } = myJob();
      if (!GATES.includes(gate)) refuse(`there is no gate "${gate}", only ${GATES.join(", ")}`);
      const reason = oneLine(options["--reason"]) || refuse("--reason is empty");
      log(folder, `allow ${gate}: ${reason}`);
      if (!updateRecord(threadId(), (record) => void (record.allow = { ...record.allow, [gate]: { reason, at: now() } }))) throw new Error("the registry is in use. Try again");
      console.log(`the next call through the ${gate} gate passes, once`);
    },
  },
  status: {
    args: "",
    needs: {},
    may: {},
    about: "Discussions, milestones, merges with no record, commits with no joined review, uses of allow, and whether the hooks are on",
    run: status,
  },
  stop: {
    args: "",
    needs: {},
    may: { "--force": '"<reason>"', "--all-stale": "" },
    about: `Ends your registration when nothing is left to do. The plan folder and job.json stay. --force: end it anyway, with a line in log.md. --all-stale: instead, remove every thread's record older than ${STALE_DAYS} days`,
    run(options) {
      if (options["--all-stale"]) {
        const names = existsSync(leadsFolder()) ? readdirSync(leadsFolder()).filter((name) => name.endsWith(".json")) : [];
        const old = names.filter((name) => Date.now() - statSync(join(leadsFolder(), name)).mtimeMs > STALE_DAYS * 86400000);
        for (const name of old) removeRecord(name.slice(0, -5));
        syncCodexMarker();
        return console.log(`removed ${old.length} records older than ${STALE_DAYS} days`);
      }
      const record = readRecord(threadId());
      if (!record) return console.log("this thread leads no job: nothing to stop");
      const reason = options["--force"]?.trim();
      if (reason === "") refuse("--force needs the reason");
      if (reason && existsSync(record.jobFolder)) log(record.jobFolder, `stopped with --force: ${reason}`);
      const job = reason ? undefined : readJob(record.jobFolder);
      if (job) refuseAll(leftToDo(job).map((text, i) => (i === 0 ? `not finished:\n  ${text}` : text)));
      removeRecord(record.threadId);
      syncCodexMarker();
      console.log(`you no longer lead ${record.jobFolder}. ${job === null ? "Its job.json was already gone, so nothing was checked" : "The folder and its job.json stay"}`);
    },
  },
};

const usageOf = (name) => {
  const { args, needs, may } = COMMANDS[name];
  const show = ([option, value]) => (value ? `${option} ${value}` : option);
  return [name, args, ...Object.entries(needs).map(show), ...Object.entries(may).map((entry) => `[${show(entry)}]`)].filter(Boolean).join(" ");
};

const HELP = `${TOOL}: the lead of a large job registers, checks plans, records approvals, and merges.
Exit 0: done. Exit 1: refused, with the reason. Exit 2: it could not run.

${Object.entries(COMMANDS).map(([name, { about }]) => `${usageOf(name)}\n    ${about}.`).join("\n\n")}`;

function parse(name, argv) {
  const { args, needs, may } = COMMANDS[name];
  const known = { ...needs, ...may };
  const wrong = (problem) => {
    throw new Error(`${problem}\nusage: ${TOOL} ${usageOf(name)}`);
  };
  const options = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const option = argv[i];
    if (!option.startsWith("--")) {
      positional.push(option);
      continue;
    }
    if (!Object.hasOwn(known, option)) wrong(`there is no option ${option}`);
    const count = (known[option].match(/<[^<>]+>/g) ?? []).length;
    const values = argv.slice(i + 1, i + 1 + count);
    if (values.length < count || values.some((value) => /^--[a-z-]+$/.test(value))) wrong(`${option} needs ${known[option]}`);
    i += count;
    if (known[option].endsWith("...")) (options[option] ??= []).push(values);
    else if (Object.hasOwn(options, option)) wrong(`${option} is given twice`);
    else options[option] = count === 0 ? true : values[0];
  }
  const missing = Object.keys(needs).filter((option) => !Object.hasOwn(options, option));
  if (missing.length > 0) wrong(`missing: ${missing.join(", ")}`);
  if (args ? positional.length === 0 || (positional.length > 1 && !args.endsWith("...")) : positional.length > 0) wrong(args ? `give ${args}` : `cannot read ${positional[0]}`);
  return [options, positional];
}

try {
  const [name, ...argv] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, name ?? "") || argv.includes("--help")) {
    console.log(HELP);
    if (name !== "--help" && !argv.includes("--help")) process.exitCode = 2;
  } else COMMANDS[name].run(...parse(name, argv));
} catch (error) {
  if (error instanceof Refusal) console.log(`REFUSED: ${error.message}`);
  else console.error(`error: ${String(error.stderr || error.message).trim()}`);
  process.exitCode = error instanceof Refusal ? 1 : 2;
}
