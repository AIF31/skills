// What lead.mjs and the lead's hook share: the registry of leads, job.json, approvals, and the plan check.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

// The gates that `lead.mjs allow` can open once.
export const GATES = ["reread", "research", "plan", "launch", "merge", "edit"];

// ~/.agents/leads: one <thread id>.json per lead, codex.active, OFF and errors.log.
export const leadsFolder = () => join(homedir(), ".agents", "leads");

const recordPath = (threadId) => join(leadsFolder(), `${threadId}.json`);
const jobPath = (folder) => join(folder, "job.json");
const LOCK_STALE_MS = 5000;

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const draft = `${path}.${process.pid}.tmp`;
  writeFileSync(draft, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(draft, path);
}

// Blocks this process for a while.
export const pause = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Runs the work while holding <path>.lock. Returns false, without running it, when the lock stays taken.
function withLock(path, waitMs, work) {
  const lock = `${path}.lock`;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  for (const end = Date.now() + waitMs; ; ) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > LOCK_STALE_MS) rmSync(lock, { recursive: true, force: true });
    else if (Date.now() >= end) return false;
    else pause(10);
  }
  try {
    work();
    return true;
  } finally {
    try {
      rmdirSync(lock);
    } catch {}
  }
}

// The registry record of a thread, or null when there is none or it cannot be read.
export function readRecord(threadId) {
  try {
    const record = JSON.parse(readFileSync(recordPath(threadId), "utf8"));
    return record?.threadId && record.jobFolder ? record : null;
  } catch {
    return null;
  }
}

// Every readable registry record.
export function allRecords() {
  if (!existsSync(leadsFolder())) return [];
  return readdirSync(leadsFolder()).filter((name) => name.endsWith(".json")).map((name) => readRecord(name.slice(0, -5))).filter(Boolean);
}

// The record that knows this session id. For Codex, whose hooks do not get the T3 thread id.
export const recordOfSession = (sessionId) => allRecords().find((record) => record.lead === "codex" && Object.hasOwn(record.sessions ?? {}, sessionId)) ?? null;

// Creates or replaces a record. False when the lock stayed taken.
export const writeRecord = (record) => withLock(recordPath(record.threadId), 200, () => writeJson(recordPath(record.threadId), record));

// Changes a record under its lock: change(record) edits it in place, or returns false to write nothing.
// False when nothing was written: no record, the lock stayed taken, or change said so.
export function updateRecord(threadId, change) {
  let written = false;
  withLock(recordPath(threadId), 200, () => {
    const record = readRecord(threadId);
    if (!record || change(record) === false) return;
    writeJson(recordPath(threadId), record);
    written = true;
  });
  return written;
}

// Removes a record. No error when it is already gone.
export function removeRecord(threadId) {
  const gone = withLock(recordPath(threadId), 200, () => rmSync(recordPath(threadId), { force: true }));
  if (!gone) throw new Error(`${recordPath(threadId)} is in use. Try again`);
}

// Changes one session of a record: change(session) edits {owesSkill, owesState, reads, warned}. Adds the session when it is new.
export function updateSession(threadId, sessionId, change) {
  return updateRecord(threadId, (record) => {
    const session = { owesSkill: false, owesState: false, reads: 0, warned: [], ...record.sessions?.[sessionId] };
    change(session);
    record.sessions = { ...record.sessions, [sessionId]: session };
  });
}

// What a session must reread before anything else: a list of "skill" and "state". Undefined for a session never seen before.
export function owes(record, sessionId) {
  if (!Object.hasOwn(record.sessions ?? {}, sessionId)) return undefined;
  const session = record.sessions[sessionId];
  return [session.owesSkill && "skill", session.owesState && "state"].filter(Boolean);
}

// Uses up the one pass that `lead.mjs allow <gate>` gave. True when there was one.
export function takeAllow(threadId, ...gates) {
  return updateRecord(threadId, (record) => {
    if (!gates.every((gate) => record.allow?.[gate])) return false;
    for (const gate of gates) delete record.allow[gate];
  });
}

// job.json of a job folder, or null when there is none. Throws when it cannot be read.
export function readJob(folder) {
  if (!existsSync(jobPath(folder))) return null;
  try {
    return JSON.parse(readFileSync(jobPath(folder), "utf8"));
  } catch (error) {
    throw new Error(`${jobPath(folder)} cannot be read: ${error.message}`);
  }
}

