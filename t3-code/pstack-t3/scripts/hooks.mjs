#!/usr/bin/env node
// Installs, shows and removes the lead's hook in the settings of every Claude Code and Codex home.
// It edits the text of a settings file in place, so everything that is not its own keeps its bytes and its position.

import { accessSync, chmodSync, constants, existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { allRecords, leadsFolder } from "../adapter/tools/lead-lib.mjs";

const HOOK = "pstack-t3/tools/lead-hook.sh";
// No variable: Codex runs it in the login shell, and fish and csh set variables in another way.
const COMMAND = `[ ! -f "$HOME/.agents/${HOOK}" ] || exec sh "$HOME/.agents/${HOOK}"`;
const PROGRAMS = {
  claude: { name: "Claude Code", driver: "claudeAgent", folder: ".claude", file: "settings.json", after: "Read|Bash|mcp__t3-code__t3_thread_launch|mcp__t3-code__create_threads" },
  codex: { name: "Codex", driver: "codex", folder: ".codex", file: "hooks.json", after: "Bash|mcp__t3_code__t3_thread_launch|mcp__t3_code__create_threads" },
};
const handler = { type: "command", command: COMMAND, timeout: 10 };
const entriesFor = (program) => ({ SessionStart: { hooks: [handler] }, PreToolUse: { hooks: [handler] }, PostToolUse: { matcher: PROGRAMS[program].after, hooks: [handler] } });

const refuse = (message) => {
  throw new Error(message);
};
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const untilde = (path) => (path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path);
const shown = (path) => (path === homedir() || path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path);
const linkOf = (path) => (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ? readlinkSync(path) : undefined);

// The file behind a link, also when that file does not exist yet.
function behind(path) {
  if (existsSync(path)) return realpathSync(path);
  const link = linkOf(path);
  if (link === undefined) return path;
  const next = resolve(realpathSync(dirname(path)), link);
  return next === path ? refuse(`${shown(path)} is a link to itself.`) : behind(next);
}

// These files can hold private values, and the parser's own message quotes them, so it is never shown.
function parse(bytes, path) {
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    refuse(`${shown(path)} is not valid JSON. Correct it, then run this again.`);
  }
  return isObject(data) ? data : refuse(`${shown(path)} does not hold a JSON object. Correct it, then run this again.`);
}

// ---- Homes ----

// Homes as {program, dir}, each folder once. notes says which were left out.
function findHomes(named) {
  const [homes, notes] = [[], []];
  const add = (program, dir, whenMissing) => {
    if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return whenMissing(`${shown(dir)} does not exist.`);
    if (!homes.some((home) => home.program === program && realpathSync(home.dir) === realpathSync(dir))) homes.push({ program, dir });
  };
  if (named.length > 0) {
    for (const { program, dir } of named) add(program, dir, refuse);
    return { homes, notes };
  }
  const note = (text) => notes.push(`${text} Skipped.`);
  add("claude", join(homedir(), ".claude"), note);
  add("codex", join(homedir(), ".codex"), () => {});
  const path = join(homedir(), ".t3", "userdata", "settings.json");
  if (!existsSync(path)) notes.push(`${shown(path)} does not exist, so only the usual folders were looked at. Name others with --home.`);
  else {
    const byHand = "Name the homes by hand with --home claude=<dir> and --home codex=<dir>.";
    let instances;
    try {
      instances = parse(readFileSync(path), path).providerInstances ?? {};
    } catch {
      refuse(`${shown(path)} cannot be read. ${byHand}`);
    }
    if (!isObject(instances)) refuse(`${shown(path)} has another shape than expected. ${byHand}`);
    for (const instance of Object.values(instances)) {
      const program = Object.keys(PROGRAMS).find((key) => PROGRAMS[key].driver === instance?.driver);
      const given = instance?.config?.homePath;
      if (!program || typeof given !== "string" || !given.trim()) continue;
      const dir = untilde(given.trim());
      if (isAbsolute(dir)) add(program, resolve(dir), note);
      else note(`The ${PROGRAMS[program].name} home ${given} in T3 Code's settings is not a full path.`);
    }
  }
  if (homes.length === 0) refuse("No Claude Code or Codex home was found. Name one with --home claude=<dir> or --home codex=<dir>.");
  return { homes, notes };
}

// ---- Editing JSON as text ----

