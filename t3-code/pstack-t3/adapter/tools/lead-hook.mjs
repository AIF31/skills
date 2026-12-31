#!/usr/bin/env node
// Runs on the hook events of a thread that leads a registered job. It puts the lead's state back after a compaction,
// refuses a few exact things, and records launches. lead-hook.sh starts it, and ends every other session first.
// Any error means no output, exit 0 and one line in errors.log, so a broken hook never stops a session.

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { approvalsOf, checkPlan, discussionsNamed, insideGlobs, leadsFolder, milestonesNamed, owes, planFolders, readJob, readRecord, recordOfSession, researchProblem, takeAllow, updateSession, within } from "./lead-lib.mjs";

const LEAD = fileURLToPath(new URL("lead.mjs", import.meta.url));
const LEAD_COMMAND = "node ~/.agents/pstack-t3/tools/lead.mjs";
const SKILL = join(homedir(), ".agents", "pstack-t3", "skills", "orchestrate", "SKILL.md");
const CONTEXT_LIMIT = { claude: 9000, codex: 4500 };
const REMIND_EVERY = 10;

// The path without links. The part that does not exist yet is kept as it is.
function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return dirname(path) === path ? path : join(real(dirname(path)), basename(path));
  }
}

// ---- Reading a shell command ----

const unreadable = () => {
  throw new Error("this command cannot be read with certainty");
};