// Changes job.json under its lock and returns it. change(job) edits it in place, or returns false to write nothing; job is null when there is no file yet and change must return one.
export function updateJob(folder, change) {
  let job;
  const done = withLock(jobPath(folder), 5000, () => {
    job = readJob(folder);
    const changed = change(job);
    if (changed === false) return;
    job = changed ?? job;
    writeJson(jobPath(folder), job);
  });
  if (!done) throw new Error(`${jobPath(folder)} is in use. Try again`);
  return job;
}

// The approval in force for each milestone: a Map from "NN" to the last entry of job.approvals.
export const approvalsOf = (job) => new Map(job.approvals.map((approval) => [approval.milestone, approval]));

// Every folder that can hold a plan of this job: its own, those of its discussions, and those of plans approved elsewhere.
export const planFolders = (jobFolder, job) => [...new Set([jobFolder, ...job.discussions.map(({ dir }) => dir), ...job.approvals.map(({ path }) => dirname(dirname(path)))])];

function globToRegExp(glob) {
  const pattern = glob.replace(/^\.\//, "").replace(/\/$/, "/**");
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const rest = pattern.slice(i);
    if (rest.startsWith("**/")) (out += "(?:.*/)?"), (i += 2);
    else if (rest.startsWith("**")) (out += ".*"), (i += 1);
    else if (pattern[i] === "*") out += "[^/]*";
    else if (pattern[i] === "?") out += "[^/]";
    else out += pattern[i].replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

// True when a path, relative to the repository, matches one of the globs, such as an approval's `owns`.
export const insideGlobs = (path, globs) => globs.some((glob) => globToRegExp(glob).test(path));

// ---- Reading Markdown ----

const linesOf = (text) => text.split(/\r?\n/);
const says = (text) => /[\p{L}\p{N}]/u.test(text);
// A code span: as many backticks at its end as at its start, and any other number inside it.
const CODE_SPAN = /(?<!`)(`+)(?!`)([\s\S]+?)(?<!`)\1(?!`)/g;
const withoutCode = (text, instead = "x") => outsideFences(linesOf(text), instead).join("\n").replace(CODE_SPAN, instead);
const isBlank = (text) => !says(withoutCode(text).replace(/<[^<>]*>/g, ""));

// The same lines, with those of fenced code emptied, so nothing in an example counts as structure. `instead` takes the place of the first.
function outsideFences(lines, instead = "") {
  let fence = null;
  return lines.map((line) => {
    const mark = /^\s*(?:[-*+]\s+)?(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = null;
      return "";
    }
    if (!mark || mark[2].includes("`")) return line;
    fence = mark[1];
    return instead;
  });
}

// The text under each label. "Goal:", "- **Goal:**", "Goal, the hook:" and "Goal (the hook):" are labels; "Goal of this:" and "Goal:x" are prose.
function fieldsOf(lines, labels) {
  const names = [...labels].sort((a, b) => b.length - a.length).join("|");
  const label = new RegExp(`^\\s*(?:(?:[-*+]|\\d+[.)])\\s+)?(\\*\\*|__)?(${names})((?:\\*\\*|__)?(?:\\s*,[^:]*|\\s*\\([^()]*\\))?(?:\\*\\*|__)?)\\s*:(.*)$`);
  const found = {};
  let current;
  outsideFences(lines).forEach((shown, i) => {
    const [, bold, name, words, rest] = label.exec(shown) ?? [];
    const value = bold && !words.includes(bold) && rest.startsWith(bold) ? rest.slice(2) : rest;
    if (name && (value !== rest || /^(\s|$)/.test(rest))) (found[(current = name)] ??= []).push(value);
    else if (current) found[current].push(lines[i]);
  });
  return Object.fromEntries(Object.entries(found).map(([key, value]) => [key, value.join("\n").trim()]));
}

function checkLineProblem(value, wordsAreEnough) {
  if (/<[^<>\s][^<>]*>/.test(withoutCode(value))) return "Check still has a <placeholder> (put real angle brackets in backticks)";
  const [, after, ...moreCode] = withoutCode(value, "\0").split("\0");
  if (moreCode.length > 0 || says(after ?? "")) return undefined;
  if (wordsAreEnough) return /\S\s+gives\s+\S/.test(value) ? undefined : "Check must read `<command> gives <result>`";
  return "Check needs a command in backticks and its expected result after it";
}

function missingFields(lines, labels, isMilestone) {
  const fields = fieldsOf(lines, labels);
  const empty = labels.filter((label) => isBlank(fields[label] ?? ""));
  const missing = empty.length > 0 ? [`missing or empty: ${empty.join(", ")}`] : [];
  if (!empty.includes("Check")) missing.push(checkLineProblem(fields.Check, isMilestone));
  return { fields, missing: missing.filter(Boolean) };
}