// Valid JSON as {start, end}, and for an object or array its items, each with where it begins and its key.
function scan(text) {
  let i = 0;
  const take = (pattern) => {
    pattern.lastIndex = i;
    const [found] = pattern.exec(text);
    i = pattern.lastIndex;
    return found;
  };
  const value = () => {
    const start = i;
    if (!"{[".includes(text[i])) {
      take(/"(?:[^"\\]|\\.)*"|[^\s,\]}]+/y);
      return { start, end: i };
    }
    const inObject = take(/[{[]/y) === "{";
    const items = [];
    for (take(/\s*/y); !"}]".includes(text[i]); take(/[\s,]*/y)) {
      const from = i;
      const key = inObject ? JSON.parse(take(/"(?:[^"\\]|\\.)*"/y)) : undefined;
      if (inObject) take(/\s*:\s*/y);
      items.push({ ...value(), from, key });
    }
    i++;
    return { start, end: i, items };
  };
  take(/\s*/y);
  return value();
}

// Where a step of a path leads: an index in an array, or a key in an object. Of a key written twice the last one counts.
const indexOf = (items, step) => (typeof step === "number" ? step : items.findLastIndex(({ key }) => key === step));
const find = (text, path) => path.reduce((node, step) => node?.items[indexOf(node.items, step)], scan(text));

// The indentation of the line that holds this position.
const indentAt = (text, position) => /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", position - 1) + 1))[0];

// The file's own way to write a value whose line starts with this indentation. A file on one line stays on one line.
function written(text, value, indent) {
  const [first] = scan(text).items;
  if (first && !text.slice(0, first.from).includes("\n")) return { value: JSON.stringify(value), breaks: "" };
  const unit = (first && indentAt(text, first.from)) || "  ";
  const line = text.includes("\r\n") ? "\r\n" : "\n";
  return { value: JSON.stringify(value, null, unit).replaceAll("\n", line + indent), breaks: line + indent, unit };
}

// Adds a value at the end of the object or array at this path.
function append(text, path, value, key) {
  const { start, end, items } = find(text, path);
  const name = key === undefined ? "" : `${JSON.stringify(key)}: `;
  const last = items.at(-1);
  if (last) {
    const inOneLine = !text.slice(start, items[0].from).includes("\n");
    const { value: body, breaks } = written(text, value, indentAt(text, last.from));
    return `${text.slice(0, last.end)},${inOneLine ? " " : breaks}${name}${inOneLine ? JSON.stringify(value) : body}${text.slice(last.end)}`;
  }
  const outer = indentAt(text, start);
  const { unit = "" } = written(text, value, outer);
  const { value: body, breaks } = written(text, value, outer + unit);
  return `${text.slice(0, start + 1)}${breaks}${name}${body}${breaks.slice(0, breaks.length - unit.length)}${text.slice(end - 1)}`;
}

function replace(text, path, value) {
  const { start, end } = find(text, path);
  return text.slice(0, start) + written(text, value, indentAt(text, start)).value + text.slice(end);
}

function remove(text, path) {
  const { start, end, items } = find(text, path.slice(0, -1));
  const index = indexOf(items, path.at(-1));
  const [from, to] = items.length === 1 ? [start + 1, end - 1] : index === 0 ? [items[0].from, items[1].from] : [items[index - 1].end, items[index].end];
  return text.slice(0, from) + text.slice(to);
}

// ---- What is ours ----

const isOurs = (hook) => typeof hook?.command === "string" && hook.command.includes(HOOK);

// Every handler as {event, group, index, hook, matcher, alone}. alone: its group holds nothing that is not ours.
function handlersIn(data) {
  return Object.entries(isObject(data.hooks) ? data.hooks : {}).flatMap(([event, groups]) =>
    (Array.isArray(groups) ? groups : []).flatMap((entry, group) => {
      const hooks = Array.isArray(entry?.hooks) ? entry.hooks : [];
      return hooks.map((hook, index) => ({ event, group, index, hook, matcher: entry.matcher || "*", alone: hooks.every(isOurs) }));
    }),
  );
}

const oursIn = (data) => handlersIn(data).filter(({ hook }) => isOurs(hook));
const isRight = (entry, wanted) => entry.matcher === (wanted.matcher ?? "*") && isDeepStrictEqual(entry.hook, wanted.hooks[0]);

function stateOf(data, event, wanted) {
  const ours = oursIn(data).filter((entry) => entry.event === event);
  return ours.length === 0 ? "missing" : ours.length === 1 && isRight(ours[0], wanted) ? "installed" : "changed";
}

// The user's own handlers in their order, with their places. Codex ties its approval to the place.
const theirsIn = (data) => handlersIn(data).filter(({ hook }) => !isOurs(hook));
const placesOf = (data) => theirsIn(data).map(({ event, group, index }) => `${event}:${group}:${index}`);

// Everything but our entries and empty containers. An edit must never change it.
function restOf(data) {
  const isEmpty = (value) => typeof value === "object" && value !== null && Object.keys(value).length === 0;
  const withoutEmpty = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => !isEmpty(value)));
  const theirs = (groups) => {
    if (!Array.isArray(groups)) return groups;
    return groups.map((entry) => (Array.isArray(entry?.hooks) ? { ...entry, hooks: entry.hooks.filter((hook) => !isOurs(hook)) } : entry)).filter((entry) => !isEmpty(entry?.hooks));
  };
  if (!isObject(data.hooks)) return withoutEmpty(data);
  return withoutEmpty({ ...data, hooks: withoutEmpty(Object.fromEntries(Object.entries(data.hooks).map(([event, groups]) => [event, theirs(groups)]))) });
}

