#!/usr/bin/env node
// Private record of delegated tasks, on this computer only. A retry adds a line; the summary counts each part once per model.

import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const LOG = process.env.PSTACK_TASK_LOG || join(homedir(), ".agents", "pstack-task-log.jsonl");
const count = (value) => Number.isInteger(value) && value >= 0;
const name = (value) => typeof value === "string" && /^[\p{L}\p{N}_./@ -]{1,80}$/u.test(value);
const uuid = (value) => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const oneOf = (...values) => Object.assign((value) => values.includes(value), { values });
const FIELDS = {
  partId: uuid,
  project: name,
  provider: name,
  model: name,
  effort: name,
  lead: oneOf("claude", "codex"),
  type: oneOf("read", "test", "code", "review", "docs", "other"),
  result: oneOf("accepted", "rejected", "blocked", "limit"),
  firstTry: (value) => typeof value === "boolean",
  tries: (value) => count(value) && value > 0,
  takeover: (value) => typeof value === "boolean",
  reviewIssues: count,
  outsideEdits: count,
  minutes: (value) => typeof value === "number" && value >= 0 && Number.isFinite(value),
};
const REASON_LIMIT = 160;

const HELP = `task-log.mjs add '<json>'    append one task
task-log.mjs summary         accepted, first-try, takeover and limit counts per model and task type

Fields, all required:
${Object.entries(FIELDS).map(([key, rule]) => `  ${key}${rule.values ? `: ${rule.values.join(" | ")}` : ""}`).join("\n")}
  reason: optional, one line up to ${REASON_LIMIT} characters; required when outside edits were accepted
partId: one UUID per part, made before its first dispatch: node -p 'require("node:crypto").randomUUID()'
  Retries and takeovers reuse it. A retry gives the totals so far for tries, reviewIssues and minutes.
  The line with the most tries replaces the model's earlier lines for that part in the summary.
firstTry: the first result passed every check. takeover: another model finished it.
Log file: ${LOG}`;

function validate(entry) {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) throw new Error("the task must be a JSON object");
  const bad = Object.keys(FIELDS).filter((key) => !FIELDS[key](entry[key]));
  const extra = Object.keys(entry).filter((key) => !(key in FIELDS) && key !== "reason");
  if (bad.length > 0) throw new Error(`missing or invalid: ${bad.join(", ")}. See --help`);
  if (extra.length > 0) throw new Error(`unknown fields: ${extra.join(", ")}. The log holds no code, prompts or personal data`);
  const { reason } = entry;
  if (reason !== undefined && (typeof reason !== "string" || !reason.trim() || reason.length > REASON_LIMIT || /[\r\n]/.test(reason))) throw new Error(`reason must be one line of 1 to ${REASON_LIMIT} characters`);
  if (entry.outsideEdits > 0 && entry.result === "accepted" && reason === undefined) throw new Error("accepted outside edits need a reason");
  if (entry.firstTry && entry.tries > 1) throw new Error("firstTry cannot be true after more than one try");
  if (entry.firstTry && entry.result !== "accepted") throw new Error("firstTry can only be true for an accepted task");
}

function readLog() {
  if (!existsSync(LOG)) return [];
  return readFileSync(LOG, "utf8").split("\n").flatMap((line, i) => {
    if (!line.trim()) return [];
    try {
      const entry = JSON.parse(line);
      if (entry === null || typeof entry !== "object") throw new Error("not a task");
      return [entry];
    } catch {
      console.error(`skipped unreadable line ${i + 1}`);
      return [];
    }
  });
}

const tries = (entry) => (Number.isInteger(entry.tries) ? entry.tries : 0);
const sameTask = (a, b) => {
  const text = ({ at, ...entry }) => JSON.stringify(Object.entries(entry).sort(([x], [y]) => (x < y ? -1 : 1)));
  return text(a) === text(b);
};

// The line that counts for each part and model. Lines from before partId existed count one each.
function counted(entries) {
  const best = new Map();
  entries.forEach((entry, i) => {
    const key = entry.partId === undefined ? i : `${entry.partId} ${entry.model}`;
    const current = best.get(key);
    if (!current || tries(entry) >= tries(current)) best.set(key, entry);
  });
  return [...best.values()];
}

function summary() {
  const groups = new Map();
  for (const entry of counted(readLog())) {
    const key = `${entry.model} ${entry.effort} | ${entry.type}`;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  if (groups.size === 0) return console.log("No tasks recorded yet.");
  const sum = (entries, pick) => entries.reduce((total, entry) => total + pick(entry), 0);
  console.log("| Model | Type | Tasks | Accepted | First try | Taken over | Limit stops | Review issues | Outside edits | Avg minutes |");
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const key of [...groups.keys()].sort()) {
    const list = groups.get(key);
    const cells = [list.length, sum(list, (e) => e.result === "accepted"), sum(list, (e) => e.firstTry), sum(list, (e) => e.takeover), sum(list, (e) => e.result === "limit"), sum(list, (e) => e.reviewIssues), sum(list, (e) => e.outsideEdits), (sum(list, (e) => e.minutes) / list.length).toFixed(1)];
    console.log(`| ${key} | ${cells.join(" | ")} |`);
  }
}

try {
  const [command, json] = process.argv.slice(2);
  if (command === "add" && json) {
    const entry = JSON.parse(json);
    validate(entry);
    const [current] = counted(readLog().filter((line) => line.partId === entry.partId && line.model === entry.model));
    if (current && entry.tries < tries(current)) throw new Error(`fewer tries than the ${current.tries} already recorded for this part and model`);
    if (current && entry.tries === tries(current) && !sameTask(current, entry)) throw new Error(`a different result is already recorded for this part and model at ${entry.tries} tries`);
    if (current && entry.tries === tries(current)) console.log(`already recorded in ${LOG}`);
    else {
      mkdirSync(dirname(LOG), { recursive: true });
      appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, { mode: 0o600 });
      chmodSync(LOG, 0o600);
      console.log(`recorded in ${LOG}`);
    }
  } else if (command === "summary") summary();
  else {
    console.log(HELP);
    if (command !== "--help") process.exitCode = 2;
  }
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 2;
}