// ---- Milestone files ----

const MILESTONE_LABELS = ["Result", "Contents", "Needs", "Owns", "Contracts", "Files today", "Rules", "Decide first", "Risk and effort", "Demo", "Check", "Out of scope"];

// The lines above "## Result", which are what the user approves, and the text below it.
function splitAtResult(text) {
  const lines = linesOf(text);
  const at = outsideFences(lines).findIndex((line) => /^## Result\s*$/.test(line));
  return at < 0 ? { above: lines, result: "" } : { above: lines.slice(0, at), result: lines.slice(at + 1).join("\n").trim() };
}

// SHA-256 of a milestone file's text above "## Result". Filling in the result does not change it.
export const hashAboveResult = (text) => createHash("sha256").update(splitAtResult(text).above.join("\n").trimEnd()).digest("hex");

const expandBraces = (glob) => {
  const [, before, choices, after] = /^(.*?)\{([^{}]*)\}(.*)$/.exec(glob) ?? [];
  return choices === undefined ? [glob] : choices.split(",").flatMap((choice) => expandBraces(before + choice.trim() + after));
};

// A folder named without a star stands for everything in it.
function globsIn(owns) {
  if (/^\W*none\b/i.test(owns)) return [];
  const text = owns.replace(/\{[^{}]*\}/g, (braces) => braces.replace(/\s+/g, "")).replace(/^\s*(`{3,}|~{3,})[^`\n]*$/gm, "").replace(/^\s*[-*+]\s+/gm, "");
  const quoted = [...text.matchAll(CODE_SPAN)].map((match) => match[2]);
  const items = [...quoted, text.replace(CODE_SPAN, " ` ")].flatMap((part) => part.match(/(?:\{[^{}]*\}|[^,;\n{}])+/g) ?? []);
  // In "src/a/** with its tests", only the first word is a path.
  const globs = items.flatMap((item) => (/\s/.test(item.trim()) ? item.split(/\s+/).filter((word) => /[/*]|\.\w/.test(word)) : [item.trim()])).map((glob) => glob.replace(/\.$/, ""));
  return globs.filter((glob) => /[\p{L}\p{N}*]/u.test(glob)).flatMap(expandBraces).flatMap((glob) => (/[*/]$/.test(glob) ? [glob] : [glob, `${glob}/**`]));
}

// Reads one milestone file: number, name, hash, owned globs, risk, what its form lacks, and whether its result is written.
export function readMilestone(path) {
  const text = readFileSync(path, "utf8");
  const { above, result } = splitAtResult(text);
  const [, milestone, name] = /^# (\d\d) (\S.*)$/.exec(above.find((line) => line.trim()) ?? "") ?? [];
  const { fields, missing } = missingFields(above, MILESTONE_LABELS, true);
  const risk = /^\W*(normal|risky)\b/i.exec(fields["Risk and effort"] ?? "")?.[1].toLowerCase();
  if (!milestone || isBlank(name)) missing.unshift('the first line must be "# NN <name>"');
  if (!risk && !isBlank(fields["Risk and effort"] ?? "")) missing.push('Risk and effort must start with "normal" or "risky"');
  const owns = globsIn(fields.Owns ?? "");
  if (owns.length === 0 && !/^\W*(none\b|$)/i.test(fields.Owns ?? "") && !isBlank(fields.Owns)) missing.push('Owns names no path. Write globs, or "none"');
  return { path, milestone, name, sha256: hashAboveResult(text), owns, risky: risk === "risky", missing, hasResult: !isBlank(result) };
}

// The milestone files of a plan folder, in order.
export function milestoneFiles(folder) {
  const dir = join(folder, "milestones");
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".md")).sort().map((name) => join(dir, name)) : [];
}

// ---- What a message names ----

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const expandHome = (text) => text.replace(/(^|[^\w/.])~(?=\/)/g, (_, before) => before + homedir());

// The registered discussions whose folder a text names, in the order they appear. A seat's own folder comes first in its brief.
export function discussionsNamed(text, job) {
  const longestFirst = [...job.discussions].sort((a, b) => b.dir.length - a.dir.length);
  if (longestFirst.length === 0) return [];
  const dirs = new RegExp(`(?<![\\w.-])(?:${longestFirst.map(({ dir }) => escape(dir)).join("|")})(?![\\w-]|\\.\\w)`, "g");
  const named = new Set([...expandHome(text).matchAll(dirs)].map((match) => match[0]));
  return [...named].map((dir) => job.discussions.find((discussion) => discussion.dir === dir));
}