// ---- The change to one settings file ----

// Beside the file itself, not beside a link to it, because several homes can share one file.
const backupOf = (target) => `${target}.before-pstack`;

// What the file held before the first install. Without a backup the installer made the file.
function firstState(target) {
  try {
    return parse(readFileSync(backupOf(target)), backupOf(target));
  } catch {
    return {};
  }
}

// Brings our entries in this home to what is wanted: {<event>: <entry>}, or {} for none. Writes nothing.
function planFor(home, wanted) {
  const path = join(home.dir, PROGRAMS[home.program].file);
  const target = behind(path);
  const bytes = existsSync(target) ? readFileSync(target) : undefined;
  const before = bytes ? parse(bytes, path) : {};
  const removing = Object.keys(wanted).length === 0;
  if (!removing && before.hooks !== undefined) {
    const odd = !isObject(before.hooks) ? "hooks" : Object.keys(wanted).find((event) => before.hooks[event] !== undefined && !Array.isArray(before.hooks[event]));
    if (odd) refuse(`"${odd}" in ${shown(path)} has another shape than ${PROGRAMS[home.program].name} expects. Correct it, then run this again.`);
  }

  const steps = [];
  let text = bytes ? bytes.toString("utf8") : "{}\n";
  const ours = oursIn(before);
  const kept = new Set();
  for (const [event, entry] of Object.entries(wanted)) {
    const here = ours.filter((one) => one.event === event);
    const keep = here.find((one) => isRight(one, entry)) ?? here.find(({ alone }) => alone);
    if (keep) kept.add(keep);
    if (keep && isRight(keep, entry)) continue;
    steps.push(`${keep ? "change " : "add    "} ${event}: ${JSON.stringify(entry)}`);
    if (keep) {
      text = replace(text, ["hooks", event, keep.group], entry);
      for (const one of here) if (one.group === keep.group) kept.add(one);
      continue;
    }
    if (!find(text, ["hooks"])) text = append(text, [], {}, "hooks");
    if (!find(text, ["hooks", event])) text = append(text, ["hooks"], [], event);
    text = append(text, ["hooks", event], entry);
  }

  const first = firstState(target);
  for (const { event, group, index, hook } of ours.filter((one) => !kept.has(one)).reverse()) {
    steps.push(`remove  ${event}: ${isDeepStrictEqual(hook, handler) ? JSON.stringify(hook) : "our entry, which was changed"}`);
    const isEmpty = (...at) => find(text, at).items.length === 0;
    text = remove(text, ["hooks", event, group, "hooks", index]);
    if (isEmpty("hooks", event, group, "hooks")) text = remove(text, ["hooks", event, group]);
    if (isEmpty("hooks", event) && first.hooks?.[event] === undefined) text = remove(text, ["hooks", event]);
    if (isEmpty("hooks") && first.hooks === undefined) text = remove(text, ["hooks"]);
  }

  const after = parse(Buffer.from(text), path);
  if (!isDeepStrictEqual(restOf(after), restOf(before))) refuse(`${shown(path)} cannot be changed without touching what is already in it. Nothing was written.`);
  if (steps.length > 0 && (oursIn(after).length !== Object.keys(wanted).length || Object.entries(wanted).some(([event, entry]) => stateOf(after, event, entry) !== "installed"))) {
    refuse(`${shown(path)} has a key that is written twice, so an older entry would come back. Correct it, then run this again. Nothing was written.`);
  }
  if (linkOf(backupOf(target)) !== undefined && !existsSync(backupOf(target))) refuse(`${shown(backupOf(target))} is a link to a file that does not exist. Delete it, then run this again. Nothing was written.`);
  try {
    if (steps.length > 0) for (const needed of [dirname(target), ...(bytes ? [target] : [])]) accessSync(needed, constants.W_OK);
  } catch {
    refuse(`${shown(target)} cannot be written. Make the file and its folder writable, or change it where it is managed.`);
  }
  const places = placesOf(after);
  return {
    home, path, target, bytes, text, steps,
    backup: bytes && ours.length === 0 && !removing && !existsSync(backupOf(target)),
    deletes: removing && steps.length > 0 && Object.keys(after).length === 0 && !existsSync(backupOf(target)),
    moved: [...new Set(placesOf(before).filter((place, i) => place !== places[i]).map((place) => place.split(":")[0]))],
  };
}