// The simple commands in a shell command, those inside ( ), $( ) and backticks included, each as {words, redirects, cwd}.
// A word is {text, known}; known is false when the shell still changes it. cwd follows each cd, and is undefined when that is not certain.
// Throws when the command cannot be read with certainty. Of a heredoc only the commands inside its text count.
// With isText the source is such a text. What cannot be read in it ends its reading, not that of the whole command.
function readShell(source, startIn, isText = false) {
  const commands = [];
  let i = 0;
  const take = (pattern) => {
    pattern.lastIndex = i;
    const match = pattern.exec(source);
    if (match) i = pattern.lastIndex;
    return match;
  };

  function dollar(word, cwd) {
    if (/^\$(\(\(|\{(?![A-Za-z_]\w*\}))/.test(source.slice(i, i + 200))) unreadable();
    if (take(/\$\(/y)) {
      list(true, cwd);
      word.known = false;
      return;
    }
    const [shown, braced, name = braced] = take(/\$(?:\{(\w+)\}|(\w+|[?$!#@*-]))/y) ?? take(/\$/y);
    word.text += name === "HOME" ? homedir() : shown;
    if (name && name !== "HOME") word.known = false;
  }

  function backticks(word, cwd) {
    const [, inner] = take(/`((?:[^`\\]|\\[\s\S])*)`/y) ?? unreadable();
    commands.push(...readShell(inner.replace(/\\([`$\\])/g, "$1"), cwd));
    word.known = false;
  }

  function doubleQuoted(word, cwd) {
    while (!take(/"/y)) {
      const plain = take(/([^"\\$`]+)/y) ?? take(/\\([$`"\\])/y) ?? take(/\\\n()/y) ?? take(/(\\)/y);
      if (plain) word.text += plain[1];
      else if (source[i] === "$") dollar(word, cwd);
      else if (source[i] === "`") backticks(word, cwd);
      else unreadable();
    }
  }

  function readWord(cwd) {
    const word = { text: "", known: true };
    if (take(/~(?=[/\s;&|<>()]|$)/y)) word.text = homedir();
    else if (source[i] === "~") word.known = false;
    while (i < source.length && !/[\s;&|<>()]/.test(source[i])) {
      const plain = take(/([^\s;&|<>()'"\\$`*?[{]+)/y) ?? take(/'([^']*)'/y) ?? take(/\\\n()/y) ?? take(/\\([\s\S])/y);
      if (plain) word.text += plain[1];
      else if (take(/\$?"/y)) doubleQuoted(word, cwd);
      else if (take(/\$'(?:[^'\\]|\\[\s\S])*'/y)) word.known = false;
      else if (source[i] === "$") dollar(word, cwd);
      else if (source[i] === "`") backticks(word, cwd);
      else {
        const [special] = take(/[*?[{]/y) ?? unreadable();
        word.text += special;
        word.known = false;
      }
    }
    return word;
  }

  // Reads up to the end, or up to the bracket that closes this list.
  function list(inBrackets, startCwd) {
    let [cwd, words, redirects, heredocs] = [startCwd, [], [], []];
    const end = (separator) => {
      const command = { words, redirects, cwd };
      if (words.length + redirects.length > 0) commands.push(command);
      if (!/^(\||\|&|&)$/.test(separator)) cwd = cwdAfter(command);
      [words, redirects] = [[], []];
    };
    for (;;) {
      take(/(?:[^\S\n]|\\\n)+/y);
      if (i >= source.length) return inBrackets ? unreadable() : end("");
      if (take(/#[^\n]*/y)) continue;
      if (take(/\n/y)) {
        end("\n");
        for (const { mark, indented, quoted } of heredocs) {
          let body = "";
          while (i < source.length) {
            const [, line] = take(/([^\n]*)(?:\n|$)/y);
            if ((indented ? line.replace(/^\t+/, "") : line) === mark) break;
            body += `${line}\n`;
          }
          // The shell runs $( ) and backticks in the body unless the mark is quoted.
          if (!quoted) commands.push(...readShell(body, cwd, true));
        }
        heredocs = [];
        continue;
      }
      if (inBrackets && take(/\)/y)) return end("");
      if (take(/\(/y)) {
        if (words.length + redirects.length > 0 || source[i] === "(") unreadable();
        list(true, cwd);
        continue;
      }
      const redirect = take(/(\d+|&)?(<<<|<<-?|<>|<&|>>|>&|>\||<|>)[ \t]*/y);
      if (redirect) {
        const from = i;
        const target = source[i] === "(" ? unreadable() : readWord(cwd);
        redirects.push({ from: redirect[1], operator: redirect[2], target: target.text });
        if (/^<<-?$/.test(redirect[2])) heredocs.push({ mark: target.text, indented: redirect[2] === "<<-", quoted: /['"\\]/.test(source.slice(from, i)) });
        continue;
      }
      const separator = take(/&&|\|\||\|&|[;&|]/y);
      if (separator) end(separator[0]);
      else if (source[i] === ")") unreadable();
      else words.push(readWord(cwd));
    }
  }

  function text(cwd) {
    while (i < source.length) {
      if (take(/[^\\$`]+|\\[\s\S]?|\$(?!\((?!\())/y)) continue;
      const word = { text: "", known: true };
      if (source[i] === "$") dollar(word, cwd);
      else backticks(word, cwd);
    }
  }

  if (!isText) list(false, startIn);
  else {
    try {
      text(startIn);
    } catch {}
  }
  return commands;
}

const RESERVED = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "time"]);

// What a simple command runs. bare is false when a word such as "then" or an assignment stands before it.
function programOf({ words }) {
  const start = words.findIndex(({ text }) => !RESERVED.has(text) && !/^[A-Za-z_]\w*\+?=/.test(text));
  const [program, ...args] = start < 0 ? [] : words.slice(start);
  return { name: program?.known ? program.text : undefined, args, bare: start === 0 };
}

const goTo = (cwd, word) => (!word?.known ? undefined : isAbsolute(word.text) ? word.text : cwd && resolve(cwd, word.text));

function cwdAfter(command) {
  const { name, args } = programOf(command);
  if (name === "pushd" || name === "popd") return undefined;
  if (name !== "cd") return command.cwd;
  const to = args.find(({ text }) => !/^-(-|[LPe]+)$/.test(text));
  return !to ? homedir() : to.text === "-" ? undefined : goTo(command.cwd, to);
}

// The folder, subcommand and arguments of a git call. The folder is undefined when it is not certain.
function gitCall(args, cwd) {
  let i = 0;
  for (; args[i]?.text.startsWith("-"); i++) {
    const { text } = args[i];
    if (text === "-C") cwd = goTo(cwd, args[++i]);
    else if (/^--(git-dir|work-tree)/.test(text)) cwd = undefined;
    if (/^(-c|--git-dir|--work-tree|--namespace|--config-env)$/.test(text)) i++;
  }
  return { dir: cwd, subcommand: args[i]?.known ? args[i].text : undefined, rest: args.slice(i + 1) };
}

const writesNothing = ({ operator, target }) => (target === "/dev/null" && !operator.startsWith("<<")) || (/^[<>]&$/.test(operator) && /^(\d+|-)$/.test(target));

// The commands of a Bash call, or undefined when they cannot be read with certainty.
function commandsOf(event) {
  try {
    return readShell(event.tool_input.command, event.cwd);
  } catch {
    return undefined;
  }
}

// ---- The call this event is about ----

// "Bash", "Read", ... and "t3:<tool>" for T3's own tools, whose prefix is mcp__t3-code__ on Claude and mcp__t3_code__ on Codex.
const toolOf = (event) => String(event.tool_name ?? "").replace(/^mcp__t3[-_]code__/, "t3:");

const launchesIn = (tool, input) => (tool === "t3:t3_thread_launch" ? [{ text: input.message, target: input.modelSelection }] : (input.threads ?? []).map((thread) => ({ text: thread?.prompt, target: thread?.target })));

// The path a tool was given, with ~ and relative paths written out.
const fullPath = (event, path) => resolve(event.cwd ?? "/", path.replace(/^~(?=\/|$)/, homedir()));

const pathOf = (event) => {
  const path = event.tool_input?.file_path ?? event.tool_input?.notebook_path ?? event.tool_input?.path;
  return typeof path === "string" ? fullPath(event, path) : undefined;
};

function editedPaths(event, tool) {
  if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool)) return [pathOf(event)].filter(Boolean);
  if (tool !== "apply_patch") return [];
  return [...String(event.tool_input?.command).matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((match) => fullPath(event, match[1].trim()));
}

// ---- After a compaction ----

const filesToReread = (record) => ({ skill: SKILL, state: join(record.jobFolder, "state.md") });

// Which of those files a command reads, or undefined when it does anything but read them.
function rereadIn(command, files) {
  const { name, args, bare } = programOf(command);
  if (!bare || !["cat", "head", "tail", "sed"].includes(name)) return undefined;
  const isSed = name === "sed";
  if (isSed && !(args[0]?.text === "-n" && args[1]?.known && /^[\d$,;p ]+$/.test(args[1].text))) return undefined;
  const found = [];
  for (const word of isSed ? args.slice(2) : args) {
    if (!isSed && word.known && /^(-|\+?\d+$)/.test(word.text)) continue;
    const path = goTo(command.cwd, word);
    const what = path && Object.keys(files).find((key) => real(files[key]) === real(path));
    if (!what) return undefined;
    found.push(what);
  }
  return command.redirects.some(({ from, target }) => from !== "2" && target === "/dev/null") ? [] : found;
}

function runsLead(command) {
  const { name, args, bare } = programOf(command);
  if (!bare) return false;
  const script = name === "node" || name === process.execPath ? goTo(command.cwd, args[0]) : isAbsolute(name ?? "") ? name : undefined;
  return name === "lead.mjs" || (script !== undefined && real(script) === LEAD);
}

function passesWhileOwing(event, tool, files) {
  if (tool === "Read" || tool === "ToolSearch") return true;
  const commands = tool === "Bash" ? commandsOf(event) : undefined;
  const isCd = (command) => programOf(command).bare && programOf(command).name === "cd";
  return Boolean(commands?.length) && commands.every((command) => command.redirects.every(writesNothing) && (runsLead(command) || isCd(command) || rereadIn(command, files)));
}

// state.md in at most `room` characters. A longer one loses its middle; the user's orders at its top and the table at its end stay.
function shortened(text, path, room) {
  if (text.length <= room) return text;
  const note = `\n\n[The middle of state.md is cut here. Read ${path} for the rest.]\n\n`;
  const lines = text.split("\n");
  const orders = lines.findIndex((line) => /^How the user wants this done/.test(line));
  const after = orders < 0 ? -1 : lines.findIndex((line, i) => i > orders && !line.trim() && !/^\s*[-*]/.test(lines[i + 1] ?? ""));
  const top = after < 0 ? room / 2 : lines.slice(0, after).join("\n").length;
  const head = text.slice(0, Math.floor(Math.min(top, (room * 2) / 3)));
  return `${head}${note}${text.slice(text.length - (room - note.length - head.length))}`;
}

function onSessionStart(event, record) {
  const owed = owes(record, event.session_id);
  if (owed?.length === 0 && !["compact", "clear"].includes(event.source)) return undefined;
  updateSession(record.threadId, event.session_id, (session) => void Object.assign(session, { owesSkill: true, owesState: false }));
  const { state } = filesToReread(record);
  const intro = `You are the lead of $pstack-orchestrate, and your context was just compacted or replaced. Read ${SKILL} now; other tools are refused until you do. Then sweep (step 6). The user's working orders and state.md follow. They are current; your summary may not be.\n\nPlan folder: ${record.jobFolder}\n\n`;
  const text = existsSync(state) ? readFileSync(state, "utf8") : "There is no state.md yet. Write it as step 1 of the skill says.";
  return { additionalContext: intro + shortened(text, state, CONTEXT_LIMIT[record.lead] - intro.length) };
}

// ---- The gates: each gives its problems with this call as {gate, text} ----

function rereadProblems(event, tool, record) {
  const files = filesToReread(record);
  if (owes(record, event.session_id) === undefined) {
    const owed = { owesSkill: true, owesState: existsSync(files.state) };
    updateSession(record.threadId, event.session_id, (session) => void Object.assign(session, owed));
    record.sessions = { ...record.sessions, [event.session_id]: owed };
  }
  const missing = owes(record, event.session_id).map((what) => files[what]).filter((path) => existsSync(path));
  if (missing.length === 0 || passesWhileOwing(event, tool, files)) return [];
  return [{ gate: "reread", text: `your context was compacted or replaced. Read ${missing.join(" and ")} first.` }];
}

function seatProblems(event, job) {
  const task = String(event.tool_input?.task ?? "");
  if (!/seat\s+in\s+a\s+planning\s+discussion/i.test(task)) return [];
  const [discussion] = discussionsNamed(task, job);
  if (!discussion) return [{ gate: "research", text: `this seat's task names no registered discussion folder. Run ${LEAD_COMMAND} discuss <its folder> --seats <a,b>, and write that folder's full path in the task.` }];
  const problems = [];
  const research = researchProblem(discussion.dir);
  if (research) problems.push({ gate: "research", text: `brief.md has no research (${research}). Send the open questions to read-only children, save their reports as research-<n>-<topic>.md in ${discussion.dir}, and list them under ## Research. If nothing needs research, write "none: <why>", with a reason of 40 characters or more.` });
  if (discussion.seats.includes(job.leadSeat)) {
    const { missing } = checkPlan(join(discussion.dir, `plan-${job.leadSeat}.md`), job);
    if (missing.length > 0) problems.push({ gate: "plan", text: `write your own full plan first: plan-${job.leadSeat}.md in ${discussion.dir} is missing or not a full plan. Missing: ${missing.join("; ")}. Then start the other seats.` });
  }
  return problems;
}

function launchProblem(text, record, job) {
  const [file] = milestonesNamed(String(text ?? ""), record.jobFolder, job);
  if (!file) return `a thread's message names no milestone file of this job. Write the full path of the approved file in it, such as ${record.jobFolder}/milestones/NN-<slug>.md. For a thread the user asked for outside this job, use the allow command below.`;
  const { path, milestone = "<NN>", state } = file;
  if (state === "approved") return undefined;
  if (state === "missing") return `${path} does not exist. Name the approved milestone file.`;
  if (state === "changed") return `milestone ${milestone} changed after its approval. Show it to the user, then run ${LEAD_COMMAND} approve --milestone ${milestone} --words "<their words>".`;
  const folder = dirname(dirname(path));
  const elsewhere = job.discussions.some(({ dir }) => dir === folder) ? "" : ' --external "<where they approved it>"';
  return `milestone ${milestone} has no approval. Show it to the user, then run ${LEAD_COMMAND} approve --discussion "${folder}" --milestone ${milestone}${elsewhere} --words "<their words>".`;
}

function launchProblems(event, tool, record, job) {
  const texts = launchesIn(tool, event.tool_input ?? {}).map(({ text }) => launchProblem(text, record, job)).filter(Boolean);
  return texts.length > 0 ? [{ gate: "launch", text: [...new Set(texts)].join(" ") }] : [];
}

// The lines git prints, or none when it fails.
function gitLines(dir, ...args) {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim().split("\n");
  } catch {
    return [];
  }
}

// The branch that a git checkout or switch goes to, "unknown", or undefined when it only takes files.
function branchAfter(dir, rest) {
  const dashes = rest.findIndex(({ text }) => text === "--");
  if (dashes >= 0 && dashes < rest.length - 1) return undefined;
  const [to, ...more] = rest.filter(({ text }) => text === "-" || !text.startsWith("-"));
  const exists = (name) => gitLines(dir, "rev-parse", "-q", "--verify", name).length > 0;
  if (rest.some(({ text }) => /^(-d|--detach)$/.test(text))) return !to?.known || to.text === "-" || exists(`${to.text}^{commit}`) ? "unknown" : undefined;
  const long = rest.map(({ text }) => /^--(?:create|force-create|orphan)=(.+)$/.exec(text)?.[1]).find(Boolean);
  if (long) return `refs/heads/${long}`;
  const creates = rest.some(({ text }) => /^(-[a-zA-Z]*[bBcC]|--create|--force-create|--orphan)$/.test(text));
  // Git refuses to create a branch that exists, except with -B, -C, or --force-create.
  const isNew = creates && !rest.some(({ text }) => /^(-[a-zA-Z]*[BC]|--force-create)$/.test(text));
  if (more.length > 0 && !creates) return undefined;
  if (!to?.known || to.text === "-") return to && "unknown";
  const ref = `refs/heads/${to.text}`;
  return (isNew ? !exists(ref) : creates || exists(ref)) ? ref : undefined;
}

function mergeProblems(event, job) {
  if (!job.workingBranch) return [];
  let branch;
  for (const command of commandsOf(event) ?? []) {
    const { name, args } = programOf(command);
    if (!name || basename(name) !== "git") continue;
    const { dir, subcommand, rest } = gitCall(args, command.cwd);
    const switches = ["checkout", "switch"].includes(subcommand);
    const merges = ["merge", "cherry-pick"].includes(subcommand) && !/^(--(abort|continue|quit|skip|help)|-h)$/.test(rest[0]?.text);
    if (!dir || !(switches || merges)) continue;
    const [top, current] = gitLines(dir, "rev-parse", "--show-toplevel", "--symbolic-full-name", "HEAD");
    if (top !== job.checkout) continue;
    if (switches) branch = branchAfter(dir, rest) ?? branch;
    else if ((branch ?? current) === `refs/heads/${job.workingBranch}`) return [{ gate: "merge", text: `merge into ${job.workingBranch} with ${LEAD_COMMAND} merge <NN> ..., which runs the scope check, the merge, the checks, and the task log. ${LEAD_COMMAND} --help lists its options.` }];
  }
  return [];
}

function editProblems(event, tool, record, job) {
  const edited = editedPaths(event, tool);
  if (edited.length === 0) return [];
  const folders = planFolders(record.jobFolder, job).map(real);
  const roots = [job.project, job.checkout].filter(Boolean).map(real);
  const paths = edited.map(real).filter((path) => roots.some((root) => within(root, path)) && !folders.some((folder) => within(folder, path)));
  if (paths.length === 0) return [];
  if (job.approvals.length === 0) return [{ gate: "edit", text: "nothing in the project changes before the user approves the plan. Write in the plan folder or a throwaway folder." }];

  const signals = job.discussions.filter(({ approvedAt }) => !approvedAt).map(({ dir }) => ({ key: `discussion ${dir}`, text: `the discussion in ${dir} is not approved yet` }));
  const merged = new Set(job.merges.map(({ milestone }) => milestone));
  for (const [milestone, { owns }] of approvalsOf(job)) {
    const launch = job.milestones[milestone];
    if (merged.has(milestone) || launch?.selfBuilt) continue;
    if (!paths.some((path) => roots.some((root) => within(root, path) && insideGlobs(relative(root, path), owns)))) continue;
    const builder = launch?.threadId ? `thread ${launch.threadId}` : launch ? "a session you launched" : "a session you have not launched yet";
    signals.push({ key: `milestone ${milestone}`, text: `this file belongs to milestone ${milestone}, which ${builder} builds` });
  }
  const warned = record.sessions?.[event.session_id]?.warned ?? [];
  const fresh = signals.filter(({ key }) => !warned.includes(key));
  if (fresh.length === 0) return [];
  const text = `${fresh.map((signal) => signal.text).join(", and ")}. If you meant that work, stop: send it to its session, or ask the user first. If this is another small fix, repeat the call.`;
  return [{ gate: "edit", text, warn: fresh.map(({ key }) => key) }];
}

// ---- The reminder to send reading out ----

function isReading(event, tool) {
  if (["Read", "Grep", "Glob", "WebFetch", "WebSearch"].includes(tool)) return true;
  const commands = tool === "Bash" ? commandsOf(event) : undefined;
  return Boolean(commands?.length) && commands.every((command) => {
    const { name, args } = programOf(command);
    if (!command.redirects.every(writesNothing)) return false;
    if (name === "sed") return args[0]?.text === "-n";
    if (name === "git") return ["show", "log", "diff", "grep", "blame"].includes(gitCall(args).subcommand);
    return ["cat", "head", "tail", "grep", "rg", "ls", "find", "wc", "jq", "curl", "cd"].includes(name);
  });
}

function readsPlanOrImage(event, tool, record, job) {
  const paths = tool === "Bash" ? commandsOf(event).flatMap((command) => programOf(command).args.map((word) => goTo(command.cwd, word))).filter((path) => path && existsSync(path)) : [pathOf(event)];
  const folders = planFolders(record.jobFolder, job).map(real);
  return paths.filter(Boolean).some((path) => /\.(png|jpe?g|gif|webp)$/i.test(path) || folders.some((folder) => within(folder, real(path))));
}

function readingReminder(event, tool, record, job) {
  const before = record.sessions?.[event.session_id]?.reads ?? 0;
  const reading = isReading(event, tool);
  if (reading ? readsPlanOrImage(event, tool, record, job) : before === 0) return undefined;
  let reads = 0;
  updateSession(record.threadId, event.session_id, (session) => void (session.reads = reads = reading ? session.reads + 1 : 0));
  if (reads === 0 || reads % REMIND_EVERY !== 0) return undefined;
  // Seen live on Claude and Codex: context without a decision reaches the model.
  return { additionalContext: `pstack lead: ${reads} reading calls in a row. If this answers a question rather than checks a result, send it out to a read-only child.` };
}

function onPreToolUse(event, record, job) {
  const tool = toolOf(event);
  const problems = rereadProblems(event, tool, record);
  if (tool === "t3:delegate_task") problems.push(...seatProblems(event, job));
  else if (tool === "t3:t3_thread_launch" || tool === "t3:create_threads") problems.push(...launchProblems(event, tool, record, job));
  else if (tool === "Bash") problems.push(...mergeProblems(event, job));
  else problems.push(...editProblems(event, tool, record, job));

  // Passes are used up only when they open every gate that this call meets.
  const refused = problems.find(({ gate }) => !record.allow?.[gate]) ?? (problems.length > 0 && !takeAllow(record.threadId, ...problems.map(({ gate }) => gate)) ? problems[0] : undefined);
  if (!refused) return readingReminder(event, tool, record, job);
  if (refused.warn) updateSession(record.threadId, event.session_id, (session) => void session.warned.push(...refused.warn));
  return { permissionDecision: "deny", permissionDecisionReason: `pstack lead: ${refused.text} Misread? ${LEAD_COMMAND} allow ${refused.gate} --reason "<why>"` };
}

// ---- What really happened ----

// A tool's answer: Claude gives an object, or a string of JSON for T3's tools; Codex wraps that string in content[].text.
function answerOf(response) {
  if (Array.isArray(response?.content)) return answerOf(response.content.find(({ text }) => text)?.text);
  if (typeof response !== "string") return response;
  try {
    return JSON.parse(response);
  } catch {
    return response;
  }
}

// Claude sends PostToolUse only for a call that worked. Codex may send it for a failed command too.
function hasFailed(response) {
  const answer = answerOf(response);
  if (response?.isError || response?.is_error || answer?.is_error || answer?.error || answer?.interrupted) return true;
  if (answer?.exit_code ?? answer?.exitCode ?? answer?.metadata?.exit_code) return true;
  // Only a plain text mixes the program's own errors with what it read.
  const text = typeof answer === "string" ? answer : answer?.output;
  return /^\s*(<tool_use_error>|Error:|(process exited with|exit) code:? [1-9]|(cat|head|tail|sed): )/i.test(String(text ?? ""));
}

function recordLaunches(event, tool, record, job) {
  if (hasFailed(event.tool_response)) return;
  const answer = answerOf(event.tool_response);
  const threads = tool === "t3:create_threads" ? (answer?.threads ?? []) : [answer];
  launchesIn(tool, event.tool_input ?? {}).forEach(({ text, target }, i) => {
    const thread = threads[i]?.threadId;
    const [file] = milestonesNamed(String(text ?? ""), record.jobFolder, job);
    if (typeof thread !== "string" || !file?.milestone || !approvalsOf(job).has(file.milestone)) return;
    const provider = target?.instanceId ?? target?.providerInstanceId;
    const options = Array.isArray(target?.options) ? Object.fromEntries(target.options.map(({ id, value }) => [id, value])) : (target?.options ?? {});
    const effort = options.reasoningEffort ?? options.effort ?? options.thinking ?? options.thought_level;
    const given = { "--thread": thread, "--model": provider && target.model && `${provider}/${target.model}`, "--effort": effort && String(effort) };
    const args = Object.entries(given).flatMap(([option, value]) => (value ? [option, value] : []));
    execFileSync(process.execPath, [LEAD, "launched", file.milestone, ...args], { env: { ...process.env, T3CODE_THREAD_ID: record.threadId }, stdio: "pipe" });
  });
}

function onPostToolUse(event, record, job) {
  const tool = toolOf(event);
  if (tool === "t3:t3_thread_launch" || tool === "t3:create_threads") return recordLaunches(event, tool, record, job);
  if (!owes(record, event.session_id)?.length || hasFailed(event.tool_response)) return undefined;
  const files = filesToReread(record);
  const path = tool === "Read" ? pathOf(event) : undefined;
  const commands = tool === "Bash" ? (commandsOf(event) ?? []) : [];
  const done = path ? Object.keys(files).filter((what) => real(files[what]) === real(path)) : commands.flatMap((command) => rereadIn(command, files) ?? []);
  if (done.length === 0) return undefined;
  updateSession(record.threadId, event.session_id, (session) => {
    if (done.includes("skill")) session.owesSkill = false;
    if (done.includes("state")) session.owesState = false;
  });
  return undefined;
}

// ---- One event ----

const HANDLERS = { SessionStart: onSessionStart, PreToolUse: onPreToolUse, PostToolUse: onPostToolUse };

function answer(event) {
  if (event.agent_id || event.transcript_path?.includes("/subagents/") || !Object.hasOwn(HANDLERS, event.hook_event_name)) return undefined;
  const thread = process.env.T3CODE_THREAD_ID;
  // For Codex it is assumed that the hook's session_id is the CODEX_THREAD_ID that `lead.mjs start` saved.
  const record = thread ? readRecord(thread) : recordOfSession(event.session_id);
  if (!thread && record?.lead !== "codex") return undefined;
  if (!record) throw new Error(`the record of thread ${thread} cannot be read`);
  if (typeof event.session_id !== "string") throw new Error("the event has no session_id");
  const job = readJob(record.jobFolder);
  if (!job) throw new Error(`${record.jobFolder} has no job.json`);
  const output = HANDLERS[event.hook_event_name](event, record, job);
  return output && { hookSpecificOutput: { hookEventName: event.hook_event_name, ...output } };
}

// One line, and none when the last one says the same: a hook that fails on every call must not fill the disk.
function noteError(where, error) {
  const path = join(leadsFolder(), "errors.log");
  const line = `${where}: ${error?.message ?? error}`.replace(/\s+/g, " ").slice(0, 500);
  const last = existsSync(path) ? readFileSync(path, "utf8").trimEnd().split("\n").at(-1) : "";
  if (!last.endsWith(` ${line}`)) appendFileSync(path, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
}

let event;
try {
  event = JSON.parse(readFileSync(0, "utf8"));
  const output = answer(event);
  if (output) process.stdout.write(JSON.stringify(output));
} catch (error) {
  try {
    noteError([event?.hook_event_name, event?.tool_name].filter(Boolean).join(" ") || "event", error);
  } catch {}
}