// The milestone files of this job that a text names by full path, in order. The first is the one a launched thread builds.
// Each is {path, milestone, state}; state is "approved", "changed" since its approval, "unapproved" or "missing".
export function milestonesNamed(text, jobFolder, job) {
  const files = new RegExp(`(?<![\\w.-])(?:${planFolders(jobFolder, job).map(escape).join("|")})/milestones/[^\\s/\`"'<>()]+?\\.md(?![\\w-])`, "g");
  const named = new Set([...expandHome(text).matchAll(files)].map((match) => match[0]));
  return [...named].map((path) => {
    if (!existsSync(path)) return { path, milestone: undefined, state: "missing" };
    const { milestone, sha256 } = readMilestone(path);
    const approval = [...approvalsOf(job).values()].find((entry) => entry.path === path);
    return { path, milestone: approval?.milestone ?? milestone, state: !approval ? "unapproved" : approval.sha256 === sha256 ? "approved" : "changed" };
  });
}

// ---- The plan check ----

const PART_LABELS = ["Goal", "Files", "Needs", "Detail", "Check", "Risk"];
const SEAT_PLAN_MINIMUM = 1500;
const RESEARCH_REASON_MINIMUM = 40;

// Why brief.md in a discussion folder does not show delegated research yet, or undefined when it does.
export function researchProblem(folder) {
  const path = join(folder, "brief.md");
  const lines = existsSync(path) ? linesOf(readFileSync(path, "utf8")) : [];
  const shown = outsideFences(lines);
  const start = shown.findIndex((line) => /^## Research\b/.test(line));
  if (start < 0) return "brief.md has no ## Research section";
  const end = shown.findIndex((line, i) => i > start && /^#{1,2} /.test(line));
  const section = lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
  if ((section.match(/research-[\w.-]*\.md/g) ?? []).some((name) => existsSync(join(folder, name)))) return undefined;
  const reason = /^\W*none:([\s\S]*)/im.exec(section)?.[1].replace(/\s+/g, " ").trim() ?? "";
  if (reason.length >= RESEARCH_REASON_MINIMUM && !isBlank(reason)) return undefined;
  return `## Research in brief.md lists no research-*.md that exists, and no "none: <why>" of ${RESEARCH_REASON_MINIMUM} characters or more`;
}

function lineCount(path) {
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return 0;
  const text = readFileSync(path, "utf8");
  return text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

// True when a path is the root folder or in it. Both absolute.
export const within = (root, path) => !/^\.\.(\/|$)/.test(relative(root, path));

// References like src/a.ts:12 or src/a.ts:12-20 outside fenced code. URLs and <placeholders> are skipped.
function references(text, projects, folder) {
  const prose = outsideFences(linesOf(text)).join("\n").replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, " ").replaceAll("](", " ").replace(/[^\s<]*<[^\s<>][^<>\n]*>\S*/g, " ");
  const found = { inProject: 0, resolved: 0, unresolved: [] };
  const seen = new Set();
  for (const [, raw, first, last = first] of expandHome(prose).matchAll(/([\p{L}\p{N}_.@+~$/()[\]-]+):(\d+)(?:[-–](\d+))?(?![\p{L}\p{N}_])/gu)) {
    let path = raw;
    while (/^[([]/.test(path) && path.split(/[([]/).length > path.split(/[)\]]/).length) path = path.slice(1);
    const reference = `${path}:${first}${last === first ? "" : `-${last}`}`;
    if (!/\p{L}/u.test(path) || seen.has(reference)) continue;
    seen.add(reference);
    const at = (root) => within(root, resolve(root, path)) && +first >= 1 && +first <= +last && +last <= lineCount(resolve(root, path));
    const inProject = projects.some(at);
    if (inProject || at(folder)) (found.resolved += 1), (found.inProject += inProject ? 1 : 0);
    else if (/[./]/.test(path)) found.unresolved.push(reference);
  }
  return found;
}

function strictParts(lines) {
  const shown = outsideFences(lines);
  const problems = [];
  const parts = [];
  shown.forEach((line, i) => {
    const heading = /^### (?:(Part \S+?):\s*\S|(\d\d) \S)/.exec(line);
    if (heading) {
      const end = shown.findIndex((next, j) => j > i && /^#{1,3} /.test(next));
      const { missing } = missingFields(lines.slice(i + 1, end < 0 ? undefined : end), PART_LABELS, false);
      parts.push({ hasCheck: !missing.some((text) => /\bCheck\b/.test(text)) });
      problems.push(...missing.map((text) => `${heading[1] ?? heading[2]}: ${text}`));
    } else if (/^#{1,6}\s+\W*Part\s+(\d\w*|[A-Z]\d*)\b/.test(line)) problems.push(`write the heading "${line.trim()}" as "### Part <id>: <name>"`);
  });
  if (parts.length === 0) problems.unshift('no part has a heading "### Part <id>: <name>" or "### NN <name>"');
  return { parts, problems };
}

function looseParts(lines) {
  const shown = outsideFences(lines);
  const headings = shown.flatMap((line, i) => {
    const [, marks, title] = /^(#{1,6})\s+(\S.*)$/.exec(line) ?? [];
    return marks ? [{ i, level: marks.length, title }] : [];
  });
  const named = headings.filter(({ title }) => /^\W*(part|milestone|task|step|phase)\s+\w/i.test(title));
  const chosen = named.length > 0 ? named : headings.filter(({ title }) => /^\W*\d+[.:)]?\s+\S/.test(title));
  const parts = chosen.map(({ i, level }) => {
    const end = headings.find((next) => next.i > i && next.level <= level)?.i;
    return { hasCheck: lines.slice(i + 1, end).some((line) => /^\W*checks?\b/i.test(line)) };
  });
  return { parts, problems: parts.length > 0 ? [] : ["no heading names a part"] };
}

// Checks the form of a plan file. `job` gives project, checkout and leadSeat; job.json's content or an object like it.
// The lead's plan and plan.md are held to the full form, a file in milestones/ to the milestone form, another seat's plan to a loose one.
// Returns {name, missing, unresolved, bytes, parts, partsWithCheck, resolved, loose}. The plan passes when `missing` is empty.
export function checkPlan(file, job) {
  const name = /^plan-(.+)\.md$/.exec(basename(file))?.[1] ?? basename(file);
  const loose = name !== basename(file) && name !== job.leadSeat;
  const report = { name, missing: [], unresolved: [], bytes: 0, parts: 0, partsWithCheck: 0, resolved: 0, loose };
  if (!existsSync(file)) return { ...report, missing: [`${file} does not exist`] };
  const folder = dirname(resolve(file));
  const isMilestone = basename(folder) === "milestones";
  const milestones = isMilestone ? [file] : name === "plan.md" ? milestoneFiles(folder) : [];
  const text = isMilestone ? "" : readFileSync(file, "utf8");
  let { parts, problems } = { parts: [], problems: [] };
  if (milestones.length > 0) {
    for (const path of milestones) {
      const { missing } = readMilestone(path);
      parts.push({ hasCheck: !missing.some((line) => /\bCheck\b/.test(line)) });
      problems.push(...missing.map((line) => (isMilestone ? line : `${basename(path)}: ${line}`)));
    }
  } else ({ parts, problems } = loose ? looseParts(linesOf(text)) : strictParts(linesOf(text)));
  if (milestones.length > 0 && !isMilestone && isBlank(text.replace(/^#.*$/gm, ""))) problems.unshift(`${name} is empty. Say what the milestones add up to, in what order, and what was decided`);
  if (loose && text.trim().length < SEAT_PLAN_MINIMUM) problems.unshift(`${text.trim().length} characters is a pointer or an outline, not a plan: at least ${SEAT_PLAN_MINIMUM}`);

  const all = [text, ...milestones.map((path) => splitAtResult(readFileSync(path, "utf8")).above.join("\n"))];
  const projects = [job.project, job.checkout].filter(Boolean).map((path) => resolve(path));
  const found = references(all.join("\n\n"), projects, isMilestone ? dirname(folder) : folder);
  const excused = all.some((body) => outsideFences(linesOf(body)).some((line) => !isBlank(/^\W*No code to cite:(.*)$/.exec(line)?.[1] ?? "")));
  if (!isMilestone && found.inProject === 0 && !excused) problems.push('no path:line reference opens in the project. Cite the code, or write a line "No code to cite: <reason>"');

  return {
    ...report,
    missing: problems,
    unresolved: found.unresolved,
    bytes: Buffer.byteLength(all.join("")),
    parts: parts.length,
    partsWithCheck: parts.filter(({ hasCheck }) => hasCheck).length,
    resolved: found.resolved,
  };
}