function writePlan({ path, target, bytes, text, backup, deletes }) {
  const now = existsSync(target) ? readFileSync(target) : undefined;
  if (bytes ? !now?.equals(bytes) : now) refuse(`${shown(path)} was changed by another program just now. Run this again.`);
  const mode = bytes ? statSync(target).mode & 0o7777 : 0o600;
  if (backup) writeFileSync(backupOf(target), bytes, { flag: "wx", mode });
  if (deletes) return unlinkSync(target);
  const draft = `${target}.${process.pid}.tmp`;
  try {
    writeFileSync(draft, text, { flag: "wx", mode });
    chmodSync(draft, mode);
    renameSync(draft, target);
  } finally {
    rmSync(draft, { force: true });
  }
}

// ---- Commands ----

const titleOf = ({ program, dir }) => `${shown(dir)} (${PROGRAMS[program].name})`;

function openCodex(homes) {
  const start = homes.map((dir) => (dir === join(homedir(), ".codex") ? "codex" : `CODEX_HOME="${dir}" codex`));
  return `Codex runs a new or moved hook only after you approve it: open \`${start.join("`, then `")}\` in a terminal, type /hooks, and approve the entries.`;
}

function changeHooks({ homes, yes, again }, installing) {
  const plans = [];
  for (const home of homes) {
    const plan = planFor(home, installing ? entriesFor(home.program) : {});
    const same = plans.find(({ target }) => target === plan.target);
    if (same) console.log(`${titleOf(home)} uses the same file as ${titleOf(same.home)}`);
    else plans.push(plan);
  }
  for (const plan of plans) {
    const { home, path, bytes, steps, backup, deletes, moved } = plan;
    console.log(titleOf(home));
    if (steps.length === 0) {
      console.log(`  ${installing ? "already installed" : "nothing of ours"} in ${shown(path)}`);
      continue;
    }
    console.log(`  ${shown(path)}${bytes ? "" : ", a new file"}${linkOf(path) === undefined ? "" : `, a link to ${shown(plan.target)}, which is what changes`}`);
    for (const step of steps) console.log(`  ${step}`);
    if (backup) console.log(`  copy    the file as it is now to ${shown(backupOf(plan.target))}`);
    if (deletes) console.log("  delete  the file, which install-hooks made and which is empty then");
    if (home.program === "codex" && moved.length > 0) console.log(`  NOTE    this moves your own entries under ${moved.join(" and ")}, so Codex asks you to approve those again`);
    if (yes) {
      writePlan(plan);
      console.log("  written");
    }
  }
  const changed = plans.filter(({ steps }) => steps.length > 0);
  if (changed.length === 0) return;
  console.log("");
  const approve = changed.filter(({ home, moved }) => home.program === "codex" && (installing || moved.length > 0)).map(({ home }) => home.dir);
  if (approve.length > 0) console.log(openCodex(approve));
  if (!yes) console.log(`Nothing was written. To write it: ${again}`);
}

function linkInstructions({ homes, yes, again }) {
  const source = join(homedir(), ".claude", "CLAUDE.md");
  if (!existsSync(source)) refuse(`${shown(source)} does not exist, so there is nothing to link to. Write it first.`);
  const others = homes.filter(({ program, dir }) => program === "claude" && realpathSync(dir) !== realpathSync(dirname(source)));
  if (others.length === 0) return console.log("There is no Claude Code home besides ~/.claude. Nothing to link.");
  const missing = [];
  for (const { dir } of others) {
    const state = instructionsOf(dir);
    if (state === "missing") missing.push(join(dir, "CLAUDE.md"));
    else if (state !== "linked") refuse(`${shown(join(dir, "CLAUDE.md"))} exists and is not a link to ${shown(source)}. Nothing was linked. Move what you want to keep into ${shown(source)}, delete that file, and run this again.`);
    else console.log(`${shown(join(dir, "CLAUDE.md"))} is already linked`);
  }
  for (const path of missing) {
    try {
      accessSync(dirname(path), constants.W_OK);
    } catch {
      refuse(`${shown(dirname(path))} cannot be written. Nothing was linked.`);
    }
  }
  for (const path of missing) {
    if (yes) symlinkSync(source, path);
    console.log(`${yes ? "linked" : "would link"} ${shown(path)} to ${shown(source)}`);
  }
  if (missing.length > 0 && !yes) console.log(`Nothing was written. To write it: ${again}`);
}

// "linked" to ~/.claude/CLAUDE.md, "own" or "missing".
function instructionsOf(dir) {
  const path = join(dir, "CLAUDE.md");
  if (!lstatSync(path, { throwIfNoEntry: false })) return "missing";
  const source = join(homedir(), ".claude", "CLAUDE.md");
  return existsSync(path) && existsSync(source) && realpathSync(path) === realpathSync(source) ? "linked" : "own";
}

function hooksStatus({ homes }) {
  for (const { program, dir } of homes) {
    const path = join(dir, PROGRAMS[program].file);
    console.log(titleOf({ program, dir }));
    try {
      const data = existsSync(path) ? parse(readFileSync(path), path) : {};
      for (const [event, wanted] of Object.entries(entriesFor(program))) console.log(`  ${event}: ${stateOf(data, event, wanted)}`);
      if (data.disableAllHooks === true) console.log("  disableAllHooks is on in this file, so no hook runs");
    } catch (error) {
      console.log(`  ${error.message}`);
    }
    if (program === "codex") console.log("  Whether you approved them is seen only in Codex, with /hooks");
    else if (realpathSync(dir) === behind(join(homedir(), ".claude"))) console.log(`  CLAUDE.md: ${instructionsOf(dir) === "missing" ? "missing" : "the file the other homes link to"}`);
    else console.log(`  CLAUDE.md: ${{ linked: "linked to ~/.claude/CLAUDE.md", own: "a file of its own", missing: "missing" }[instructionsOf(dir)]}`);
  }
  const off = join(leadsFolder(), "OFF");
  const errors = join(leadsFolder(), "errors.log");
  const leads = allRecords();
  console.log("");
  console.log(`Script: ${existsSync(join(homedir(), ".agents", HOOK)) ? "found" : `missing at ~/.agents/${HOOK}, so nothing is checked. Run npm run install-skills`}`);
  console.log(`Switch: ${existsSync(off) ? `OFF. Delete ${shown(off)} to switch on again` : "on"}`);
  console.log(`Leads now:${leads.length === 0 ? " none" : ""}`);
  for (const { threadId, jobFolder } of leads) console.log(`  ${threadId}, ${shown(jobFolder)}`);
  console.log(`Last error: ${(existsSync(errors) && readFileSync(errors, "utf8").trim().split("\n").at(-1)) || "none"}`);
}

const COMMANDS = {
  install: { script: "install-hooks", run: (given) => changeHooks(given, true) },
  remove: { script: "remove-hooks", run: (given) => changeHooks(given, false) },
  status: { script: "hooks-status", run: hooksStatus },
  "link-instructions": { script: "link-instructions", run: linkInstructions },
};

function main([name, ...args]) {
  const command = Object.hasOwn(COMMANDS, name ?? "") ? COMMANDS[name] : refuse(`Say what to do: ${Object.keys(COMMANDS).join(", ")}.`);
  const named = [];
  let yes = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--yes" && name !== "status") yes = true;
    else if (args[i] === "--home") {
      const [, program, dir] = /^(claude|codex)=(.+)$/.exec(args[++i] ?? "") ?? refuse("Say which program the home is for: --home claude=<dir> or --home codex=<dir>.");
      if (!isAbsolute(untilde(dir))) refuse(`Give the full path of the home, not ${dir}.`);
      named.push({ program, dir: resolve(untilde(dir)) });
    } else refuse(`Unknown argument ${args[i]}. Known: ${name === "status" ? "" : "--yes, "}--home claude=<dir>, --home codex=<dir>.`);
  }
  const { homes, notes } = findHomes(named);
  for (const note of notes) console.log(note);
  command.run({ homes, yes, again: ["npm run", command.script, "--", ...args.map((arg) => (/^[\w./~=-]+$/.test(arg) ? arg : JSON.stringify(arg))), "--yes"].join(" ") });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}
